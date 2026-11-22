import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '../src/lib/db';
import { hashToken } from '../src/lib/auth';
import { ingest } from '../src/lib/engine';
import { GET as cron } from '../src/app/api/cron/route';
if (!new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid').pathname.endsWith('_test'))
  throw new Error('Dedicated test database required.');
test('ingestion quotas count submitted events and concurrent duplicate deliveries insert once', async () => {
  const w = await db.workspace.create({ data: { name: 'Synthetic quota fixture' } });
  const p = await db.project.create({ data: { workspaceId: w.id, name: 'Quota API' } });
  const key = hashToken(`ingestion:${p.id}:${Math.floor(Date.now() / 60000)}`);
  try {
    const event = {
      eventId: randomUUID(),
      timestamp: new Date().toISOString(),
      method: 'GET',
      route: '/fixture',
      status: 200,
      durationMs: 50,
    };
    const deliveries = await Promise.all(
      Array.from({ length: 4 }, () => ingest(p.id, { events: [event] })),
    );
    assert.equal(
      deliveries.reduce((n, r) => n + r.accepted, 0),
      1,
    );
    assert.equal(
      deliveries.reduce((n, r) => n + r.duplicates, 0),
      3,
    );
    await db.rateLimit.upsert({
      where: { key },
      create: { key, count: 10000, expiresAt: new Date(Date.now() + 60000) },
      update: { count: 10000 },
    });
    await assert.rejects(
      () =>
        ingest(p.id, {
          events: [
            {
              ...event,
              eventId: randomUUID(),
              timestamp: new Date(Date.now() - 3600000).toISOString(),
            },
          ],
        }),
      /10,000/,
    );
    assert.equal(await db.telemetry.count({ where: { projectId: p.id } }), 1);
  } finally {
    await db.workspace.delete({ where: { id: w.id } });
    await db.rateLimit.deleteMany({ where: { key } });
    await db.$disconnect();
  }
});
test('authenticated cron applies UTC retention in bounded batches and removes expired demo workspaces', async () => {
  const old = process.env.CRON_SECRET;
  const mailKey = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  process.env.CRON_SECRET = randomUUID();
  const w = await db.workspace.create({ data: { name: 'Synthetic retention fixture' } }),
    expired = await db.workspace.create({
      data: { name: 'Expired synthetic demo', demo: true, expiresAt: new Date(Date.now() - 60000) },
    });
  const p = await db.project.create({
    data: { workspaceId: w.id, name: 'Retention API', retentionDays: 7 },
  });
  try {
    await db.telemetry.createMany({
      data: [
        {
          projectId: p.id,
          eventId: 'expired',
          timestamp: new Date(Date.now() - 8 * 86400000),
          method: 'GET',
          route: '/fixture',
          status: 200,
          durationMs: 50,
        },
        {
          projectId: p.id,
          eventId: 'retained',
          timestamp: new Date(Date.now() - 6 * 86400000),
          method: 'GET',
          route: '/fixture',
          status: 200,
          durationMs: 50,
        },
      ],
    });
    assert.equal((await cron(new Request('http://127.0.0.1:3203/api/cron'))).status, 401);
    const result = await cron(
      new Request('http://127.0.0.1:3203/api/cron', {
        headers: { Authorization: 'Bearer ' + process.env.CRON_SECRET },
      }),
    );
    assert.equal(result.status, 200);
    const kept = await db.telemetry.findMany({ where: { projectId: p.id } });
    assert.equal(kept.length, 1);
    assert.equal(kept[0].eventId, 'retained');
    assert.equal(await db.workspace.count({ where: { id: expired.id } }), 0);
  } finally {
    await db.workspace.deleteMany({ where: { id: { in: [w.id, expired.id] } } });
    if (mailKey !== undefined) process.env.RESEND_API_KEY = mailKey;
    if (old === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = old;
    await db.$disconnect();
  }
});
