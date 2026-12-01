import type { PreparedAlert } from '../alerts/prepareAlert';

export type Alert = {
  id: string;
  title: string;
  description: string;
  category: string;
  impact?: string;
  placeReference?: string | null;
  severity?: string;
  observedAt: string;
  status: string;
  closureReason?: string | null;
  authorAlias: string;
  photoStatus?: 'none' | 'pending' | 'available' | 'rejected';
  location?: { latitude: number; longitude: number };
  stillActiveCount?: number;
  noLongerActiveCount?: number;
  isAuthor?: boolean;
  hidden?: boolean;
  myConfirmation?: { value: 'still_active' | 'no_longer_active'; updatedAt: string } | null;
};
export type AlertPage = { items: Alert[]; nextCursor?: string | null; total?: number };
export type AlertFilters = { category?: string; severity?: string; status?: string };
export type AlertPoint = NonNullable<Alert['location']>;
export const NEARBY_RADIUS_METERS = 20_000;
export const CORRIDOR_BUFFER_METERS = 1_000;
export type AlertBounds = { south: number; west: number; north: number; east: number };
export type AlertCorridor = { start: AlertPoint; end: AlertPoint };
export type MapAlerts = { items: Alert[]; total: number; truncated: boolean };
export type MyConfirmation = { isAuthor: boolean; confirmation: { value: 'still_active' | 'no_longer_active'; updatedAt: string } | null };
export type Profile = { id: string; alias: string; role: 'user' | 'admin' };
export type ModerationTargetType = 'ALERT' | 'ACCOUNT';
export type ModerationAction = 'HIDE' | 'RESTORE' | 'SUSPEND' | 'REACTIVATE' | 'DISMISS';
export type ModerationQueueAction = Extract<ModerationAction, 'HIDE' | 'SUSPEND' | 'DISMISS'>;
export type ModerationQueueState = 'open' | 'resolved';
export type ModerationReport = {
  id: string; reporterId: string; reporterAlias: string; targetLabel: string;
  target: { type: ModerationTargetType; id: string; ownerId: string };
  reason: string; createdAt: string; status: ModerationQueueState | 'dismissed';
};
export type ModerationDecision = { id: string; reportId: string | null; moderatorId: string; targetType: ModerationTargetType; targetId: string; action: ModerationAction; reason: string; createdAt: string };
export type ModerationPage<T = ModerationReport> = { items: T[]; total: number; nextCursor: string | null };
export type ModerationDetail = {
  report: ModerationReport;
  owner: { id: string; alias: string; role: 'USER' | 'ADMIN'; state: 'ACTIVE' | 'SUSPENDED' } | null;
  alert: Alert | null;
  decision: (ModerationDecision & { moderatorAlias: string }) | null;
  allowedActions: ModerationQueueAction[];
};
export type ModerationIndicators = { openReports: number; resolvedReports: number; hiddenAlerts: number; suspendedAccounts: number };
export type ModerationDecisionSummary = Pick<ModerationDecision, 'id' | 'action' | 'reason' | 'createdAt'> & { moderatorAlias: string };
export type HiddenModerationAlert = {
  id: string; title: string; category: string; placeReference: string | null; authorAlias: string;
  hiddenAt: string; latestDecision: ModerationDecisionSummary | null; reversalDecisionId: string | null;
};
export type SuspendedModerationAccount = {
  id: string; alias: string; email: string | null; suspendedAt: string | null;
  latestDecision: ModerationDecisionSummary | null; reversalDecisionId: string | null;
};
export type ModerationHistory = ModerationDecision & {
  moderatorAlias: string; targetLabel: string; reverses: ModerationDecisionSummary | null; reverted: boolean; reversible: boolean;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const moderationActions: ModerationAction[] = ['HIDE', 'RESTORE', 'SUSPEND', 'REACTIVATE', 'DISMISS'];

function validModerationReport(value: unknown): value is ModerationReport {
  if (!value || typeof value !== 'object') return false;
  const report = value as Record<string, unknown>;
  if (typeof report.id !== 'string' || !UUID_PATTERN.test(report.id) || typeof report.reporterId !== 'string' || !UUID_PATTERN.test(report.reporterId) ||
      typeof report.reporterAlias !== 'string' || typeof report.targetLabel !== 'string' ||
      (report.status !== 'open' && report.status !== 'resolved' && report.status !== 'dismissed') ||
      typeof report.reason !== 'string' || !report.reason.trim() || report.reason.length > 500 || !validTimestamp(report.createdAt) ||
      !report.target || typeof report.target !== 'object') return false;
  const target = report.target as Record<string, unknown>;
  return (target.type === 'ALERT' || target.type === 'ACCOUNT') && typeof target.id === 'string' && UUID_PATTERN.test(target.id) &&
    typeof target.ownerId === 'string' && UUID_PATTERN.test(target.ownerId);
}

function validModerationDecision(value: unknown): value is ModerationDecision {
  if (!value || typeof value !== 'object') return false;
  const decision = value as Record<string, unknown>;
  return typeof decision.id === 'string' && UUID_PATTERN.test(decision.id) &&
    (decision.reportId === null || (typeof decision.reportId === 'string' && UUID_PATTERN.test(decision.reportId))) &&
    typeof decision.moderatorId === 'string' && UUID_PATTERN.test(decision.moderatorId) &&
    (decision.targetType === 'ALERT' || decision.targetType === 'ACCOUNT') &&
    typeof decision.targetId === 'string' && UUID_PATTERN.test(decision.targetId) &&
    moderationActions.some(action => action === decision.action) &&
    typeof decision.reason === 'string' && !!decision.reason.trim() && decision.reason.length <= 500 && validTimestamp(decision.createdAt);
}

function identifier(value: unknown): value is string { return typeof value === 'string' && UUID_PATTERN.test(value); }

function validSummary(value: unknown): value is ModerationDecisionSummary {
  const item = value as Partial<ModerationDecisionSummary> | null;
  return !!item && identifier(item.id) && moderationActions.some(action => action === item.action) &&
    typeof item.reason === 'string' && typeof item.moderatorAlias === 'string' && validTimestamp(item.createdAt);
}

function validHiddenAlert(value: unknown): value is HiddenModerationAlert {
  const item = value as Partial<HiddenModerationAlert> | null;
  return !!item && identifier(item.id) && typeof item.title === 'string' && typeof item.category === 'string' &&
    (item.placeReference === null || typeof item.placeReference === 'string') && typeof item.authorAlias === 'string' &&
    validTimestamp(item.hiddenAt) && (item.latestDecision === null || validSummary(item.latestDecision)) &&
    (item.reversalDecisionId === null || identifier(item.reversalDecisionId));
}

function validSuspendedAccount(value: unknown): value is SuspendedModerationAccount {
  const item = value as Partial<SuspendedModerationAccount> | null;
  return !!item && identifier(item.id) && typeof item.alias === 'string' && (item.email === null || typeof item.email === 'string') &&
    (item.suspendedAt === null || validTimestamp(item.suspendedAt)) && (item.latestDecision === null || validSummary(item.latestDecision)) &&
    (item.reversalDecisionId === null || identifier(item.reversalDecisionId));
}

function validHistory(value: unknown): value is ModerationHistory {
  if (!validModerationDecision(value)) return false;
  const item = value as Partial<ModerationHistory>;
  return typeof item.moderatorAlias === 'string' && typeof item.targetLabel === 'string' &&
    (item.reverses === null || validSummary(item.reverses)) && typeof item.reverted === 'boolean' && typeof item.reversible === 'boolean';
}

function validModerationPage<T>(value: unknown, validItem: (value: unknown) => value is T): value is ModerationPage<T> {
  const page = value as Partial<ModerationPage<T>> | null;
  return !!page && Array.isArray(page.items) && page.items.every(validItem) &&
    typeof page.total === 'number' && Number.isSafeInteger(page.total) && page.total >= page.items.length &&
    (page.nextCursor === null || typeof page.nextCursor === 'string');
}

function validProfile(value: unknown): value is Profile {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Record<string, unknown>;
  return typeof profile.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profile.id) &&
    typeof profile.alias === 'string' && profile.alias.trim().length >= 2 && [...profile.alias].length <= 80 &&
    (profile.role === 'user' || profile.role === 'admin');
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly retryAfterSeconds: number | null = null, readonly code?: string,
    readonly detail?: string, readonly currentState?: string) {
    super(status === 401 || status === 403 ? 'La sesión no permite acceder a las alertas.' : 'No se pudo completar la solicitud.');
  }
}

const REQUEST_TIMEOUT_MS = 15_000;

function validTimestamp(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, min, s, oh, om] = m;
  const year = Number(y), month = Number(mo), day = Number(d);
  const days = [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] && Number(h) <= 23 && Number(min) <= 59 && Number(s) <= 59 &&
    (oh === undefined || (Number(oh) <= 23 && Number(om) <= 59));
}

function validLocation(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const point = value as Record<string, unknown>;
  return typeof point.latitude === 'number' && Number.isFinite(point.latitude) && point.latitude >= -90 && point.latitude <= 90 &&
    typeof point.longitude === 'number' && Number.isFinite(point.longitude) && point.longitude >= -180 && point.longitude <= 180;
}

function isValidCreatedAlert(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const a = value as Record<string, unknown>;
  const oneOf = (key: string, values: string[]) => typeof a[key] === 'string' && values.includes(a[key] as string);
  const nonempty = (key: string) => typeof a[key] === 'string' && (a[key] as string).trim().length > 0;
  const count = (key: string) => Number.isSafeInteger(a[key]) && (a[key] as number) >= 0;
  const p = a.location as Record<string, unknown> | null;
  return typeof a.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a.id) &&
    nonempty('title') && nonempty('description') && nonempty('authorAlias') &&
    oneOf('category', ['poor_road', 'full_closure', 'partial_closure', 'accident', 'landslide_flood', 'roadworks', 'freight_restriction']) &&
    oneOf('impact', ['open', 'partial', 'closed', 'unknown']) && oneOf('severity', ['low', 'medium', 'high', 'unknown']) &&
    oneOf('status', ['active', 'expired', 'closed']) && oneOf('photoStatus', ['none', 'pending', 'available', 'rejected']) &&
    validTimestamp(a.observedAt) && validTimestamp(a.receivedAt) && validTimestamp(a.expiresAt) &&
    !!p && typeof p === 'object' && typeof p.latitude === 'number' && Number.isFinite(p.latitude) && p.latitude >= -90 && p.latitude <= 90 &&
    typeof p.longitude === 'number' && Number.isFinite(p.longitude) && p.longitude >= -180 && p.longitude <= 180 &&
    count('stillActiveCount') && count('noLongerActiveCount');
}

export function createAlertsApi(baseUrl: string, transport: typeof fetch = fetch) {
  const base = new URL(baseUrl);
  const localHttp = base.protocol === 'http:' && (base.hostname === 'localhost' || base.hostname === '127.0.0.1' || base.hostname === '[::1]');
  if ((base.protocol !== 'https:' && !localHttp) || base.username || base.password) throw new Error('La dirección de la API no es segura.');
  const endpoint = new URL('/v1/alerts', base).href;
  async function request(token: string, init: RequestInit = {}, cursor?: string, path = '/v1/alerts', filters: AlertFilters = {}): Promise<unknown> {
    if (!token) throw new ApiError(401);
    const url = new URL(path, endpoint);
    if (cursor) url.searchParams.set('cursor', cursor);
    if (filters.category) url.searchParams.set('category', filters.category);
    if (filters.severity) url.searchParams.set('severity', filters.severity);
    if (filters.status) url.searchParams.set('status', filters.status);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await transport(url.href, {
        ...init,
        signal: init.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal,
        cache: 'no-store',
        redirect: 'error',
        credentials: 'omit',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...init.headers },
      });
    } catch (error) { clearTimeout(timeout); throw error; }
    try {
    if (!response.ok) {
      const retryAfterHeader = response.headers.get('Retry-After');
      const retryAfter = retryAfterHeader && /^\d{1,7}$/.test(retryAfterHeader) ? Number(retryAfterHeader) : null;
      let code: string | undefined;
      let detail: string | undefined;
      let currentState: string | undefined;
      const isLocationError = response.status === 400 && path === '/v1/alerts' && init.method === 'POST';
      const isStateConflict = response.status === 409 && (path.startsWith('/v1/admin/moderation/')
        || /\/v1\/alerts\/[^/]+\/(?:closure|confirmation)$/.test(path));
      if ((isLocationError || isStateConflict) && response.headers.get('Content-Type')?.includes('application/problem+json')) {
        const problem = await response.json().catch(() => null);
        if (isLocationError && problem?.code === 'location_outside_colombia') code = problem.code;
        if (isStateConflict) {
          if (typeof problem?.code === 'string') code = problem.code;
          if (typeof problem?.detail === 'string') detail = problem.detail;
          if (typeof problem?.currentState === 'string') currentState = problem.currentState;
        }
      }
      throw new ApiError(response.status, retryAfter, code, detail, currentState);
    }
    if (init.method === 'POST' && path.endsWith('/photo')) {
      if (response.status !== 204) throw new Error('La carga de la foto aún no está confirmada.');
      return null;
    }
    if (init.method === 'PATCH' && path === '/v1/me' && response.status !== 200) throw new Error('La actualización del alias no está confirmada.');
    if (path.endsWith('/confirmation') && ((init.method === 'PUT' && response.status !== 200) || (init.method === 'DELETE' && response.status !== 204))) throw new Error('El resultado de la confirmación es incierto.');
    if (path.endsWith('/confirmation/me') && response.status !== 200) throw new Error('No se pudo consultar la confirmación.');
    if (init.method === 'POST' && path === '/v1/alerts' && response.status !== 200 && response.status !== 201) throw new Error('La publicación aún no está confirmada.');
    if (init.method === 'POST' && path === '/v1/moderation/reports' && response.status !== 200 && response.status !== 201) throw new Error('El reporte aún no está confirmado.');
    if (init.method === 'POST' && path.startsWith('/v1/admin/moderation/decisions') && response.status !== 204) throw new Error('La acción de moderación aún no está confirmada.');
    if (init.method === 'GET' && path.startsWith('/v1/admin/moderation/reports') && response.status !== 200) throw new Error('No se confirmó la cola de moderación.');
    if (init.method === 'GET' && path.startsWith('/v1/admin/moderation/decisions') && response.status !== 200) throw new Error('No se confirmó el historial de moderación.');
    if (response.status === 204) return null;
    return await response.json();
    } finally { clearTimeout(timeout); }
  }

  async function registry<T>(token: string, path: string, validItem: (value: unknown) => value is T,
      search: string, cursor?: string, signal?: AbortSignal): Promise<ModerationPage<T>> {
    const params = new URLSearchParams({ limit: '20' });
    if (search.trim()) params.set('search', search.trim());
    const result = await request(token, { signal }, cursor, `/v1/admin/moderation/${path}?${params}`);
    if (!validModerationPage(result, validItem)) throw new Error('El listado de moderación no es válido.');
    return result;
  }
  function pageOf(result: unknown): AlertPage {
    if (!result || typeof result !== 'object' || !('items' in result) || !Array.isArray(result.items)) throw new Error('La respuesta de alertas no es válida.');
    if (!result.items.every(item => item && typeof item === 'object' &&
      ['id', 'title', 'description', 'category', 'observedAt', 'status', 'authorAlias'].every(key => typeof item[key] === 'string') && validLocation(item.location))) throw new Error('La respuesta contiene alertas incompletas.');
    if ('nextCursor' in result && result.nextCursor !== null && typeof result.nextCursor !== 'string') throw new Error('El cursor no es válido.');
    if ('total' in result && (typeof result.total !== 'number' || !Number.isSafeInteger(result.total) || result.total < result.items.length)) {
      throw new Error('El total de alertas no es válido.');
    }
    return result as AlertPage;
  }
  return {
    async profile(token: string): Promise<Profile> {
      const profile = await request(token, { method: 'GET' }, undefined, '/v1/me');
      if (!validProfile(profile)) throw new Error('El perfil no es válido.');
      return profile;
    },
    async updateAlias(token: string, alias: string): Promise<Profile> {
      const normalized = alias.trim();
      if ([...normalized].length < 2 || [...normalized].length > 80 || /[\u0000-\u001f\u007f]/u.test(normalized)) throw new Error('El alias debe tener entre 2 y 80 caracteres.');
      const profile = await request(token, { method: 'PATCH', body: JSON.stringify({ alias: normalized }), headers: { 'Content-Type': 'application/json' } }, undefined, '/v1/me');
      if (!validProfile(profile)) throw new Error('El perfil recibido no es válido.');
      return profile;
    },
    async list(token: string, cursor?: string, filters: AlertFilters = {}, signal?: AbortSignal): Promise<AlertPage> {
      return pageOf(await request(token, { signal }, cursor, '/v1/alerts', filters));
    },
    async myAlerts(token: string, cursor?: string, signal?: AbortSignal): Promise<AlertPage> {
      const page = pageOf(await request(token, { signal }, cursor, '/v1/me/alerts'));
      if (page.total === undefined || page.items.some(item => item.isAuthor !== true)) {
        throw new Error('El historial de reportes no es válido.');
      }
      return page;
    },
    async detail(token: string, alertId: string): Promise<Alert> {
      const result = await request(token, {}, undefined, `/v1/alerts/${encodeURIComponent(alertId)}`);
      if (!isValidCreatedAlert(result) || (result as Alert).id !== alertId) throw new Error('La alerta recibida no es válida.');
      return result as Alert;
    },
    async closeAlert(token: string, alertId: string): Promise<Alert> {
      const result = await request(token, { method: 'PUT' }, undefined, `/v1/alerts/${encodeURIComponent(alertId)}/closure`) as Alert;
      if (!isValidCreatedAlert(result) || result.id !== alertId || result.status !== 'closed' ||
          (result.closureReason !== 'author_closed' && result.closureReason !== 'admin_closed')) {
        throw new Error('El cierre de la alerta no es válido.');
      }
      return result;
    },
    async reputation(token: string, signal?: AbortSignal): Promise<number> {
      const result = await request(token, { signal }, undefined, '/v1/me/reputation') as { confirmedAlerts?: unknown } | null;
      const count = result?.confirmedAlerts;
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw new Error('La reputación recibida no es válida.');
      return count;
    },
    async nearby(token: string, center: AlertPoint, cursor?: string, filters: AlertFilters = {}, signal?: AbortSignal): Promise<AlertPage> {
      if (!validLocation(center)) throw new Error('Las coordenadas no son válidas.');
      const body = { center, radiusMeters: NEARBY_RADIUS_METERS, limit: 25, ...(cursor ? { cursor } : {}), ...filters };
      return pageOf(await request(token, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal }, undefined, '/v1/alerts/nearby'));
    },
    async corridor(token: string, corridor: AlertCorridor, cursor?: string, filters: AlertFilters = {}, signal?: AbortSignal): Promise<AlertPage> {
      return pageOf(await request(token, { method: 'POST', body: JSON.stringify({ ...corridor, ...filters, cursor }),
        headers: { 'Content-Type': 'application/json' }, signal }, undefined, '/v1/alerts/corridor'));
    },
    async map(token: string, bounds: AlertBounds, filters: AlertFilters, location: { center?: AlertPoint; corridor?: AlertCorridor }, signal?: AbortSignal): Promise<MapAlerts> {
      const radius = location.center ? { radiusMeters: NEARBY_RADIUS_METERS } : {};
      const result = await request(token, { method: 'POST', body: JSON.stringify({ bounds, ...filters, ...location, ...radius }),
        headers: { 'Content-Type': 'application/json' }, signal }, undefined, '/v1/alerts/map');
      const page = pageOf(result);
      if (page.total === undefined || !('truncated' in (result as object)) || typeof (result as MapAlerts).truncated !== 'boolean') {
        throw new Error('La respuesta del mapa no es válida.');
      }
      return result as MapAlerts;
    },
    async confirm(token: string, alertId: string, value: 'still_active' | 'no_longer_active'): Promise<void> {
      const result = await request(token, { method: 'PUT', body: JSON.stringify({ value }), headers: { 'Content-Type': 'application/json' } }, undefined, `/v1/alerts/${encodeURIComponent(alertId)}/confirmation`);
      if (!result || typeof result !== 'object' || !('value' in result) || result.value !== value || !('updatedAt' in result) || !validTimestamp(result.updatedAt)) throw new Error('No se pudo confirmar el resultado.');
    },
    async myConfirmation(token: string, alertId: string): Promise<MyConfirmation> {
      const result = await request(token, {}, undefined, `/v1/alerts/${encodeURIComponent(alertId)}/confirmation/me`);
      if (!result || typeof result !== 'object' || !('isAuthor' in result) || typeof result.isAuthor !== 'boolean' || !('confirmation' in result)) throw new Error('Confirmación no válida.');
      const confirmation = result.confirmation;
      if (confirmation !== null && (!confirmation || typeof confirmation !== 'object' || !('value' in confirmation) || !['still_active', 'no_longer_active'].includes(String(confirmation.value)) || !('updatedAt' in confirmation) || !validTimestamp(confirmation.updatedAt))) throw new Error('Confirmación no válida.');
      return result as MyConfirmation;
    },
    async removeConfirmation(token: string, alertId: string): Promise<void> {
      await request(token, { method: 'DELETE' }, undefined, `/v1/alerts/${encodeURIComponent(alertId)}/confirmation`);
    },
    async reportAbuse(token: string, targetType: ModerationTargetType, targetId: string, reason: string): Promise<{ id: string; created: boolean }> {
      const normalized = reason.trim();
      if ((targetType !== 'ALERT' && targetType !== 'ACCOUNT') || !UUID_PATTERN.test(targetId) || !normalized || [...normalized].length > 500) {
        throw new Error('El reporte no cumple las reglas de validación.');
      }
      const result = await request(token, { method: 'POST', body: JSON.stringify({ targetType, targetId, reason: normalized }),
        headers: { 'Content-Type': 'application/json' } }, undefined, '/v1/moderation/reports');
      if (!result || typeof result !== 'object' || !('id' in result) || typeof result.id !== 'string' || !UUID_PATTERN.test(result.id) ||
          !('created' in result) || typeof result.created !== 'boolean') throw new Error('El recibo de moderación no es válido.');
      return result as { id: string; created: boolean };
    },
    async moderationReports(token: string, state: ModerationQueueState, search = '', cursor?: string, signal?: AbortSignal): Promise<ModerationPage> {
      const params = new URLSearchParams({ state, limit: '20' });
      if (search.trim()) params.set('search', search.trim());
      const result = await request(token, { signal }, cursor, `/v1/admin/moderation/reports?${params}`);
      if (!validModerationPage(result, validModerationReport)) throw new Error('La cola de moderación no es válida.');
      return result;
    },
    async moderationReport(token: string, id: string, signal?: AbortSignal): Promise<ModerationDetail> {
      if (!UUID_PATTERN.test(id)) throw new Error('El reporte no es válido.');
      const result = await request(token, { signal }, undefined, `/v1/admin/moderation/reports/${id}`) as Partial<ModerationDetail> | null;
      if (!result || !validModerationReport(result.report) || result.report.id !== id ||
          !Array.isArray(result.allowedActions) || !result.allowedActions.every(action => action === 'HIDE' || action === 'SUSPEND' || action === 'DISMISS') ||
          (result.owner !== null && (!result.owner || result.owner.id !== result.report.target.ownerId || typeof result.owner.alias !== 'string' ||
            !['USER', 'ADMIN'].includes(result.owner.role) || !['ACTIVE', 'SUSPENDED'].includes(result.owner.state))) ||
          (result.decision !== null && (!validModerationDecision(result.decision) || result.decision.reportId !== id || typeof result.decision.moderatorAlias !== 'string'))) {
        throw new Error('El detalle del reporte no es válido.');
      }
      if (result.alert !== null) {
        if (result.alert?.id !== result.report.target.id) throw new Error('La alerta reportada no es válida.');
        pageOf({ items: [result.alert] });
      }
      return result as ModerationDetail;
    },
    moderationDecisions(token: string, search = '', cursor?: string, signal?: AbortSignal) {
      return registry(token, 'decisions', validHistory, search, cursor, signal);
    },
    hiddenModerationAlerts(token: string, search = '', cursor?: string, signal?: AbortSignal) {
      return registry(token, 'hidden-alerts', validHiddenAlert, search, cursor, signal);
    },
    suspendedModerationAccounts(token: string, search = '', cursor?: string, signal?: AbortSignal) {
      return registry(token, 'suspended-accounts', validSuspendedAccount, search, cursor, signal);
    },
    async moderationIndicators(token: string, signal?: AbortSignal): Promise<ModerationIndicators> {
      const items = await request(token, { signal }, undefined, '/v1/admin/moderation/indicators') as Partial<ModerationIndicators> | null;
      if (!items || ![items.openReports, items.resolvedReports, items.hiddenAlerts, items.suspendedAccounts]
        .every(count => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)) {
        throw new Error('Los indicadores de moderación no son válidos.');
      }
      return items as ModerationIndicators;
    },
    async reverseModeration(token: string, decisionId: string, motive: string): Promise<void> {
      const reason = motive.trim();
      if (!identifier(decisionId) || !reason || [...reason].length > 500) throw new Error('La reversión no es válida.');
      await request(token, { method: 'POST', body: JSON.stringify({ reason }), headers: { 'Content-Type': 'application/json' } },
        undefined, `/v1/admin/moderation/decisions/${decisionId}/reversal`);
    },
    async decideModeration(token: string, input: { targetType: ModerationTargetType; targetId: string; reportId?: string; action: ModerationAction; reason: string }): Promise<void> {
      const reason = input.reason.trim();
      if ((input.targetType !== 'ALERT' && input.targetType !== 'ACCOUNT') || !UUID_PATTERN.test(input.targetId) ||
          (input.reportId !== undefined && !UUID_PATTERN.test(input.reportId)) ||
          !moderationActions.includes(input.action) || (input.action === 'DISMISS' && input.reportId === undefined) ||
          !reason || [...reason].length > 500) {
        throw new Error('La decisión no cumple las reglas de validación.');
      }
      await request(token, { method: 'POST', body: JSON.stringify({ ...input, reason }), headers: { 'Content-Type': 'application/json' } },
        undefined, '/v1/admin/moderation/decisions');
    },
    async create(token: string, prepared: PreparedAlert): Promise<unknown> {
      const result = await request(token, { method: 'POST', body: prepared.body, headers: {
        'Content-Type': 'application/json', 'Idempotency-Key': prepared.idempotencyKey,
      } });
      if (!isValidCreatedAlert(result)) {
        throw new Error('La respuesta de publicación no es válida.');
      }
      return result;
    },
    async uploadPhoto(token: string, alertId: string, photo: Blob): Promise<void> {
      if (photo.type !== 'image/jpeg' || photo.size < 1 || photo.size > 5 * 1024 * 1024) throw new Error('La foto debe ser JPEG y no superar 5 MiB.');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(alertId)) throw new Error('La alerta no es válida.');
      await request(token, { method: 'POST', body: photo, headers: { 'Content-Type': 'image/jpeg' } }, undefined, `/v1/alerts/${encodeURIComponent(alertId)}/photo`);
    },
    async getPhoto(token: string, alertId: string, signal?: AbortSignal): Promise<Blob> {
      if (!token) throw new ApiError(401);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(alertId)) throw new Error('La alerta no es válida.');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await transport(new URL(`/v1/alerts/${encodeURIComponent(alertId)}/photo`, endpoint).href, {
          method: 'GET', signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal, cache: 'no-store', redirect: 'error', credentials: 'omit',
          headers: { Accept: 'image/jpeg', Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new ApiError(response.status);
        if (response.status !== 200 || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'image/jpeg') throw new Error('La evidencia recibida no es un JPEG válido.');
        const photo = await response.blob();
        if (photo.size < 1 || photo.size > 5 * 1024 * 1024) throw new Error('La evidencia excede el tamaño permitido.');
        return photo;
      } finally { clearTimeout(timeout); }
    },
  };
}
