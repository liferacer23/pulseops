import { db } from './db';
import { HttpError } from './http';
import { metrics, checkStats } from './metrics';
import { keyMaterial, runMonitor, evaluate, ingest, demoEvents } from './engine';
import { target } from './probe';
import { seedDemo } from './seed';
import { canTransition, type Action } from './validation';
export async function projectFor(workspaceId: string, id: string) {
  const p = await db.project.findFirst({ where: { id, workspaceId } });
  if (!p) throw new HttpError(404, 'Project not found.');
  return p;
}
export async function dataFor(workspaceId: string, projectId?: string, hours = 24) {
  const [workspace, projects] = await Promise.all([
    db.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { id: true, name: true, demo: true },
    }),
    db.project.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } }),
  ]);
  const project = projects.find((p) => p.id === projectId) || projects[0];
  if (projectId && !projects.some((p) => p.id === projectId))
    throw new HttpError(404, 'Project not found.');
  if (!project)
    return {
      workspace,
      projects,
      project: null,
      monitors: [],
      incidents: [],
      rules: [],
      keys: [],
      audits: [],
      emails: [],
      stats: null,
      checkStats: {} as Awaited<ReturnType<typeof checkStats>>,
      emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.ALERT_FROM),
    };
  const [monitors, incidents, rules, keys, audits, emails, stats, checks] = await Promise.all([
    db.monitor.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'asc' },
      include: { checks: { orderBy: { checkedAt: 'desc' }, take: 48 } },
    }),
    db.incident.findMany({
      where: { projectId: project.id },
      orderBy: { openedAt: 'desc' },
      take: 50,
      include: { updates: { orderBy: { createdAt: 'asc' } } },
    }),
    db.alertRule.findMany({ where: { projectId: project.id }, orderBy: { createdAt: 'asc' } }),
    db.apiKey.findMany({
      where: { projectId: project.id },
      select: {
        id: true,
        name: true,
        prefix: true,
        createdAt: true,
        revokedAt: true,
        lastUsedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    db.audit.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 30 }),
    db.emailOutbox.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        subject: true,
        state: true,
        error: true,
        attempts: true,
        createdAt: true,
      },
    }),
    metrics(project.id, hours),
    checkStats(project.id),
  ]);
  return {
    workspace,
    projects,
    project,
    monitors,
    incidents,
    rules,
    keys,
    audits,
    emails,
    stats,
    checkStats: checks,
    emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.ALERT_FROM),
  };
}
export type Data = Awaited<ReturnType<typeof dataFor>>;
export async function execute(workspaceId: string, input: Action) {
  const workspace = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  if (input.action === 'demo.reset') {
    if (!workspace.demo) throw new HttpError(403, 'Only synthetic demo workspaces can be reset.');
    await seedDemo(workspaceId, true);
    return { message: 'Your isolated demo was restored.' };
  }
  if (input.action === 'project.create') {
    if ((await db.project.count({ where: { workspaceId } })) >= 10)
      throw new HttpError(409, 'This portfolio workspace supports at most 10 projects.');
    const p = await db.project.create({
      data: {
        workspaceId,
        name: input.name,
        description: input.description,
        environment: input.environment,
      },
    });
    return { message: 'Project created.', id: p.id };
  }
  if (input.action === 'monitor.probe') {
    const m = await db.monitor.findFirst({ where: { id: input.id, project: { workspaceId } } });
    if (!m) throw new HttpError(404, 'Monitor not found.');
    const result = await runMonitor(m.id, undefined, true);
    return {
      message: result.ok
        ? 'Endpoint responded with the expected status.'
        : result.error || 'The endpoint check failed.',
    };
  }
  if (input.action === 'monitor.create') await target(input.url);
  return db.$transaction(
    async (tx) => {
      const entity = async (kind: 'monitor' | 'key' | 'rule' | 'incident', id: string) => {
        const p =
          kind === 'monitor'
            ? await tx.monitor.findFirst({ where: { id, project: { workspaceId } } })
            : kind === 'key'
              ? await tx.apiKey.findFirst({ where: { id, project: { workspaceId } } })
              : kind === 'rule'
                ? await tx.alertRule.findFirst({ where: { id, project: { workspaceId } } })
                : await tx.incident.findFirst({ where: { id, project: { workspaceId } } });
        if (!p) throw new HttpError(404, 'Record not found.');
        return p.projectId;
      };
      const scoped = async (id: string) => {
        const p = await tx.project.findFirst({ where: { id, workspaceId } });
        if (!p) throw new HttpError(404, 'Project not found.');
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${id} FOR UPDATE`;
        return p;
      };
      const audit = async (detail: string) => {
        await tx.audit.create({ data: { workspaceId, action: input.action, detail } });
      };
      let message = 'Change saved.';
      let id: string | undefined, secret: string | undefined;
      switch (input.action) {
        case 'project.update': {
          await scoped(input.id);
          await tx.project.update({
            where: { id: input.id },
            data: {
              name: input.name,
              description: input.description,
              publicStatus: input.publicStatus,
              email: input.email || null,
              retentionDays: input.retentionDays,
            },
          });
          message = 'Project settings saved.';
          break;
        }
        case 'project.delete':
          await scoped(input.id);
          await tx.project.delete({ where: { id: input.id } });
          message = 'Project and its telemetry deleted.';
          break;
        case 'monitor.create': {
          await scoped(input.projectId);
          if ((await tx.monitor.count({ where: { projectId: input.projectId } })) >= 20)
            throw new HttpError(409, 'At most 20 monitors per project.');
          const { action: _, ...fields } = input;
          const m = await tx.monitor.create({ data: fields });
          id = m.id;
          message = 'Monitor created. Run a check or configure the managed scheduler.';
          break;
        }
        case 'monitor.toggle':
          await scoped(await entity('monitor', input.id));
          await tx.monitor.update({ where: { id: input.id }, data: { enabled: input.enabled } });
          message = input.enabled ? 'Monitor resumed.' : 'Monitor paused.';
          break;
        case 'monitor.delete':
          await scoped(await entity('monitor', input.id));
          await tx.monitor.delete({ where: { id: input.id } });
          message = 'Monitor deleted.';
          break;
        case 'key.create':
        case 'key.rotate': {
          const projectId =
            input.action === 'key.create' ? input.projectId : await entity('key', input.id);
          await scoped(projectId);
          if (
            (await tx.apiKey.count({ where: { projectId, revokedAt: null } })) >= 10 &&
            input.action === 'key.create'
          )
            throw new HttpError(409, 'Revoke unused keys before creating another.');
          const material = keyMaterial();
          secret = material.secret;
          if (input.action === 'key.rotate') {
            const old = await tx.apiKey.findUniqueOrThrow({ where: { id: input.id } });
            if (old.revokedAt) throw new HttpError(409, 'Revoked keys cannot be rotated.');
            await tx.apiKey.update({ where: { id: old.id }, data: { revokedAt: new Date() } });
            const next = await tx.apiKey.create({
              data: { projectId, name: old.name, hash: material.hash, prefix: material.prefix },
            });
            id = next.id;
          } else {
            const next = await tx.apiKey.create({
              data: { projectId, name: input.name, hash: material.hash, prefix: material.prefix },
            });
            id = next.id;
          }
          message = 'Copy this key now. It will not be shown again.';
          break;
        }
        case 'key.revoke':
          await scoped(await entity('key', input.id));
          await tx.apiKey.update({ where: { id: input.id }, data: { revokedAt: new Date() } });
          message = 'Key revoked immediately.';
          break;
        case 'rule.create': {
          await scoped(input.projectId);
          if ((await tx.alertRule.count({ where: { projectId: input.projectId } })) >= 30)
            throw new HttpError(409, 'At most 30 alert rules per project.');
          if (
            input.metric === 'DOWN' &&
            (!input.monitorId ||
              !(await tx.monitor.findFirst({
                where: { id: input.monitorId, projectId: input.projectId },
              })))
          )
            throw new HttpError(400, 'Select a monitor in this project.');
          if (input.metric === 'ERROR_RATE' && input.threshold > 100)
            throw new HttpError(400, 'Error rate threshold must be at most 100%.');
          if (
            input.metric === 'DOWN' &&
            (!Number.isInteger(input.threshold) || input.threshold > 20)
          )
            throw new HttpError(
              400,
              'Consecutive failure threshold must be an integer from 1 to 20.',
            );
          const { action: _, ...fields } = input;
          await tx.alertRule.create({
            data: { ...fields, monitorId: input.metric === 'DOWN' ? input.monitorId : null },
          });
          message = 'Alert rule created.';
          break;
        }
        case 'rule.toggle':
          await scoped(await entity('rule', input.id));
          await tx.alertRule.update({ where: { id: input.id }, data: { enabled: input.enabled } });
          message = 'Alert rule updated.';
          break;
        case 'rule.delete':
          await scoped(await entity('rule', input.id));
          await tx.alertRule.delete({ where: { id: input.id } });
          message = 'Alert rule deleted.';
          break;
        case 'incident.create': {
          await scoped(input.projectId);
          await tx.incident.create({
            data: {
              projectId: input.projectId,
              title: input.title,
              severity: input.severity,
              updates: { create: { state: 'INVESTIGATING', message: input.message } },
            },
          });
          message = 'Incident opened.';
          break;
        }
        case 'incident.update': {
          await scoped(await entity('incident', input.id));
          const incident = await tx.incident.findUniqueOrThrow({ where: { id: input.id } });
          if (!canTransition(incident.state, input.state))
            throw new HttpError(
              409,
              'A resolved incident is closed. Open a new incident for a recurrence.',
            );
          await tx.incident.update({
            where: { id: input.id },
            data: {
              state: input.state,
              resolvedAt: input.state === 'RESOLVED' ? incident.resolvedAt || new Date() : null,
              updates: { create: { state: input.state, message: input.message } },
            },
          });
          message = 'Incident timeline updated.';
          break;
        }
        case 'demo.traffic':
        case 'rule.evaluate':
          return { message: 'deferred' };
      }
      await audit(message);
      return { message, id, secret };
    },
    { timeout: 15000 },
  );
}
export async function perform(workspaceId: string, input: Action) {
  if (input.action === 'rule.evaluate') {
    await projectFor(workspaceId, input.projectId);
    const r = await evaluate(input.projectId);
    return { message: `Evaluation complete: ${r.opened} opened, ${r.recovered} recovered.` };
  }
  if (input.action === 'demo.traffic') {
    const p = await projectFor(workspaceId, input.projectId);
    const w = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
    if (!w.demo)
      throw new HttpError(403, 'Synthetic traffic generation is limited to demo workspaces.');
    const r = await ingest(p.id, { events: demoEvents(input.scenario) }, 'DEMO');
    return { message: `${r.accepted} synthetic events ingested and alert rules evaluated.` };
  }
  return execute(workspaceId, input);
}
