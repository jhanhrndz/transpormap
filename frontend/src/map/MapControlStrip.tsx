import { useCallback, useId, useRef, useState, type ReactNode } from 'react';
import { useDismissible } from '../app/useDismissible';
import './map-control-strip.css';

type Props = {
  summary: string;
  onPublish: () => void;
  children: ReactNode;
};

export function MapControlStrip({ summary, onPublish, children }: Props) {
  const [expanded, setExpanded] = useState(false);
  const filterId = useId();
  const region = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback((element: HTMLDivElement) => {
    if (toggle.current?.getAttribute('aria-expanded') !== 'true') return;
    setExpanded(false);
    if (element.contains(document.activeElement) && toggle.current.offsetWidth > 0) {
      toggle.current.focus({ preventScroll: true });
    }
  }, []);
  useDismissible(region, dismiss);

  return <div className="map-control-strip" ref={region}>
    <div className="map-heading">
      <h1 id="map-workspace-title">Mapa de alertas</h1>
      <p>{summary}</p>
    </div>
    <button className="secondary map-filter-toggle" type="button" ref={toggle} aria-expanded={expanded}
      aria-controls={filterId} onClick={() => setExpanded(value => !value)}>Filtros</button>
    <div className="map-filter-bar" id={filterId} data-expanded={expanded}>{children}</div>
    <button className="primary map-publish-button" type="button" aria-haspopup="dialog"
      onClick={onPublish}>Publicar alerta</button>
  </div>;
}
