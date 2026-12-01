import { useEffect, useId, useRef, type ReactNode } from 'react';
import './alert-details-dialog.css';

export function AlertDetailsDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const title = useId();
  const element = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = element.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    close.current?.focus();
  }, []);
  return <dialog className="alert-details cabina-feed" ref={element} aria-labelledby={title} onClose={onClose}>
    <header className="alert-details-header">
      <h2 id={title}>Detalle de alerta</h2>
      <button className="secondary" type="button" ref={close} onClick={() => element.current?.close()}>Cerrar</button>
    </header>
    {children}
  </dialog>;
}
