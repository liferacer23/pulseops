import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '../src/lib/db';
import { perform, dataFor } from '../src/lib/service';
import { actionSchema } from '../src/lib/validation';
import { authenticateKey, ingest, evaluate, runMonitor, deliverEmails } from '../src/lib/engine';
import { metrics } from '../src/lib/metrics';
import { POST as ingestApi } from '../src/app/api/ingest/route';
if (!new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid').pathname.endsWith('_test'))
  throw new Error('Dedicated test database required.');
test('real PostgreSQL ingestion, exact percentiles, tenant boundaries, alert deduplication, recovery, keys and monitor leases', async () => {
  const spaces = await Promise.all(
    ['A', 'B'].map((name) => db.workspace.create({ data: { name: 'Synthetic ' + name } })),
  );
  const [a, b] = spaces.map((w) => w.id);
  const run = (workspace: string, action: unknown) =>
    perform(workspace, actionSchema.parse(action));
  try {
    const p = await run(a, { action: 'project.create', name: 'Synthetic API' });
    assert.ok('id' in p && p.id);
    const id = (p as { id: string }).id;
    await db.project.update({ where: { id }, data: { email: 'synthetic-recipient@example.test' } });
    await assert.rejects(() => dataFor(b, id));
    await assert.rejects(() =>
      run(b, { action: 'key.create', projectId: id, name: 'Forbidden key' }),
    );
    const key = await run(a, { action: 'key.create', projectId: id, name: 'Synthetic ingestion' });
    assert.ok('secret' in key && key.secret);
    const secret = (key as { secret: string }).secret;
    const data = await dataFor(a, id);
    assert.ok(!JSON.stringify(data).includes(secret));
    const now = new Date().toISOString();
    const events = [100, 200, 300, 400].map((durationMs, i) => ({
      eventId: randomUUID(),
      timestamp: now,
      method: 'GET',
      route: '/api/orders/:id',
      status: i < 2 ? 503 : 200,
      durationMs,
      errorMessage: i < 2 ? 'token=secret customer@example.test' : null,
    }));
    const payload = { events };
    assert.deepEqual(await ingest(id, payload), { accepted: 4, duplicates: 0 });
    assert.deepEqual(await ingest(id, payload), { accepted: 0, duplicates: 4 });
    const m = await metrics(id);
    assert.equal(m.summary.total, 4);
    assert.equal((await metrics(id, 0.1)).summary.total, 4);
    assert.equal(m.summary.errorRate, 50);
    assert.equal(m.summary.p50, 250);
    assert.equal(m.summary.p95, 385);
    assert.equal(m.summary.p99, 397);
    assert.ok(!JSON.stringify(m).includes('token=secret'));
    await run(a, {
      action: 'rule.create',
      projectId: id,
      name: 'Server failure window',
      monitorId: null,
      metric: 'ERROR_RATE',
      threshold: 20,
      windowMinutes: 5,
      minSamples: 4,
    });
    const evaluations = await Promise.all([evaluate(id), evaluate(id)]);
    assert.equal(
      evaluations.reduce((s, r) => s + r.opened, 0),
      1,
      JSON.stringify({
        evaluations,
        rules: await db.alertRule.findMany({ where: { projectId: id } }),
        events: await db.telemetry.findMany({
          where: { projectId: id },
          select: { timestamp: true, status: true },
        }),
        now: new Date(),
      }),
    );
    assert.equal(
      await db.incident.count({ where: { projectId: id, state: { not: 'RESOLVED' } } }),
      1,
    );
    assert.equal(await db.emailOutbox.count({ where: { projectId: id } }), 1);
    if (!process.env.RESEND_API_KEY) assert.equal((await deliverEmails()).configured, false);
    await db.telemetry.updateMany({
      where: { projectId: id },
      data: { timestamp: new Date(Date.now() - 20 * 60000) },
    });
    await ingest(id, {
      events: Array.from({ length: 4 }, () => ({
        ...events[2],
        eventId: randomUUID(),
        timestamp: new Date().toISOString(),
      })),
    });
    assert.equal(await db.incident.count({ where: { projectId: id, state: 'RESOLVED' } }), 1);
    const rotated = await run(a, { action: 'key.rotate', id: (key as { id: string }).id });
    assert.ok('secret' in rotated && rotated.secret);
    await assert.rejects(() => authenticateKey('Bearer ' + secret));
    const fresh = rotated as { secret: string; id: string };
    assert.equal((await authenticateKey('Bearer ' + fresh.secret)).projectId, id);
    const api = await ingestApi(
      new Request('http://127.0.0.1:3203/api/ingest', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + fresh.secret },
        body: JSON.stringify({ events: [{ ...events[2], eventId: randomUUID() }] }),
      }),
    );
    assert.equal(api.status, 202);
    await run(a, { action: 'key.revoke', id: fresh.id });
    assert.equal(
      (
        await ingestApi(
          new Request('http://127.0.0.1:3203/api/ingest', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + fresh.secret },
            body: '{}',
          }),
        )
      ).status,
      401,
    );
    const monitor = await db.monitor.create({
      data: { projectId: id, name: 'Synthetic probe fixture', url: 'https://example.com' },
    });
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => (release = r)),
      entered = new Promise<void>((r) => (started = r));
    const first = runMonitor(
      monitor.id,
      async () => {
        started();
        await gate;
        return { ok: false, status: 503, latencyMs: 128, error: 'Synthetic fixture failure' };
      },
      true,
    );
    await entered;
    await assert.rejects(() =>
      runMonitor(
        monitor.id,
        async () => {
          throw Error('Lease failed to exclude another runner');
        },
        true,
      ),
    );
    release();
    assert.equal((await first).stored, true);
    assert.equal(await db.check.count({ where: { monitorId: monitor.id } }), 1);
    await run(a, {
      action: 'rule.create',
      projectId: id,
      name: 'One failed observation',
      monitorId: monitor.id,
      metric: 'DOWN',
      threshold: 1,
      windowMinutes: 5,
      minSamples: 1,
    });
    assert.equal((await evaluate(id)).opened, 1);
    await db.monitor.update({
      where: { id: monitor.id },
      data: { lastCheckedAt: new Date(Date.now() - 20000) },
    });
    await runMonitor(
      monitor.id,
      async () => ({ ok: true, status: 200, latencyMs: 50, error: null }),
      true,
    );
    assert.equal(
      await db.incident.count({ where: { projectId: id, state: { not: 'RESOLVED' } } }),
      0,
    );
    const incident = await db.incident.findFirstOrThrow({ where: { projectId: id } });
    await assert.rejects(() =>
      run(b, {
        action: 'incident.update',
        id: incident.id,
        state: 'MONITORING',
        message: 'Cross tenant attempt',
      }),
    );
    await assert.rejects(() =>
      run(a, {
        action: 'incident.update',
        id: incident.id,
        state: 'INVESTIGATING',
        message: 'Cannot reopen resolved record',
      }),
    );
    await assert.rejects(() =>
      ingest(id, {
        events: [
          {
            ...events[0],
            eventId: randomUUID(),
            timestamp: new Date(Date.now() + 3600000).toISOString(),
          },
        ],
      }),
    );
  } finally {
    await db.workspace.deleteMany({ where: { id: { in: spaces.map((w) => w.id) } } });
    await db.$disconnect();
  }
});
