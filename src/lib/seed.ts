import { Prisma } from '@prisma/client';
import { db } from './db';
import { randomBytes } from 'node:crypto';
export async function seedDemo(workspaceId: string, reset = false) {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${workspaceId} FOR UPDATE`;
      if (reset) {
        await tx.project.deleteMany({ where: { workspaceId } });
        await tx.audit.deleteMany({ where: { workspaceId } });
      } else if (await tx.project.count({ where: { workspaceId } })) return;
      for (const [index, name] of [
        'Commerce API',
        'Identity service',
        'Notification gateway',
      ].entries()) {
        const p = await tx.project.create({
          data: {
            workspaceId,
            name,
            description: [
              'Checkout, catalog and order orchestration',
              'Sessions, access policies and authentication',
              'Transactional delivery and notification routing',
            ][index],
            environment: 'production',
          },
        });
        const monitors = await Promise.all(
          ['Health endpoint', 'Readiness endpoint'].map((name, i) =>
            tx.monitor.create({
              data: {
                projectId: p.id,
                name,
                url: `https://synthetic-${index}.example.invalid/${i ? 'ready' : 'health'}`,
                synthetic: true,
                intervalSeconds: 300,
                lastCheckedAt: new Date(),
                lastOk: true,
              },
            }),
          ),
        );
        for (const m of monitors)
          await tx.check.createMany({
            data: Array.from({ length: 288 }, (_, i) => ({
              monitorId: m.id,
              checkedAt: new Date(Date.now() - (287 - i) * 300000),
              ok: !(index === 0 && i > 238 && i < 243),
              status: index === 0 && i > 238 && i < 243 ? 503 : 200,
              latencyMs: 65 + ((i * 17) % 190),
              source: 'DEMO',
            })),
          });
        const now = Date.now();
        const events: Prisma.TelemetryCreateManyInput[] = Array.from({ length: 1440 }, (_, i) => {
          const failure = index === 0 && (i % 43 === 0 || (i > 1100 && i < 1110));
          const position = i / 1439;
          const distribution = Math.max(
            0,
            Math.min(
              1,
              position +
                0.03 * Math.sin(position * Math.PI * 6) +
                0.015 * Math.sin(position * Math.PI * 14),
            ),
          );
          const age = (1 - distribution) * 1439 * 60000;
          const traceId = randomBytes(16).toString('hex');
          return {
            projectId: p.id,
            eventId: `seed-${index}-${i}`,
            timestamp: new Date(now - age),
            method: i % 4 === 0 ? 'POST' : 'GET',
            route: ['/v1/orders', '/v1/products/:id', '/v1/sessions', '/v1/health'][i % 4],
            status: failure ? 503 : 200,
            durationMs: failure ? 850 + (i % 200) : 50 + ((i * 19) % 240),
            errorCode: failure ? 'UPSTREAM_TIMEOUT' : null,
            errorMessage: failure ? 'Synthetic payment dependency timed out.' : null,
            traceId,
            spanId: randomBytes(8).toString('hex'),
            source: 'DEMO',
          };
        });
        await tx.telemetry.createMany({ data: events });
        await tx.alertRule.create({
          data: {
            projectId: p.id,
            name: 'Elevated server errors',
            metric: 'ERROR_RATE',
            threshold: 5,
            minSamples: 10,
            windowMinutes: 5,
          },
        });
        await tx.alertRule.create({
          data: {
            projectId: p.id,
            name: 'Endpoint unavailable',
            metric: 'DOWN',
            threshold: 3,
            minSamples: 3,
            windowMinutes: 15,
            monitorId: monitors[0].id,
          },
        });
        if (index === 0)
          await tx.incident.create({
            data: {
              projectId: p.id,
              title: 'Payment dependency response degradation',
              severity: 'MAJOR',
              state: 'RESOLVED',
              openedAt: new Date(now - 4 * 3600000),
              resolvedAt: new Date(now - 3.8 * 3600000),
              updates: {
                create: [
                  {
                    state: 'INVESTIGATING',
                    message:
                      'Synthetic incident: higher latency observed from the payment dependency.',
                    createdAt: new Date(now - 4 * 3600000),
                  },
                  {
                    state: 'IDENTIFIED',
                    message: 'Synthetic connection pool saturation identified.',
                    createdAt: new Date(now - 3.9 * 3600000),
                  },
                  {
                    state: 'RESOLVED',
                    message: 'Synthetic mitigation verified; measured latency recovered.',
                    createdAt: new Date(now - 3.8 * 3600000),
                  },
                ],
              },
            },
          });
      }
      await tx.audit.create({
        data: {
          workspaceId,
          action: reset ? 'demo.reset' : 'demo.created',
          detail:
            'Created isolated synthetic observability data. Prices, customers and service traffic are not real.',
        },
      });
    },
    { timeout: 20000 },
  );
}
