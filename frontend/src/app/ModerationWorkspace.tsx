import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertCard } from '../alerts/AlertCard';
import { ApiError, createAlertsApi, type ModerationAction, type ModerationDetail, type ModerationPage,
  type ModerationQueueAction, type ModerationQueueState, type ModerationReport } from '../api/alerts';
import { ConfirmationDialog, useFeedback, type Confirmation } from './Feedback';
import { ModerationIndicatorsStrip, ModerationRegistry, registryLabels, type RegistryPanel } from './ModerationRegistry';
import './moderation.css';

const choices: ModerationQueueAction[] = ['HIDE', 'SUSPEND', 'DISMISS'];
const actions: Record<ModerationAction, string> = {
  HIDE: 'Ocultar alerta', SUSPEND: 'Suspender cuenta', DISMISS: 'Descartar reporte',
  RESTORE: 'Restaurar alerta', REACTIVATE: 'Reactivar cuenta',
};
const results: Record<ModerationAction, string> = {
  HIDE: 'Alerta ocultada', SUSPEND: 'Cuenta suspendida', DISMISS: 'Reporte descartado',
  RESTORE: 'Alerta restaurada', REACTIVATE: 'Cuenta reactivada',
};
const impacts: Record<ModerationQueueAction, string> = {
  HIDE: 'La publicación dejará de aparecer para la comunidad.',
  SUSPEND: 'La cuenta perderá acceso y se revocarán sus sesiones.',
  DISMISS: 'El reporte se cerrará sin cambiar la publicación ni la cuenta.',
};
const date = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' });

function actionLabel(action: ModerationQueueAction, report: ModerationReport) {
  return action === 'SUSPEND' && report.target.type === 'ALERT' ? 'Suspender autor' : actions[action];
}

function reportStatus(report: ModerationReport) {
  if (report.status === 'resolved') return 'Resuelto';
  if (report.status === 'dismissed') return 'Descartado';
  return report.target.type === 'ALERT' ? 'Reporte de alerta' : 'Reporte de cuenta';
}

function requestDenied(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

type Props = { apiBaseUrl: string; accessToken: string; transport?: typeof fetch; onDenied: () => void; onDecision: () => void };

export function ModerationWorkspace({ apiBaseUrl, accessToken, transport, onDenied, onDecision }: Props) {
  const [panel, setPanel] = useState<'queue' | RegistryPanel>('queue');
  const [revision, setRevision] = useState(0);
  const decisionChanged = useCallback(() => {
    setRevision(current => current + 1);
    onDecision();
  }, [onDecision]);
  const api = useMemo(() => createAlertsApi(apiBaseUrl, transport), [apiBaseUrl, transport]);

  return <section className="moderation-workspace" aria-labelledby="moderation-title">
    <h2 id="moderation-title">Panel de moderación</h2>
    <nav className="moderation-navigation" aria-label="Secciones de moderación">
      <button type="button" aria-current={panel === 'queue' ? 'page' : undefined} onClick={() => setPanel('queue')}>Cola de reportes</button>
      {(Object.keys(registryLabels) as RegistryPanel[]).map(key =>
        <button type="button" key={key} aria-current={panel === key ? 'page' : undefined}
          onClick={() => setPanel(key)}>{registryLabels[key]}</button>)}
    </nav>
    <ModerationIndicatorsStrip api={api} token={accessToken} revision={revision} onDenied={onDenied} />
    {panel === 'queue'
      ? <ModerationQueue {...{ apiBaseUrl, accessToken, transport, onDenied }} onDecision={decisionChanged} />
      : <ModerationRegistry key={panel} panel={panel} api={api} token={accessToken} onDenied={onDenied}
        onDecision={decisionChanged} />}
  </section>;
}

function ModerationQueue({ apiBaseUrl, accessToken, transport, onDenied, onDecision }: Props) {
  const api = useMemo(() => createAlertsApi(apiBaseUrl, transport), [apiBaseUrl, transport]);
  const notify = useFeedback();
  const [state, setState] = useState<ModerationQueueState>('open');
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<ModerationPage | null>(null);
  const [queueError, setQueueError] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [detail, setDetail] = useState<ModerationDetail | null>(null);
  const [detailError, setDetailError] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [version, setVersion] = useState(0);
  const [detailVersion, setDetailVersion] = useState(0);
  const inFlight = useRef(false);
  const moreRequest = useRef<AbortController | null>(null);
  const keepSelection = useRef(false);
  const preferredSelection = useRef<string | null>(null);
  const focusDetail = useRef(false);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setPage(null);
    setQueueError(false);
    void api.moderationReports(accessToken, state, search, undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setPage(result);
      const preferred = preferredSelection.current;
      preferredSelection.current = null;
      setSelection(current => {
        if (current && (keepSelection.current || result.items.some(item => item.id === current))) return current;
        return result.items.find(item => item.id === preferred)?.id ?? result.items[0]?.id ?? null;
      });
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (requestDenied(error)) onDenied();
      else setQueueError(true);
    });
    return () => {
      controller.abort();
      moreRequest.current?.abort();
      moreRequest.current = null;
    };
  }, [api, accessToken, state, search, version, onDenied]);

  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    setDetail(null);
    setDetailError(false);
    void api.moderationReport(accessToken, selection, controller.signal).then(result => {
      if (!controller.signal.aborted) setDetail(result);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (requestDenied(error)) onDenied();
      else setDetailError(true);
    });
    return () => controller.abort();
  }, [api, accessToken, selection, detailVersion, onDenied]);

  useEffect(() => {
    if (!focusDetail.current) return;
    const heading = detail?.report.id === selection ? detailHeading.current
      : (!selection && page?.items.length === 0) || detailError || queueError ? listHeading.current : null;
    if (!heading) return;
    focusDetail.current = false;
    heading.focus();
  }, [detail, page, selection, detailError, queueError]);

  const currentDetail = detail?.report.id === selection ? detail : null;

  function select(id: string) {
    if (id === selection) { detailHeading.current?.focus(); return; }
    keepSelection.current = false;
    focusDetail.current = true;
    setReason('');
    setSelection(id);
  }

  function changeFilter(next: ModerationQueueState, query: string) {
    if (next === state && query === search) return;
    keepSelection.current = false;
    setReason('');
    setSelection(null);
    setState(next);
    setSearch(query);
  }

  async function loadMore() {
    if (!page?.nextCursor || moreRequest.current) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoadingMore(true);
    try {
      const result = await api.moderationReports(accessToken, state, search, page.nextCursor, controller.signal);
      if (controller.signal.aborted) return;
      setPage(current => current ? { ...result, items: [...current.items, ...result.items] } : current);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (requestDenied(error)) onDenied();
      else notify('error', 'No se pudieron cargar más reportes.');
    } finally {
      if (moreRequest.current === controller) moreRequest.current = null;
      setLoadingMore(false);
    }
  }

  async function decide(report: ModerationReport, action: ModerationQueueAction, motive: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const isSuspension = action === 'SUSPEND';
    try {
      await api.decideModeration(accessToken, { reportId: report.id, reason: motive, action,
        targetType: isSuspension ? 'ACCOUNT' : report.target.type,
        targetId: isSuspension ? report.target.ownerId : report.target.id });
      const rows = page?.items ?? [];
      const index = rows.findIndex(row => row.id === report.id);
      preferredSelection.current = rows[index + 1]?.id ?? rows.find(row => row.id !== report.id)?.id ?? null;
      keepSelection.current = false;
      focusDetail.current = true;
      setReason('');
      setSelection(null);
      setVersion(value => value + 1);
      onDecision();
      notify('success', `${results[action]}.`);
    } catch (error) {
      if (requestDenied(error)) { onDenied(); return; }
      if (error instanceof ApiError && error.status === 409) {
        keepSelection.current = true;
        focusDetail.current = true;
        setVersion(value => value + 1);
        setDetailVersion(value => value + 1);
        notify('error', error.detail ?? 'El reporte cambió. Consulta el estado actualizado.');
      } else notify('error', 'No se pudo confirmar la decisión. Revisa el reporte antes de volver a intentar.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function confirm(action: ModerationQueueAction) {
    if (!currentDetail?.allowedActions.includes(action) || !reason.trim() || busy) return;
    const report = currentDetail.report;
    const motive = reason.trim();
    setConfirmation({ title: actionLabel(action, report), description: impacts[action],
      confirmText: 'Confirmar decisión', confirm: () => void decide(report, action, motive) });
  }

  function searchQueue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    changeFilter(state, draftSearch.trim());
  }

  return <>
    <div className="moderation-toolbar">
      <button type="button" className="secondary" disabled={busy || (!page && !queueError)}
        onClick={() => { setVersion(value => value + 1); setDetailVersion(value => value + 1); }}>Actualizar cola</button>
    </div>
    <form className="moderation-filters" role="search" aria-label="Buscar reportes" onSubmit={searchQueue}>
      <label>Buscar<input type="search" name="moderationSearch" value={draftSearch} maxLength={120}
        placeholder="Texto, alias o correo" disabled={busy} onChange={event => setDraftSearch(event.target.value)} /></label>
      <button type="submit" className="secondary" disabled={busy}>Buscar</button>
      <label>Estado<select name="moderationState" value={state} disabled={busy}
        onChange={event => changeFilter(event.target.value === 'resolved' ? 'resolved' : 'open', search)}>
        <option value="open">Abiertos</option><option value="resolved">Resueltos</option>
      </select></label>
    </form>
    <div className="moderation-desk">
      <section className="moderation-sheet" aria-labelledby="moderation-list-title">
        <header className="moderation-sheet-head">
          <h3 id="moderation-list-title" tabIndex={-1} ref={listHeading}>Reportes {state === 'open' ? 'abiertos' : 'resueltos'}</h3>
          {page && <p className="moderation-meta">{page.total} en la selección</p>}
        </header>
        {queueError ? <div className="moderation-notice" role="alert">No se pudo cargar la cola de moderación.</div>
          : !page ? <div className="moderation-notice" role="status">Cargando reportes…<span className="moderation-skeleton" aria-hidden="true" /></div>
          : page.items.length === 0 ? <div className="moderation-notice">No hay reportes que coincidan con estos filtros.</div>
          : <ul className="moderation-cases">{page.items.map(report => <li key={report.id}>
            <button type="button" className="moderation-case" aria-pressed={report.id === selection} disabled={busy} onClick={() => select(report.id)}>
              <small className="moderation-stamp">{date.format(new Date(report.createdAt))} · {reportStatus(report)}</small>
              <strong>{report.targetLabel}</strong><span className="moderation-meta">{report.reporterAlias}</span>
            </button>
          </li>)}</ul>}
        {page?.nextCursor && <div className="moderation-notice"><button type="button" className="secondary" disabled={busy || loadingMore}
          onClick={() => void loadMore()}>{loadingMore ? 'Cargando…' : 'Cargar más reportes'}</button></div>}
      </section>
      <section className="moderation-sheet moderation-detail" aria-labelledby="moderation-detail-title">
        <h3 id="moderation-detail-title" tabIndex={-1} ref={detailHeading}>Detalle del reporte</h3>
        {detailError && selection ? <div role="alert"><p>No se pudo cargar el detalle.</p>
          <button type="button" className="secondary" onClick={() => setDetailVersion(value => value + 1)}>Reintentar detalle</button></div>
          : currentDetail ? <ReportDetail detail={currentDetail} reason={reason} setReason={setReason} confirm={confirm} busy={busy}
            media={{ baseUrl: apiBaseUrl, accessToken, transport, onDenied }} />
          : <p className="moderation-meta" role="status">{selection ? 'Cargando detalle…' : 'Selecciona un reporte para revisarlo.'}</p>}
      </section>
    </div>
    {confirmation && <ConfirmationDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />}
  </>;
}

type DetailProps = {
  detail: ModerationDetail; reason: string; setReason: (value: string) => void; confirm: (action: ModerationQueueAction) => void;
  busy: boolean; media: NonNullable<React.ComponentProps<typeof AlertCard>['media']>;
};

function ReportDetail({ detail, reason, setReason, confirm, busy, media }: DetailProps) {
  const help = useId();
  const notify = useFeedback();
  const { report, owner, alert, decision, allowedActions } = detail;
  const blocked = owner?.role === 'ADMIN' ? 'Las cuentas de moderación están protegidas frente a la suspensión.'
    : owner?.state === 'SUSPENDED' ? 'La cuenta ya está suspendida.' : null;
  async function copyId() {
    try { await navigator.clipboard.writeText(report.id); notify('success', 'Identificador copiado.'); }
    catch { notify('error', 'No se pudo copiar el identificador. Puedes seleccionarlo manualmente.'); }
  }
  return <>
    {alert ? <AlertCard alert={alert} media={media} />
      : <p className="moderation-target"><strong>{report.targetLabel}</strong></p>}
    <dl className="moderation-facts">
      <dt>{report.target.type === 'ALERT' ? 'Autor de alerta' : 'Cuenta reportada'}</dt><dd>{owner?.alias ?? 'Cuenta no disponible'}</dd>
      <dt>Reportado por</dt><dd>{report.reporterAlias}</dd>
      <dt>Motivo del reporte</dt><dd>{report.reason}</dd>
    </dl>
    <details className="moderation-identifier">
      <summary>Identificador del reporte</summary>
      <code>{report.id}</code> <button type="button" className="secondary" onClick={() => void copyId()}>Copiar ID</button>
    </details>
    {report.status !== 'open' ? <section className="moderation-decision">
      <h4>Resolución</h4>
      {decision ? <><strong>{results[decision.action]}</strong><p>{decision.reason}</p>
        <p className="moderation-meta">{decision.moderatorAlias} · <time dateTime={decision.createdAt}>{date.format(new Date(decision.createdAt))}</time></p></>
        : <p>El reporte está cerrado.</p>}
    </section> : <section className="moderation-decision">
      <h4>Registrar decisión</h4>
      <label>Motivo de moderación<textarea name="moderationReason" rows={3} maxLength={500} required value={reason}
        disabled={busy} aria-describedby={help} onChange={event => setReason(event.target.value)} /></label>
      <p id={help} className="moderation-meta">{reason.trim() ? 'El motivo quedará en el historial.' : 'Escribe un motivo para habilitar las acciones.'}</p>
      <div className="moderation-actions">{choices.filter(action => action !== 'HIDE' || report.target.type === 'ALERT').map(action =>
        <button className={action === 'HIDE' ? 'primary' : 'secondary'} type="button" key={action}
          disabled={!allowedActions.includes(action) || !reason.trim() || busy} onClick={() => confirm(action)}>{actionLabel(action, report)}</button>)}</div>
      {busy && <p role="status">Registrando decisión…</p>}
      {blocked && <p className="moderation-meta">{blocked}</p>}
    </section>}
  </>;
}
