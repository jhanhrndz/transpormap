import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useDismissible } from './useDismissible';

type Props = {
  controls: ReactNode;
  children: ReactNode;
  publish: () => void;
};

export function AlertFeedLayout({ controls, children, publish }: Props) {
  const filtersId = useId();
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [compact, setCompact] = useState(false);
  const tools = useRef<HTMLElement>(null);
  const filterToggle = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback(() => {
    if (filterToggle.current?.getAttribute('aria-expanded') !== 'true') return;
    setExpanded(false);
    if (tools.current?.contains(document.activeElement)) filterToggle.current.focus({ preventScroll: true });
  }, []);
  useDismissible(tools, dismiss, true);

  useEffect(() => {
    let lastScroll = window.scrollY;
    function update() {
      const position = Math.max(0, window.scrollY);
      setCompact(previous => previous ? position > 24 : position > 100);
      const change = position - lastScroll;
      if (position < 12 || Math.abs(change) >= 12) {
        lastScroll = position;
        setHidden(position >= 40 && change > 0);
      }
    }
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  return <>
    <header className="feed-desktop-title" data-compact={compact}>
      <p className="context">Comunidad de transportistas · Colombia</p>
      <h1>Alertas</h1>
      <p>Revisa publicaciones, evidencia y confirmaciones de la comunidad.</p>
    </header>
    <div className="alert-feed-layout">
    <aside className="feed-tools" ref={tools} data-collapsed={hidden && !expanded} aria-label="Controles de alertas">
      <header className="feed-mobile-title">
        <h1>Alertas</h1>
        <button type="button" className="cabina-button" ref={filterToggle} aria-expanded={expanded} aria-controls={filtersId}
          onClick={() => setExpanded(value => !value)}>Filtros</button>
      </header>
      <button type="button" className="primary feed-publish" aria-haspopup="dialog" onClick={publish}>Publicar alerta</button>
      <div className="feed-filters" id={filtersId} data-expanded={expanded}>{controls}</div>
    </aside>
    <section className="feed panel cabina-feed" aria-labelledby="feed-title">
      <h2 id="feed-title">Publicaciones de la comunidad</h2>
      {children}
    </section>
    </div>
  </>;
}
