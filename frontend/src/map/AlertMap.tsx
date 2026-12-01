import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import type { Alert } from '../api/alerts';
import { mapPoints } from './mapPoints';
import { colombiaOutline } from './colombiaOutline';
import { colombiaCenter, devicePosition, locateDevice, rememberMapView, restoreMapView, withinColombiaOutline } from './mapLocation';
import type { LocationPoint } from './AlertLocationPicker';
import 'leaflet/dist/leaflet.css';
import './alert-map.css';

type MapRuntime = { map: LeafletMap; leaflet: typeof import('leaflet'); markers: LayerGroup; locationControl: HTMLElement };
const locationFailures = {
  denied: 'No se concedió el permiso de ubicación.',
  timeout: 'La solicitud de ubicación agotó el tiempo.',
  unavailable: 'No pudimos obtener señal de ubicación.',
};
type Props = {
  alerts: Alert[];
  ready: boolean;
  onViewCenter: (center: LocationPoint) => void;
  onOpenAlert: (id: string, trigger: HTMLButtonElement) => void;
};

export function AlertMap({ alerts, ready, onViewCenter, onOpenAlert }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const centerChanged = useRef(onViewCenter);
  const openAlert = useRef(onOpenAlert);
  const fixedView = useRef(false);
  const automaticMove = useRef(false);
  const [runtime, setRuntime] = useState<MapRuntime | null>(null);
  const [error, setError] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [locating, setLocating] = useState(false);
  useEffect(() => { centerChanged.current = onViewCenter; }, [onViewCenter]);
  useEffect(() => { openAlert.current = onOpenAlert; }, [onOpenAlert]);

  useEffect(() => {
    let disposed = false;
    let map: LeafletMap | undefined;
    void import('leaflet').then(leaflet => {
      if (disposed || !container.current) return;
      const stored = restoreMapView();
      const initial = stored ?? colombiaCenter;
      map = leaflet.map(container.current, { scrollWheelZoom: false, zoomAnimation: false })
        .setView([initial.latitude, initial.longitude], stored?.zoom ?? 5);
      const activeMap = map;
      fixedView.current = Boolean(stored);
      activeMap.zoomControl.setPosition('bottomleft');
      const control = new leaflet.Control({ position: 'bottomleft' });
      control.onAdd = () => {
        const host = leaflet.DomUtil.create('div', 'leaflet-bar map-location-control');
        leaflet.DomEvent.disableClickPropagation(host);
        return host;
      };
      control.addTo(activeMap);
      const outline = activeMap.createPane('colombia-outline');
      outline.style.zIndex = '190';
      outline.style.pointerEvents = 'none';
      leaflet.polygon(colombiaOutline, {
        pane: 'colombia-outline', className: 'alert-map-outline', interactive: false, fillOpacity: .12, weight: 1.5,
      }).addTo(activeMap);
      leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        maxZoom: 19, keepBuffer: 0,
      }).on('tileerror', () => { if (!disposed) setError(true); }).addTo(activeMap);
      function publishCenter() {
        const center = activeMap.getCenter().wrap();
        return { latitude: center.lat, longitude: center.lng };
      }
      activeMap.on('dragstart', () => { fixedView.current = true; });
      activeMap.on('moveend', () => {
        const center = publishCenter();
        centerChanged.current(center);
        if (!automaticMove.current) {
          fixedView.current = true;
          rememberMapView({ ...center, zoom: activeMap.getZoom() });
        }
      });
      if (stored) centerChanged.current(publishCenter());
      setRuntime({ map: activeMap, leaflet, markers: leaflet.layerGroup().addTo(activeMap), locationControl: control.getContainer()! });
      if (!stored) void devicePosition(true).then(point => {
        if (disposed || fixedView.current || !point || !withinColombiaOutline(point)) return;
        fixedView.current = true;
        automaticMove.current = true;
        activeMap.setView([point.latitude, point.longitude], 13, { animate: false });
        automaticMove.current = false;
      });
    }).catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; map?.remove(); };
  }, []);

  useEffect(() => {
    if (!runtime) return;
    const { map, leaflet, markers } = runtime;
    const points = mapPoints(alerts);
    markers.clearLayers();
    for (const point of points) {
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'map-popup-title';
      label.textContent = point.title;
      label.setAttribute('aria-haspopup', 'dialog');
      label.addEventListener('click', () => openAlert.current(point.id, label));
      const pin = document.createElement('span');
      pin.className = `alert-map-pin pin-${point.severity}`;
      const marker = leaflet.marker([point.latitude, point.longitude], {
        icon: leaflet.divIcon({ className: 'alert-map-marker', html: pin, iconSize: [44, 44], iconAnchor: [22, 38], popupAnchor: [0, -34] }),
      }).addTo(markers).bindPopup(label, { autoPan: false });
      marker.on('popupopen', () => label.focus({ preventScroll: true }));
      const element = marker.getElement();
      if (element) { element.setAttribute('data-alert-id', point.id); element.setAttribute('aria-label', point.title); }
    }
    if (!ready || fixedView.current || points.length === 0) return;
    automaticMove.current = true;
    try {
      if (points.length === 1) map.setView([points[0].latitude, points[0].longitude], 12, { animate: false });
      else map.fitBounds(points.map(point => [point.latitude, point.longitude] as [number, number]), { padding: [24, 24], maxZoom: 12, animate: false });
      const center = map.getCenter().wrap();
      centerChanged.current({ latitude: center.lat, longitude: center.lng });
    } finally { automaticMove.current = false; }
  }, [alerts, ready, runtime]);

  async function locate() {
    if (!runtime || locating) return;
    setLocating(true);
    setLocationMessage('');
    fixedView.current = true;
    try {
      const result = await locateDevice();
      if ('failure' in result) {
        setLocationMessage(locationFailures[result.failure]);
      } else if (!withinColombiaOutline(result.point)) {
        setLocationMessage('Tu ubicación está fuera de Colombia. Puedes explorar las alertas en el mapa.');
      } else if (container.current) {
        runtime.map.setView([result.point.latitude, result.point.longitude], 13, { animate: false });
      }
    } finally { setLocating(false); }
  }

  return <section className="map-section" aria-label="Mapa de alertas">
    <div ref={container} className="alert-map" aria-label="Mapa interactivo con alertas cargadas" />
    {runtime && createPortal(
      <button type="button" className="map-location-button" aria-label="Mi ubicación" title="Mi ubicación"
        aria-busy={locating} disabled={locating} onClick={() => void locate()}>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" />
          <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
        </svg>
      </button>, runtime.locationControl)}
    {locationMessage && <p className="map-location-notice" role="alert">{locationMessage} Puedes mover el mapa manualmente.</p>}
    {error && <p className="map-tile-notice" role="status">No se pudo cargar el mapa de calles. Los pines y el contorno de Colombia siguen disponibles.</p>}
  </section>;
}
