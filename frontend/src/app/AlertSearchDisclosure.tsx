import { useCallback, useRef, type ReactNode } from 'react';
import { useDismissible } from './useDismissible';

export function AlertSearchDisclosure({ map, children }: { map?: boolean; children: ReactNode }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const dismiss = useCallback((details: HTMLDetailsElement) => {
    if (!details.open) return;
    if (details.contains(document.activeElement)) details.querySelector('summary')?.focus({ preventScroll: true });
    details.open = false;
  }, []);
  useDismissible(disclosure, dismiss, true);
  return <details ref={disclosure} className={map ? 'search-tools map-search-tools' : 'search-tools'}>
    <summary>Buscar por cercanía o trayecto</summary>
    {children}
  </details>;
}
