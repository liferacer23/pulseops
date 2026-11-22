import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { Activity } from 'lucide-react';
export const dynamic = 'force-dynamic';
export default async function Status({ params }: { params: Promise<{ slug: string }> }) {
  const p = await db.project.findFirst({
    where: {
      slug: (await params).slug,
      publicStatus: true,
      workspace: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    },
    select: {
      id: true,
      name: true,
      workspace: { select: { demo: true } },
      monitors: {
        select: {
          id: true,
          name: true,
          enabled: true,
          synthetic: true,
          lastOk: true,
          lastCheckedAt: true,
          intervalSeconds: true,
        },
      },
      incidents: {
        orderBy: { openedAt: 'desc' },
        take: 20,
        select: {
          id: true,
          title: true,
          severity: true,
          state: true,
          openedAt: true,
          updates: {
            orderBy: { createdAt: 'asc' },
            select: { id: true, state: true, message: true, createdAt: true },
          },
        },
      },
    },
  });
  if (!p) notFound();
  const unknown = p.monitors.some(
    (m) =>
      !m.enabled || !m.lastCheckedAt || Date.now() - +m.lastCheckedAt > m.intervalSeconds * 2000,
  );
  const down = p.monitors.some(
    (m) =>
      m.enabled &&
      m.lastCheckedAt &&
      Date.now() - +m.lastCheckedAt <= m.intervalSeconds * 2000 &&
      m.lastOk === false,
  );
  const incident =
    (await db.incident.count({ where: { projectId: p.id, state: { not: 'RESOLVED' } } })) > 0;
  return (
    <main className="status-page">
      <header>
        <Activity />
        <span>{p.name}</span>
        <span className="pill">Service status</span>
      </header>
      {p.workspace.demo && (
        <div className="notice">
          Synthetic demo status page. These are sample services and observations.
        </div>
      )}
      <div className={`status-banner ${down || incident ? 'degraded' : ''}`}>
        <span className="signal-dot" />
        <h1>
          {down || incident
            ? 'Service disruption under investigation'
            : unknown || !p.monitors.length
              ? 'Some services have no recent observations'
              : 'All observed services operational'}
        </h1>
        <p>
          Based on recent configured endpoint checks. No continuous uptime guarantee is inferred.
        </p>
      </div>
      <section className="panel">
        <h2>Services</h2>
        {p.monitors.map((m) => (
          <div className="status-service" key={m.id}>
            <span>
              {m.name}
              {m.synthetic ? ' · synthetic' : ''}
            </span>
            <strong>
              {!m.enabled
                ? 'Paused'
                : !m.lastCheckedAt || Date.now() - +m.lastCheckedAt > m.intervalSeconds * 2000
                  ? 'Unknown'
                  : m.lastOk
                    ? 'Operational'
                    : 'Disrupted'}
            </strong>
            <small>
              {m.lastCheckedAt ? 'Last observed ' + m.lastCheckedAt.toISOString() : 'No checks yet'}
            </small>
          </div>
        ))}
        {!p.monitors.length && <p>No public service checks configured.</p>}
      </section>
      <section className="panel">
        <h2>Incident history</h2>
        {p.incidents.map((i) => (
          <article className="public-incident" key={i.id}>
            <div>
              <span className="pill">{i.state.toLowerCase()}</span>
              <span>{i.severity.toLowerCase()}</span>
            </div>
            <h3>{i.title}</h3>
            {i.updates.map((u) => (
              <div className="timeline-item" key={u.id}>
                <time>{u.createdAt.toISOString()}</time>
                <strong>{u.state.toLowerCase()}</strong>
                <p>{u.message}</p>
              </div>
            ))}
          </article>
        ))}
        {!p.incidents.length && <p>No incidents reported.</p>}
      </section>
      <footer>PulseOps · Status based on recorded observations · Times in UTC</footer>
    </main>
  );
}
