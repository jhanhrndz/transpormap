const relativeTime = new Intl.RelativeTimeFormat('es-CO', { numeric: 'auto' });

export function formatFeedTime(timestamp: string, now = Date.now()): string {
  const elapsed = now - Date.parse(timestamp);
  if (!Number.isFinite(elapsed)) return 'Hora no disponible';
  const minutes = Math.floor(Math.max(0, elapsed) / 60_000);
  if (minutes === 0) return 'Ahora';
  if (minutes < 60) return relativeTime.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relativeTime.format(-hours, 'hour');
  return relativeTime.format(-Math.floor(hours / 24), 'day');
}
