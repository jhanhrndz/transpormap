import type { ReactNode } from 'react';
import type { Alert } from '../api/alerts';
import { alertClosureLabel } from './AlertClosure';
import { FeedPhoto } from './FeedPhoto';
import { formatFeedTime } from './feedTime';

const categories: Record<string, string> = {
  poor_road: 'Vía en mal estado', full_closure: 'Cierre total', partial_closure: 'Cierre parcial',
  accident: 'Accidente', landslide_flood: 'Derrumbe o inundación', roadworks: 'Obras', freight_restriction: 'Restricción de carga',
};
const impacts: Record<string, string> = { open: 'Vía abierta', partial: 'Paso parcial', closed: 'Vía cerrada' };
const severities: Record<string, string> = { low: 'Baja', medium: 'Media', high: 'Alta' };
const statuses: Record<string, string> = { active: 'Vigente', expired: 'Vencida', closed: 'Cerrada' };

function count(value?: number) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : '—';
}

export function AlertCard({ alert, media, children }: {
  alert: Alert;
  media?: { baseUrl: string; accessToken: string; transport?: typeof fetch; onDenied: () => void };
  children?: ReactNode;
}) {
  const initials = alert.authorAlias.trim().split(/\s+/).slice(0, 2)
    .map(name => Array.from(name)[0]?.toLocaleUpperCase('es-CO')).join('');
  const closure = alertClosureLabel(alert);
  return <article className="alert-post">
    <header className="post-author">
      <span className="post-avatar" aria-hidden="true">{initials}</span>
      <div><strong>{alert.authorAlias}</strong><time dateTime={alert.observedAt} title={new Date(alert.observedAt).toLocaleString('es-CO')}>{formatFeedTime(alert.observedAt)}</time></div>
      <span className={`post-status is-${alert.hidden ? 'closed' : alert.status}`}>
        {alert.hidden ? 'Oculta · solo moderación' : statuses[alert.status] ?? 'Estado por confirmar'}
      </span>
    </header>
    <div className="post-tags">
      <span>{categories[alert.category] ?? 'Novedad vial'}</span>
      <span className="post-impact">{impacts[alert.impact ?? ''] ?? 'Impacto por confirmar'}</span>
      <span>Severidad: {severities[alert.severity ?? ''] ?? 'Por confirmar'}</span>
    </div>
    <div className="post-body">
      <h3 tabIndex={-1}>{alert.title}</h3>
      {alert.placeReference && <p className="post-reference">Referencia del lugar: {alert.placeReference}</p>}
      <p>{alert.description}</p>
      {closure && <p className="post-reference">{closure}</p>}
    </div>
    {alert.photoStatus === 'available' && media && <FeedPhoto title={alert.title} alertId={alert.id} {...media} />}
    <footer className="post-footer">
      <div className="post-validation">
        <strong>Confirmación de la comunidad</strong>
        <div className="confirmation-counts">
          <span><b>{count(alert.stillActiveCount)}</b> la reportan vigente</span>
          <span><b>{count(alert.noLongerActiveCount)}</b> la reportan superada</span>
        </div>
      </div>
      {children}
    </footer>
  </article>;
}
