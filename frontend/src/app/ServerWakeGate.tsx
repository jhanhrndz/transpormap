import { useEffect, useState, type ReactNode } from 'react';
import './server-wake.css';

const MAX_WAIT = 75_000;

export function ServerWakeGate({ onReady, children }: { onReady: () => void; children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'waking' | 'unavailable' | 'ready'>('checking');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (state === 'ready') return;
    let cancelled = false;
    let retry: number | undefined;
    let request: AbortController | undefined;
    const deadline = Date.now() + MAX_WAIT;
    const reveal = window.setTimeout(() => { if (!cancelled) setState('waking'); }, 1500);
    function ready() {
      if (cancelled) return;
      window.clearTimeout(reveal);
      setState('ready');
      onReady();
    }
    async function ping() {
      if (!navigator.onLine) { ready(); return; }
      request = new AbortController();
      try {
        const result = await fetch('/v1/health', {
          cache: 'no-store', signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
          headers: { Accept: 'application/json' },
        });
        if (result.ok && result.headers.get('content-type')?.includes('application/json')
          && (await result.json())?.status === 'up') { ready(); return; }
      } catch {
        // A cold service can close the request before it is ready.
      }
      if (cancelled) return;
      if (Date.now() >= deadline) { setState('unavailable'); return; }
      retry = window.setTimeout(() => void ping(), 3000);
    }
    void ping();
    return () => {
      cancelled = true;
      window.clearTimeout(reveal);
      window.clearTimeout(retry);
      request?.abort();
    };
    // Retries belong to the same startup attempt even when its visible state changes.
  }, [attempt, onReady]);

  if (state === 'ready') return children;
  return <main className="server-wake">
    <img src="/icons/transpormap-icon.svg" alt="" width="44" height="52" />
    <div role="status">
      <h1>{state === 'unavailable' ? 'El servidor aún no responde' : state === 'waking' ? 'Despertando el servidor' : 'Iniciando TransporMap'}</h1>
      {state === 'waking' && <p>La demo puede tardar alrededor de un minuto después de un período sin visitas.</p>}
      {state === 'unavailable' && <p>Comprueba tu conexión y vuelve a intentarlo.</p>}
    </div>
    {state === 'unavailable' && <button type="button" className="primary" onClick={() => { setState('checking'); setAttempt(value => value + 1); }}>Reintentar</button>}
  </main>;
}
