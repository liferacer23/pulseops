import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'PulseOps · API observability',
  description: 'Trace the signal. Understand your API health, request latency and incidents.',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
