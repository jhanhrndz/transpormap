import { useEffect, useState } from 'react';
import { ApiError, createAlertsApi, type AlertBounds, type AlertCorridor, type AlertFilters, type AlertPoint, type MapAlerts } from '../api/alerts';

type Query = {
  enabled: boolean;
  baseUrl?: string;
  transport?: typeof fetch;
  token: string;
  bounds: AlertBounds | null;
  filters: AlertFilters;
  center: AlertPoint | null;
  corridor: AlertCorridor | null;
  version: number;
  onDenied: () => void;
};

export function useMapAlerts({ enabled, baseUrl, transport, token, bounds, filters, center, corridor, version, onDenied }: Query) {
  const scope = JSON.stringify([baseUrl, filters, center, corridor]);
  const [snapshot, setSnapshot] = useState<{ scope: string; result: MapAlerts } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    if (!enabled || !baseUrl || !bounds) return;
    let active = true;
    const controller = new AbortController();
    setState('loading');
    const timer = window.setTimeout(() => {
      void createAlertsApi(baseUrl, transport).map(token, bounds, filters, {
        center: center ?? undefined, corridor: corridor ?? undefined,
      }, controller.signal).then(next => {
        if (!active) return;
        setSnapshot({ scope, result: next });
        setState('ready');
      }).catch(error => {
        if (!active) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          setSnapshot(null);
          onDenied();
        }
        setState('error');
      });
    }, 140);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [enabled, baseUrl, transport, token, bounds, filters, center, corridor, scope, version, onDenied]);
  return { result: snapshot?.scope === scope ? snapshot.result : null, state };
}
