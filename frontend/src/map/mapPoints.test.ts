import { expect, test } from 'vitest';
import { mapPoints } from './mapPoints';
import type { Alert } from '../api/alerts';

test('keeps the list identity and coordinates for valid map markers only', () => {
  const base = { title: 'Alerta', description: 'Descripción', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', status: 'active', authorAlias: 'Conductor' };
  const alerts: Alert[] = [
    { ...base, id: 'first', location: { latitude: 10, longitude: -74 } },
    { ...base, id: 'missing' },
    { ...base, id: 'invalid', location: { latitude: 91, longitude: 0 } },
  ];
  expect(mapPoints(alerts)).toEqual([{ id: 'first', title: 'Alerta', severity: 'unknown', latitude: 10, longitude: -74 }]);
});
