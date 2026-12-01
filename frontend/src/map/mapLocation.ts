import { colombiaOutline } from './colombiaOutline';
import type { LocationPoint } from './AlertLocationPicker';
import type { AlertCorridor } from '../api/alerts';

export const colombiaCenter: LocationPoint = { latitude: 4.7, longitude: -74.1 };
export const colombiaExtent = [{ latitude: -4.3, longitude: -82 }, { latitude: 13.6, longitude: -66.8 }] as const;
export const mapViewStorageKey = 'transpormap-map-view';
export type MapView = LocationPoint & { zoom: number };
export type MapViewTarget = { kind: 'colombia' } | { kind: 'nearby'; center: LocationPoint }
  | { kind: 'corridor'; corridor: AlertCorridor };

export function withinColombiaView({ latitude, longitude }: LocationPoint) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -4.3 && latitude <= 13.6 && longitude >= -82 && longitude <= -66.8;
}

// The server validates publications using the more detailed Natural Earth geometry.
export function withinColombiaOutline(point: LocationPoint) {
  if (!withinColombiaView(point)) return false;
  return colombiaOutline.some(ring => {
    let inside = false;
    let [previousLat, previousLon] = ring[ring.length - 1];
    for (const [lat, lon] of ring) {
      if ((lat > point.latitude) !== (previousLat > point.latitude)
        && point.longitude < (previousLon - lon) * (point.latitude - lat) / (previousLat - lat) + lon) inside = !inside;
      [previousLat, previousLon] = [lat, lon];
    }
    return inside;
  });
}

export async function devicePosition(alreadyGranted: boolean): Promise<LocationPoint | null> {
  if (alreadyGranted) {
    try {
      if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return null;
    } catch { return null; }
  }
  const result = await locateDevice(alreadyGranted);
  return 'point' in result ? result.point : null;
}

export function locateDevice(alreadyGranted = false): Promise<{ point: LocationPoint } | { failure: 'denied' | 'timeout' | 'unavailable' }> {
  return new Promise(resolve => {
    try {
      if (!navigator.geolocation) { resolve({ failure: 'unavailable' }); return; }
      navigator.geolocation.getCurrentPosition(({ coords }) => resolve({ point: {
        latitude: coords.latitude, longitude: coords.longitude,
      } }), cause => resolve({ failure: cause.code === 1 ? 'denied' : cause.code === 3 ? 'timeout' : 'unavailable' }),
      { timeout: alreadyGranted ? 3_000 : 10_000, maximumAge: alreadyGranted ? 300_000 : 0 });
    } catch { resolve({ failure: 'unavailable' }); }
  });
}

export function restoreMapView(): MapView | null {
  try {
    const view = JSON.parse(localStorage.getItem(mapViewStorageKey) ?? 'null') as MapView | null;
    if (view && withinColombiaView(view) && Number.isInteger(view.zoom) && view.zoom >= 4 && view.zoom <= 19) return view;
  } catch {}
  return null;
}

export function rememberMapView(view: MapView) {
  if (!withinColombiaView(view)) return;
  try { localStorage.setItem(mapViewStorageKey, JSON.stringify(view)); } catch {}
}
