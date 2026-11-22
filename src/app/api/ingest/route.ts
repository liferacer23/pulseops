import { db } from '@/lib/db';
import { authenticateKey, ingest } from '@/lib/engine';
import { HttpError, failure, json } from '@/lib/http';
export async function POST(req: Request) {
  try {
    if (Number(req.headers.get('content-length') || 0) > 100000)
      throw new HttpError(413, 'Batch limit: 100 KB.');
    const key = await authenticateKey(req.headers.get('authorization'));
    const raw = await req.text();
    if (Buffer.byteLength(raw) > 100000) throw new HttpError(413, 'Batch limit: 100 KB.');
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'Invalid JSON.');
    }
    const result = await ingest(key.projectId, data);
    await db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
    return json(result, 202);
  } catch (e) {
    return failure(e);
  }
}
