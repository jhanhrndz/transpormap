import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './feedback.css';

type Kind = 'success' | 'error';
type Toast = { id: number; kind: Kind; text: string };
type Feedback = (kind: Kind, text: string) => void;
type PauseSource = 'pointer' | 'focus';
const FeedbackContext = createContext<Feedback>(() => {});
const durations = { success: 5000, error: 10000 };

export function useFeedback() { return useContext(FeedbackContext); }

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const count = useRef(0);
  const notify = useCallback<Feedback>((kind, text) => {
    const id = ++count.current;
    setToasts(current => [...current, { id, kind, text }]);
  }, []);
  const remove = useCallback((id: number) => {
    setToasts(current => current.filter(toast => toast.id !== id));
  }, []);
  return <FeedbackContext value={notify}>
    {children}
    <ToastStack toasts={toasts} remove={remove} />
  </FeedbackContext>;
}

function ToastStack({ toasts, remove }: { toasts: Toast[]; remove: (id: number) => void }) {
  const [host] = useState(() => typeof document === 'undefined' ? null : document.createElement('div'));
  useEffect(() => {
    if (!host) return;
    // Native modal dialogs make the rest of the page inert, including live regions.
    const update = () => {
      const modal = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog:modal')).at(-1);
      const container = modal ?? document.body;
      if (host.parentNode !== container) container.append(host);
    };
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    update();
    return () => { observer.disconnect(); host.remove(); };
  }, [host]);
  return host ? createPortal(<div className="toast-stack" aria-live="polite" aria-relevant="additions text">
    {toasts.map(toast => <TimedToast key={toast.id} toast={toast} remove={remove} />)}
  </div>, host) : null;
}

function TimedToast({ toast, remove }: { toast: Toast; remove: (id: number) => void }) {
  const [paused, setPaused] = useState<PauseSource[]>([]);
  const remaining = useRef(durations[toast.kind]);
  const lastFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (paused.length) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => remove(toast.id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [paused, remove, toast.id]);
  function pause(source: PauseSource, active: boolean) {
    setPaused(current => active ? (current.includes(source) ? current : [...current, source]) : current.filter(entry => entry !== source));
  }
  return <div className="toast" data-kind={toast.kind} onMouseEnter={() => pause('pointer', true)} onMouseLeave={() => pause('pointer', false)}
    onFocus={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget instanceof HTMLElement) lastFocus.current = event.relatedTarget;
      pause('focus', true);
    }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) pause('focus', false); }}>
    <p role={toast.kind === 'error' ? 'alert' : 'status'}>{toast.text}</p>
    <button className="toast-close" type="button" aria-label="Cerrar aviso" onClick={event => {
      if (event.currentTarget === document.activeElement && lastFocus.current?.isConnected) lastFocus.current.focus({ preventScroll: true });
      remove(toast.id);
    }}>×</button>
  </div>;
}

export type Confirmation = { title: string; description: string; confirmText: string; confirm: () => void };

export function ConfirmationDialog({ confirmation, onClose }: { confirmation: Confirmation; onClose: () => void }) {
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!dialog.current || dialog.current.open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current.showModal();
    cancel.current?.focus();
  }, []);
  function close() {
    dialog.current?.close();
    opener.current?.focus({ preventScroll: true });
    onClose();
  }
  return <dialog ref={dialog} className="action-dialog" aria-labelledby={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id={title}>{confirmation.title}</h2>
    <p id={description}>{confirmation.description}</p>
    <div className="action-dialog-buttons">
      <button ref={cancel} type="button" className="secondary" onClick={close}>Cancelar</button>
      <button type="button" className="primary" onClick={() => { close(); confirmation.confirm(); }}>{confirmation.confirmText}</button>
    </div>
  </dialog>;
}
