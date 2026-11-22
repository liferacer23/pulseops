import { z } from 'zod';
const id = z.string().min(1).max(100);
export const states = ['INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED'] as const;
const project = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(''),
  environment: z.enum(['production', 'staging', 'development']).default('production'),
});
export const actionSchema = z.discriminatedUnion('action', [
  project.extend({ action: z.literal('project.create') }),
  z.object({
    action: z.literal('project.update'),
    id,
    name: z.string().trim().min(2).max(80),
    description: z.string().max(500),
    publicStatus: z.boolean(),
    email: z.union([z.email().max(200), z.literal('')]),
    retentionDays: z.union([z.literal(7), z.literal(30)]),
  }),
  z.object({ action: z.literal('project.delete'), id }),
  z.object({
    action: z.literal('monitor.create'),
    projectId: id,
    name: z.string().trim().min(2).max(80),
    url: z.url().max(2000),
    method: z.enum(['GET', 'HEAD']),
    expectedStatus: z.number().int().min(100).max(599),
    intervalSeconds: z.union([z.literal(60), z.literal(300), z.literal(900)]),
  }),
  z.object({ action: z.literal('monitor.toggle'), id, enabled: z.boolean() }),
  z.object({ action: z.literal('monitor.delete'), id }),
  z.object({ action: z.literal('monitor.probe'), id }),
  z.object({
    action: z.literal('key.create'),
    projectId: id,
    name: z.string().trim().min(2).max(80),
  }),
  z.object({ action: z.literal('key.rotate'), id }),
  z.object({ action: z.literal('key.revoke'), id }),
  z.object({
    action: z.literal('rule.create'),
    projectId: id,
    monitorId: id.nullable(),
    name: z.string().trim().min(2).max(80),
    metric: z.enum(['ERROR_RATE', 'P95', 'DOWN']),
    threshold: z.number().positive().max(300000),
    windowMinutes: z.union([z.literal(5), z.literal(15), z.literal(60)]),
    minSamples: z.number().int().min(1).max(1000),
  }),
  z.object({ action: z.literal('rule.toggle'), id, enabled: z.boolean() }),
  z.object({ action: z.literal('rule.delete'), id }),
  z.object({ action: z.literal('rule.evaluate'), projectId: id }),
  z.object({
    action: z.literal('incident.create'),
    projectId: id,
    title: z.string().trim().min(3).max(160),
    severity: z.enum(['MINOR', 'MAJOR', 'CRITICAL']),
    message: z.string().trim().min(3).max(2000),
  }),
  z.object({
    action: z.literal('incident.update'),
    id,
    state: z.enum(states),
    message: z.string().trim().min(3).max(2000),
  }),
  z.object({ action: z.literal('demo.reset') }),
  z.object({
    action: z.literal('demo.traffic'),
    projectId: id,
    scenario: z.enum(['HEALTHY', 'ERRORS', 'SLOW']),
  }),
]);
export type Action = z.infer<typeof actionSchema>;
export const eventSchema = z.object({
  eventId: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9_.:-]+$/),
  timestamp: z.iso.datetime({ offset: true }),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
  route: z
    .string()
    .min(1)
    .max(160)
    .regex(/^\/[A-Za-z0-9_/:{}.*-]*$/, 'Use a path template without query strings.'),
  status: z.number().int().min(100).max(599),
  durationMs: z.number().finite().min(0).max(300000),
  errorCode: z
    .string()
    .max(80)
    .regex(/^[A-Za-z0-9_.:-]*$/)
    .nullable()
    .optional(),
  errorMessage: z.string().max(500).nullable().optional(),
  traceId: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .nullable()
    .optional(),
  spanId: z
    .string()
    .regex(/^[a-f0-9]{16}$/)
    .nullable()
    .optional(),
  parentSpanId: z
    .string()
    .regex(/^[a-f0-9]{16}$/)
    .nullable()
    .optional(),
});
export const batchSchema = z.object({ events: z.array(eventSchema).min(1).max(100) });
export type EventInput = z.infer<typeof eventSchema>;
export function redact(message: string | null | undefined) {
  return (
    message
      ?.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
      .replace(
        /(?:password|token|secret|authorization|api[_-]?key)\s*[:=]\s*["']?[^\s,"'}]+/gi,
        '[redacted]',
      )
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
      .replace(/https?:\/\/\S+/gi, '[url]') || null
  );
}
export function canTransition(current: string, next: string) {
  return current !== 'RESOLVED' || next === 'RESOLVED';
}
