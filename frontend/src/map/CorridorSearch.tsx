import { useId, useRef, useState, type FormEvent } from 'react';
import { CORRIDOR_BUFFER_METERS, type AlertCorridor, type AlertPoint } from '../api/alerts';
import { AlertLocationPicker } from './AlertLocationPicker';
import { withinColombiaView } from './mapLocation';

type End = 'A' | 'B';

export function CorridorSearch({ onSearch, fallbackPoints }: { onSearch: (corridor: AlertCorridor, form: HTMLFormElement) => void; fallbackPoints: AlertPoint[] }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const fields = useRef<HTMLFormElement>(null);
  const [editing, setEditing] = useState<End | null>(null);
  const [point, setPoint] = useState<AlertPoint | null>(null);
  const [locating, setLocating] = useState(false);

  function openPicker(end: End) {
    if (!fields.current) return;
    const values = new FormData(fields.current);
    const latitude = String(values.get(`latitude-${end}`) ?? '');
    const longitude = String(values.get(`longitude-${end}`) ?? '');
    const previous = { latitude: Number(latitude), longitude: Number(longitude) };
    setPoint(latitude && longitude && withinColombiaView(previous) ? previous : null);
    setEditing(end);
    dialog.current?.showModal();
  }

  function selectPoint() {
    if (!point || !editing || !fields.current) return;
    const latitude = fields.current.elements.namedItem(`latitude-${editing}`) as HTMLInputElement;
    const longitude = fields.current.elements.namedItem(`longitude-${editing}`) as HTMLInputElement;
    latitude.value = point.latitude.toFixed(6);
    longitude.value = point.longitude.toFixed(6);
    dialog.current?.close();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const point = (end: 'A' | 'B'): AlertPoint => ({
      latitude: Number(values.get(`latitude-${end}`)), longitude: Number(values.get(`longitude-${end}`)),
    });
    onSearch({ start: point('A'), end: point('B') }, event.currentTarget);
  }

  return <><form ref={fields} onSubmit={submit} className="nearby-form">
    <p>Busca alertas a {CORRIDOR_BUFFER_METERS / 1000} km de la línea entre dos puntos. La línea es orientativa.</p>
    {(['A', 'B'] as const).map(end => <fieldset className="field-pair" key={end}>
      <legend>Punto {end}</legend>
      <label>Latitud {end}<input type="number" name={`latitude-${end}`} min="-90" max="90" step="any" required /></label>
      <label>Longitud {end}<input type="number" name={`longitude-${end}`} min="-180" max="180" step="any" required /></label>
      <button type="button" className="secondary" aria-haspopup="dialog" onClick={() => openPicker(end)}>Elegir {end} en el mapa</button>
    </fieldset>)}
    <button type="submit" className="secondary">Buscar corredor A–B</button>
  </form>
  <dialog ref={dialog} className="composer panel" aria-labelledby={title} onClose={() => { setEditing(null); setLocating(false); }}>
    <div className="section-heading"><h2 id={title}>Elegir el punto {editing}</h2>
      <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Cerrar</button>
    </div>
    {editing && <AlertLocationPicker purpose="corridor" point={point} fallbackPoints={fallbackPoints} onPointChange={setPoint}
      onLocatingChange={setLocating} disabled={false} />}
    <button type="button" className="primary" onClick={selectPoint} disabled={!point || locating}>Usar este punto</button>
  </dialog></>;
}
