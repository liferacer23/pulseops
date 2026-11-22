import { randomBytes, randomUUID } from 'node:crypto';
import { db } from './db';
import { hashToken } from './auth';
import { HttpError } from './http';
import { batchSchema, redact, type EventInput } from './validation';
import { probe, type ProbeResult } from './probe';
export const keyMaterial = () => {
  const secret = 'po_' + randomBytes(32).toString('base64url');
  return { secret, hash: hashToken(secret), prefix: secret.slice(0, 11) };
};
export async function authenticateKey(header: string | null) {
  const token = header?.match(/^Bearer (po_[A-Za-z0-9_-]{43})$/)?.[1];
  if (!token) throw new HttpError(401, 'A project ingestion key is required.');
  const key = await db.apiKey.findUnique({
    where: { hash: hashToken(token) },
    include: { project: { include: { workspace: true } } },
  });
  if (
    !key ||
    key.revokedAt ||
    (key.project.workspace.expiresAt && key.project.workspace.expiresAt < new Date())
  )
    throw new HttpError(401, 'The project key is invalid or revoked.');
  return key;
}
export async function ingest(projectId: string, input: unknown, source = 'INGESTED') {
  const batch = batchSchema.parse(input);
  const project = await db.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, 'Project not found.');
  const now = Date.now();
  for (const event of batch.events)
    if (
      +new Date(event.timestamp) > now + 60000 ||
      +new Date(event.timestamp) < now - project.retentionDays * 86400000
    )
      throw new HttpError(
        400,
        'Event timestamps must fall within project retention and at most one minute into the future.',
      );
  const result = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${projectId} FOR UPDATE`;
    const minute = Math.floor(now / 60000);
    const bucket = await tx.rateLimit.upsert({
      where: { key: hashToken(`ingestion:${projectId}:${minute}`) },
      create: {
        key: hashToken(`ingestion:${projectId}:${minute}`),
        count: batch.events.length,
        expiresAt: new Date((minute + 1) * 60000),
      },
      update: { count: { increment: batch.events.length } },
    });
    if (bucket.count > 10000)
      throw new HttpError(
        429,
        'Project ingestion limit exceeded: 10,000 submitted events per minute.',
      );
    return tx.telemetry.createMany({
      data: batch.events.map((event) => ({
        ...event,
        timestamp: new Date(event.timestamp),
        errorMessage: redact(event.errorMessage),
        projectId,
        source,
      })),
      skipDuplicates: true,
    });
  });
  await evaluate(projectId);
  return { accepted: result.count, duplicates: batch.events.length - result.count };
}
export async function evaluate(projectId: string) {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${projectId} FOR UPDATE`;
      const project = await tx.project.findUniqueOrThrow({
        where: { id: projectId },
        include: { workspace: true },
      });
      const rules = await tx.alertRule.findMany({ where: { projectId, enabled: true }, take: 30 });
      let opened = 0,
        recovered = 0;
      for (const rule of rules) {
        const since = new Date(Date.now() - rule.windowMinutes * 60000);
        let value: number | null = null;
        if (rule.metric === 'DOWN' && rule.monitorId) {
          const checks = await tx.check.findMany({
            where: { monitorId: rule.monitorId, checkedAt: { gte: since } },
            orderBy: { checkedAt: 'desc' },
            take: Math.max(rule.minSamples, Math.ceil(rule.threshold)),
          });
          if (checks.length >= rule.minSamples) {
            value = 0;
            for (const c of checks) {
              if (c.ok) break;
              value++;
            }
          }
        } else {
          const rows = await tx.$queryRaw<
            { total: bigint; errors: bigint; p95: number | null }[]
          >`SELECT count(*) AS total,count(*) FILTER (WHERE status>=500) AS errors,percentile_cont(0.95) WITHIN GROUP (ORDER BY "durationMs") AS p95 FROM "Telemetry" WHERE "projectId"=${projectId} AND timestamp>=${since.toISOString()}::timestamp`;
          const row = rows[0];
          if (Number(row.total) >= rule.minSamples)
            value =
              rule.metric === 'P95' ? row.p95 : (Number(row.errors) / Number(row.total)) * 100;
        }
        if (value === null) continue;
        const breached = value >= rule.threshold;
        if (breached && !rule.breached) {
          const incident = await tx.incident.create({
            data: {
              projectId,
              ruleId: rule.id,
              monitorId: rule.monitorId,
              title: rule.name,
              severity: rule.metric === 'DOWN' ? 'CRITICAL' : 'MAJOR',
              automatic: true,
              updates: {
                create: {
                  state: 'INVESTIGATING',
                  message: `Rule breached: ${rule.metric} observed ${Math.round(value * 100) / 100}, threshold ${rule.threshold}.`,
                },
              },
            },
          });
          if (project.email && !project.workspace.demo)
            await tx.emailOutbox.create({
              data: {
                projectId,
                recipient: project.email,
                subject: `[PulseOps] ${rule.name}`,
                message: `An incident is investigating in ${project.name}. Sign in to PulseOps for details.`,
                dedupeKey: `incident:${incident.id}:opened`,
              },
            });
          opened++;
        } else if (!breached && rule.breached) {
          const active = await tx.incident.findMany({
            where: { ruleId: rule.id, automatic: true, state: { not: 'RESOLVED' } },
          });
          for (const incident of active)
            await tx.incident.update({
              where: { id: incident.id },
              data: {
                state: 'RESOLVED',
                resolvedAt: new Date(),
                updates: {
                  create: {
                    state: 'RESOLVED',
                    message: 'Observed metrics recovered below the configured threshold.',
                  },
                },
              },
            });
          recovered += active.length;
        }
        if (breached !== rule.breached)
          await tx.alertRule.update({ where: { id: rule.id }, data: { breached } });
      }
      await tx.project.update({ where: { id: projectId }, data: { lastEvaluatedAt: new Date() } });
      return { opened, recovered };
    },
    { timeout: 15000 },
  );
}
export async function runMonitor(id: string, runner: typeof probe = probe, manual = false) {
  const now = new Date(),
    token = randomUUID();
  const monitor = await db.monitor.findUnique({
    where: { id },
    include: { project: { include: { workspace: true } } },
  });
  if (!monitor) throw new HttpError(404, 'Monitor not found.');
  if (monitor.synthetic)
    throw new HttpError(
      409,
      'Synthetic demo monitors do not send network requests. Create a public endpoint monitor to run a real probe.',
    );
  if (!monitor.enabled) throw new HttpError(409, 'Resume the monitor before running a check.');
  if (monitor.project.workspace.expiresAt && monitor.project.workspace.expiresAt < now)
    throw new HttpError(401, 'Workspace expired.');
  if (manual && monitor.lastCheckedAt && +now - +monitor.lastCheckedAt < 15000)
    throw new HttpError(429, 'Wait 15 seconds between manual checks.');
  const claimed = await db.monitor.updateMany({
    where: {
      id,
      enabled: true,
      OR: [{ leasedUntil: null }, { leasedUntil: { lt: now } }],
      ...(manual ? {} : { nextCheckAt: { lte: now } }),
    },
    data: { leaseToken: token, leasedUntil: new Date(+now + 45000) },
  });
  if (!claimed.count) throw new HttpError(409, 'This monitor is already running or is not due.');
  const result: ProbeResult = await runner(monitor.url, monitor.method, monitor.expectedStatus);
  const stored = await db.$transaction(async (tx) => {
    const current = await tx.monitor.updateMany({
      where: { id, leaseToken: token, leasedUntil: { gt: new Date() } },
      data: {
        lastCheckedAt: new Date(),
        lastOk: result.ok,
        nextCheckAt: new Date(Date.now() + monitor.intervalSeconds * 1000),
        leaseToken: null,
        leasedUntil: null,
      },
    });
    if (!current.count) return false;
    await tx.check.create({ data: { monitorId: id, ...result } });
    return true;
  });
  if (stored) await evaluate(monitor.projectId);
  return { stored, ...result };
}
export function demoEvents(scenario: 'HEALTHY' | 'ERRORS' | 'SLOW', amount = 20): EventInput[] {
  return Array.from({ length: amount }, (_, i) => ({
    eventId: randomUUID(),
    timestamp: new Date(Date.now() - i * 100).toISOString(),
    method: 'GET',
    route: '/v1/orders/:id',
    status: scenario === 'ERRORS' ? 503 : 200,
    durationMs: scenario === 'SLOW' ? 1400 + i * 7 : 95 + i * 3,
    errorCode: scenario === 'ERRORS' ? 'UPSTREAM_UNAVAILABLE' : null,
    errorMessage: scenario === 'ERRORS' ? 'Synthetic upstream timeout for the sandbox.' : null,
    traceId: randomBytes(16).toString('hex'),
    spanId: randomBytes(8).toString('hex'),
  }));
}
export async function deliverEmails() {
  if (!process.env.RESEND_API_KEY || !process.env.ALERT_FROM) return { configured: false, sent: 0 };
  const now = new Date();
  const pending = await db.emailOutbox.findMany({
    where: {
      attempts: { lt: 3 },
      retryAt: { lte: now },
      OR: [{ state: 'PENDING' }, { state: 'SENDING', leasedUntil: { lt: now } }],
    },
    orderBy: { createdAt: 'asc' },
    take: 2,
  });
  let sent = 0;
  for (const item of pending) {
    const claimed = await db.emailOutbox.updateMany({
      where: { id: item.id, attempts: item.attempts, state: item.state },
      data: {
        state: 'SENDING',
        attempts: { increment: 1 },
        leasedUntil: new Date(Date.now() + 60000),
      },
    });
    if (!claimed.count) continue;
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': item.dedupeKey,
        },
        body: JSON.stringify({
          from: process.env.ALERT_FROM,
          to: [item.recipient],
          subject: item.subject,
          text: item.message,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('Email provider rejected the request.');
      await db.emailOutbox.update({
        where: { id: item.id },
        data: { state: 'SENT', sentAt: new Date(), leasedUntil: null, error: null },
      });
      sent++;
    } catch {
      await db.emailOutbox.update({
        where: { id: item.id },
        data: {
          state: item.attempts >= 2 ? 'FAILED' : 'PENDING',
          leasedUntil: null,
          retryAt: new Date(Date.now() + 5 * 60000),
          error: 'Delivery failed; inspect provider configuration or retry budget.',
        },
      });
    }
  }
  return { configured: true, sent };
}
