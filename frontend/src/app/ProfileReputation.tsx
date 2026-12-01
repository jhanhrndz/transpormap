import { useEffect, useState } from 'react';
import { ApiError, createAlertsApi } from '../api/alerts';

export function ProfileReputation({ apiBaseUrl, accessToken, transport, online, onDenied }: {
  apiBaseUrl?: string;
  accessToken: string;
  transport?: typeof fetch;
  online: boolean;
  onDenied: () => void;
}) {
  const [count, setCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setCount(null);
    setFailed(false);
    if (!online || !apiBaseUrl) return;
    const request = new AbortController();
    void Promise.resolve().then(async () => {
      if (request.signal.aborted) return;
      const result = await createAlertsApi(apiBaseUrl, transport).reputation(accessToken, request.signal);
      if (!request.signal.aborted) setCount(result);
    }).catch(error => {
      if (request.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied();
      else setFailed(true);
    });
    return () => request.abort();
  }, [apiBaseUrl, accessToken, transport, attempt, online, onDenied]);

  return <section className="profile-reputation" aria-labelledby="profile-reputation-title">
    <h2 id="profile-reputation-title">Reputación comunitaria</h2>
    {!online ? <p>Conéctate a Internet para consultar tu reputación.</p>
      : failed || !apiBaseUrl ? <><p role="alert">No se pudo consultar la reputación.</p>
        {apiBaseUrl && <button type="button" className="secondary" onClick={() => setAttempt(previous => previous + 1)}>Reintentar</button>}
      </> : count === null ? <p role="status">Consultando reputación…</p>
      : <p><strong>{count}</strong> {count === 1 ? 'alerta confirmada' : 'alertas confirmadas'} por la comunidad</p>}
  </section>;
}
