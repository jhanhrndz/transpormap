import type { createSubmissionLock } from './submissionLock';
import type { createSubmissionStore, SubmissionOwner } from './submissionStore';
import type { PreparedAlert } from './prepareAlert';

type Store = Pick<ReturnType<typeof createSubmissionStore>, 'claim' | 'get' | 'markUncertain' | 'markResolved' | 'markAccepted' | 'markPhotoUncertain' | 'retryAutomatic'>;
type Lock = ReturnType<typeof createSubmissionLock>;

export function createSubmissionCoordinator(store: Store, lock: Lock) {
  return {
    async sendAutomatic(owner: SubmissionOwner, reportId: string,
      work: (snapshot: PreparedAlert) => Promise<{ kind: 'accepted' | 'rejected'; alertId?: string }>) {
      const identity = { issuer: owner.issuer, subject: owner.subject };
      return lock.run(identity, reportId, async () => {
        const previous = await store.get(identity, reportId);
        if (!previous?.automatic) return { status: 'unchanged' as const };
        await store.retryAutomatic(identity, reportId);
        if (!await store.claim(identity, reportId)) return { status: 'unchanged' as const };
        try {
          const result = await work(Object.freeze({ body: previous.body, idempotencyKey: previous.idempotencyKey }));
          if (result.kind === 'accepted' && result.alertId) {
            await store.markAccepted(identity, reportId, result.alertId, previous.idempotencyKey);
            return { status: 'accepted' as const };
          }
          if (result.kind === 'rejected') {
            await store.markResolved(identity, reportId, 'rejected');
            return { status: 'rejected' as const };
          }
          throw new Error('La respuesta no incluye una alerta.');
        } catch (error) {
          await store.retryAutomatic(identity, reportId);
          throw error;
        }
      });
    },
    async runClassified<T>(owner: SubmissionOwner, reportId: string,
      work: (snapshot: PreparedAlert) => Promise<{ kind: 'accepted' | 'rejected'; value: T; alertId?: string }>) {
      const identity = { issuer: owner.issuer, subject: owner.subject };
      return lock.run(identity, reportId, async () => {
        if (!await store.claim(identity, reportId)) return { status: 'not-prepared' as const };
        let result: { kind: 'accepted' | 'rejected'; value: T; alertId?: string };
        try {
          const submission = await store.get(identity, reportId);
          if (!submission || submission.status !== 'sending') throw new Error('No se encontró el intento reclamado.');
          result = await work(Object.freeze({ body: submission.body, idempotencyKey: submission.idempotencyKey }));
        } catch (workError) {
          try { await store.markUncertain(identity, reportId); }
          catch (storageError) { throw new AggregateError([workError, storageError], 'El trabajo y la actualización local fallaron.'); }
          throw workError;
        }
        if (result.kind === 'accepted') {
          if (!result.alertId) {
            await store.markUncertain(identity, reportId);
            return { status: 'uncertain' as const, value: result.value };
          }
          await store.markAccepted(identity, reportId, result.alertId);
        } else await store.markResolved(identity, reportId, 'rejected');
        return { status: result.kind, value: result.value };
      });
    },
    async run<T>(owner: SubmissionOwner, reportId: string, work: (snapshot: PreparedAlert) => Promise<T>) {
      const identity = { issuer: owner.issuer, subject: owner.subject };
      return lock.run(identity, reportId, async () => {
        if (!await store.claim(identity, reportId)) return { status: 'not-prepared' as const };
        let result: T;
        try {
          const submission = await store.get(identity, reportId);
          if (!submission || submission.status !== 'sending') {
            throw new Error('No se encontró el intento reclamado.');
          }
          const snapshot = Object.freeze({ body: submission.body, idempotencyKey: submission.idempotencyKey });
          result = await work(snapshot);
        } catch (workError) {
          try { await store.markUncertain(identity, reportId); }
          catch (storageError) { throw new AggregateError([workError, storageError], 'El trabajo y la actualización local fallaron.'); }
          throw workError;
        }
        await store.markUncertain(identity, reportId);
        return { status: 'uncertain' as const, value: result };
      });
    },
    async markInterrupted(owner: SubmissionOwner, reportId: string) {
      const identity = { issuer: owner.issuer, subject: owner.subject };
      return lock.run(identity, reportId, async () => {
        const submission = await store.get(identity, reportId);
        if (submission?.status !== 'sending') return { status: 'unchanged' as const };
        await store.markUncertain(identity, reportId);
        return { status: 'uncertain' as const };
      });
    },
    async markPhotoInterrupted(owner: SubmissionOwner, reportId: string) {
      const identity = { issuer: owner.issuer, subject: owner.subject };
      return lock.run(identity, `photo-${reportId}`, async () => {
        const submission = await store.get(identity, reportId);
        if (submission?.status !== 'accepted' || submission.photoStatus !== 'sending') return { status: 'unchanged' as const };
        await store.markPhotoUncertain(identity, reportId);
        return { status: 'uncertain' as const };
      });
    },
  };
}
