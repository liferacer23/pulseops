import { requireSession } from '@/lib/auth';
import { projectFor } from '@/lib/service';
import { eventPage } from '@/lib/metrics';
import { failure, json } from '@/lib/http';
export async function GET(req: Request) {
  try {
    const s = await requireSession();
    const params = new URL(req.url).searchParams;
    const p = await projectFor(s.workspaceId, params.get('project') || '');
    return json(await eventPage(p.id, params));
  } catch (e) {
    return failure(e);
  }
}
