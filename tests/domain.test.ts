import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicAddress, target } from '../src/lib/probe';
import { batchSchema, redact, canTransition, actionSchema } from '../src/lib/validation';
import { keyMaterial } from '../src/lib/engine';
import { hashToken } from '../src/lib/auth';
test('probe target validation blocks local, reserved, encoded, IPv6 and unsafe protocol targets', async () => {
  for (const address of [
    '0.0.0.0',
    '127.0.0.1',
    '10.1.2.3',
    '100.64.0.1',
    '169.254.169.254',
    '172.16.5.1',
    '192.168.1.1',
    '192.0.2.5',
    '198.18.0.5',
    '224.1.1.1',
    '255.255.255.255',
    '::1',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '2001:db8::1',
    '2002:7f00:1::',
  ])
    assert.equal(publicAddress(address), false, address);
  for (const address of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111'])
    assert.equal(publicAddress(address), true, address);
  for (const url of [
    'http://2130706433',
    'http://0x7f000001',
    'http://127.0.0.1',
    'http://[::1]',
    'http://localhost',
    'http://service.local',
    'https://user:secret@example.com',
    'https://example.com:8443',
    'file:///etc/passwd',
    'https://example.com/#fragment',
  ])
    await assert.rejects(() => target(url));
});
test('telemetry rejects private request-shaped payloads, invalid trace ids, oversized batches and unbounded timings', () => {
  const event = {
    eventId: 'fixture',
    timestamp: new Date().toISOString(),
    method: 'GET',
    route: '/v1/orders/:id',
    status: 200,
    durationMs: 50,
  };
  assert.equal(batchSchema.safeParse({ events: [event] }).success, true);
  for (const changed of [
    { route: '/orders?token=secret' },
    { durationMs: Infinity },
    { durationMs: -1 },
    { status: 600 },
    { traceId: 'not-hex' },
    { eventId: 'bad id' },
  ])
    assert.equal(batchSchema.safeParse({ events: [{ ...event, ...changed }] }).success, false);
  assert.equal(batchSchema.safeParse({ events: Array(101).fill(event) }).success, false);
  assert.equal(actionSchema.safeParse({ action: 'project.create', name: '' }).success, false);
});
test('key secrets have unique entropy and only their hash is persisted', () => {
  const a = keyMaterial(),
    b = keyMaterial();
  assert.notEqual(a.secret, b.secret);
  assert.equal(a.hash, hashToken(a.secret));
  assert.equal(a.prefix, a.secret.slice(0, 11));
  assert.equal(a.secret.length, 46);
  assert.ok(!a.hash.includes(a.secret));
});
test('message redaction and incident terminal states preserve useful safe context', () => {
  const text = redact(
    'Bearer secret-token token=abc user@example.com https://example.com/?key=123',
  );
  assert.ok(
    text &&
      !text.includes('secret-token') &&
      !text.includes('abc') &&
      !text.includes('user@') &&
      !text.includes('123'),
  );
  assert.equal(canTransition('RESOLVED', 'INVESTIGATING'), false);
  assert.equal(canTransition('INVESTIGATING', 'RESOLVED'), true);
});
