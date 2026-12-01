import { useRef, useState } from 'react';
import { ApiError, createAlertsApi, type Alert } from '../api/alerts';
import { ConfirmationDialog, useFeedback } from '../app/Feedback';

export function alertClosureLabel(alert: Alert) {
  if (alert.status !== 'closed' || alert.hidden) return null;
  if (alert.closureReason === 'author_closed') return 'Cerrada por quien la publicó.';
  if (alert.closureReason === 'admin_closed') return 'Cerrada por moderación.';
  return null;
}

export function CloseAlertAction({ alert, apiBaseUrl, accessToken, transport, onChanged, onDenied }: {
  alert: Alert;
  apiBaseUrl: string;
  accessToken: string;
  transport?: typeof fetch;
  onChanged: (alert: Alert) => void;
  onDenied: () => void;
}) {
  const notify = useFeedback();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);

  async function closeAlert() {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    const opener = trigger.current;
    const heading = opener?.closest('article')?.querySelector<HTMLHeadingElement>('h3');
    const workspace = opener?.closest<HTMLElement>('#workspace-content');
    const api = createAlertsApi(apiBaseUrl, transport);
    function apply(updated: Alert) {
      const restoreFocus = document.activeElement === opener;
      onChanged(updated);
      if (restoreFocus) requestAnimationFrame(() => {
        if (document.activeElement !== opener && document.activeElement !== document.body) return;
        (heading?.isConnected ? heading : workspace)?.focus({ preventScroll: true });
      });
    }
    try {
      apply(await api.closeAlert(accessToken, alert.id));
      notify('success', 'Alerta cerrada.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) { onDenied(); return; }
      if (error instanceof ApiError && error.status === 403) {
        notify('error', 'Tu cuenta no puede cerrar esta alerta.');
      } else if (error instanceof ApiError && error.status === 409) {
        const latest = await api.detail(accessToken, alert.id).catch(() => null);
        if (latest) apply(latest);
        notify('error', error.detail ?? 'La alerta ya no se puede cerrar.');
      } else {
        notify('error', 'No se pudo confirmar el cierre. Revisa la conexión y vuelve a intentarlo.');
      }
    } finally { writing.current = false; setBusy(false); }
  }

  if (alert.status !== 'active' || alert.hidden) return null;
  return <>
    <button type="button" className="secondary alert-close-action" ref={trigger} aria-haspopup="dialog"
      aria-busy={busy} aria-disabled={busy} onClick={() => { if (!writing.current) setConfirming(true); }}>
      {busy ? 'Cerrando…' : 'Cerrar alerta'}
    </button>
    {confirming && <ConfirmationDialog onClose={() => setConfirming(false)} confirmation={{
      title: 'Cerrar alerta', description: `«${alert.title}» dejará de mostrarse como vigente. El cierre queda en el historial y no se puede deshacer.`,
      confirmText: 'Confirmar cierre', confirm: () => void closeAlert(),
    }} />}
  </>;
}
