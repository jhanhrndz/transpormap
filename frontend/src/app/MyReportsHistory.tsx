import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, createAlertsApi, type Alert, type AlertPage } from '../api/alerts';
import { alertClosureLabel, CloseAlertAction } from '../alerts/AlertClosure';
import { useFeedback } from './Feedback';

type Props = {
  apiBaseUrl?: string;
  accessToken: string;
  transport?: typeof fetch;
  online: boolean;
  revision: number;
  onDenied: () => void;
  onAlertChanged: (alert: Alert) => void;
};

const statusLabels: Record<string, string> = { active: 'Activa', expired: 'Vencida', closed: 'Cerrada' };
const observationDate = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota',
});

export function MyReportsHistory({ apiBaseUrl, accessToken, transport, online, revision, onDenied, onAlertChanged }: Props) {
  const api = useMemo(() => apiBaseUrl ? createAlertsApi(apiBaseUrl, transport) : null, [apiBaseUrl, transport]);
  const notify = useFeedback();
  const [page, setPage] = useState<AlertPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const pagination = useRef<AbortController | null>(null);
  const token = useRef(accessToken);

  useEffect(() => { token.current = accessToken; }, [accessToken]);

  useEffect(() => {
    const request = new AbortController();
    setPage(null);
    setFailed(false);
    setLoadingMore(false);
    if (api && online) {
      void Promise.resolve().then(async () => {
        if (request.signal.aborted) return;
        const result = await api.myAlerts(token.current, undefined, request.signal);
        if (!request.signal.aborted) setPage(result);
      }).catch(error => {
        if (request.signal.aborted) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied();
        else setFailed(true);
      });
    }
    return () => {
      request.abort();
      pagination.current?.abort();
      pagination.current = null;
    };
  }, [api, online, revision, attempt, onDenied]);

  async function loadMore() {
    if (!api || !page?.nextCursor || pagination.current) return;
    const request = new AbortController();
    pagination.current = request;
    setLoadingMore(true);
    try {
      const next = await api.myAlerts(token.current, page.nextCursor, request.signal);
      if (request.signal.aborted) return;
      setPage(current => {
        if (!current) return current;
        const existing = new Set(current.items.map(item => item.id));
        return { ...next, items: [...current.items, ...next.items.filter(item => !existing.has(item.id))] };
      });
      if (!next.nextCursor) heading.current?.focus({ preventScroll: true });
    } catch (error) {
      if (request.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onDenied();
      else notify('error', 'No se pudieron cargar más reportes. Inténtalo de nuevo.');
    } finally {
      if (pagination.current === request) {
        pagination.current = null;
        setLoadingMore(false);
      }
    }
  }

  function applyAlert(alert: Alert) {
    setPage(current => current && { ...current, items: current.items.map(item => item.id === alert.id ? alert : item) });
    onAlertChanged(alert);
  }

  return <section className="personal-history" aria-labelledby="personal-history-title">
    <div className="section-heading">
      <div><p className="eyebrow">Tu actividad</p><h2 id="personal-history-title" tabIndex={-1} ref={heading}>Mis reportes</h2></div>
      {online && page && <span className="count-badge" aria-label="Total de reportes publicados">{page.total}</span>}
    </div>
    {!online ? <p className="empty">Conéctate a Internet para consultar tu historial de publicaciones.</p>
      : !api || failed ? <div className="empty">
        <p role="alert">No se pudo consultar tu historial de publicaciones.</p>
        {api && <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar historial</button>}
      </div>
      : !page ? <p role="status" className="empty">Cargando tus reportes…</p>
      : !page.items.length ? <p className="empty">Todavía no has publicado alertas.</p>
      : <ul className="alert-list">{page.items.map(alert => <li key={alert.id}>
        <article>
          <div className="personal-history-entry">
            <h3 tabIndex={-1}>{alert.title}</h3>
            <span className="status-pill">{alert.hidden ? 'Oculta' : statusLabels[alert.status] ?? 'Sin estado'}</span>
          </div>
          {alert.placeReference && <p className="meta">{alert.placeReference}</p>}
          <p>{alert.description}</p>
          <p className="meta">Observación: <time dateTime={alert.observedAt}>{observationDate.format(new Date(alert.observedAt))}</time></p>
          <div className="confirmation-counts"><span>Vigente: {alert.stillActiveCount ?? 0}</span>
            <span>No vigente: {alert.noLongerActiveCount ?? 0}</span></div>
          {alertClosureLabel(alert) && <p className="meta">{alertClosureLabel(alert)}</p>}
          {apiBaseUrl && <CloseAlertAction alert={alert} apiBaseUrl={apiBaseUrl} accessToken={accessToken}
            transport={transport} onChanged={applyAlert} onDenied={onDenied} />}
        </article>
      </li>)}</ul>}
    {online && page?.nextCursor && <button type="button" className="secondary" disabled={loadingMore} onClick={() => void loadMore()}>
      {loadingMore ? 'Cargando…' : 'Cargar más reportes'}
    </button>}
  </section>;
}
