import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FitBoundsOptions, LatLngBounds, LatLngBoundsExpression, LayerGroup, Map as LeafletMap, Marker } from 'leaflet';
import { CORRIDOR_BUFFER_METERS, NEARBY_RADIUS_METERS, type Alert, type AlertBounds } from '../api/alerts';
import { mapPoints } from './mapPoints';
import { colombiaOutline } from './colombiaOutline';
import { colombiaCenter, colombiaExtent, devicePosition, locateDevice, rememberMapView, restoreMapView, withinColombiaOutline, type MapViewTarget } from './mapLocation';
import type { LocationPoint } from './AlertLocationPicker';
import { useFeedback } from '../app/Feedback';
import 'leaflet/dist/leaflet.css';
import './alert-map.css';

type Pin = { marker: Marker; label: HTMLButtonElement; icon: HTMLSpanElement };
type MapRuntime = {
  map: LeafletMap;
  leaflet: typeof import('leaflet');
  markers: LayerGroup;
  clusters: LayerGroup;
  searchGuide: LayerGroup;
  pins: Map<string, Pin>;
  locationControl: HTMLElement;
};
const locationFailures = {
  denied: 'No se concedió el permiso de ubicación.',
  timeout: 'La solicitud de ubicación agotó el tiempo.',
  unavailable: 'No pudimos obtener señal de ubicación.',
};
const leafletBounds = (points: readonly LocationPoint[]) => points.map(({ latitude, longitude }): [number, number] => [latitude, longitude]);
type Props = {
  alerts: Alert[];
  viewTarget: MapViewTarget | null;
  onViewCenter: (center: LocationPoint) => void;
  onViewport: (bounds: AlertBounds) => void;
  onOpenAlert: (id: string, trigger: HTMLButtonElement) => void;
};

export function AlertMap({ alerts, viewTarget, onViewCenter, onViewport, onOpenAlert }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const centerChanged = useRef(onViewCenter);
  const viewportChanged = useRef(onViewport);
  const openAlert = useRef(onOpenAlert);
  const fixedView = useRef(false);
  const automaticMove = useRef(false);
  const [runtime, setRuntime] = useState<MapRuntime | null>(null);
  const [error, setError] = useState(false);
  const notify = useFeedback();
  const [locating, setLocating] = useState(false);
  useEffect(() => { centerChanged.current = onViewCenter; }, [onViewCenter]);
  useEffect(() => { viewportChanged.current = onViewport; }, [onViewport]);
  useEffect(() => { openAlert.current = onOpenAlert; }, [onOpenAlert]);

  useEffect(() => {
    let disposed = false;
    let map: LeafletMap | undefined;
    void import('leaflet').then(leaflet => {
      if (disposed || !container.current) return;
      const stored = restoreMapView();
      const initial = stored ?? colombiaCenter;
      map = leaflet.map(container.current, {
        scrollWheelZoom: false, zoomAnimation: false, minZoom: 3, maxBounds: [[-85, -180], [85, 180]],
      })
        .setView([initial.latitude, initial.longitude], stored?.zoom ?? 5);
      const activeMap = map;
      if (!stored) activeMap.fitBounds(leafletBounds(colombiaExtent), { padding: [20, 20], animate: false });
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
      const searchGuidePane = activeMap.createPane('map-search-guide');
      searchGuidePane.style.zIndex = '350';
      searchGuidePane.style.pointerEvents = 'none';
      searchGuidePane.setAttribute('aria-hidden', 'true');
      leaflet.polygon(colombiaOutline, {
        pane: 'colombia-outline', className: 'alert-map-outline', interactive: false, fillOpacity: .12, weight: 1.5,
      }).addTo(activeMap);
      leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        maxZoom: 19, keepBuffer: 0,
      }).on('tileerror', () => { if (!disposed) setError(true); }).addTo(activeMap);
      function publishViewport() {
        const center = activeMap.getCenter().wrap();
        const bounds = activeMap.getBounds();
        centerChanged.current({ latitude: center.lat, longitude: center.lng });
        viewportChanged.current({
          south: Math.max(-90, bounds.getSouth()), west: Math.max(-180, bounds.getWest()),
          north: Math.min(90, bounds.getNorth()), east: Math.min(180, bounds.getEast()),
        });
      }
      activeMap.on('dragstart', () => { fixedView.current = true; });
      activeMap.on('moveend', () => {
        publishViewport();
        if (!automaticMove.current) {
          const center = activeMap.getCenter().wrap();
          fixedView.current = true;
          rememberMapView({ latitude: center.lat, longitude: center.lng, zoom: activeMap.getZoom() });
        }
      });
      publishViewport();
      setRuntime({ map: activeMap, leaflet, markers: leaflet.layerGroup().addTo(activeMap),
        clusters: leaflet.layerGroup().addTo(activeMap), searchGuide: leaflet.layerGroup().addTo(activeMap),
        pins: new Map(), locationControl: control.getContainer()! });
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
    const { map, leaflet, markers, clusters, pins } = runtime;
    const points = mapPoints(alerts);
    clusters.clearLayers();
    const singles: typeof points = [];
    const cells = new Map<string, typeof points>();
    if (points.length > 100 && map.getZoom() < 12) {
      for (const point of points) {
        if (pins.get(point.id)?.marker.isPopupOpen()) {
          singles.push(point);
          continue;
        }
        const pixel = map.project([point.latitude, point.longitude]);
        const key = Math.floor(pixel.x / 54) + ':' + Math.floor(pixel.y / 54);
        const group = cells.get(key);
        if (group) group.push(point);
        else cells.set(key, [point]);
      }
    } else singles.push(...points);
    for (const group of cells.values()) {
      if (group.length === 1) { singles.push(group[0]); continue; }
      const bounds = leaflet.latLngBounds(group.map(point => [point.latitude, point.longitude] as [number, number]));
      const cluster = leaflet.marker(bounds.getCenter(), {
        icon: leaflet.divIcon({ className: 'alert-map-cluster', html: String(group.length), iconSize: [44, 44] }),
        title: `${group.length} alertas. Acercar`, zIndexOffset: 100,
      }).addTo(clusters);
      cluster.on('click', () => map.fitBounds(bounds, { padding: [28, 28], maxZoom: 13 }));
    }
    const visibleIds = new Set(singles.map(point => point.id));
    for (const [id, pin] of pins) {
      if (visibleIds.has(id)) continue;
      markers.removeLayer(pin.marker);
      pins.delete(id);
    }
    for (const point of singles) {
      const existing = pins.get(point.id);
      if (existing) {
        const position = existing.marker.getLatLng();
        if (position.lat !== point.latitude || position.lng !== point.longitude) {
          existing.marker.setLatLng([point.latitude, point.longitude]);
        }
        existing.label.textContent = point.title;
        existing.icon.className = `alert-map-pin pin-${point.severity}`;
        const element = existing.marker.getElement();
        if (element) {
          element.title = point.title;
          element.setAttribute('aria-label', point.title);
        }
        continue;
      }
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'map-popup-title';
      label.textContent = point.title;
      label.setAttribute('aria-haspopup', 'dialog');
      label.addEventListener('click', () => openAlert.current(point.id, label));
      const pin = document.createElement('span');
      pin.className = `alert-map-pin pin-${point.severity}`;
      const marker = leaflet.marker([point.latitude, point.longitude], {
        title: point.title,
        icon: leaflet.divIcon({ className: 'alert-map-marker', html: pin, iconSize: [44, 44], iconAnchor: [22, 38], popupAnchor: [0, -34] }),
      }).addTo(markers).bindPopup(label, { autoPan: false });
      marker.on('popupopen', () => label.focus({ preventScroll: true }));
      pins.set(point.id, { marker, label, icon: pin });
      const element = marker.getElement();
      if (element) { element.setAttribute('data-alert-id', point.id); element.setAttribute('aria-label', point.title); }
    }
  }, [alerts, runtime]);

  useEffect(() => {
    if (!runtime) return;
    const { map, leaflet, searchGuide } = runtime;
    searchGuide.clearLayers();
    if (!viewTarget) return;
    fixedView.current = true;
    function fit(bounds: LatLngBoundsExpression, options: FitBoundsOptions) {
      automaticMove.current = true;
      try { map.fitBounds(bounds, options); } finally { automaticMove.current = false; }
    }
    if (viewTarget.kind === 'colombia') {
      fit(leafletBounds(colombiaExtent), { padding: [20, 20], animate: false });
      return;
    }
    const path = { pane: 'map-search-guide', interactive: false, dashArray: '7 5', weight: 3 };
    const mapPoint = ({ latitude, longitude }: LocationPoint) => leaflet.latLng(Math.max(-85, Math.min(85, latitude)), longitude);
    let bounds: LatLngBounds;
    if (viewTarget.kind === 'nearby') {
      const point = mapPoint(viewTarget.center);
      if (point.lat === viewTarget.center.latitude) {
        leaflet.circle(point, { ...path, radius: NEARBY_RADIUS_METERS, className: 'map-nearby-guide' }).addTo(searchGuide);
      }
      bounds = point.toBounds(NEARBY_RADIUS_METERS * 2.02);
    } else {
      const endpoints = [mapPoint(viewTarget.corridor.start), mapPoint(viewTarget.corridor.end)];
      leaflet.polyline(endpoints, { ...path, className: 'map-corridor-guide' }).addTo(searchGuide);
      endpoints.forEach((point, index) => {
        leaflet.marker(point, { pane: 'map-search-guide', interactive: false, keyboard: false,
          icon: leaflet.divIcon({ className: 'map-corridor-endpoint', html: index === 0 ? 'A' : 'B', iconSize: [24, 24] }),
        }).addTo(searchGuide);
      });
      bounds = endpoints[0].toBounds(CORRIDOR_BUFFER_METERS * 2.02)
        .extend(endpoints[1].toBounds(CORRIDOR_BUFFER_METERS * 2.02));
    }
    const fitSearch = () => fit(bounds, { paddingTopLeft: [30, 110], paddingBottomRight: [30, 64], maxZoom: 12, animate: false });
    fitSearch();
    map.on('resize', fitSearch);
    return () => { map.off('resize', fitSearch); };
  }, [viewTarget, runtime]);

  async function locate() {
    if (!runtime || locating) return;
    setLocating(true);
    fixedView.current = true;
    try {
      const result = await locateDevice();
      if ('failure' in result) {
        if (container.current) notify('error', locationFailures[result.failure] + ' Puedes mover el mapa manualmente.');
      } else if (!withinColombiaOutline(result.point)) {
        if (container.current) notify('error', 'Tu ubicación está fuera de Colombia. Puedes explorar las alertas en el mapa.');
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
    {error && <p className="map-tile-notice" role="status">No se pudo cargar el mapa de calles. Los pines y el contorno de Colombia siguen disponibles.</p>}
  </section>;
}
