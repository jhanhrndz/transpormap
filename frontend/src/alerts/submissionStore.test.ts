import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { createSubmissionStore } from './submissionStore';

const account = { issuer: 'https://identity.example', subject: 'one' };
const otherAccount = { issuer: 'https://identity.example', subject: 'two' };
const otherIssuer = { issuer: 'https://other.example', subject: 'one' };
const prepared = {
  idempotencyKey: 'key-original',
  body: JSON.stringify({ clientReportId: 'report-1', title: 'Alerta original' }),
};
let factory: IDBFactory;

beforeEach(() => { factory = new IDBFactory(); });

describe('IndexedDB submission store', () => {
  it('removes a recovered automatic submission when the server confirms it', async () => {
    const store = createSubmissionStore(factory, 'recovered-online', IDBKeyRange);
    await store.save(account, prepared, undefined, true, false);
    await store.claim(account, 'report-1');
    await store.markUncertain(account, 'report-1');
    await store.retryAutomatic(account, 'report-1');
    await store.claim(account, 'report-1');
    await store.markAccepted(account, 'report-1', 'server-alert-1');
    expect(await store.listPending(account)).toEqual([]);
    expect(await store.get(account, 'report-1')).toBeUndefined();
  });
  it('does not remove a pending submission for a different idempotency key', async () => {
    const store = createSubmissionStore(factory, 'key-check', IDBKeyRange);
    await store.save(account, prepared, undefined, true);
    await store.claim(account, 'report-1');
    await expect(store.markAccepted(account, 'report-1', 'server-alert-1', 'wrong-key')).rejects.toThrow();
    expect((await store.get(account, 'report-1'))?.status).toBe('sending');
    await store.markAccepted(account, 'report-1', 'server-alert-1', prepared.idempotencyKey);
    expect(await store.get(account, 'report-1')).toBeUndefined();
  });
  it('retains the exact request and separates records by their composite key', async () => {
    const first = createSubmissionStore(factory, 'test');
    await first.save(account, prepared);
    const reopened = createSubmissionStore(factory, 'test');
    const saved = await reopened.get(account, 'report-1');
    expect(saved).toMatchObject({ ...prepared, clientReportId: 'report-1', status: 'prepared' });
    expect(await reopened.get(otherAccount, 'report-1')).toBeUndefined();
    expect(await reopened.get(otherIssuer, 'report-1')).toBeUndefined();
  });

  it('does not overwrite an existing request with the same identity', async () => {
    const store = createSubmissionStore(factory, 'test');
    await store.save(account, prepared);
    await expect(store.save(account, { ...prepared, body: JSON.stringify({ clientReportId: 'report-1', title: 'Distinto' }) })).rejects.toThrow();
    expect((await store.get(account, 'report-1'))?.body).toBe(prepared.body);
  });

  it('permits one concurrent claim and allows another store to mark it uncertain', async () => {
    const first = createSubmissionStore(factory, 'test');
    const second = createSubmissionStore(factory, 'test');
    await first.save(account, prepared);
    const claims = await Promise.all([first.claim(account, 'report-1'), second.claim(account, 'report-1')]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const anotherStore = createSubmissionStore(factory, 'test');
    await anotherStore.markUncertain(account, 'report-1');
    expect(await anotherStore.get(account, 'report-1')).toMatchObject({ ...prepared, status: 'uncertain' });
    expect(await anotherStore.claim(account, 'report-1')).toBe(false);
  });

  it('does not claim or change a record when a different composite key is supplied', async () => {
    const store = createSubmissionStore(factory, 'test');
    await store.save(account, prepared);
    expect(await store.claim(otherAccount, 'report-1')).toBe(false);
    await expect(store.markUncertain(otherAccount, 'report-1')).rejects.toThrow();
    expect((await store.get(account, 'report-1'))?.status).toBe('prepared');
  });

  it('removes only an uncertain report after the owner confirms it was already published', async () => {
    const store = createSubmissionStore(factory, 'manual-published-review', IDBKeyRange);
    const withPhoto = { ...prepared, body: JSON.stringify({ clientReportId: 'report-1', title: 'Alerta original', photoIntent: 'pending' }) };
    await store.save(account, withPhoto, new Blob(['jpeg-data'], { type: 'image/jpeg' }));
    await store.save(otherAccount, withPhoto, new Blob(['other-jpeg'], { type: 'image/jpeg' }));
    await store.claim(account, 'report-1');
    await store.markUncertain(account, 'report-1');

    await expect(store.confirmPublished(account, 'report-1')).resolves.toBe(true);
    await expect(store.get(account, 'report-1')).resolves.toBeUndefined();
    await expect(store.getPhoto(account, 'report-1')).resolves.toBeUndefined();
    await expect(store.get(otherAccount, 'report-1')).resolves.toBeDefined();
    await expect(store.confirmPublished(account, 'report-1')).resolves.toBe(false);
  });

  it('rejects requests without an identity or invalid body', async () => {
    const store = createSubmissionStore(factory, 'test');
    await expect(store.save({ issuer: '', subject: 'one' }, prepared)).rejects.toThrow();
    await expect(store.save(account, { idempotencyKey: '', body: '{}' })).rejects.toThrow();
    await expect(store.save(account, { idempotencyKey: 'k', body: 'not json' })).rejects.toThrow();
  });

  it('lists pending attempts only for the requested issuer and subject', async () => {
    const store = createSubmissionStore(factory, 'test', IDBKeyRange);
    await store.save(account, prepared);
    await store.save(otherAccount, prepared);
    await store.save(otherIssuer, prepared);
    await store.claim(account, 'report-1');
    await store.markUncertain(account, 'report-1');
    expect(await store.listPending(account)).toMatchObject([{ ...prepared, status: 'uncertain' }]);
    expect(await store.listPending(otherAccount)).toMatchObject([{ ...prepared, status: 'prepared' }]);
    expect(await store.listPending({ issuer: 'https://missing.example', subject: 'one' })).toEqual([]);
  });

  it('preserves multiple distinct pending submissions for one account across tabs', async () => {
    const one = createSubmissionStore(factory, 'test', IDBKeyRange);
    const two = createSubmissionStore(factory, 'test', IDBKeyRange);
    const distinct = { ...prepared, body: JSON.stringify({ clientReportId: 'report-2', title: 'Otra alerta' }) };
    await Promise.all([one.save(account, prepared), two.save(account, distinct)]);
    expect(await one.listPending(account)).toHaveLength(2);
    expect(await two.listPending(otherAccount)).toHaveLength(0);
  });

  it('discards only pending records belonging to the requested account', async () => {
    const store = createSubmissionStore(factory, 'discard-test', IDBKeyRange);
    const second = { ...prepared, body: JSON.stringify({ clientReportId: 'report-2' }) };
    const photo = new Blob(['jpeg-data'], { type: 'image/jpeg' });
    const rejectedPhoto = { ...prepared, body: JSON.stringify({ clientReportId: 'report-3', photoIntent: 'pending' }) };
    await store.save(account, prepared);
    await store.save(account, second);
    await store.save(account, rejectedPhoto, photo);
    await store.claim(account, 'report-3');
    await store.markAccepted(account, 'report-3', 'server-alert-3');
    await store.claimPhoto(account, 'report-3');
    await store.markPhotoRejected(account, 'report-3');
    await store.save(otherAccount, prepared);
    await expect(store.discardPending(account)).resolves.toBe(3);
    expect(await store.listPending(account)).toEqual([]);
    expect(await store.getPhoto(account, 'report-3')).toBeUndefined();
    expect(await store.listPending(otherAccount)).toHaveLength(1);
  });

  it('retains rejected content for review after reopening and allows a fresh attempt', async () => {
    const store = createSubmissionStore(factory, 'test', IDBKeyRange);
    await store.save(account, prepared);
    await store.claim(account, 'report-1');
    await store.markResolved(account, 'report-1', 'rejected');
    expect(await createSubmissionStore(factory, 'test', IDBKeyRange).listPending(account))
      .toMatchObject([{ status: 'rejected', body: prepared.body }]);
    await expect(store.save(account, { idempotencyKey: 'new-key', body: JSON.stringify({ clientReportId: 'report-2' }) })).resolves.toBeUndefined();
  });

  it('keeps a photo Blob with its report and separates photo retry state from alert delivery', async () => {
    const store = createSubmissionStore(factory, 'photo-test', IDBKeyRange);
    const photo = new Blob(['jpeg-data'], { type: 'image/jpeg' });
    const withPhoto = { ...prepared, body: JSON.stringify({ clientReportId: 'report-1', title: 'Alerta con foto', photoIntent: 'pending' }) };
    await store.save(account, withPhoto, photo);
    expect(await store.getPhoto(account, 'report-1')).toEqual(photo);
    expect(await store.getPhoto(otherAccount, 'report-1')).toBeUndefined();
    expect(await createSubmissionStore(factory, 'photo-test', IDBKeyRange).getPhoto(account, 'report-1')).toEqual(photo);
    await store.claim(account, 'report-1');
    await store.markAccepted(account, 'report-1', 'server-alert-1');
    expect(await store.claimPhoto(account, 'report-1')).toBe(true);
    await store.markPhotoUncertain(account, 'report-1');
    const saved = await store.get(account, 'report-1');
    expect(saved).toMatchObject({ status: 'accepted', alertId: 'server-alert-1', photoStatus: 'uncertain' });
    expect(await store.listPending(account)).toHaveLength(1);
    expect(await store.claim(account, 'report-1')).toBe(false);
  });

  it('persists the accepted alert ID atomically with acceptance so an offline photo can be retried after restart', async () => {
    const store = createSubmissionStore(factory, 'atomic-photo-acceptance', IDBKeyRange);
    const photo = new Blob(['jpeg-data'], { type: 'image/jpeg' });
    const withPhoto = { ...prepared, body: JSON.stringify({ clientReportId: 'report-1', title: 'Alerta con foto', photoIntent: 'pending' }) };
    await store.save(account, withPhoto, photo);
    await store.claim(account, 'report-1');

    await store.markAccepted(account, 'report-1', 'server-alert-1');

    const reopened = createSubmissionStore(factory, 'atomic-photo-acceptance', IDBKeyRange);
    expect(await reopened.get(account, 'report-1')).toMatchObject({ status: 'accepted', alertId: 'server-alert-1', photoStatus: 'pending' });
    expect(await reopened.claimPhoto(account, 'report-1')).toBe(true);
  });

  it('keeps a definitively rejected photo for review without offering an automatic retry', async () => {
    const store = createSubmissionStore(factory, 'photo-rejected', IDBKeyRange);
    const photo = new Blob(['jpeg-data'], { type: 'image/jpeg' });
    const withPhoto = { ...prepared, body: JSON.stringify({ clientReportId: 'report-1', title: 'Alerta con foto', photoIntent: 'pending' }) };
    await store.save(account, withPhoto, photo);
    await store.claim(account, 'report-1');
    await store.markAccepted(account, 'report-1', 'server-alert-1');
    await store.claimPhoto(account, 'report-1');
    await store.markPhotoRejected(account, 'report-1');
    expect(await store.listPending(account)).toMatchObject([{ status: 'accepted', photoStatus: 'rejected' }]);
    expect(await store.getPhoto(account, 'report-1')).toEqual(photo);
  });
});
