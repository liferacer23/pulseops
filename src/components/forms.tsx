'use client';
import { useState } from 'react';
import type { Data } from '@/lib/service';
import { actionSchema, states, type Action } from '@/lib/validation';
import { Modal } from './ui';
export type Act = (action: Action) => Promise<{ message: string; id?: string; secret?: string }>;
export type FormKind = 'project' | 'monitor' | 'key' | 'rule' | 'incident' | 'incident-update';
export function EntityForm({
  kind,
  data,
  act,
  onClose,
  id,
}: {
  kind: FormKind;
  data: Data;
  act: Act;
  onClose: () => void;
  id?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [metric, setMetric] = useState('ERROR_RATE');
  const title = {
    project: 'Create a project',
    monitor: 'Add endpoint monitor',
    key: 'Create ingestion key',
    rule: 'Create alert rule',
    incident: 'Open an incident',
    'incident-update': 'Post incident update',
  }[kind];
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          const f = new FormData(e.currentTarget);
          const value = (key: string) => String(f.get(key) || '');
          let payload: unknown;
          if (kind === 'project')
            payload = {
              action: 'project.create',
              name: value('name'),
              description: value('description'),
              environment: value('environment'),
            };
          if (kind === 'monitor')
            payload = {
              action: 'monitor.create',
              projectId: data.project?.id,
              name: value('name'),
              url: value('url'),
              method: value('method'),
              expectedStatus: Number(value('expectedStatus')),
              intervalSeconds: Number(value('intervalSeconds')),
            };
          if (kind === 'key')
            payload = { action: 'key.create', projectId: data.project?.id, name: value('name') };
          if (kind === 'rule')
            payload = {
              action: 'rule.create',
              projectId: data.project?.id,
              name: value('name'),
              monitorId: value('monitorId') || null,
              metric,
              threshold: Number(value('threshold')),
              windowMinutes: Number(value('windowMinutes')),
              minSamples: Number(value('minSamples')),
            };
          if (kind === 'incident')
            payload = {
              action: 'incident.create',
              projectId: data.project?.id,
              title: value('title'),
              severity: value('severity'),
              message: value('message'),
            };
          if (kind === 'incident-update')
            payload = {
              action: 'incident.update',
              id,
              state: value('state'),
              message: value('message'),
            };
          try {
            await act(actionSchema.parse(payload));
            onClose();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Unable to save.');
          } finally {
            setBusy(false);
          }
        }}
      >
        {['project', 'monitor', 'key', 'rule'].includes(kind) && (
          <label>
            Name
            <input
              aria-label="Name"
              name="name"
              required
              minLength={2}
              maxLength={80}
              placeholder={
                kind === 'monitor'
                  ? 'Checkout health'
                  : kind === 'key'
                    ? 'Production server'
                    : kind === 'rule'
                      ? 'Elevated server errors'
                      : 'Commerce API'
              }
            />
          </label>
        )}
        {kind === 'project' && (
          <>
            <label>
              Description
              <textarea aria-label="Description" name="description" maxLength={500} rows={3} />
            </label>
            <label>
              Environment
              <select aria-label="Environment" name="environment">
                <option value="production">Production</option>
                <option value="staging">Staging</option>
                <option value="development">Development</option>
              </select>
            </label>
          </>
        )}
        {kind === 'monitor' && (
          <>
            <label>
              Public endpoint URL
              <input
                aria-label="Public endpoint URL"
                name="url"
                type="url"
                required
                placeholder="https://api.example.com/health"
              />
              <small>
                Public HTTP/HTTPS on standard ports. Private networks, redirects and credentials are
                blocked.
              </small>
            </label>
            <div className="form-grid">
              <label>
                Method
                <select name="method" aria-label="Method">
                  <option>GET</option>
                  <option>HEAD</option>
                </select>
              </label>
              <label>
                Expected HTTP status
                <input
                  aria-label="Expected HTTP status"
                  name="expectedStatus"
                  type="number"
                  min={100}
                  max={599}
                  defaultValue={200}
                  required
                />
              </label>
            </div>
            <label>
              Check interval
              <select aria-label="Check interval" name="intervalSeconds">
                <option value="300">5 minutes</option>
                <option value="60">1 minute</option>
                <option value="900">15 minutes</option>
              </select>
              <small>
                Scheduling requires the managed cron configured in the documentation. Manual checks
                work independently.
              </small>
            </label>
          </>
        )}
        {kind === 'key' && (
          <p className="notice">
            This key can only ingest telemetry into this project. Copy it once after creation. Keep
            it on your server.
          </p>
        )}
        {kind === 'rule' && (
          <>
            <label>
              Metric
              <select
                aria-label="Metric"
                value={metric}
                onChange={(e) => setMetric(e.target.value)}
              >
                <option value="ERROR_RATE">Server error rate (%)</option>
                <option value="P95">P95 latency (ms)</option>
                <option value="DOWN">Consecutive failed checks</option>
              </select>
            </label>
            {metric === 'DOWN' && (
              <label>
                Endpoint monitor
                <select aria-label="Endpoint monitor" name="monitorId" required>
                  <option value="">Choose monitor</option>
                  {data.monitors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="form-grid">
              <label>
                Threshold
                <input
                  aria-label="Threshold"
                  name="threshold"
                  type="number"
                  min={0.01}
                  step="any"
                  max={metric === 'ERROR_RATE' ? 100 : metric === 'DOWN' ? 20 : 300000}
                  defaultValue={5}
                  required
                />
              </label>
              <label>
                Minimum samples
                <input
                  aria-label="Minimum samples"
                  name="minSamples"
                  type="number"
                  min={1}
                  max={1000}
                  defaultValue={10}
                  required
                />
              </label>
            </div>
            <label>
              Observation window
              <select name="windowMinutes" aria-label="Observation window">
                <option value="5">5 minutes</option>
                <option value="15">15 minutes</option>
                <option value="60">1 hour</option>
              </select>
            </label>
            <p className="muted">
              Insufficient data does not trigger or recover an incident. One active incident per
              rule; a recovered window resolves automatic incidents.
            </p>
          </>
        )}
        {kind === 'incident' && (
          <>
            <label>
              Incident title
              <input
                aria-label="Incident title"
                name="title"
                required
                minLength={3}
                maxLength={160}
              />
            </label>
            <label>
              Severity
              <select aria-label="Severity" name="severity">
                <option value="MAJOR">Major</option>
                <option value="MINOR">Minor</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </label>
          </>
        )}
        {kind === 'incident-update' && (
          <label>
            Incident state
            <select
              name="state"
              aria-label="Incident state"
              defaultValue={data.incidents.find((i) => i.id === id)?.state || 'INVESTIGATING'}
            >
              {states.map((s) => (
                <option key={s} value={s}>
                  {s.toLowerCase()}
                </option>
              ))}
            </select>
          </label>
        )}
        {(kind === 'incident' || kind === 'incident-update') && (
          <label>
            Update message
            <textarea
              aria-label="Update message"
              name="message"
              required
              minLength={3}
              maxLength={2000}
              rows={4}
            />
            <small>
              Enabled public status pages show incident titles, severity and timeline messages. Keep
              them free of private details.
            </small>
          </label>
        )}
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        <div className="form-actions">
          <button className="button secondary" disabled={busy} type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
