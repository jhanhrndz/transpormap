import type { Alert } from '../api/alerts';

export function mapPoints(alerts: Alert[]) {
  return alerts.flatMap(alert => {
    const p = alert.location;
    if (!p || !Number.isFinite(p.latitude) || !Number.isFinite(p.longitude) || p.latitude < -90 || p.latitude > 90 || p.longitude < -180 || p.longitude > 180) return [];
    return [{ id: alert.id, title: alert.title, severity: alert.severity ?? 'unknown', latitude: p.latitude, longitude: p.longitude }];
  });
}
