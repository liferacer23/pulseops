'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  LayoutDashboard,
  Radio,
  ArrowLeftRight,
  TriangleAlert,
  Siren,
  Bell,
  KeyRound,
  Settings,
  BookOpen,
  Plus,
  ChevronDown,
  Search,
  ArrowUpRight,
  RefreshCw,
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  Copy,
  Check,
  Play,
  Pause,
  Trash2,
  Clock,
  Terminal,
  ShieldCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type { Data } from '@/lib/service';
import type { Action } from '@/lib/validation';
import { request } from './auth';
import { Modal, Empty } from './ui';
import { EntityForm, type FormKind, type Act } from './forms';
const links = [
  ['overview', 'Overview', LayoutDashboard],
  ['monitors', 'Monitors', Radio],
  ['requests', 'Requests', ArrowLeftRight],
  ['errors', 'Errors', TriangleAlert],
  ['incidents', 'Incidents', Siren],
  ['alerts', 'Alert rules', Bell],
  ['keys', 'API keys', KeyRound],
  ['docs', 'Developer docs', BookOpen],
  ['settings', 'Project settings', Settings],
] as const;
const fmt = (n: number | null | undefined, digits = 0) =>
  n == null ? '—' : new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(n);
const time = (s: Date | string | null) =>
  s ? new Date(s).toLocaleString('en-US', { timeZone: 'UTC' }) : 'Not observed';
type EventRow = NonNullable<Data['stats']>['errors'][number];
export default function Workspace({ view }: { view: string }) {
  const router = useRouter();
  const loadSequence = useRef(0);
  const [data, setData] = useState<Data | null>(null),
    [project, setProject] = useState(''),
    [range, setRange] = useState('24h'),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [toast, setToast] = useState(''),
    [busy, setBusy] = useState(false),
    [form, setForm] = useState<{ kind: FormKind; id?: string } | null>(null),
    [secret, setSecret] = useState(''),
    [copied, setCopied] = useState(false),
    [menu, setMenu] = useState(false),
    [dark, setDark] = useState(true),
    [command, setCommand] = useState(false),
    [query, setQuery] = useState(''),
    [confirm, setConfirm] = useState<{ title: string; message: string; action: Action } | null>(
      null,
    ),
    [incident, setIncident] = useState(''),
    [event, setEvent] = useState<EventRow | null>(null);
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setError('');
    try {
      const d = await request<Data>(
        `/api/data?range=${range}${project ? '&project=' + project : ''}`,
      );
      if (sequence === loadSequence.current) setData(d);
    } catch (e) {
      if (sequence === loadSequence.current)
        setError(e instanceof Error ? e.message : 'Unable to load observability data.');
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [project, range]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const theme = localStorage.getItem('pulseops-theme') || 'dark';
    document.documentElement.dataset.theme = theme;
    setDark(theme === 'dark');
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommand((v) => !v);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    setMenu(false);
  }, [view]);
  const act: Act = async (action) => {
    setBusy(true);
    setToast('');
    try {
      const r = await request<{ message: string; id?: string; secret?: string }>('/api/actions', {
        method: 'POST',
        body: JSON.stringify(action),
      });
      if (r.secret) {
        setSecret(r.secret);
        setCopied(false);
      }
      if (action.action === 'project.delete' || action.action === 'demo.reset') setProject('');
      if (action.action === 'project.create' && r.id) setProject(r.id);
      setToast(r.message);
      await load();
      return r;
    } finally {
      setBusy(false);
    }
  };
  const quick = async (action: Action) => {
    try {
      await act(action);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save this change.');
    }
  };
  const selectedIncident = data?.incidents.find((i) => i.id === incident);
  const changeProject = (id: string) => {
    setProject(id);
    setLoading(true);
    setIncident('');
    setEvent(null);
  };
  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    localStorage.setItem('pulseops-theme', next);
    document.documentElement.dataset.theme = next;
    setDark(!dark);
  };
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {menu && (
        <button
          className="nav-scrim"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={menu ? 'sidebar open' : 'sidebar'}>
        <Link prefetch={false} href="/" className="brand">
          <Activity />
          Pulse<span>Ops</span>
          <em>API OBSERVABILITY</em>
        </Link>
        <div className="workspace-label">
          <span className="workspace-avatar">O</span>
          <div>
            <strong>{data?.workspace.name || 'Your workspace'}</strong>
            <small>{data?.workspace.demo ? 'ISOLATED DEMO' : 'PRIVATE WORKSPACE'}</small>
          </div>
          <ChevronDown size={13} />
        </div>
        <button className="command-trigger" onClick={() => setCommand(true)}>
          <Search size={14} />
          Jump to…<kbd>⌘ K</kbd>
        </button>
        <div className="nav-caption">WORKSPACE</div>
        <nav aria-label="Workspace navigation">
          {links.map(([key, label, Icon]) => (
            <Link
              prefetch={false}
              aria-current={view === key ? 'page' : undefined}
              className={view === key ? 'active' : ''}
              key={key}
              href={'/app/' + key}
            >
              <Icon size={16} />
              {label}
              {key === 'errors' && !!data?.stats?.summary.errors && (
                <span className="nav-count danger">{data.stats.summary.errors}</span>
              )}
              {key === 'incidents' &&
                !!data?.incidents.filter((i) => i.state !== 'RESOLVED').length && (
                  <span className="nav-count">
                    {data.incidents.filter((i) => i.state !== 'RESOLVED').length}
                  </span>
                )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="signal-dot" />
          <div>
            Signal with context
            <small>
              {data?.workspace.demo
                ? 'Synthetic services & traffic'
                : 'Your projects. Your observations.'}
            </small>
          </div>
        </div>
        <button
          className="signout"
          onClick={async () => {
            await request('/api/auth/logout', { method: 'POST', body: '{}' });
            router.push('/');
          }}
        >
          <LogOut size={15} />
          Sign out
        </button>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <div>
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMenu(true)}
            >
              <Menu size={19} />
            </button>
            <span className="breadcrumb">Workspace /</span>
            <strong>{links.find((l) => l[0] === view)?.[1]}</strong>
          </div>
          <div>
            <button
              className="icon-button"
              aria-label={dark ? 'Use light theme' : 'Use dark theme'}
              onClick={toggleTheme}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              className="icon-button"
              disabled={busy}
              aria-label="Refresh workspace"
              onClick={() => void load()}
            >
              <RefreshCw size={16} />
            </button>
            <span className="avatar">{data?.workspace.demo ? 'AM' : 'PO'}</span>
          </div>
        </header>
        {data?.workspace.demo && (
          <div className="demo-banner">
            <span>
              <span className="signal-dot" /> SYNTHETIC SANDBOX
            </span>
            <p>Sample services and traffic. Changes stay in your own workspace.</p>
            <Link prefetch={false} href="/register">
              Connect your API <ArrowUpRight size={13} />
            </Link>
          </div>
        )}
        <main id="main">
          <div className="page-header">
            <div>
              <div className="eyebrow">
                {view === 'overview' ? 'OBSERVE. UNDERSTAND. RESPOND.' : 'YOUR API, IN FOCUS'}
              </div>
              <h1>
                {view === 'overview' ? 'Service overview' : links.find((l) => l[0] === view)?.[1]}
              </h1>
              <p>
                {
                  (
                    {
                      overview: 'A clear picture of the requests that matter.',
                      monitors: 'Measured checks. Honest availability. No assumed uptime.',
                      requests: 'Inspect request signals without collecting private payloads.',
                      errors: 'From a server failure to the context behind it.',
                      incidents: 'Coordinate the response. Keep a useful history.',
                      alerts: 'Thresholds with context, deduplication and recovery.',
                      keys: 'Project-scoped write-only telemetry credentials.',
                      settings: 'Control visibility, retention and notifications.',
                      docs: 'Ship your first signal in a few lines.',
                    } as Record<string, string>
                  )[view]
                }
              </p>
            </div>
            <div className="header-actions">
              <button className="button secondary" onClick={() => setForm({ kind: 'project' })}>
                <Plus size={14} />
                New project
              </button>
              {view === 'monitors' && data?.project && (
                <button className="button primary" onClick={() => setForm({ kind: 'monitor' })}>
                  <Plus size={14} />
                  Add monitor
                </button>
              )}
              {view === 'incidents' && data?.project && (
                <button className="button primary" onClick={() => setForm({ kind: 'incident' })}>
                  <Plus size={14} />
                  Open incident
                </button>
              )}
              {view === 'alerts' && data?.project && (
                <button className="button primary" onClick={() => setForm({ kind: 'rule' })}>
                  <Plus size={14} />
                  New rule
                </button>
              )}
              {view === 'keys' && data?.project && (
                <button className="button primary" onClick={() => setForm({ kind: 'key' })}>
                  <Plus size={14} />
                  Create key
                </button>
              )}
            </div>
          </div>
          {error && (
            <div className="notice error" role="alert">
              {error}
              <button onClick={() => void load()}>Retry</button>
            </div>
          )}
          {toast && (
            <div className="toast" role="status">
              <Check size={15} />
              {toast}
              <button aria-label="Dismiss message" onClick={() => setToast('')}>
                <X size={14} />
              </button>
            </div>
          )}
          {loading && !data ? (
            <div className="loading-grid" role="status" aria-label="Loading metrics">
              <div className="skeleton" />
              <div className="skeleton" />
              <div className="skeleton wide" />
            </div>
          ) : (
            data && (
              <>
                <div className="project-toolbar">
                  <div>
                    <span className="project-icon">
                      <Terminal size={15} />
                    </span>
                    <select
                      aria-label="Select project"
                      value={data.project?.id || ''}
                      onChange={(e) => changeProject(e.target.value)}
                    >
                      {!data.projects.length && <option value="">No projects yet</option>}
                      {data.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    {data.project && <span className="pill">{data.project.environment}</span>}
                  </div>
                  <div>
                    <span className="muted">UTC · observed data</span>
                    <select
                      aria-label="Date range"
                      value={range}
                      onChange={(e) => setRange(e.target.value)}
                    >
                      <option value="24h">Last 24 hours</option>
                      <option value="7d">Last 7 days</option>
                    </select>
                  </div>
                </div>
                {!data.project ? (
                  <Empty
                    title="Your first signal starts here"
                    text="Create a project, generate an ingestion key and connect your API. New private workspaces begin empty."
                  />
                ) : (
                  <>
                    {view === 'overview' && <Overview data={data} onIncident={setIncident} />}
                    {view === 'monitors' && (
                      <section className="monitor-grid">
                        {data.monitors.map((m) => {
                          const stats = data.checkStats[m.id];
                          const fresh =
                            m.lastCheckedAt &&
                            Date.now() - +new Date(m.lastCheckedAt) < m.intervalSeconds * 2000;
                          const status = !m.enabled
                            ? 'paused'
                            : !fresh
                              ? 'unknown'
                              : m.lastOk
                                ? 'operational'
                                : 'disrupted';
                          return (
                            <article className="panel monitor-card" key={m.id}>
                              <div className="section-heading">
                                <span className={'service-indicator ' + status} />
                                <h2>{m.name}</h2>
                                <span className={'pill ' + (status === 'disrupted' ? 'red' : '')}>
                                  {status}
                                </span>
                              </div>
                              <code className="endpoint-url">
                                {m.method} {m.url}
                              </code>
                              <div className="monitor-values">
                                <div>
                                  <span>Observed availability / 24h</span>
                                  <strong>
                                    {fmt(stats?.availability, 2)}
                                    <small>%</small>
                                  </strong>
                                </div>
                                <div>
                                  <span>P95 headers latency</span>
                                  <strong>
                                    {fmt(stats?.p95)}
                                    <small>ms</small>
                                  </strong>
                                </div>
                              </div>
                              <CheckStrip checks={m.checks} />
                              <div className="monitor-meta">
                                <span>
                                  {stats?.samples || 0} recorded checks ·{' '}
                                  {m.synthetic
                                    ? 'synthetic'
                                    : m.intervalSeconds / 60 + ' min interval'}
                                </span>
                                <span>
                                  {m.lastCheckedAt
                                    ? 'Last ' + time(m.lastCheckedAt)
                                    : 'No checks yet'}
                                </span>
                              </div>
                              {m.checks[0]?.error && (
                                <div className="notice error">{m.checks[0].error}</div>
                              )}
                              <footer>
                                <button
                                  className="button secondary small"
                                  disabled={busy || m.synthetic || !m.enabled}
                                  title={
                                    m.synthetic
                                      ? 'Synthetic monitors never make network requests.'
                                      : undefined
                                  }
                                  onClick={() => void quick({ action: 'monitor.probe', id: m.id })}
                                >
                                  <Play size={12} />
                                  Run check
                                </button>
                                <button
                                  className="icon-button"
                                  disabled={busy}
                                  aria-label={(m.enabled ? 'Pause ' : 'Resume ') + m.name}
                                  onClick={() =>
                                    void quick({
                                      action: 'monitor.toggle',
                                      id: m.id,
                                      enabled: !m.enabled,
                                    })
                                  }
                                >
                                  {m.enabled ? <Pause size={14} /> : <Play size={14} />}
                                </button>
                                <button
                                  className="icon-button"
                                  aria-label={'Delete ' + m.name}
                                  onClick={() =>
                                    setConfirm({
                                      title: 'Delete endpoint monitor?',
                                      message:
                                        'Recorded checks, related rules and monitor history will be removed.',
                                      action: { action: 'monitor.delete', id: m.id },
                                    })
                                  }
                                >
                                  <Trash2 size={14} />
                                </button>
                                <small>HTTP {m.expectedStatus} expected</small>
                              </footer>
                            </article>
                          );
                        })}
                        {!data.monitors.length && (
                          <Empty
                            title="No endpoint monitors"
                            text="Add a public health endpoint and run a real check. Scheduled checks require a managed cron request."
                          />
                        )}
                      </section>
                    )}
                    {(view === 'requests' || view === 'errors') && (
                      <Events
                        projectId={data.project.id}
                        errors={view === 'errors'}
                        onEvent={setEvent}
                      />
                    )}
                    {view === 'incidents' && (
                      <section className="panel">
                        <div className="section-heading">
                          <h2>Incident log</h2>
                          <span className="muted">Most recent 50 incidents</span>
                        </div>
                        {data.incidents.map((i) => (
                          <button
                            className="incident-row"
                            key={i.id}
                            onClick={() => setIncident(i.id)}
                          >
                            <span
                              className={
                                'incident-symbol ' + (i.state === 'RESOLVED' ? 'green' : 'red')
                              }
                            >
                              {i.state === 'RESOLVED' ? <Check size={16} /> : <Siren size={16} />}
                            </span>
                            <div>
                              <strong>{i.title}</strong>
                              <small>
                                {i.automatic ? 'Alert rule' : 'Manual incident'} ·{' '}
                                {time(i.openedAt)}
                              </small>
                            </div>
                            <span className={'pill ' + (i.state === 'RESOLVED' ? 'green' : 'red')}>
                              {i.state.toLowerCase()}
                            </span>
                            <span className="severity">{i.severity.toLowerCase()}</span>
                            <ArrowUpRight size={15} />
                          </button>
                        ))}
                        {!data.incidents.length && (
                          <Empty
                            title="A quiet incident log"
                            text="No incidents have been reported for this project."
                          />
                        )}
                      </section>
                    )}
                    {view === 'alerts' && (
                      <>
                        <section className="panel">
                          <div className="section-heading">
                            <h2>Configured rules</h2>
                            <button
                              className="button secondary small"
                              disabled={busy}
                              onClick={() =>
                                void quick({ action: 'rule.evaluate', projectId: data.project!.id })
                              }
                            >
                              <RefreshCw size={12} />
                              Evaluate now
                            </button>
                          </div>
                          {data.rules.map((r) => (
                            <article className="rule-row" key={r.id}>
                              <span
                                className={
                                  'service-indicator ' +
                                  (r.breached ? 'disrupted' : r.enabled ? 'operational' : 'paused')
                                }
                              />
                              <div>
                                <h3>{r.name}</h3>
                                <p>
                                  {r.metric} ≥ {r.threshold}
                                  {r.metric === 'ERROR_RATE'
                                    ? '%'
                                    : r.metric === 'P95'
                                      ? ' ms'
                                      : ' failed checks'}{' '}
                                  · {r.windowMinutes} minute window · {r.minSamples} minimum samples
                                </p>
                              </div>
                              <span className={'pill ' + (r.breached ? 'red' : '')}>
                                {r.breached ? 'breached' : r.enabled ? 'enabled' : 'paused'}
                              </span>
                              <button
                                className="button secondary small"
                                disabled={busy}
                                onClick={() =>
                                  void quick({
                                    action: 'rule.toggle',
                                    id: r.id,
                                    enabled: !r.enabled,
                                  })
                                }
                              >
                                {r.enabled ? 'Pause' : 'Enable'}
                              </button>
                              <button
                                className="icon-button"
                                aria-label={'Delete ' + r.name}
                                onClick={() =>
                                  setConfirm({
                                    title: 'Delete alert rule?',
                                    message:
                                      'Historical incidents remain; this rule stops evaluating.',
                                    action: { action: 'rule.delete', id: r.id },
                                  })
                                }
                              >
                                <Trash2 size={14} />
                              </button>
                            </article>
                          ))}
                          {!data.rules.length && (
                            <Empty
                              title="Define a useful threshold"
                              text="Alert on server error rate, P95 latency or consecutive failed endpoint checks."
                            />
                          )}
                        </section>
                        <div className="notice">
                          <Bell size={17} />
                          <div>
                            <strong>
                              Email delivery{' '}
                              {data.emailConfigured ? 'configured' : 'not configured'}
                            </strong>
                            <p>
                              Set an alert recipient in project settings. Private-workspace
                              incidents enter a durable outbox. Delivery needs RESEND_API_KEY,
                              ALERT_FROM and the managed scheduler. Demo incidents never send email.
                            </p>
                          </div>
                        </div>
                        {data.emails.length > 0 && (
                          <section className="panel">
                            <h2>Notification delivery</h2>
                            {data.emails.map((e) => (
                              <div className="rule-row" key={e.id}>
                                <strong>{e.subject}</strong>
                                <span className="pill">{e.state.toLowerCase()}</span>
                                <small>
                                  {e.attempts} attempts {e.error}
                                </small>
                              </div>
                            ))}
                          </section>
                        )}
                      </>
                    )}
                    {view === 'keys' && (
                      <>
                        <div className="notice">
                          <ShieldCheck size={18} />
                          <p>
                            Only hashes are stored. Keys can ingest telemetry into this project;
                            they cannot read metrics, access settings or monitor private networks.
                            Rotation revokes the old key atomically.
                          </p>
                        </div>
                        <section className="panel">
                          <div className="section-heading">
                            <h2>Ingestion keys</h2>
                            <span className="muted">Secrets are shown once</span>
                          </div>
                          {data.keys.map((k) => (
                            <div className="key-row" key={k.id}>
                              <span className="project-icon">
                                <KeyRound size={16} />
                              </span>
                              <div>
                                <strong>{k.name}</strong>
                                <code>{k.prefix}••••••••</code>
                                <small>Last used: {time(k.lastUsedAt)}</small>
                              </div>
                              <span className={'pill ' + (k.revokedAt ? '' : 'green')}>
                                {k.revokedAt ? 'revoked' : 'active'}
                              </span>
                              {!k.revokedAt && (
                                <>
                                  <button
                                    className="button secondary small"
                                    disabled={busy}
                                    onClick={() =>
                                      setConfirm({
                                        title: 'Rotate ingestion key?',
                                        message:
                                          'The old key stops accepting new requests immediately. Update your server with the replacement secret.',
                                        action: { action: 'key.rotate', id: k.id },
                                      })
                                    }
                                  >
                                    Rotate
                                  </button>
                                  <button
                                    className="button danger small"
                                    disabled={busy}
                                    onClick={() =>
                                      setConfirm({
                                        title: 'Revoke ingestion key?',
                                        message:
                                          'Requests using this key will be rejected. This cannot be undone.',
                                        action: { action: 'key.revoke', id: k.id },
                                      })
                                    }
                                  >
                                    Revoke
                                  </button>
                                </>
                              )}
                            </div>
                          ))}
                          {!data.keys.length && (
                            <Empty
                              title="No ingestion keys"
                              text="Create a key to start sending real request telemetry."
                            />
                          )}
                        </section>
                      </>
                    )}
                    {view === 'settings' && (
                      <>
                        <section className="panel settings-panel">
                          <div className="section-heading">
                            <h2>Project configuration</h2>
                            <span className="pill">{data.project.environment}</span>
                          </div>
                          <form
                            key={data.project.id}
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const f = new FormData(e.currentTarget);
                              await quick({
                                action: 'project.update',
                                id: data.project!.id,
                                name: String(f.get('name')),
                                description: String(f.get('description')),
                                email: String(f.get('email')),
                                retentionDays: Number(f.get('retention')) as 7 | 30,
                                publicStatus: f.get('public') === 'on',
                              });
                            }}
                          >
                            <label>
                              Project name
                              <input
                                aria-label="Project name"
                                name="name"
                                minLength={2}
                                maxLength={80}
                                defaultValue={data.project.name}
                                required
                              />
                            </label>
                            <label>
                              Description
                              <textarea
                                aria-label="Project description"
                                name="description"
                                maxLength={500}
                                defaultValue={data.project.description}
                              />
                            </label>
                            <div className="form-grid">
                              <label>
                                Alert recipient email
                                <input
                                  aria-label="Alert recipient email"
                                  name="email"
                                  type="email"
                                  maxLength={200}
                                  defaultValue={data.project.email || ''}
                                />
                              </label>
                              <label>
                                Telemetry retention
                                <select
                                  aria-label="Telemetry retention"
                                  name="retention"
                                  defaultValue={data.project.retentionDays}
                                >
                                  <option value="7">7 days</option>
                                  <option value="30">30 days</option>
                                </select>
                              </label>
                            </div>
                            <label className="checkbox">
                              <input
                                aria-label="Enable public status page"
                                type="checkbox"
                                name="public"
                                defaultChecked={data.project.publicStatus}
                              />
                              <span>
                                Enable public status page
                                <small>
                                  Publishes monitor names, recent state and incident
                                  titles/messages. Endpoints, keys and raw request events remain
                                  private.
                                </small>
                              </span>
                            </label>
                            {data.project.publicStatus && (
                              <a
                                className="public-link"
                                href={'/status/' + data.project.slug}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Open public status page <ArrowUpRight size={14} />
                              </a>
                            )}
                            <div className="form-actions">
                              <button className="button primary" disabled={busy}>
                                {busy ? 'Saving…' : 'Save settings'}
                              </button>
                            </div>
                          </form>
                        </section>
                        <section className="panel danger-zone">
                          <h2>Workspace controls</h2>
                          {data.workspace.demo && (
                            <button
                              className="button secondary"
                              disabled={busy}
                              onClick={() =>
                                setConfirm({
                                  title: 'Reset this demo?',
                                  message:
                                    'Replace this workspace’s projects and observations with fresh synthetic data. Other visitors are unaffected.',
                                  action: { action: 'demo.reset' },
                                })
                              }
                            >
                              Reset demo
                            </button>
                          )}
                          <button
                            className="button danger"
                            onClick={() =>
                              setConfirm({
                                title: 'Delete this project?',
                                message:
                                  'Delete all telemetry, keys, monitors and incident histories in this project. This cannot be undone.',
                                action: { action: 'project.delete', id: data.project!.id },
                              })
                            }
                          >
                            Delete project
                          </button>
                        </section>
                        <section className="panel">
                          <h2>Audit trail</h2>
                          {data.audits.map((a) => (
                            <div className="audit-row" key={a.id}>
                              <code>{a.action}</code>
                              <span>{a.detail}</span>
                              <time>{time(a.createdAt)}</time>
                            </div>
                          ))}
                        </section>
                      </>
                    )}
                    {view === 'docs' && <Docs projectId={data.project.id} />}
                    {data.workspace.demo && ['overview', 'alerts'].includes(view) && (
                      <section className="demo-lab">
                        <div>
                          <span className="eyebrow">SANDBOX SIGNAL LAB</span>
                          <h3>Make the signal change.</h3>
                          <p>
                            Send clearly labeled synthetic events through the same ingestion and
                            alert engine.
                          </p>
                        </div>
                        <div>
                          {(['HEALTHY', 'ERRORS', 'SLOW'] as const).map((s) => (
                            <button
                              className="button secondary small"
                              disabled={busy}
                              key={s}
                              onClick={() =>
                                void quick({
                                  action: 'demo.traffic',
                                  projectId: data.project!.id,
                                  scenario: s,
                                })
                              }
                            >
                              Inject {s.toLowerCase()}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </>
            )
          )}
        </main>
        <footer className="workspace-footer">
          <span>
            <span className="signal-dot" />{' '}
            {data?.workspace.demo
              ? 'Synthetic dataset · isolated session'
              : 'Observed telemetry · project scoped'}
          </span>
          <span>No data is represented as live without an observation.</span>
        </footer>
      </div>
      {data && form && (
        <EntityForm
          kind={form.kind}
          id={form.id}
          data={data}
          act={act}
          onClose={() => setForm(null)}
        />
      )}
      {secret && (
        <Modal title="Copy your ingestion key" onClose={() => setSecret('')}>
          <p className="modal-intro">
            This secret is shown only once. Store it in your server’s environment. It can only write
            telemetry to the selected project.
          </p>
          <label>
            New ingestion key
            <input aria-label="New ingestion key" readOnly value={secret} />
          </label>
          <div className="form-actions">
            <button
              className="button secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret);
                  setCopied(true);
                } catch {
                  setError('Select and copy the key manually.');
                }
              }}
            >
              <Copy size={14} />
              {copied ? 'Copied' : 'Copy key'}
            </button>
            <button className="button primary" onClick={() => setSecret('')}>
              I saved the key
            </button>
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal title={confirm.title} onClose={() => !busy && setConfirm(null)}>
          <p className="modal-intro">{confirm.message}</p>
          <div className="form-actions">
            <button className="button secondary" disabled={busy} onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              className="button danger"
              disabled={busy}
              onClick={async () => {
                await quick(confirm.action);
                setConfirm(null);
              }}
            >
              Confirm
            </button>
          </div>
        </Modal>
      )}
      {selectedIncident && (
        <Modal title={selectedIncident.title} wide onClose={() => setIncident('')}>
          <div className="incident-detail-meta">
            <span className={'pill ' + (selectedIncident.state === 'RESOLVED' ? 'green' : 'red')}>
              {selectedIncident.state.toLowerCase()}
            </span>
            <span>{selectedIncident.severity.toLowerCase()}</span>
            <span>{selectedIncident.automatic ? 'Rule generated' : 'Manually reported'}</span>
          </div>
          <div className="timeline">
            {selectedIncident.updates.map((u) => (
              <div className="timeline-item" key={u.id}>
                <time>{time(u.createdAt)}</time>
                <strong>{u.state.toLowerCase()}</strong>
                <p>{u.message}</p>
              </div>
            ))}
          </div>
          {selectedIncident.state !== 'RESOLVED' && (
            <button
              className="button primary"
              onClick={() => {
                setForm({ kind: 'incident-update', id: selectedIncident.id });
                setIncident('');
              }}
            >
              Post update
            </button>
          )}
        </Modal>
      )}
      {event && (
        <Modal title="Request inspection" wide onClose={() => setEvent(null)}>
          <div className="request-detail">
            <span className={'pill ' + (event.status >= 500 ? 'red' : 'green')}>
              {event.status}
            </span>
            <code>
              {event.method} {event.route}
            </code>
            <strong>{fmt(event.durationMs, 1)} ms</strong>
          </div>
          {event.errorCode && (
            <div className="notice error">
              <strong>{event.errorCode}</strong>
              <p>{event.errorMessage}</p>
            </div>
          )}
          <pre>{JSON.stringify(event, null, 2)}</pre>
          <p className="muted">
            Trace and span identifiers describe supplied context. No unsent child spans are
            inferred.
          </p>
        </Modal>
      )}
      {command && (
        <Modal title="Jump to a page" onClose={() => setCommand(false)}>
          <input
            aria-label="Search workspace pages"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages…"
          />
          <nav className="command-results">
            {links
              .filter((l) => l[1].toLowerCase().includes(query.toLowerCase()))
              .map(([key, label, Icon]) => (
                <Link
                  prefetch={false}
                  key={key}
                  href={'/app/' + key}
                  onClick={() => {
                    setCommand(false);
                    setQuery('');
                  }}
                >
                  <Icon size={16} />
                  {label}
                  <ArrowUpRight size={14} />
                </Link>
              ))}
          </nav>
        </Modal>
      )}
    </div>
  );
}
function CheckStrip({ checks }: { checks: Data['monitors'][number]['checks'] }) {
  return (
    <div
      className="check-strip"
      role="img"
      aria-label={`${checks.filter((c) => c.ok).length} successful checks of ${checks.length} shown, oldest to newest`}
    >
      {checks.length ? (
        checks
          .slice()
          .reverse()
          .map((c) => (
            <i
              key={c.id}
              className={c.ok ? 'up' : 'down'}
              title={`${time(c.checkedAt)} · ${c.ok ? 'success' : 'failed'} · ${c.latencyMs} ms`}
            />
          ))
      ) : (
        <span>No observations</span>
      )}
    </div>
  );
}
function Overview({ data, onIncident }: { data: Data; onIncident: (id: string) => void }) {
  const [hour, setHour] = useState<NonNullable<Data['stats']>['series'][number] | null>(null);
  const stats = data.stats!;
  const recent = data.monitors.filter(
    (m) =>
      m.enabled &&
      m.lastCheckedAt &&
      Date.now() - +new Date(m.lastCheckedAt) < m.intervalSeconds * 2000,
  );
  const healthy = recent.filter((m) => m.lastOk).length;
  const chart = stats.series.map((s) => ({
    ...s,
    label: new Date(s.at).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      timeZone: 'UTC',
    }),
  }));
  return (
    <>
      <div className="metrics-grid">
        <article>
          <span>
            Total requests <ArrowLeftRight size={14} />
          </span>
          <strong>{fmt(stats.summary.total)}</strong>
          <small>Observed request events</small>
          <div className="mini-signal" />
        </article>
        <article>
          <span>
            P95 latency <Clock size={14} />
          </span>
          <strong>
            {fmt(stats.summary.p95)}
            <em>ms</em>
          </strong>
          <small>
            P50 {fmt(stats.summary.p50)} ms · P99 {fmt(stats.summary.p99)} ms
          </small>
          <div className="mini-signal purple" />
        </article>
        <article>
          <span>
            Server error rate <TriangleAlert size={14} />
          </span>
          <strong
            className={stats.summary.errorRate && stats.summary.errorRate >= 5 ? 'negative' : ''}
          >
            {fmt(stats.summary.errorRate, 2)}
            <em>%</em>
          </strong>
          <small>{fmt(stats.summary.errors)} HTTP 5xx events</small>
          <div className="mini-signal pink" />
        </article>
        <article>
          <span>
            Endpoint observations <Radio size={14} />
          </span>
          <strong>
            {healthy}
            <em>/ {data.monitors.length}</em>
          </strong>
          <small>{recent.length} fresh · others unknown or paused</small>
          <div className="mini-signal green" />
        </article>
      </div>
      <div className="charts-grid">
        <section className="panel">
          <div className="section-heading">
            <div>
              <h2>Request volume</h2>
              <p>The shape of your traffic, hour by hour.</p>
            </div>
            <span className="chart-legend">
              <i />
              Requests <i className="pink" />
              Errors
            </span>
          </div>
          {chart.length ? (
            <>
              <div
                className="chart"
                role="img"
                aria-label="Hourly request volume and server errors"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chart}>
                    <defs>
                      <linearGradient id="volume-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#7d8cfa" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#7d8cfa" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      minTickGap={55}
                      tick={{ fill: 'var(--muted)', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      width={35}
                      tick={{ fill: 'var(--muted)', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                      }}
                    />
                    <Area
                      name="Requests"
                      type="monotone"
                      dataKey="total"
                      stroke="#8a96ff"
                      fill="url(#volume-fill)"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Area
                      name="HTTP 5xx"
                      dataKey="errors"
                      stroke="#ef7c96"
                      fill="none"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <details>
                <summary>View request volume data</summary>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>UTC hour</th>
                        <th>Requests</th>
                        <th>5xx</th>
                        <th>P95 ms</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chart.map((r) => (
                        <tr key={r.at}>
                          <td>{r.at}</td>
                          <td>{r.total}</td>
                          <td>{r.errors}</td>
                          <td>{fmt(r.p95, 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <Empty
              title="No request observations"
              text="Create an ingestion key and instrument your API."
            />
          )}
        </section>
        <section className="panel">
          <div className="section-heading">
            <div>
              <h2>Response latency</h2>
              <p>P95 per observed UTC hour.</p>
            </div>
            <span className="pill">milliseconds</span>
          </div>
          {chart.length ? (
            <>
              <div className="chart" role="img" aria-label="Hourly 95th percentile request latency">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="label"
                      minTickGap={65}
                      tick={{ fill: 'var(--muted)', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      width={38}
                      tick={{ fill: 'var(--muted)', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                      }}
                    />
                    <Line
                      name="P95 ms"
                      dataKey="p95"
                      stroke="#b19aef"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="chart-note">
                Empty hours have no observations and are omitted. Line segments connect recorded
                hourly percentiles.
              </p>
            </>
          ) : (
            <Empty title="No latency samples" text="Latency appears when telemetry arrives." />
          )}
        </section>
      </div>
      <section className="panel heatmap-panel">
        <div className="section-heading">
          <div>
            <h2>Latency signal map</h2>
            <p>Hourly P95. Hover or focus a cell for its measured value.</p>
          </div>
          <span className="heatmap-legend">
            Faster <i />
            <i />
            <i />
            <i /> Slower
          </span>
        </div>
        <div className="heatmap">
          {chart.map((r) => (
            <button
              key={r.at}
              onClick={() => setHour(r)}
              aria-label={`${r.at}: P95 ${fmt(r.p95, 1)} milliseconds, ${r.total} requests`}
              title={`${r.at}: P95 ${fmt(r.p95, 1)} ms`}
              style={{
                background:
                  r.p95 === null
                    ? 'var(--border)'
                    : r.p95 < 150
                      ? '#264a4f'
                      : r.p95 < 300
                        ? '#426f72'
                        : r.p95 < 700
                          ? '#917564'
                          : '#d68191',
              }}
            />
          ))}
          {!chart.length && <p className="muted">No observations in this range.</p>}
        </div>
      </section>
      <div className="lower-grid">
        <section className="panel">
          <div className="section-heading">
            <div>
              <h2>Endpoint health</h2>
              <p>Last recorded checks. Missing or stale data is unknown.</p>
            </div>
            <Link prefetch={false} href="/app/monitors" className="text-button">
              All monitors <ArrowUpRight size={12} />
            </Link>
          </div>
          {data.monitors.slice(0, 4).map((m) => (
            <div className="health-row" key={m.id}>
              <div>
                <span
                  className={
                    'service-indicator ' +
                    (!m.enabled
                      ? 'paused'
                      : !m.lastCheckedAt ||
                          Date.now() - +new Date(m.lastCheckedAt) > m.intervalSeconds * 2000
                        ? 'unknown'
                        : m.lastOk
                          ? 'operational'
                          : 'disrupted')
                  }
                />
                <strong>{m.name}</strong>
                <small>{m.synthetic ? 'synthetic' : m.method}</small>
              </div>
              <CheckStrip checks={m.checks} />
              <span>
                {fmt(data.checkStats[m.id]?.availability, 2)}
                <small>% of 24h checks</small>
              </span>
            </div>
          ))}
          {!data.monitors.length && (
            <p className="muted">Add an endpoint monitor to observe availability.</p>
          )}
        </section>
        <section className="panel">
          <div className="section-heading">
            <div>
              <h2>Recent incidents</h2>
              <p>A shared record of what happened.</p>
            </div>
            <Link prefetch={false} href="/app/incidents" className="text-button">
              View log <ArrowUpRight size={12} />
            </Link>
          </div>
          {data.incidents.slice(0, 3).map((i) => (
            <button className="compact-incident" key={i.id} onClick={() => onIncident(i.id)}>
              <span
                className={
                  'service-indicator ' + (i.state === 'RESOLVED' ? 'operational' : 'disrupted')
                }
              />
              <div>
                <strong>{i.title}</strong>
                <small>
                  {i.state.toLowerCase()} · {time(i.openedAt)}
                </small>
              </div>
              <ArrowUpRight size={14} />
            </button>
          ))}
          {!data.incidents.length && <p className="muted">No incidents reported.</p>}
        </section>
      </div>
      <section className="panel">
        <div className="section-heading">
          <h2>Top request routes</h2>
          <span className="muted">Up to 50 path templates</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Route template</th>
                <th>Requests</th>
                <th>Server errors</th>
                <th>P95 latency</th>
              </tr>
            </thead>
            <tbody>
              {stats.endpoints.map((r) => (
                <tr key={r.method + r.route}>
                  <td>
                    <span className="method">{r.method}</span>
                    <code>{r.route}</code>
                  </td>
                  <td>{fmt(r.total)}</td>
                  <td className={r.errors ? 'negative' : ''}>{r.errors}</td>
                  <td>{fmt(r.p95, 1)} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!stats.endpoints.length && <p className="muted">No observed routes.</p>}
        </div>
      </section>
      {hour && (
        <Modal title="Hourly signal" onClose={() => setHour(null)}>
          <p className="modal-intro">UTC hour starting {hour.at}</p>
          <table>
            <tbody>
              <tr>
                <th>Recorded requests</th>
                <td>{hour.total}</td>
              </tr>
              <tr>
                <th>HTTP 5xx events</th>
                <td>{hour.errors}</td>
              </tr>
              <tr>
                <th>P95 latency</th>
                <td>{fmt(hour.p95, 1)} ms</td>
              </tr>
            </tbody>
          </table>
          <p className="muted">
            This is the percentile of the request observations recorded in this UTC hour.
          </p>
        </Modal>
      )}
    </>
  );
}
function Events({
  projectId,
  errors,
  onEvent,
}: {
  projectId: string;
  errors: boolean;
  onEvent: (event: EventRow) => void;
}) {
  const [rows, setRows] = useState<EventRow[]>([]),
    [q, setQ] = useState(''),
    [trace, setTrace] = useState(''),
    [cursor, setCursor] = useState<string | null>(null),
    [next, setNext] = useState<string | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    setCursor(null);
    setRows([]);
  }, [projectId, q, trace, errors]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      void request<{ rows: EventRow[]; nextCursor: string | null }>(
        `/api/events?project=${projectId}&errors=${errors}&q=${encodeURIComponent(q)}&trace=${trace}${cursor ? '&cursor=' + cursor : ''}`,
      )
        .then((r) => {
          if (active) {
            setRows((prev) => (cursor ? [...prev, ...r.rows] : r.rows));
            setNext(r.nextCursor);
            setError('');
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [projectId, errors, q, trace, cursor]);
  return (
    <section className="panel">
      <div className="event-filters">
        <div className="search-field">
          <Search size={15} />
          <input
            aria-label="Search request routes"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter route templates…"
          />
        </div>
        <input
          aria-label="Filter trace ID"
          value={trace}
          onChange={(e) =>
            setTrace(
              e.target.value
                .toLowerCase()
                .replace(/[^a-f0-9]/g, '')
                .slice(0, 32),
            )
          }
          placeholder="Trace ID (32 hex characters)"
        />
        <span className="pill">{errors ? 'HTTP 5xx' : 'All requests'}</span>
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Observed at</th>
              <th>Request</th>
              <th>Status</th>
              <th>Latency</th>
              <th>Source</th>
              <th>Inspect</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="mono">
                  {new Date(r.timestamp).toISOString().slice(0, 19).replace('T', ' ')}
                </td>
                <td>
                  <span className="method">{r.method}</span>
                  <code>{r.route}</code>
                </td>
                <td>
                  <span className={'pill ' + (r.status >= 500 ? 'red' : 'green')}>{r.status}</span>
                </td>
                <td>{fmt(r.durationMs, 1)} ms</td>
                <td>
                  <span className="source-tag">
                    {r.source === 'DEMO' ? 'synthetic' : 'ingested'}
                  </span>
                </td>
                <td>
                  <button
                    className="icon-button"
                    aria-label={'Inspect event ' + r.eventId}
                    onClick={() => onEvent(r)}
                  >
                    <ArrowUpRight size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loading && (
        <div className="loading-note" role="status">
          Loading events…
        </div>
      )}
      {!loading && !rows.length && (
        <Empty
          title={errors ? 'No server failures in this view' : 'No matching request events'}
          text="Send telemetry using a project key, or adjust the route/trace filters."
        />
      )}
      {next && (
        <button
          className="button secondary load-more"
          disabled={loading}
          onClick={() => setCursor(next)}
        >
          Load more events
        </button>
      )}
    </section>
  );
}
function Docs({ projectId }: { projectId: string }) {
  const [origin, setOrigin] = useState('https://YOUR_PULSEOPS_DOMAIN');
  useEffect(() => setOrigin(location.origin), []);
  return (
    <div className="docs-grid">
      <section className="panel">
        <span className="eyebrow">01 / SEND A SIGNAL</span>
        <h2>Telemetry ingestion</h2>
        <p>
          Create a key in API keys. Send normalized request metadata from your server after the
          response completes. The key determines the project; no project identifier is accepted from
          the payload.
        </p>
        <pre>{`curl -X POST '${origin}/api/ingest' \\\n  -H 'Authorization: Bearer YOUR_INGESTION_KEY' \\\n  -H 'Content-Type: application/json' \\\n  --data '{"events":[{\n    "eventId":"request-unique-id",\n    "timestamp":"${new Date().toISOString()}",\n    "method":"GET",\n    "route":"/v1/orders/:id",\n    "status":200,\n    "durationMs":142.5\n  }]}'`}</pre>
        <div className="notice">
          Never send request bodies, headers, cookies, credentials, query strings or customer
          identifiers. Use route templates. Text redaction is a secondary safeguard.
        </div>
        <h3>Contract</h3>
        <p>
          1–100 events and 100 KB per batch. Maximum 10,000 submitted events per project per minute.
          Event IDs are unique per project: repeat deliveries return a duplicate count without
          adding another observation. Timestamps must fit retention and be no more than one minute
          ahead.
        </p>
        <pre>{'{ "accepted": 1, "duplicates": 0 }'}</pre>
        <p>
          HTTP 202 accepted · 400 invalid payload · 401 missing/revoked key · 413 size limit · 429
          quota exceeded. Retry transient failures with bounded backoff and the same event
          identifiers.
        </p>
        <h3>Trace context</h3>
        <p>
          Optional traceId (32 lowercase hex), spanId and parentSpanId (16 lowercase hex) preserve
          W3C-shaped identifiers. Filter request events by trace ID to inspect related observations.
          This is event correlation, without a full distributed tracing collector.
        </p>
        <p className="muted">
          Selected project: <code>{projectId}</code>. This ID is informational, never a credential.
        </p>
      </section>
      <div>
        <section className="panel">
          <span className="eyebrow">02 / OBSERVE AN ENDPOINT</span>
          <h2>Checks with boundaries</h2>
          <p>
            Create a public HTTP/HTTPS endpoint monitor and run a check. DNS is revalidated and the
            connection is pinned to an approved public address. Redirects are not followed and
            response bodies are not stored. Latency measures time to response headers.
          </p>
          <p>
            Availability is the proportion of recorded successful checks within 24 hours. Stale
            observations become unknown after two configured intervals; gaps do not count as
            healthy.
          </p>
        </section>
        <section className="panel">
          <span className="eyebrow">03 / SCHEDULE RELIABLY</span>
          <h2>Managed execution</h2>
          <p>
            Configure a managed scheduler to request <code>GET /api/cron</code> with a secret bearer
            token. Each invocation leases up to two due monitors, evaluates bounded alert rules,
            processes retention and attempts up to two queued email deliveries.
          </p>
          <p>
            No scheduler is running inside a browser tab or a long-lived serverless process.
            Overlapping invocations use expiring database leases.
          </p>
          <h3>Notification delivery</h3>
          <p>
            Requires RESEND_API_KEY, ALERT_FROM, project recipient and scheduler configuration.
            Outbox records expose pending/sent/failed state. Provider idempotency keys reduce
            duplicate delivery; retries are bounded.
          </p>
        </section>
      </div>
    </div>
  );
}
