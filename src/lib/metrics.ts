import { Prisma } from '@prisma/client';
import { db } from './db';
export async function metrics(projectId: string, hours = 24) {
  const since = new Date(Date.now() - hours * 3600000);
  const [summary, series, endpoints, errors] = await Promise.all([
    db.$queryRaw<
      {
        total: bigint;
        errors: bigint;
        p50: number | null;
        p95: number | null;
        p99: number | null;
      }[]
    >`SELECT count(*) AS total, count(*) FILTER (WHERE status>=500) AS errors, percentile_cont(0.5) WITHIN GROUP (ORDER BY "durationMs") AS p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY "durationMs") AS p95, percentile_cont(0.99) WITHIN GROUP (ORDER BY "durationMs") AS p99 FROM "Telemetry" WHERE "projectId"=${projectId} AND timestamp>=${since.toISOString()}::timestamp`,
    db.$queryRaw<
      { at: Date; total: bigint; errors: bigint; p95: number | null }[]
    >`SELECT date_trunc('hour',timestamp) AS at,count(*) AS total,count(*) FILTER (WHERE status>=500) AS errors,percentile_cont(0.95) WITHIN GROUP (ORDER BY "durationMs") AS p95 FROM "Telemetry" WHERE "projectId"=${projectId} AND timestamp>=${since.toISOString()}::timestamp GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<
      { route: string; method: string; total: bigint; errors: bigint; p95: number | null }[]
    >`SELECT route,method,count(*) AS total,count(*) FILTER (WHERE status>=500) AS errors,percentile_cont(0.95) WITHIN GROUP (ORDER BY "durationMs") AS p95 FROM "Telemetry" WHERE "projectId"=${projectId} AND timestamp>=${since.toISOString()}::timestamp GROUP BY route,method ORDER BY count(*) DESC LIMIT 50`,
    db.telemetry.findMany({
      where: { projectId, timestamp: { gte: since }, status: { gte: 500 } },
      orderBy: { timestamp: 'desc' },
      take: 40,
    }),
  ]);
  const s = summary[0];
  const total = Number(s.total),
    failed = Number(s.errors);
  return {
    summary: {
      total,
      errors: failed,
      errorRate: total ? (failed / total) * 100 : null,
      p50: s.p50,
      p95: s.p95,
      p99: s.p99,
    },
    series: series.map((r) => ({
      ...r,
      at: r.at.toISOString(),
      total: Number(r.total),
      errors: Number(r.errors),
    })),
    endpoints: endpoints.map((r) => ({ ...r, total: Number(r.total), errors: Number(r.errors) })),
    errors: errors.map((r) => ({ ...r, timestamp: r.timestamp.toISOString() })),
  };
}
export async function checkStats(projectId: string) {
  const rows = await db.$queryRaw<
    { monitorId: string; total: bigint; up: bigint; p95: number | null }[]
  >`SELECT c."monitorId",count(*) AS total,count(*) FILTER (WHERE c.ok) AS up, percentile_cont(0.95) WITHIN GROUP (ORDER BY c."latencyMs") AS p95 FROM "Check" c JOIN "Monitor" m ON m.id=c."monitorId" WHERE m."projectId"=${projectId} AND c."checkedAt">=${new Date(Date.now() - 86400000).toISOString()}::timestamp GROUP BY 1`;
  return Object.fromEntries(
    rows.map((r) => [
      r.monitorId,
      {
        samples: Number(r.total),
        availability: (Number(r.up) / Number(r.total)) * 100,
        p95: r.p95,
      },
    ]),
  );
}
export async function eventPage(projectId: string, params: URLSearchParams) {
  const query = params.get('q')?.slice(0, 100) || '',
    trace = params.get('trace')?.slice(0, 32) || '',
    cursor = params.get('cursor');
  const where: Prisma.TelemetryWhereInput = {
    projectId,
    ...(query ? { route: { contains: query, mode: 'insensitive' } } : {}),
    ...(trace ? { traceId: trace } : {}),
    ...(params.get('errors') === 'true' ? { status: { gte: 500 } } : {}),
  };
  if (cursor) {
    const item = await db.telemetry.findFirst({ where: { projectId, id: cursor } });
    if (item)
      where.AND = [
        {
          OR: [
            { timestamp: { lt: item.timestamp } },
            { timestamp: item.timestamp, id: { lt: item.id } },
          ],
        },
      ];
  }
  const rows = await db.telemetry.findMany({
    where,
    orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
    take: 41,
  });
  return {
    rows: rows.slice(0, 40).map((r) => ({ ...r, timestamp: r.timestamp.toISOString() })),
    nextCursor: rows.length > 40 ? rows[39].id : null,
  };
}
