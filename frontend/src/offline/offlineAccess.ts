import type { Alert, Profile } from '../api/alerts';

export type OfflineOwner = Readonly<{ issuer: string; subject: string }>;
const LAST_OWNER = 'transpormap-last-offline-owner';
export function rememberedOfflineOwner(): OfflineOwner | null {
  try {
    const value = JSON.parse(localStorage.getItem(LAST_OWNER) ?? 'null') as OfflineOwner | null;
    return value && value.issuer === 'urn:transpormap:local' && typeof value.subject === 'string' && value.subject ? value : null;
  } catch { return null; }
}
export function rememberOfflineOwner(owner: OfflineOwner | null): void {
  try {
    if (owner) localStorage.setItem(LAST_OWNER, JSON.stringify(owner));
    else localStorage.removeItem(LAST_OWNER);
  } catch { /* Offline access remains unavailable if storage is blocked. */ }
}
export type OfflineSnapshot = Readonly<{
  profile: Profile;
  alerts: readonly Alert[];
  validatedAt: string;
  alertsCachedAt: string | null;
}>;
type AccountRecord = OfflineOwner & {
  profile: Profile;
  validatedAt: string;
  lastObservedAt: string;
  alerts: Alert[];
  alertsCachedAt: string | null;
  revoked?: boolean;
  revocationMark?: string;
};

const STORE = 'accounts';
const DATABASE = 'transpormap-offline-access';
const REVOCATION_PREFIX = 'transpormap-offline-revoked:';
export const OFFLINE_ACCESS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
type MarkerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(name: 'localStorage' | 'sessionStorage'): MarkerStorage | undefined {
  try { return globalThis[name]; } catch { return undefined; }
}

export function offlineRevocationKey(owner: OfflineOwner): string {
  validOwner(owner);
  return `${REVOCATION_PREFIX}${encodeURIComponent(owner.issuer)}:${encodeURIComponent(owner.subject)}`;
}

function broadcastRevocation(key: string): void {
  try {
    const channel = new BroadcastChannel('transpormap-offline-access');
    channel.postMessage({ type: 'revoked', key });
    channel.close();
  } catch { /* the storage marker remains the cross-tab fallback */ }
}

function validOwner(owner: OfflineOwner): void {
  if (!owner.issuer?.trim() || !owner.subject?.trim()) throw new Error('La identidad es obligatoria.');
}

function validProfile(value: unknown): value is Profile {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Record<string, unknown>;
  return typeof profile.id === 'string' && typeof profile.alias === 'string' && !!profile.alias.trim() &&
    (profile.role === 'user' || profile.role === 'admin');
}

function validAlert(value: unknown): value is Alert {
  if (!value || typeof value !== 'object') return false;
  const alert = value as Record<string, unknown>;
  const location = alert.location as Record<string, unknown> | undefined;
  return typeof alert.id === 'string' && !!alert.id && typeof alert.title === 'string' &&
    typeof alert.description === 'string' && typeof alert.category === 'string' &&
    typeof alert.observedAt === 'string' && typeof alert.status === 'string' &&
    typeof alert.authorAlias === 'string' && !!location &&
    typeof location.latitude === 'number' && Number.isFinite(location.latitude) && location.latitude >= -90 && location.latitude <= 90 &&
    typeof location.longitude === 'number' && Number.isFinite(location.longitude) && location.longitude >= -180 && location.longitude <= 180;
}

function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: ['issuer', 'subject'] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir el almacenamiento offline.'));
    request.onblocked = () => reject(new Error('La apertura del almacenamiento offline está bloqueada.'));
  });
}

function transact<T>(factory: IDBFactory, name: string, mode: IDBTransactionMode,
  run: (store: IDBObjectStore, setResult: (value: T) => void) => void): Promise<T> {
  return openDatabase(factory, name).then(database => new Promise<T>((resolve, reject) => {
    let result: T;
    let settled = false;
    const tx = database.transaction(STORE, mode);
    tx.oncomplete = () => { settled = true; database.close(); resolve(result); };
    tx.onabort = () => { settled = true; database.close(); reject(tx.error ?? new Error('La transacción offline no se completó.')); };
    tx.onerror = () => { if (!settled) { database.close(); reject(tx.error ?? new Error('Falló la transacción offline.')); } };
    try {
      run(tx.objectStore(STORE), value => { result = value; });
    } catch (error) {
      tx.abort(); database.close(); reject(error);
    }
  }));
}

export function createOfflineAccessStore(factory: IDBFactory = indexedDB, name = DATABASE,
  localMarker: MarkerStorage | null | undefined = browserStorage('localStorage'),
  sessionMarker: MarkerStorage | null | undefined = browserStorage('sessionStorage')) {
  const markers = [localMarker, sessionMarker].filter((value): value is MarkerStorage => !!value);
  const markerKey = offlineRevocationKey;
  const revocationMark = (owner: OfflineOwner) => markers.map(storage => {
    try { return storage.getItem(markerKey(owner)); } catch { return null; }
  }).join('|');
  const isMarkedRevoked = (owner: OfflineOwner) => revocationMark(owner).split('|').some(Boolean);

  function load(store: IDBObjectStore, owner: OfflineOwner, complete: (record: AccountRecord | undefined) => void) {
    const request = store.get([owner.issuer, owner.subject]);
    request.onsuccess = () => complete(request.result as AccountRecord | undefined);
  }

  return {
    revocationMark(owner: OfflineOwner): string {
      validOwner(owner);
      return revocationMark(owner);
    },

    async captureValidationMark(owner: OfflineOwner): Promise<string> {
      validOwner(owner);
      return transact<string>(factory, name, 'readonly', (store, setResult) => {
        const request = store.get([owner.issuer, owner.subject]);
        request.onsuccess = () => {
          const existing = request.result as AccountRecord | undefined;
          setResult(JSON.stringify([revocationMark(owner), existing?.revocationMark ?? '']));
        };
      });
    },

    async clear(owner: OfflineOwner): Promise<void> {
      validOwner(owner);
      const key = markerKey(owner);
      const mark = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      for (const storage of markers) { try { storage.setItem(key, mark); } catch { /* try the remaining marker and IndexedDB */ } }
      broadcastRevocation(key);
      await transact<void>(factory, name, 'readwrite', store => {
        store.put({ issuer: owner.issuer, subject: owner.subject, revoked: true, revocationMark: mark });
      });
    },

    async recordValidation(owner: OfflineOwner, profile: Profile, at = new Date(), expectedMark?: string): Promise<boolean> {
      validOwner(owner);
      if (!validProfile(profile) || !Number.isFinite(at.getTime())) throw new Error('El perfil offline no es válido.');
      const accepted = await transact<boolean>(factory, name, 'readwrite', (store, setResult) => load(store, owner, existing => {
        const currentMark = JSON.stringify([revocationMark(owner), existing?.revocationMark ?? '']);
        if (expectedMark !== undefined && currentMark !== expectedMark) { setResult(false); return; }
        store.put({
          issuer: owner.issuer, subject: owner.subject, profile,
          validatedAt: at.toISOString(), lastObservedAt: at.toISOString(), alerts: existing?.alerts ?? [], alertsCachedAt: existing?.alertsCachedAt ?? null,
        } satisfies AccountRecord);
        setResult(true);
      }));
      if (!accepted) return false;
      const key = markerKey(owner);
      let expectedLocalMarks: string[] | undefined;
      try { if (expectedMark !== undefined) expectedLocalMarks = JSON.parse(expectedMark) as string[]; } catch { /* proceed with conditional current value */ }
      for (const storage of markers) {
        try {
          const expectedLocal = expectedLocalMarks?.[0]?.split('|')[markers.indexOf(storage)];
          if (expectedLocal === undefined || storage.getItem(key) === (expectedLocal || null)) storage.removeItem(key);
        }
        catch { /* online validation still remains usable */ }
      }
      return true;
    },

    async replaceAlerts(owner: OfflineOwner, alerts: readonly Alert[], at = new Date()): Promise<void> {
      validOwner(owner);
      if (!alerts.every(validAlert) || !Number.isFinite(at.getTime())) throw new Error('Las alertas offline no son válidas.');
      await transact<void>(factory, name, 'readwrite', (store) => load(store, owner, existing => {
        if (!existing) { store.transaction.abort(); return; }
        store.put({ ...existing, alerts: unique(alerts), alertsCachedAt: at.toISOString() });
      }));
    },

    async appendAlerts(owner: OfflineOwner, alerts: readonly Alert[], at = new Date()): Promise<void> {
      validOwner(owner);
      if (!alerts.every(validAlert) || !Number.isFinite(at.getTime())) throw new Error('Las alertas offline no son válidas.');
      await transact<void>(factory, name, 'readwrite', (store) => load(store, owner, existing => {
        if (!existing) { store.transaction.abort(); return; }
        store.put({ ...existing, alerts: unique([...(existing.alerts ?? []), ...alerts]) });
      }));
    },

    async read(owner: OfflineOwner, now = new Date()): Promise<OfflineSnapshot | undefined> {
      validOwner(owner);
      if (!Number.isFinite(now.getTime())) return undefined;
      if (isMarkedRevoked(owner)) return undefined;
      return transact<AccountRecord | undefined>(factory, name, 'readwrite', (store, setResult) => {
        load(store, owner, record => {
          if (!record || record.revoked) { setResult(undefined); return; }
          const validatedAt = Date.parse(record.validatedAt);
          const lastObservedAt = Date.parse(record.lastObservedAt ?? record.validatedAt);
          const timestamp = now.getTime();
          if (timestamp < validatedAt || timestamp < lastObservedAt || timestamp - validatedAt > OFFLINE_ACCESS_WINDOW_MS) {
            setResult(undefined);
            return;
          }
          const updated = { ...record, lastObservedAt: now.toISOString() };
          store.put(updated);
          setResult(updated);
        });
      }).then(record => {
        if (!record || record.revoked || !validProfile(record.profile) || !Array.isArray(record.alerts) || !record.alerts.every(validAlert)) return undefined;
        const validatedAt = Date.parse(record.validatedAt);
        const age = now.getTime() - validatedAt;
        if (!Number.isFinite(validatedAt) || age < 0 || age > OFFLINE_ACCESS_WINDOW_MS || !Number.isFinite(Date.parse(record.lastObservedAt ?? record.validatedAt))) return undefined;
        const cacheTime = record.alertsCachedAt ? Date.parse(record.alertsCachedAt) : NaN;
        const cacheAge = now.getTime() - cacheTime;
        const cacheIsCurrent = Number.isFinite(cacheTime) && cacheAge >= 0 && cacheAge <= OFFLINE_ACCESS_WINDOW_MS;
        return { profile: record.profile, alerts: cacheIsCurrent ? record.alerts : [], validatedAt: record.validatedAt,
          alertsCachedAt: cacheIsCurrent ? record.alertsCachedAt : null };
      });
    },
  };
}

function unique(alerts: readonly Alert[]): Alert[] {
  const byId = new Map<string, Alert>();
  for (const alert of alerts) byId.set(alert.id, alert);
  return [...byId.values()];
}
