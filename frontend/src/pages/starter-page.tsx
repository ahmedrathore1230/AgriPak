import { Activity, CircleAlert, CircleCheck, RefreshCw, Sprout } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { apiBaseUrl } from '../api/client';
import { checkHealth } from '../api/health';

const statusDetails = {
  checking: { label: 'Checking connection', icon: Activity, tone: 'text-forest bg-cream' },
  connected: { label: 'API connected', icon: CircleCheck, tone: 'text-forest bg-lime/45' },
  unavailable: { label: 'API unavailable', icon: CircleAlert, tone: 'text-red-900 bg-red-50' },
};

type ConnectionStatus = keyof typeof statusDetails;

export function StarterPage() {
  const [status, setStatus] = useState<ConnectionStatus>('checking');
  const [attempt, setAttempt] = useState(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const controller = new AbortController();

    void checkHealth(controller.signal).then(
      () => { if (!controller.signal.aborted) setStatus('connected'); },
      () => { if (!controller.signal.aborted) setStatus('unavailable'); },
    );

    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setStatus('checking');
    setAttempt((previous) => previous + 1);
  }

  const { label, icon: StatusIcon, tone } = statusDetails[status];

  return (
    <main className="mx-auto flex min-h-dvh max-w-7xl flex-col justify-center px-4 py-8 sm:px-8 lg:px-12">
      <div className="grid overflow-hidden rounded-3xl border border-forest/10 bg-white shadow-xl shadow-forest/5 lg:grid-cols-[1.2fr_1fr]">
        <section className="flex flex-col justify-between gap-12 bg-forest px-7 py-9 text-cream sm:p-12 lg:min-h-[29rem]" aria-labelledby="brand-heading">
          <Sprout aria-hidden="true" className="size-12 rounded-xl bg-lime p-2.5 text-forest" />
          <div>
            <h1 id="brand-heading" className="font-serif text-5xl tracking-tight sm:text-7xl">AgriPak</h1>
            <p className="mt-5 max-w-64 text-lg leading-relaxed text-cream/85">Precision agriculture and farm operations management.</p>
            <a href="/login" className="mt-5 inline-block rounded-lg bg-lime px-4 py-2 font-semibold text-forest">Open workspace</a>
          </div>
        </section>

        <section className="flex flex-col justify-center p-7 sm:p-12" aria-labelledby="connection-heading">
          <h2 id="connection-heading" className="text-2xl font-semibold tracking-tight">Backend connection</h2>
          <div className="mt-5 min-h-9" role="status">
            <motion.span key={status} initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${tone}`}>
              <StatusIcon aria-hidden="true" className="size-4" />
              {label}
            </motion.span>
          </div>
          <p className="mt-4 break-all font-mono text-sm text-forest/75">{apiBaseUrl}/health</p>
          <button type="button" disabled={status === 'checking'} onClick={retry} className="mt-7 inline-flex w-fit items-center gap-2 rounded-lg border border-leaf/55 px-4 py-2.5 text-sm font-semibold hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-leaf disabled:opacity-50">
            <RefreshCw aria-hidden="true" className="size-4" />
            Check again
          </button>
        </section>
      </div>
    </main>
  );
}
