import { useEffect, useId, useState, type ReactNode } from 'react';

type Props = {
  controls: ReactNode;
  children: ReactNode;
  publish: () => void;
};

export function AlertFeedLayout({ controls, children, publish }: Props) {
  const filtersId = useId();
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let lastScroll = window.scrollY;
    function update() {
      const position = Math.max(0, window.scrollY);
      const change = position - lastScroll;
      if (position < 12 || Math.abs(change) >= 12) {
        lastScroll = position;
        setHidden(position >= 40 && change > 0);
      }
    }
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  return <div className="alert-feed-layout">
    <aside className="feed-tools" data-collapsed={hidden && !expanded} aria-label="Controles de alertas">
      <header className="feed-mobile-title">
        <h1>Alertas</h1>
        <button type="button" className="cabina-button" aria-expanded={expanded} aria-controls={filtersId}
          onClick={() => setExpanded(value => !value)}>Filtros</button>
      </header>
      <button type="button" className="primary feed-publish" aria-haspopup="dialog" onClick={publish}>Publicar alerta</button>
      <div className="feed-filters" id={filtersId} data-expanded={expanded}>{controls}</div>
    </aside>
    <section className="feed panel cabina-feed" aria-labelledby="feed-title">
      <h2 id="feed-title">Publicaciones de la comunidad</h2>
      {children}
    </section>
  </div>;
}
