import type { AlertFilters } from '../api/alerts';

const categories = [
  ['poor_road', 'Vía en mal estado'], ['full_closure', 'Cierre total'], ['partial_closure', 'Cierre parcial'],
  ['accident', 'Accidente'], ['landslide_flood', 'Derrumbe o inundación'], ['roadworks', 'Obras'],
  ['freight_restriction', 'Restricción de carga'],
];
const severity = [['low', 'Baja'], ['medium', 'Media'], ['high', 'Alta'], ['unknown', 'Desconocida']];
const statuses = [['active', 'Vigente'], ['expired', 'Vencida'], ['closed', 'Cerrada']];

export function AlertFilterFields({ filters, disabled, map, update }: {
  filters: AlertFilters; disabled: boolean; map?: boolean; update: (key: keyof AlertFilters, value: string) => void;
}) {
  const fields = [
    { key: 'category', label: map ? 'Tipo' : 'Filtrar por tipo', all: map ? 'Todos los tipos' : 'Todos', options: categories },
    { key: 'severity', label: map ? 'Severidad' : 'Filtrar por severidad', all: 'Todas', options: severity },
    { key: 'status', label: map ? 'Vigencia' : 'Filtrar por vigencia', all: 'Todos los estados', options: statuses },
  ] as const;
  return <>{fields.map(({ key, label, all, options }) => <label key={key}>{label}
    <select name={key} disabled={disabled} value={filters[key] ?? ''} onChange={event => update(key, event.target.value)}>
      <option value="">{all}</option>
      {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select>
  </label>)}</>;
}
