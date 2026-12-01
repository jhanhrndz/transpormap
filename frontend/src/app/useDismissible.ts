import { useEffect, type RefObject } from 'react';

export function useDismissible<T extends HTMLElement>(
  boundary: RefObject<T | null>,
  dismiss: (element: T) => void,
  dismissOnNavigation = false,
) {
  useEffect(() => {
    const current = boundary.current;
    if (!current) return;
    const element: T = current;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !element.contains(event.target)) dismiss(element);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) dismiss(element);
    }
    const navigate = () => dismiss(element);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    if (dismissOnNavigation) window.addEventListener('hashchange', navigate);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      if (dismissOnNavigation) window.removeEventListener('hashchange', navigate);
    };
  }, [boundary, dismiss, dismissOnNavigation]);
}
