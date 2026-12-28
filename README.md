<p><img src="public/wordmark.svg" alt="PulseOps" width="300" /></p>

API observability for the people who keep services running. PulseOps connects request telemetry, endpoint checks and incident response in a focused workspace with an isolated, immediately accessible demo.

**Live application:** deployment is intentionally deferred. Run locally and select **Explore the live demo**. A separate workspace receives synthetic service traffic, checks and incident histories. Changes are persistent in PostgreSQL, scoped to the visitor, resettable and automatically eligible for expiry after seven days.

![PulseOps service overview](public/screenshots/desktop-overview.png)

<details><summary>Mobile experience</summary>

<img src="public/screenshots/mobile-overview.png" alt="PulseOps mobile service overview" width="350" />

</details>

## Run with Docker

From the repository root, run

```sh
docker compose up --build app
```

Open [http://127.0.0.1:3203](http://127.0.0.1:3203). Compose waits for PostgreSQL and applies migrations before starting Next.js. The database uses a named volume. Stop both services with `docker compose down`.

## Working product flows

- Create independent API projects and ingest real normalized request events with a project key.
- Hash-only ingestion credentials, one-time secret reveal, atomic rotation and immediate revocation for new requests.
- Validated, idempotent event batches; server-side quotas; explicit timestamp/retention boundaries; error text redaction; path templates instead of raw query strings.
- PostgreSQL request volume, server error rate, exact P50/P95/P99 latency, per-route metrics, UTC hourly charts and an inspectable latency signal map.
- Searchable, cursor-paginated request/error inspection and filtering by supplied trace identifiers.
- Public HTTP/HTTPS endpoint monitors with real manual checks, expected status, configurable intervals, safe outbound networking and expiring execution leases.
- Recorded-check availability, bounded check histories and explicit unknown/paused/stale states. Missing observations never become assumed uptime.
- Error-rate, P95 and consecutive-failure alert rules with minimum sample sizes, deduplicated incidents and automatic recovery from a healthy observed window.
- Manual incidents and state updates, severity, durable timelines and a terminal resolved state.
- Public service status pages are disabled by default and expose only a deliberate projection of service names/state and incident messages.
- Optional email outbox with idempotency keys, leases and bounded retries. Provider credentials and a scheduler are required; demos never send email.
- Retention cleanup, audit history, dark/light themes, command navigation, responsive layouts and accessible chart descriptions/data tables.

The sandbox signal lab submits labeled synthetic events through the same ingestion/alert engine. It does not fabricate a successful network probe, send a real notification or claim that sample services are live.

## Architecture

Next.js App Router, React, strict TypeScript, PostgreSQL 16, Prisma, Zod, Recharts and Lucide. Node tests cover domain, actual database and route-handler operations. Playwright checks production builds with desktop Chromium and mobile WebKit.

```mermaid
flowchart LR
  API[Instrumented API] -->|Project-scoped key| Ingest[Validated ingestion API]
  Ingest --> PG[(PostgreSQL)]
  UI[Authenticated product workspace] --> Domain[Scoped domain services]
  Domain --> PG
  PG --> Metrics[Indexed SQL counts and percentiles]
  Metrics --> UI
  Scheduler[Managed secret-authenticated cron] --> Worker[Bounded execution]
  Worker --> Probe[DNS-validated pinned HTTP probe]
  Probe --> Public[Public endpoint]
  Worker --> Alerts[Alert evaluation and recovery]
  Ingest --> Alerts
  Alerts --> Incidents[Incidents and notification outbox]
  Incidents --> PG
  Worker --> Email[Optional email provider]
  PG --> Status[Opt-in public status projection]
```

The service is intentionally a single deployable application. It does not run an in-process scheduler or rely on a browser tab remaining open. Cron invocations lease up to two due monitors, evaluate up to ten project rule sets fairly, remove bounded retention batches and attempt up to two outbox deliveries. Expired leases allow recovery after a terminated invocation. Scheduler frequency and throughput determine monitoring cadence; the application does not promise a check interval it has not observed.

Project row locks serialize ingestion quotas and alert transitions. A unique event source key prevents duplicated observations. A partial unique index permits one active incident per rule. HTTP work happens outside database transactions, and stale lease results cannot replace a newer check. PostgreSQL timestamps are treated explicitly as UTC in raw analytical/retention queries, independently of the database session time zone.

### Database overview

`Workspace` owns users/sessions and projects. `Project` owns monitors/checks, telemetry, hashed API keys, alert rules, incidents/timeline updates and the notification outbox. Every private data access resolves project ownership at the server. A bearer ingestion key grants write-only event submission to its stored project; payloads cannot nominate a different project. Session credentials are opaque, stored as hashes, HttpOnly and SameSite, with Secure cookies outside loopback development.

Telemetry indexes cover project/time, project/status/time and project/trace ID. Monitoring indexes cover due/lease state and time-stamped checks. Retention deletes at most 5,000 expired telemetry rows and 5,000 checks per invocation, so a larger backlog drains over subsequent requests.

### Outbound request boundary

Only public HTTP/HTTPS standard ports are allowed. Userinfo, localhost, private/link-local/reserved IPv4 and non-public IPv6 targets are rejected. DNS resolution checks all returned addresses and the actual request uses the validated address with the original host/TLS identity. Redirects are not followed, response bodies are discarded, headers are bounded and the request has a deadline. Check latency means time to response headers, not download duration.

Implementation references: [OWASP SSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html), [Node networking](https://nodejs.org/docs/latest-v22.x/api/net.html) and [PostgreSQL ordered-set aggregates](https://www.postgresql.org/docs/16/functions-aggregate.html).

## Local setup

Requirements: Node 22, pnpm 9.15.4, PostgreSQL 16 or Docker Compose.

```sh
cp .env.example .env
pnpm install --frozen-lockfile
docker compose up -d
pnpm db:migrate
pnpm dev
```

Open http://127.0.0.1:3203. PostgreSQL is required. Private registrations begin with an empty workspace; the homepage demo creates a synthetic one. An existing local PostgreSQL instance can be used by changing `DATABASE_URL`.

| Environment variable | Purpose                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | Required PostgreSQL connection. Production needs the provider's supported pool and TLS configuration. |
| `APP_URL`            | Canonical origin for CSRF/authentication. HTTPS outside loopback development.                         |
| `CRON_SECRET`        | Enables authenticated `GET /api/cron` with a matching bearer token.                                   |
| `RESEND_API_KEY`     | Optional email delivery credential, kept on the server.                                               |
| `ALERT_FROM`         | Optional provider-verified sender address. Both email variables are required.                         |

Optional integrations are visibly unavailable when their credentials/scheduler are not configured. No production cloud resources or provider subscription are necessary for local demo evaluation.

## Telemetry API

Create a key in **API keys** and send server-side event batches:

```sh
curl http://127.0.0.1:3203/api/ingest \
  -H 'Authorization: Bearer YOUR_INGESTION_KEY' \
  -H 'Content-Type: application/json' \
  --data '{"events":[{"eventId":"unique-request-id","timestamp":"CURRENT_ISO_TIMESTAMP","method":"GET","route":"/v1/orders/:id","status":200,"durationMs":142.5}]}'
```

Replace the timestamp with the current ISO timestamp. Returns HTTP 202 with `accepted` and `duplicates`. Batches allow 1–100 events, at most 100 KB; the project quota is 10,000 submitted events per minute, including retried duplicates. Timestamps must be inside project retention and no more than one minute ahead. Durations are finite and bounded at 300,000 ms. Server errors mean HTTP 5xx, not all non-2xx responses.

Optional `errorCode`, `errorMessage`, `traceId`, `spanId` and `parentSpanId` preserve useful diagnostic context. Trace IDs use 32 lowercase hex characters; span IDs use 16. Supply route templates and safe diagnostics only. Do not send credentials, request bodies, headers, cookies, query strings or customer identifiers. Text redaction is a secondary safeguard, not a guarantee that arbitrary sensitive prose is recognized.

Clients should buffer bounded batches and retry transient failures with backoff and the same event IDs. A key cannot read metrics or administer the project. Developer documentation inside the app includes a ready-to-adapt request example.

## Verification

Use a dedicated, disposable `pulseops_test` database. Tests refuse other database names.

```sh
docker compose exec postgres createdb -U pulseops pulseops_test
# Add DATABASE_URL for pulseops_test and APP_URL to the ignored .env.test.
DATABASE_URL="postgresql://pulseops:pulseops_local@127.0.0.1:54323/pulseops_test?schema=public" pnpm db:migrate
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm exec playwright install chromium webkit
pnpm test:e2e
pnpm audit --audit-level high
```

Browser tests own their production server on port 3203. They retain synthetic workspaces for inspection and clear rate-limit buckets only in the dedicated test database. Real probe journeys contact the public `https://1.1.1.1` endpoint and verify that either the real HTTP result or an actual network failure is persisted. They do not substitute an invented successful response. Never use a client-environment database or real customer telemetry as test data.

CI has independent PostgreSQL, installation, migration, types, lint, formatting, domain/database/API tests, production build and browser checks. An unsuppressed dependency audit is separate. [PROGRESS.md](PROGRESS.md) records executed results and blockers; hosted CI status must be checked on GitHub.

## Deployment preparation

Deployment is on hold at the owner's request. No live URL or managed production database is claimed.

When authorized: connect this personal repository to Vercel, configure Node 22 and a separate managed PostgreSQL database, apply `pnpm db:migrate`, run `pnpm build`, set the canonical HTTPS `APP_URL` and configure secrets. Arrange a managed scheduler at the needed frequency for `/api/cron`, authenticated with `CRON_SECRET`. Schedule capacity must cover the number of due monitors; each invocation intentionally does bounded work. Configure email only if desired. Verify actual deployed authentication, demo isolation, ingestion/revocation, real probes, incident recovery and opt-in status access before adding the deployment URL here.

## Limits and engineering tradeoffs

- **Public-release blocker:** the available registry supplies dependency versions with high/critical advisories while recommended patches were unavailable during the portfolio build. Auditing is not suppressed. Upgrade and rerun the full verification before public deployment.
- This is a measured portfolio implementation, without a production load-test or availability claim. Exact SQL percentiles scan the selected indexed raw-event window. Large sustained traffic needs partitioning, asynchronous ingestion and retained aggregate/histogram tables; these are a roadmap, not an implied deployed architecture.
- One owner per private workspace; no team invitation/RBAC management, password recovery, MFA or identity provider integration yet. Workspaces, project ownership and key scope are enforced at the data layer.
- Workspace limit: 10 projects; project limits: 20 monitors, 30 rules and 10 active ingestion keys. Event lists are cursor-paginated in 40-row pages. Error previews show 40, incidents show 50, endpoint summaries show 50 routes, key settings show 50 and check strips show the latest 48 observations. UTC hourly charts cover the selected 24-hour or 7-day range.
- Raw event retention is configurable to 7 or 30 days. Checks retain 30 days; incident, audit and notification histories currently need an explicit workspace/project deletion to remove them.
- Public status messages are deliberately public once enabled. Keep titles and updates free of private details. Raw URLs, events, keys, email recipients and audit records are excluded from the public projection.
- A missing data window neither breaches nor recovers an alert. Automatic incidents recover when observed healthy data satisfies the rule. A manually resolved incident stays closed until the rule recovers and breaches again.
- Email delivery is implemented but a real provider send is unverified because credentials are absent. Resend idempotency limits and at-least-once delivery semantics still apply. No emails are sent by the demo or automated local tests.
- Trace identifiers support event correlation; there is no full OpenTelemetry collector, service dependency graph or complete span waterfall. Monitoring accepts unauthenticated GET/HEAD health checks; private network agents, custom auth headers and response-body assertions are future work.
- Roadmap: managed identity recovery, deeper trace ingestion, materialized analytics, tenant plan quotas, broader monitoring configuration and an expanded incident collaboration model.

[MIT licensed](LICENSE).
