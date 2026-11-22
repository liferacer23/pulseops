import { timingSafeEqual } from 'node:crypto';
import { db } from '@/lib/db';
import { runMonitor, evaluate, deliverEmails } from '@/lib/engine';
import { json, failure } from '@/lib/http';
export const maxDuration = 60;
export async function GET(req: Request) {
  try {
    const expected = Buffer.from(`Bearer ${process.env.CRON_SECRET}`),
      actual = Buffer.from(req.headers.get('authorization') || '');
    if (
      !process.env.CRON_SECRET ||
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    )
      return json({ error: 'Unauthorized' }, 401);
    const now = new Date();
    const due = await db.monitor.findMany({
      where: {
        enabled: true,
        synthetic: false,
        nextCheckAt: { lte: now },
        OR: [{ leasedUntil: null }, { leasedUntil: { lt: now } }],
        project: { workspace: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } },
      },
      orderBy: { nextCheckAt: 'asc' },
      take: 2,
    });
    const results = [];
    for (const m of due) {
      try {
        results.push(await runMonitor(m.id));
      } catch {
        results.push({ stored: false });
      }
    }
    const projects = await db.project.findMany({
      where: {
        rules: { some: { enabled: true } },
        workspace: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      },
      orderBy: { lastEvaluatedAt: 'asc' },
      select: { id: true },
      take: 10,
    });
    for (const p of projects) await evaluate(p.id);
    // Bound retention deletion per request; later scheduled invocations continue the backlog.
    const deleted =
      await db.$executeRaw`DELETE FROM "Telemetry" WHERE id IN (SELECT t.id FROM "Telemetry" t JOIN "Project" p ON p.id=t."projectId" WHERE t.timestamp < (now() AT TIME ZONE 'UTC') - p."retentionDays" * interval '1 day' LIMIT 5000)`;
    await db.$executeRaw`DELETE FROM "Check" WHERE id IN (SELECT id FROM "Check" WHERE "checkedAt" < (now() AT TIME ZONE 'UTC') - interval '30 days' LIMIT 5000)`;
    await db.workspace.deleteMany({ where: { demo: true, expiresAt: { lt: now } } });
    await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
    await db.rateLimit.deleteMany({ where: { expiresAt: { lt: now } } });
    return json({
      probes: results.length,
      stored: results.filter((r) => r.stored).length,
      retainedEventsDeleted: deleted,
      email: await deliverEmails(),
    });
  } catch (e) {
    return failure(e);
  }
}
