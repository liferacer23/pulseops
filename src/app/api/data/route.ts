import { requireSession } from '@/lib/auth';
import { dataFor } from '@/lib/service';
import { failure, json } from '@/lib/http';
export async function GET(req: Request) {
  try {
    const s = await requireSession();
    const p = new URL(req.url).searchParams;
    return json(
      await dataFor(
        s.workspaceId,
        p.get('project') || undefined,
        p.get('range') === '7d' ? 168 : 24,
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
