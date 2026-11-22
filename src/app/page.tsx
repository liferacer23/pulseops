import Link from 'next/link';
import { DemoButton } from '@/components/auth';
import { Activity, ArrowUpRight, Terminal, ShieldCheck, Radio } from 'lucide-react';
export default function Home() {
  return (
    <div className="landing">
      <nav>
        <Link prefetch={false} href="/" className="brand">
          <Activity />
          Pulse<span>Ops</span>
          <em>OBSERVABILITY</em>
        </Link>
        <div>
          <Link prefetch={false} href="/sign-in">
            Sign in
          </Link>
          <Link prefetch={false} href="/register" className="button primary">
            Create workspace <ArrowUpRight size={15} />
          </Link>
        </div>
      </nav>
      <main>
        <div className="eyebrow">
          <span className="signal-dot" /> CLARITY AT EVERY ENDPOINT
        </div>
        <h1>
          Your API tells a story.
          <br />
          <span>See the signal.</span>
        </h1>
        <p className="hero-copy">
          Requests, latency and incidents in one focused workspace.
          <br />
          Find the reason behind the red line. Move forward with confidence.
        </p>
        <div className="hero-actions">
          <DemoButton />
          <Link prefetch={false} href="/register" className="button secondary">
            Start with your own API <ArrowUpRight size={15} />
          </Link>
        </div>
        <p className="demo-note">
          Explore immediately · Separate synthetic workspace · No account needed
        </p>
        <section className="hero-terminal">
          <div className="terminal-title">
            <span>
              <i />
              <i />
              <i />
            </span>
            <code>commerce-api / production</code>
            <strong>
              <span className="signal-dot" /> SYNTHETIC PREVIEW
            </strong>
          </div>
          <div className="preview-metrics">
            <div>
              REQUEST SIGNAL
              <strong>
                1,440<small>sample events</small>
              </strong>
            </div>
            <div>
              LATENCY DISTRIBUTION
              <strong>
                p95<small>measured at ingestion</small>
              </strong>
            </div>
            <div>
              INCIDENT RESPONSE
              <strong>
                One timeline<small>from investigation to recovery</small>
              </strong>
            </div>
          </div>
          <div className="preview-bars" aria-hidden="true">
            {Array.from({ length: 60 }, (_, i) => (
              <i
                key={i}
                style={{
                  height: 25 + ((i * 37) % 90) + 'px',
                  background: i > 44 && i < 48 ? '#ed798b' : undefined,
                }}
              />
            ))}
          </div>
          <footer>Illustrative visualization · Open the demo for actual seeded analytics.</footer>
        </section>
        <div className="landing-features">
          <article>
            <Terminal />
            <h2>Instrument with intent</h2>
            <p>
              Project-scoped ingestion keys, idempotent request events and trace context. No private
              payload collection.
            </p>
          </article>
          <article>
            <Radio />
            <h2>Know what happened</h2>
            <p>
              Measured endpoint checks, clear data freshness and incident histories. Missing
              observations stay unknown.
            </p>
          </article>
          <article>
            <ShieldCheck />
            <h2>Keep the boundary</h2>
            <p>
              Isolated workspaces, hashed API keys and public status pages that you explicitly
              enable.
            </p>
          </article>
        </div>
      </main>
      <footer>PulseOps / Built for the people who keep APIs running.</footer>
    </div>
  );
}
