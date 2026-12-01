import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createSubmissionStore } from './submissionStore';
import { createSubmissionLock, type LockProvider } from './submissionLock';
import { createSubmissionCoordinator } from './submissionCoordinator';

const owner = { issuer: 'https://identity.example', subject: 'one' };
const id = '4c5208fa-1cbd-4fa7-aec9-2c306c408f78';
const prepared = { idempotencyKey: 'key', body: JSON.stringify({ clientReportId: id }) };

function locks(): LockProvider {
  const held = new Set<string>();
  return { async request(name, _options, callback) {
    if (held.has(name)) return callback(null);
    held.add(name);
    try { return await callback({ name }); } finally { held.delete(name); }
  } };
}

describe('submission coordinator', () => {
  it('retries an offline report with its original body and idempotency key after a lost response', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'automatic-retry');
    await store.save(owner, prepared, undefined, true);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    const sent: typeof prepared[] = [];
    await expect(coordinator.sendAutomatic(owner, id, async snapshot => {
      sent.push(snapshot);
      throw new Error('response lost');
    })).rejects.toThrow('response lost');
    expect((await store.get(owner, id))?.status).toBe('prepared');
    await coordinator.sendAutomatic(owner, id, async snapshot => {
      sent.push(snapshot);
      return { kind: 'accepted', alertId: 'same-alert' };
    });
    expect(sent).toEqual([prepared, prepared]);
    expect(await store.get(owner, id)).toMatchObject({ status: 'accepted', alertId: 'same-alert' });
  });

  it('persists a confirmed response as accepted', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    const outcome = await coordinator.runClassified(owner, id, async () => ({ kind: 'accepted', value: { id: 'alert-1' }, alertId: 'alert-1' }));
    expect(outcome).toEqual({ status: 'completed', value: { status: 'accepted', value: { id: 'alert-1' } } });
    expect((await store.get(owner, id))?.status).toBe('accepted');
  });

  it('recovers an abandoned photo upload only after its report-scoped lock is released', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'photo-interruption');
    const photo = new Blob(['jpeg-data'], { type: 'image/jpeg' });
    const withPhoto = { ...prepared, body: JSON.stringify({ clientReportId: id, photoIntent: 'pending' }) };
    await store.save(owner, withPhoto, photo);
    await store.claim(owner, id);
    await store.markAccepted(owner, id, 'server-alert-1');
    await store.claimPhoto(owner, id);
    const provider = locks();
    const firstLock = createSubmissionLock(provider, crypto.subtle);
    const second = createSubmissionCoordinator(store, createSubmissionLock(provider, crypto.subtle));
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const wait = new Promise<void>(resolve => { release = resolve; });
    const activeUpload = firstLock.run(owner, `photo-${id}`, async () => { entered(); await wait; });
    await started;
    expect(await second.markPhotoInterrupted(owner, id)).toEqual({ status: 'busy' });
    expect((await store.get(owner, id))?.photoStatus).toBe('sending');
    release();
    await activeUpload;
    expect(await second.markPhotoInterrupted(owner, id)).toEqual({ status: 'completed', value: { status: 'uncertain' } });
    expect((await store.get(owner, id))?.photoStatus).toBe('uncertain');
    expect(await store.getPhoto(owner, id)).toEqual(photo);
  });

  it('persists a definitive validation rejection without marking it sent', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    expect(await coordinator.runClassified(owner, id, async () => ({ kind: 'rejected', value: 'invalid' })))
      .toEqual({ status: 'completed', value: { status: 'rejected', value: 'invalid' } });
    expect((await store.get(owner, id))?.status).toBe('rejected');
  });

  it('persists a timeout as uncertain and does not permit a repeated claim', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    await expect(coordinator.runClassified(owner, id, async () => { throw new Error('timeout'); })).rejects.toThrow('timeout');
    expect((await store.get(owner, id))?.status).toBe('uncertain');
    expect(await coordinator.runClassified(owner, id, async () => ({ kind: 'accepted', value: 'x' })))
      .toEqual({ status: 'completed', value: { status: 'not-prepared' } });
  });
  it('holds the operation lock through async work and the uncertain transition', async () => {
    const factory = new IDBFactory();
    const store = createSubmissionStore(factory, 'test');
    const provider = locks();
    const first = createSubmissionCoordinator(store, createSubmissionLock(provider, crypto.subtle));
    const second = createSubmissionCoordinator(store, createSubmissionLock(provider, crypto.subtle));
    await store.save(owner, prepared);
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const wait = new Promise<void>(resolve => { release = resolve; });
    const operation = first.run(owner, id, async () => { entered(); await wait; return 'work completed'; });
    await started;
    expect((await store.get(owner, id))?.status).toBe('sending');
    expect(await second.markInterrupted(owner, id)).toEqual({ status: 'busy' });
    expect((await store.get(owner, id))?.status).toBe('sending');
    release();
    expect(await operation).toEqual({ status: 'completed', value: { status: 'uncertain', value: 'work completed' } });
    expect((await store.get(owner, id))?.status).toBe('uncertain');
  });

  it('does not mutate data or invoke work if locking is unavailable', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(undefined, crypto.subtle));
    const callback = vi.fn(async () => {});
    expect(await coordinator.run(owner, id, callback)).toEqual({ status: 'unavailable' });
    expect(await coordinator.markInterrupted(owner, id)).toEqual({ status: 'unavailable' });
    expect(callback).not.toHaveBeenCalled();
    expect((await store.get(owner, id))?.status).toBe('prepared');
  });

  it('makes failed work uncertain and never invokes work for an already claimed operation', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    await expect(coordinator.run(owner, id, async () => { throw new Error('work failed'); })).rejects.toThrow('work failed');
    expect((await store.get(owner, id))?.status).toBe('uncertain');
    const callback = vi.fn(async () => {});
    expect(await coordinator.run(owner, id, callback)).toEqual({ status: 'completed', value: { status: 'not-prepared' } });
    expect(callback).not.toHaveBeenCalled();
  });

  it('retains both work and persistence failures without claiming a durable transition', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const coordinator = createSubmissionCoordinator({ ...store, markUncertain: async () => { throw new Error('storage failed'); } }, createSubmissionLock(locks(), crypto.subtle));
    await expect(coordinator.run(owner, id, async () => { throw new Error('work failed'); })).rejects.toBeInstanceOf(AggregateError);
    expect((await store.get(owner, id))?.status).toBe('sending');
  });

  it('rejects after successful work when persisting uncertainty fails and does not repeat work', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const failingStore = { ...store, markUncertain: async () => { throw new Error('storage failed'); } };
    const coordinator = createSubmissionCoordinator(failingStore, createSubmissionLock(locks(), crypto.subtle));
    const work = vi.fn(async () => 'completed');
    await expect(coordinator.run(owner, id, work)).rejects.toThrow('storage failed');
    expect((await store.get(owner, id))?.status).toBe('sending');
    expect(await coordinator.run(owner, id, work)).toEqual({ status: 'completed', value: { status: 'not-prepared' } });
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('keeps the lock until the state transition has committed', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const wait = new Promise<void>(resolve => { release = resolve; });
    const delayedStore = { ...store, markUncertain: async (...args: Parameters<typeof store.markUncertain>) => {
      entered();
      await wait;
      await store.markUncertain(...args);
    } };
    const provider = locks();
    const first = createSubmissionCoordinator(delayedStore, createSubmissionLock(provider, crypto.subtle));
    const second = createSubmissionCoordinator(store, createSubmissionLock(provider, crypto.subtle));
    const operation = first.run(owner, id, async () => 'finished');
    await started;
    expect(await second.markInterrupted(owner, id)).toEqual({ status: 'busy' });
    expect((await store.get(owner, id))?.status).toBe('sending');
    release();
    await operation;
    expect((await store.get(owner, id))?.status).toBe('uncertain');
  });

  it('marks an explicitly identified interrupted attempt uncertain under the lock', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    await store.claim(owner, id);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    expect(await coordinator.markInterrupted(owner, id)).toEqual({ status: 'completed', value: { status: 'uncertain' } });
    expect((await store.get(owner, id))?.status).toBe('uncertain');
  });

  it('delivers only the immutable saved body and key to work after claiming', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    const work = vi.fn(async (snapshot: Readonly<{ body: string; idempotencyKey: string }>) => {
      expect(snapshot).toEqual(prepared);
      expect(Object.isFrozen(snapshot)).toBe(true);
      expect((await store.get(owner, id))?.status).toBe('sending');
      return 'done';
    });
    await coordinator.run(owner, id, work);
    expect(work).toHaveBeenCalledOnce();
    expect((await store.get(owner, id))?.body).toBe(prepared.body);
    expect((await store.get(owner, id))?.idempotencyKey).toBe(prepared.idempotencyKey);
  });

  it('does not supply a request when the composite key differs', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const otherOwner = { ...owner, subject: 'two' };
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(locks(), crypto.subtle));
    const work = vi.fn(async () => {});
    expect(await coordinator.run(otherOwner, id, work)).toEqual({ status: 'completed', value: { status: 'not-prepared' } });
    expect(work).not.toHaveBeenCalled();
    expect((await store.get(owner, id))?.status).toBe('prepared');
  });

  it('does not supply a snapshot if the lock request fails', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const failing: LockProvider = { request: async () => { throw new Error('lock failed'); } };
    const coordinator = createSubmissionCoordinator(store, createSubmissionLock(failing, crypto.subtle));
    const work = vi.fn(async () => {});
    await expect(coordinator.run(owner, id, work)).rejects.toThrow('lock failed');
    expect(work).not.toHaveBeenCalled();
    expect((await store.get(owner, id))?.status).toBe('prepared');
  });

  it('does not invoke work if rereading the claimed record fails', async () => {
    const store = createSubmissionStore(new IDBFactory(), 'test');
    await store.save(owner, prepared);
    const failingStore = { ...store, get: async () => { throw new Error('read failed'); } };
    const coordinator = createSubmissionCoordinator(failingStore, createSubmissionLock(locks(), crypto.subtle));
    const work = vi.fn(async () => {});
    await expect(coordinator.run(owner, id, work)).rejects.toThrow('read failed');
    expect(work).not.toHaveBeenCalled();
    expect((await store.get(owner, id))?.status).toBe('uncertain');
  });
});
