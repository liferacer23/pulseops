import { redirect, notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import Workspace from '@/components/workspace';
export const dynamic = 'force-dynamic';
const views = [
  'overview',
  'monitors',
  'requests',
  'errors',
  'incidents',
  'alerts',
  'keys',
  'settings',
  'docs',
];
export default async function Page({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  if (!views.includes(view)) notFound();
  try {
    await requireSession();
  } catch {
    redirect('/sign-in');
  }
  return <Workspace view={view} />;
}
