import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, type createAlertsApi, type HiddenModerationAlert, type ModerationAction, type ModerationDecisionSummary,
  type ModerationHistory, type ModerationIndicators, type ModerationPage, type SuspendedModerationAccount } from '../api/alerts';
import { useFeedback } from './Feedback';

export const registryLabels = { hidden: 'Alertas ocultas', suspended: 'Cuentas suspendidas', history: 'Historial' } as const;
export type RegistryPanel = keyof typeof registryLabels;
type Api = ReturnType<typeof createAlertsApi>;
type Access = { api: Api; token: string; onDenied: () => void };
type Restore = { action: 'RESTORE' | 'REACTIVATE'; id: string };
type RegistryAction = { title: string; success: string; reversalId?: string; restore?: Restore };
type Entry = {
  id: string;
  title: string;
  subtitle: string;
  summary?: ModerationDecisionSummary;
  reason?: string;
  date?: string | null;
  original?: ModerationDecisionSummary;
  reverted?: boolean;
  action?: RegistryAction;
};

const decisionLabels: Record<ModerationAction, string> = {
  HIDE: 'Alerta ocultada', RESTORE: 'Alerta restaurada', SUSPEND: 'Cuenta suspendida',
  REACTIVATE: 'Cuenta reactivada', DISMISS: 'Reporte descartado',
};
const date = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' });
const indicatorLabels: Record<keyof ModerationIndicators, string> = {
  openReports: 'Reportes abiertos', resolvedReports: 'Reportes resueltos',
  hiddenAlerts: 'Alertas ocultas', suspendedAccounts: 'Cuentas suspendidas',
};

function denied(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export function ModerationIndicatorsStrip({ api, token, revision, onDenied }: Access & { revision: number }) {
  const [stats, setStats] = useState<ModerationIndicators | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void api.moderationIndicators(token, controller.signal).then(value => {
      if (!controller.signal.aborted) setStats(value);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (denied(error)) onDenied();
      else { setStats(null); setFailed(true); }
    });
    return () => controller.abort();
  }, [api, token, revision, attempt, onDenied]);
  return <section className="moderation-indicators" aria-label="Indicadores de moderación">
    <dl>{(Object.keys(indicatorLabels) as (keyof ModerationIndicators)[]).map(key =>
      <div key={key}><dt>{indicatorLabels[key]}</dt><dd>{stats ? stats[key] : '—'}</dd></div>)}</dl>
    {failed && <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar indicadores</button>}
  </section>;
}

function hiddenEntry(item: HiddenModerationAlert): Entry {
  return { id: item.id, title: item.title, subtitle: [item.authorAlias, item.placeReference].filter(Boolean).join(' · '),
    date: item.hiddenAt, summary: item.latestDecision ?? undefined,
    action: { title: 'Restaurar alerta', success: 'Alerta restaurada.', reversalId: item.reversalDecisionId ?? undefined,
      restore: { action: 'RESTORE', id: item.id } } };
}

function suspendedEntry(item: SuspendedModerationAccount): Entry {
  return { id: item.id, title: item.alias, subtitle: item.email ?? '', date: item.suspendedAt, summary: item.latestDecision ?? undefined,
    action: { title: 'Reactivar cuenta', success: 'Cuenta reactivada.', reversalId: item.reversalDecisionId ?? undefined,
      restore: { action: 'REACTIVATE', id: item.id } } };
}

function historyEntry(item: ModerationHistory): Entry {
  return { id: item.id, title: decisionLabels[item.action], subtitle: item.targetLabel, date: item.createdAt,
    summary: item, reason: item.reason, original: item.reverses ?? undefined, reverted: item.reverted,
    action: item.reversible ? { title: 'Revertir decisión', success: 'Decisión revertida.', reversalId: item.id } : undefined };
}

export function ModerationRegistry({ panel, api, token, onDenied, onDecision }: Access & { panel: RegistryPanel; onDecision: () => void }) {
  const notify = useFeedback();
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<ModerationPage<Entry> | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [active, setActive] = useState<Entry | null>(null);
  const pendingPage = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async (cursor: string | undefined, signal: AbortSignal) => {
    if (panel === 'hidden') {
      const result = await api.hiddenModerationAlerts(token, search, cursor, signal);
      return { ...result, items: result.items.map(hiddenEntry) };
    }
    if (panel === 'suspended') {
      const result = await api.suspendedModerationAccounts(token, search, cursor, signal);
      return { ...result, items: result.items.map(suspendedEntry) };
    }
    const result = await api.moderationDecisions(token, search, cursor, signal);
    return { ...result, items: result.items.map(historyEntry) };
  }, [panel, api, token, search]);

  useEffect(() => {
    const request = new AbortController();
    setFailed(false);
    setPage(null);
    void load(undefined, request.signal).then(result => {
      if (!request.signal.aborted) setPage(result);
    }).catch(error => {
      if (request.signal.aborted) return;
      if (denied(error)) onDenied();
      else setFailed(true);
    });
    return () => {
      request.abort();
      pendingPage.current?.abort();
      pendingPage.current = null;
    };
  }, [load, revision, onDenied]);

  async function loadMore() {
    if (!page?.nextCursor || pendingPage.current) return;
    const controller = new AbortController();
    pendingPage.current = controller;
    setLoadingMore(true);
    try {
      const next = await load(page.nextCursor, controller.signal);
      if (!controller.signal.aborted) {
        setPage({ ...next, items: [...page.items, ...next.items] });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (denied(error)) onDenied();
      else notify('error', 'No se pudieron cargar más registros.');
    } finally {
      if (pendingPage.current === controller) pendingPage.current = null;
      setLoadingMore(false);
    }
  }

  async function save(action: RegistryAction, reason: string) {
    if (action.reversalId) await api.reverseModeration(token, action.reversalId, reason);
    else if (action.restore) await api.decideModeration(token, {
      action: action.restore.action, targetId: action.restore.id,
      targetType: action.restore.action === 'RESTORE' ? 'ALERT' : 'ACCOUNT', reason,
    });
  }

  function refresh() {
    setRevision(value => value + 1);
    onDecision();
  }

  return <>
    <form className="moderation-filters" role="search" aria-label={`Buscar en ${registryLabels[panel].toLowerCase()}`}
      onSubmit={event => { event.preventDefault(); setSearch(draft.trim()); }}>
      <label>Buscar<input type="search" name="moderationRegistrySearch" value={draft} maxLength={120}
        placeholder="Texto, alias o correo" onChange={event => setDraft(event.target.value)} /></label>
      <button type="submit" className="secondary">Buscar</button>
    </form>
    <section className="moderation-sheet" aria-labelledby="moderation-registry-title">
      <header className="moderation-sheet-head">
        <h3 id="moderation-registry-title" tabIndex={-1} ref={heading}>{registryLabels[panel]}</h3>
        {page && <p className="moderation-meta">{page.total} en la selección</p>}
      </header>
      {failed ? <div className="moderation-notice" role="alert"><p>No se pudo cargar el listado.</p>
        <button type="button" className="secondary" onClick={refresh}>Reintentar listado</button></div>
        : !page ? <div className="moderation-notice" role="status">Cargando…<span className="moderation-skeleton" aria-hidden="true" /></div>
        : page.items.length === 0 ? <p className="moderation-notice">No hay resultados para esta búsqueda.</p>
        : <ul className="moderation-cases moderation-registry">{page.items.map(entry =>
          <li key={entry.id}><RegistryEntry entry={entry} open={() => setActive(entry)} /></li>)}</ul>}
      {page?.nextCursor && <div className="moderation-notice">
        <button type="button" className="secondary" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? 'Cargando…' : 'Cargar más registros'}</button>
      </div>}
    </section>
    {active?.action && <ReasonDialog title={active.action.title} target={active.subtitle ? `${active.title} · ${active.subtitle}` : active.title}
      save={reason => save(active.action!, reason)} onCancel={() => { setActive(null); heading.current?.focus({ preventScroll: true }); }}
      onSuccess={() => { setActive(null); refresh(); heading.current?.focus({ preventScroll: true }); notify('success', active.action!.success); }}
      onDenied={onDenied} onConflict={refresh} />}
  </>;
}

function RegistryEntry({ entry, open }: { entry: Entry; open: () => void }) {
  const notify = useFeedback();
  async function copyId() {
    try { await navigator.clipboard.writeText(entry.id); notify('success', 'Identificador copiado.'); }
    catch { notify('error', 'No se pudo copiar el identificador. Puedes seleccionarlo manualmente.'); }
  }
  return <article className="moderation-registry-entry">
    <header>
      <div>
        {entry.date && <p className="moderation-meta"><time dateTime={entry.date}>{date.format(new Date(entry.date))}</time>
          {entry.summary && <> · {entry.summary.moderatorAlias}</>}</p>}
        <h4>{entry.title}</h4>
      </div>
      {entry.action && <button type="button" className="secondary" onClick={open}>{entry.action.title}</button>}
      {entry.reverted && <span className="moderation-stamp">Revertida</span>}
    </header>
    {entry.subtitle && <p>{entry.subtitle}</p>}
    {(entry.reason ?? entry.summary?.reason) && <p>{entry.reason ?? entry.summary?.reason}</p>}
    {entry.original && <p className="moderation-meta">Revierte «{decisionLabels[entry.original.action]}», registrada el{' '}
      <time dateTime={entry.original.createdAt}>{date.format(new Date(entry.original.createdAt))}</time> por {entry.original.moderatorAlias}.</p>}
    <details className="moderation-identifier">
      <summary>Identificador</summary>
      <code>{entry.id}</code> <button type="button" className="secondary" onClick={() => void copyId()}>Copiar ID</button>
    </details>
  </article>;
}

function ReasonDialog({ title, target, save, onCancel, onSuccess, onDenied, onConflict }: {
  title: string; target: string; save: (reason: string) => Promise<void>;
  onCancel: () => void; onSuccess: () => void; onDenied: () => void; onConflict: () => void;
}) {
  const heading = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [stale, setStale] = useState(false);
  const notify = useFeedback();

  useEffect(() => {
    if (!dialog.current || dialog.current.open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current.showModal();
    reasonInput.current?.focus();
  }, []);

  function cancel() {
    if (pending.current) return;
    dialog.current?.close();
    onCancel();
    if (!stale) opener.current?.focus({ preventScroll: true });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || stale || !reason.trim()) return;
    pending.current = true;
    setBusy(true);
    try {
      await save(reason.trim());
      dialog.current?.close();
      onSuccess();
    } catch (error) {
      if (denied(error)) { onDenied(); return; }
      if (error instanceof ApiError && error.status === 409) {
        setStale(true);
        onConflict();
        notify('error', error.detail ?? 'La decisión cambió. Consulta el registro actualizado.');
      } else notify('error', 'No se pudo registrar la decisión. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <dialog className="action-dialog moderation-reason-dialog" ref={dialog} aria-labelledby={heading} aria-describedby={description}
    onCancel={event => { event.preventDefault(); cancel(); }}>
    <form onSubmit={event => void submit(event)}>
      <h2 id={heading}>{title}</h2>
      <p id={description}>{target}</p>
      <label>Motivo obligatorio<textarea ref={reasonInput} name="reason" required maxLength={500} rows={3} disabled={busy}
        value={reason} onChange={event => setReason(event.target.value)} /></label>
      {stale && <p className="moderation-meta">La decisión cambió. Cierra este diálogo para ver el registro actualizado.</p>}
      <div className="action-dialog-buttons">
        <button type="button" className="secondary" disabled={busy} onClick={cancel}>Cancelar</button>
        <button type="submit" className="primary" disabled={busy || stale || !reason.trim()}>
          {busy ? 'Registrando…' : 'Registrar decisión'}</button>
      </div>
    </form>
  </dialog>;
}
