import { useEffect, useId, useRef, useState } from 'react';
import type { Map as LeafletMap, Marker } from 'leaflet';
import { colombiaOutline } from './colombiaOutline';
import { colombiaCenter, devicePosition, withinColombiaOutline, withinColombiaView } from './mapLocation';
import 'leaflet/dist/leaflet.css';
import '../design/cabina.css';
import './alert-location-picker.css';
import { useFeedback } from '../app/Feedback';

export type LocationPoint = { latitude: number; longitude: number };

const steps = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as const;

type Props = {
  purpose?: 'report' | 'corridor';
  fallbackPoints?: LocationPoint[];
  point: LocationPoint | null;
  disabled: boolean;
  onPointChange: (point: LocationPoint) => void;
  onLocatingChange: (locating: boolean) => void;
};

export function AlertLocationPicker(props: Props) {
  const descriptionId = useId();
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap>(null);
  const markerRef = useRef<Marker>(null);
  const current = useRef(props);
  const request = useRef(0);
  const [locating, setLocating] = useState(false);
  const notify = useFeedback();
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const { point, disabled } = props;
  const report = props.purpose !== 'corridor';

  useEffect(() => {
    current.current = props;
    if (props.point) markerRef.current?.setLatLng([props.point.latitude, props.point.longitude]);
    if (props.disabled) markerRef.current?.dragging?.disable();
    else markerRef.current?.dragging?.enable();
  }, [props]);

  function finishLocation() {
    setLocating(false);
    current.current.onLocatingChange(false);
  }

  function select(next: LocationPoint) {
    if (current.current.disabled) return;
    request.current++;
    finishLocation();
    if (!withinColombiaView(next)) {
      notify('error', 'Elige un punto dentro de Colombia.');
      const previous = current.current.point ?? colombiaCenter;
      markerRef.current?.setLatLng([previous.latitude, previous.longitude]);
      return;
    }
    setAccuracy(null);
    markerRef.current?.setLatLng([next.latitude, next.longitude]);
    current.current.onPointChange(next);
  }

  useEffect(() => {
    let disposed = false;
    void import('leaflet').then(L => {
      if (disposed || !element.current) return;
      const initial = current.current.point ?? colombiaCenter;
      const map = L.map(element.current, { scrollWheelZoom: true, zoomAnimation: false })
        .setView([initial.latitude, initial.longitude], current.current.point ? 13 : 5);
      mapRef.current = map;
      const outline = map.createPane('colombia-outline');
      outline.style.zIndex = '190';
      outline.style.pointerEvents = 'none';
      L.polygon(colombiaOutline, {
        pane: 'colombia-outline', className: 'report-location-outline', interactive: false,
        fillOpacity: 0.12, weight: 1.5,
      }).addTo(map);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        maxZoom: 19,
      }).on('tileerror', () => { if (!disposed) setMapFailed(true); }).addTo(map);
      const marker = L.marker([initial.latitude, initial.longitude], {
        draggable: !current.current.disabled,
        icon: L.divIcon({ className: 'placement-marker', html: '<span aria-hidden="true"></span>', iconSize: [44, 44], iconAnchor: [22, 38] }),
      }).addTo(map);
      markerRef.current = marker;
      if (current.current.purpose === 'corridor' && !current.current.point) {
        let moved = false;
        const points = (current.current.fallbackPoints ?? []).filter(withinColombiaOutline);
        if (points.length) {
          map.fitBounds(L.latLngBounds(points.map(point => [point.latitude, point.longitude])), { maxZoom: 8, animate: false });
          marker.setLatLng(map.getCenter());
        }
        map.on('dragstart zoomstart', () => { moved = true; });
        const sequence = request.current;
        void devicePosition(true).then(point => {
          if (disposed || moved || request.current !== sequence || !point || !withinColombiaOutline(point)) return;
          map.setView([point.latitude, point.longitude], 8, { animate: false });
          marker.setLatLng([point.latitude, point.longitude]);
        });
      }
      const pin = marker.getElement();
      pin?.setAttribute('aria-label', 'Pin de ubicación');
      pin?.setAttribute('aria-describedby', descriptionId);
      pin?.addEventListener('keydown', event => {
        if (current.current.disabled) return;
        const position = marker.getLatLng();
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          select({ latitude: position.lat, longitude: position.lng });
        } else if (event.key in steps) {
          event.preventDefault();
          event.stopPropagation();
          const step = steps[event.key as keyof typeof steps];
          const distance = event.shiftKey ? 0.01 : 0.001;
          const next = { latitude: position.lat + step[0] * distance, longitude: position.lng + step[1] * distance };
          select(next);
          if (withinColombiaView(next)) map.panInside([next.latitude, next.longitude], { padding: [40, 40], animate: false });
        }
      });
      marker.on('dragend', () => {
        const position = marker.getLatLng();
        select({ latitude: position.lat, longitude: position.lng });
      });
      map.on('click', event => {
        const position = event.latlng.wrap();
        select({ latitude: position.lat, longitude: position.lng });
      });
    }).catch(() => { if (!disposed) setMapFailed(true); });
    return () => {
      disposed = true;
      request.current++;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [descriptionId]);

  function useLocation() {
    if (disabled || locating) return;
    const active = ++request.current;
    const fail = (cause?: GeolocationPositionError) => {
      if (request.current !== active) return;
      finishLocation();
      const reason = cause?.code === 1 ? 'No se concedió permiso de ubicación.'
        : cause?.code === 3 ? 'La solicitud de ubicación agotó el tiempo.'
        : 'No pudimos obtener la ubicación del dispositivo.';
      notify('error', reason + ' Puedes colocar el pin en el mapa.');
    };
    if (!navigator.geolocation) { fail(); return; }
    setLocating(true);
    current.current.onLocatingChange(true);
    try {
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        if (request.current !== active) return;
        finishLocation();
        const next = { latitude: coords.latitude, longitude: coords.longitude };
        if (!withinColombiaView(next)) {
          notify('error', 'La ubicación del dispositivo está fuera de Colombia. Puedes colocar el pin en el mapa.');
          return;
        }
        current.current.onPointChange(next);
        markerRef.current?.setLatLng([next.latitude, next.longitude]);
        mapRef.current?.setView([next.latitude, next.longitude], 15);
        setAccuracy(Number.isFinite(coords.accuracy) ? Math.round(coords.accuracy) : null);
      }, fail, { timeout: 10_000, maximumAge: 0, enableHighAccuracy: true });
    } catch { fail(); }
  }

  return <fieldset className="report-location cabina-tokens">
    <legend>{report ? 'Ubicación de la alerta' : 'Punto del corredor'}</legend>
    <p className="hint" id={descriptionId}>{report
      ? 'La alerta se publicará en este punto; arrastra el pin para ajustarlo. También puedes tocar el mapa o usar las flechas del teclado.'
      : 'Toca el mapa o mueve el pin con las flechas para elegir un punto en Colombia.'}</p>
    <div ref={element} className="report-location-map" role="group"
      aria-label={report ? 'Mapa para ubicar la alerta' : 'Mapa para elegir el punto del corredor'} aria-describedby={descriptionId} />
    {mapFailed && <p className="hint">No se pudo cargar el mapa de calles. Puedes colocar el pin con el contorno de Colombia o usar tu ubicación.</p>}
    <button className="cabina-button report-location-target" type="button" onClick={useLocation} disabled={disabled || locating}>
      {locating ? 'Obteniendo ubicación…' : 'Usar mi ubicación'}
    </button>
    <p className="report-location-feedback" role="status">{point ? 'Pin colocado.' : 'Selecciona un punto para continuar.'}
      {accuracy !== null ? ` Precisión estimada: ±${accuracy} m.` : ''}</p>
    <details>
      <summary className="report-location-target">Detalles avanzados</summary>
      <p>Latitud: <output aria-label="Latitud del pin">{point?.latitude.toFixed(5) ?? 'Sin seleccionar'}</output></p>
      <p>Longitud: <output aria-label="Longitud del pin">{point?.longitude.toFixed(5) ?? 'Sin seleccionar'}</output></p>
    </details>
  </fieldset>;
}
