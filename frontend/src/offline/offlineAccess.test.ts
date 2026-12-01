import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createOfflineAccessStore } from './offlineAccess';

const owner = { issuer: 'https://identity.example', subject: 'driver-1' };
const otherOwner = { issuer: 'https://identity.example', subject: 'driver-2' };
const profile = { id: 'a410a997-2e19-4efa-9ac2-812b9de13bbf', alias: 'Conductor', role: 'user' as const };
const alert = {
  id: '4fcff585-b477-4f41-bae5-091c9057db13', title: 'Cierre en vía', description: 'Cierre parcial en la ruta.',
  category: 'partial_closure', observedAt: '2026-01-02T14:30:00Z', status: 'active', authorAlias: 'Otra persona',
  location: { latitude: 10, longitude: -74 },
};
let factory: IDBFactory;
const validatedAt = new Date('2026-01-01T00:00:00Z');

beforeEach(() => { factory = new IDBFactory(); });

describe('offline access grant', () => {
  it('stores profile and previously authorized alerts for the same account', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    await expect(store.read(owner, new Date('2026-01-02T00:00:00Z'))).resolves.toMatchObject({ profile, alerts: [alert] });
    await expect(store.read(otherOwner, new Date('2026-01-02T00:00:00Z'))).resolves.toBeUndefined();
  });

  it('expires cached access after seven days and rejects future validation times', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    await expect(store.read(owner, new Date('2026-01-07T23:59:59Z'))).resolves.toBeDefined();
    await expect(store.read(owner, new Date('2026-01-08T00:00:01Z'))).resolves.toBeUndefined();
    await expect(store.read(owner, new Date('2025-12-31T23:59:59Z'))).resolves.toBeUndefined();
  });

  it('rejects a device clock moved behind the last observed offline time', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    await store.read(owner, new Date('2026-01-04T00:00:00Z'));
    await expect(store.read(owner, new Date('2026-01-03T00:00:00Z'))).resolves.toBeUndefined();
  });

  it('refreshes the online validation time without discarding the cached feed', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    await store.recordValidation(owner, { ...profile, alias: 'Nuevo alias' }, new Date('2026-01-03T00:00:00Z'));
    await expect(store.read(owner, new Date('2026-01-07T00:00:00Z'))).resolves.toMatchObject({
      profile: { alias: 'Nuevo alias' }, alerts: [alert],
    });
  });

  it('appends pages once and keeps alert snapshots isolated by account', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    await store.appendAlerts(owner, [alert, { ...alert, id: '2fcff585-b477-4f41-bae5-091c9057db13', title: 'Otro cierre' }], new Date('2026-01-02T00:00:00Z'));
    await store.recordValidation(otherOwner, { ...profile, id: 'b410a997-2e19-4efa-9ac2-812b9de13bbf' }, validatedAt);
    await expect(store.read(owner, new Date('2026-01-02T00:00:01Z'))).resolves.toMatchObject({ alerts: [{ id: alert.id }, { title: 'Otro cierre' }] });
    await expect(store.read(otherOwner, new Date('2026-01-02T00:00:01Z'))).resolves.toMatchObject({ alerts: [] });
  });

  it('does not extend the first cached page lifetime when a later page is appended', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    await store.recordValidation(owner, profile, new Date('2026-01-03T00:00:00Z'));
    await store.appendAlerts(owner, [{ ...alert, id: '2fcff585-b477-4f41-bae5-091c9057db13' }], new Date('2026-01-07T00:00:00Z'));
    await expect(store.read(owner, new Date('2026-01-08T00:00:01Z'))).resolves.toMatchObject({ alerts: [], alertsCachedAt: null });
  });

  it('removes cached access after the server denies the account', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    await store.clear(owner);
    await expect(store.read(owner, new Date('2026-01-02T00:00:00Z'))).resolves.toBeUndefined();
    await store.recordValidation(owner, profile, new Date('2026-01-03T00:00:00Z'));
    await expect(store.read(owner, new Date('2026-01-03T00:00:01Z'))).resolves.toMatchObject({ profile, alerts: [] });
  });

  it('keeps revocation closed across a failed IndexedDB tombstone write', async () => {
    const values = new Map<string, string>();
    const marker = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
    const store = createOfflineAccessStore(factory, 'offline-test', marker, null);
    await store.recordValidation(owner, profile, validatedAt);
    await store.replaceAlerts(owner, [alert], validatedAt);
    const failingFactory = { open: () => { throw new Error('IndexedDB unavailable'); } } as unknown as IDBFactory;
    await expect(createOfflineAccessStore(failingFactory, 'offline-test', marker, null).clear(owner)).rejects.toThrow();
    await expect(store.read(owner, new Date('2026-01-02T00:00:00Z'))).resolves.toBeUndefined();
  });

  it('does not let a validation request started before revocation restore offline access', async () => {
    const store = createOfflineAccessStore(factory, 'offline-test');
    await store.recordValidation(owner, profile, validatedAt);
    const startedWith = await store.captureValidationMark(owner);
    await store.clear(owner);
    await expect(store.recordValidation(owner, profile, new Date('2026-01-02T00:00:00Z'), startedWith)).resolves.toBe(false);
    await expect(store.read(owner, new Date('2026-01-02T00:00:00Z'))).resolves.toBeUndefined();
  });
});
