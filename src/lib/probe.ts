import { BlockList, isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { HttpError } from './http';
const deny = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  deny.addSubnet(address, prefix, 'ipv4');
const v6global = new BlockList();
v6global.addSubnet('2000::', 3, 'ipv6');
const v6deny = new BlockList();
for (const [address, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const)
  v6deny.addSubnet(address, prefix, 'ipv6');
export function publicAddress(address: string) {
  const family = isIP(address);
  return family === 4
    ? !deny.check(address, 'ipv4')
    : family === 6 && v6global.check(address, 'ipv6') && !v6deny.check(address, 'ipv6');
}
export async function target(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'Enter a valid public HTTP endpoint.');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80'))
  )
    throw new HttpError(
      400,
      'Use public HTTP/HTTPS on its standard port, without credentials or fragments.',
    );
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local'))
    throw new HttpError(400, 'Private network endpoints are not permitted.');
  const ips = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await Promise.race([
        lookup(host, { all: true, verbatim: true }),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(
            () => reject(new HttpError(400, 'Endpoint DNS lookup timed out.')),
            3000,
          );
          timer.unref();
        }),
      ]).catch(() => {
        throw new HttpError(400, 'The endpoint must resolve to a public address.');
      });
  if (!ips.length || ips.some((ip) => !publicAddress(ip.address)))
    throw new HttpError(400, 'The endpoint must resolve exclusively to public addresses.');
  return { url, address: ips[0].address, family: ips[0].family };
}
export interface ProbeResult {
  ok: boolean;
  status: number | null;
  latencyMs: number;
  error: string | null;
}
export async function probe(
  raw: string,
  method: string,
  expectedStatus: number,
): Promise<ProbeResult> {
  const start = performance.now();
  try {
    const t = await target(raw);
    return await new Promise<ProbeResult>((resolve) => {
      let finished = false;
      const finish = (status: number | null, error: string | null) => {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        resolve({
          ok: !error && status === expectedStatus,
          status,
          latencyMs: Math.round(performance.now() - start),
          error:
            error ||
            (status !== expectedStatus
              ? `Expected HTTP ${expectedStatus}; received ${status}.`
              : null),
        });
      };
      const client = t.url.protocol === 'https:' ? httpsRequest : httpRequest;
      const req = client(
        t.url,
        {
          method,
          family: t.family,
          agent: false,
          headers: { 'User-Agent': 'PulseOps-Monitor/1.0', Accept: '*/*' },
          lookup: (_hostname, _options, callback) => callback(null, t.address, t.family),
          maxHeaderSize: 16384,
        },
        (res) => {
          // Only status and response headers are observed; never follow a redirect or store response bodies.
          finish(res.statusCode || null, null);
          res.destroy();
        },
      );
      const deadline = setTimeout(() => {
        finish(null, 'Endpoint request timed out after 8 seconds.');
        req.destroy();
      }, 8000);
      req.on('error', () => finish(null, 'Endpoint connection failed.'));
      req.end();
    });
  } catch (e) {
    return {
      ok: false,
      status: null,
      latencyMs: Math.round(performance.now() - start),
      error: e instanceof HttpError ? e.message : 'Endpoint connection failed.',
    };
  }
}
