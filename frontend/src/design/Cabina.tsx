import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { useId } from 'react';
import './cabina.css';

export function CabinaPanel({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return <section className="cabina-panel" aria-labelledby={labelledBy}>{children}</section>;
}

export function CabinaButton({ variant = 'secondary', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary';
}) {
  return <button {...props} className="cabina-button" type={type} data-variant={variant} />;
}

export function CabinaField({ label, hint, id, ...props }: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
}) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = fieldId + '-hint';
  return <div className="cabina-field">
    <label htmlFor={fieldId}>{label}</label>
    <input {...props} id={fieldId} aria-describedby={hint ? hintId : props['aria-describedby']} />
    {hint && <small id={hintId}>{hint}</small>}
  </div>;
}

export function CabinaStatus({ state, children, skeleton = false }: {
  state: 'loading' | 'empty' | 'error' | 'success';
  children: ReactNode;
  skeleton?: boolean;
}) {
  return <div className="cabina-status" data-state={state} role={state === 'error' ? 'alert' : 'status'}>
    <span>{children}</span>
    {skeleton && <div aria-hidden="true"><span className="cabina-skeleton" /><span className="cabina-skeleton" /></div>}
  </div>;
}
