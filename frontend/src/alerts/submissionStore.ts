import type { PreparedAlert } from './prepareAlert';

export type SubmissionOwner = Readonly<{ issuer: string; subject: string }>;
export type StoredSubmission = Readonly<{
  issuer: string;
  subject: string;
  clientReportId: string;
  alertId?: string;
  idempotencyKey: string;
  body: string;
  status: 'prepared' | 'sending' | 'uncertain' | 'accepted' | 'rejected';
  photoStatus: 'none' | 'pending' | 'sending' | 'uncertain' | 'available' | 'rejected';
  photo?: Blob;
  automatic?: boolean;
  showSent?: boolean;
  createdAt: string;
  updatedAt: string;
}>;

const STORE = 'submissions';
const isPending = (record: StoredSubmission) => record.status === 'prepared' || record.status === 'sending' || record.status === 'uncertain';
const needsPhotoRetry = (record: StoredSubmission) => record.status === 'accepted' && (record.photoStatus === 'pending' || record.photoStatus === 'uncertain' || record.photoStatus === 'sending');
const needsPhotoReview = (record: StoredSubmission) => record.status === 'accepted' && record.photoStatus === 'rejected';

function validateOwner(owner: SubmissionOwner): void {
  if (!owner.issuer?.trim() || !owner.subject?.trim()) throw new Error('La identidad es obligatoria.');
}

function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, 2);
    let blocked = false;
    request.onupgradeneeded = event => {
      if ((event as IDBVersionChangeEvent).oldVersion === 0) request.result.createObjectStore(STORE, { keyPath: ['issuer', 'subject', 'clientReportId'] });
      else {
        const cursorRequest = request.transaction!.objectStore(STORE).openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          const record = cursor.value as Record<string, unknown>;
          if (!('photoStatus' in record)) cursor.update({ ...record, photoStatus: 'none' });
          cursor.continue();
        };
      }
    };
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir el almacenamiento.'));
    request.onblocked = () => { blocked = true; reject(new Error('La apertura del almacenamiento está bloqueada.')); };
  });
}

async function transaction<T>(factory: IDBFactory, name: string, mode: IDBTransactionMode,
  run: (store: IDBObjectStore, setResult: (value: T) => void) => void): Promise<T> {
  const database = await openDatabase(factory, name);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction(STORE, mode);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error('La transacción no se completó.'));
      try { run(tx.objectStore(STORE), value => { result = value; }); }
      catch (error) { tx.abort(); reject(error); }
    });
  } finally {
    database.close();
  }
}

function createRecord(owner: SubmissionOwner, prepared: PreparedAlert, photo?: Blob, automatic = false, showSent = true): StoredSubmission {
  validateOwner(owner);
  if (!prepared.idempotencyKey?.trim()) throw new Error('La clave de la operación es obligatoria.');
  let payload: unknown;
  try { payload = JSON.parse(prepared.body); } catch { throw new Error('El cuerpo de la alerta no es válido.'); }
  const reportId = (payload && typeof payload === 'object' && 'clientReportId' in payload) ? payload.clientReportId : undefined;
  if (typeof reportId !== 'string' || !reportId.trim()) throw new Error('La identidad del reporte es obligatoria.');
  const time = new Date().toISOString();
  if (photo && (photo.type !== 'image/jpeg' || photo.size > 5 * 1024 * 1024)) throw new Error('La foto debe ser JPEG y no superar 5 MiB.');
  if (photo && automatic) throw new Error('Las fotos requieren conexión.');
  const photoIntent = (payload as { photoIntent?: unknown }).photoIntent;
  if (photo && photoIntent !== 'pending') throw new Error('La intención de foto no coincide con el archivo.');
  return { issuer: owner.issuer, subject: owner.subject, clientReportId: reportId,
    idempotencyKey: prepared.idempotencyKey, body: prepared.body, status: 'prepared', photoStatus: photo ? 'pending' : 'none',
    ...(photo ? { photo } : {}), ...(automatic ? { automatic: true, showSent } : {}), createdAt: time, updatedAt: time };
}

export function createSubmissionStore(factory: IDBFactory = indexedDB, name = 'transpormap-submissions', ranges: typeof IDBKeyRange = globalThis.IDBKeyRange) {
  const ownerRange = (owner: SubmissionOwner) => ranges.bound([owner.issuer, owner.subject, ''], [owner.issuer, owner.subject, []]);
  return {
    async save(owner: SubmissionOwner, prepared: PreparedAlert, photo?: Blob, automatic = false, showSent = true): Promise<void> {
      const record = createRecord(owner, prepared, photo, automatic, showSent);
      return transaction<void>(factory, name, 'readwrite', (store) => { store.add(record); });
    },
    async listPending(owner: SubmissionOwner): Promise<StoredSubmission[]> {
      validateOwner(owner);
      return transaction(factory, name, 'readwrite', (store, setResult) => {
        const request = store.getAll(ownerRange(owner));
        request.onsuccess = () => {
          const records = request.result as StoredSubmission[];
          for (const record of records) {
            if (record.automatic && record.status === 'accepted' && (record.photoStatus === 'none' || record.photoStatus === 'available')) {
              store.delete([owner.issuer, owner.subject, record.clientReportId]);
            }
          }
          setResult(records.filter(record => isPending(record) || record.status === 'rejected' || needsPhotoRetry(record) || needsPhotoReview(record)));
        };
      });
    },
    async discardPending(owner: SubmissionOwner): Promise<number> {
      validateOwner(owner);
      return transaction<number>(factory, name, 'readwrite', (store, setResult) => {
        const request = store.getAll(ownerRange(owner));
        request.onsuccess = () => {
          const records = (request.result as StoredSubmission[])
            .filter(record => isPending(record) || record.status === 'rejected' || record.automatic || needsPhotoRetry(record) || needsPhotoReview(record));
          for (const record of records) store.delete([owner.issuer, owner.subject, record.clientReportId]);
          setResult(records.length);
        };
      });
    },
    async get(owner: SubmissionOwner, reportId: string): Promise<StoredSubmission | undefined> {
      validateOwner(owner);
      return transaction(factory, name, 'readonly', (store, setResult) => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => setResult(request.result as StoredSubmission | undefined);
      });
    },
    async getPhoto(owner: SubmissionOwner, reportId: string): Promise<Blob | undefined> {
      validateOwner(owner);
      return transaction(factory, name, 'readonly', (store, setResult) => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => setResult((request.result as StoredSubmission | undefined)?.photo);
      });
    },
    async markAccepted(owner: SubmissionOwner, reportId: string, alertId: string, idempotencyKey?: string): Promise<void> {
      validateOwner(owner);
      if (!alertId.trim()) throw new Error('La identidad de la alerta es obligatoria.');
      return transaction<void>(factory, name, 'readwrite', store => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const record = request.result as StoredSubmission | undefined;
          if (!record || record.status !== 'sending' || (idempotencyKey !== undefined && record.idempotencyKey !== idempotencyKey)) { store.transaction.abort(); return; }
          if (record.automatic && !record.photo) store.delete([owner.issuer, owner.subject, reportId]);
          else store.put({ ...record, status: 'accepted', alertId, updatedAt: new Date().toISOString() });
        };
      });
    },
    async claimPhoto(owner: SubmissionOwner, reportId: string): Promise<boolean> {
      validateOwner(owner);
      return transaction(factory, name, 'readwrite', store => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const record = request.result as StoredSubmission | undefined;
          if (!record || record.status !== 'accepted' || !record.photo || !['pending', 'uncertain'].includes(record.photoStatus)) { store.transaction.abort(); return; }
          store.put({ ...record, photoStatus: 'sending', updatedAt: new Date().toISOString() });
        };
      }).then(() => true, () => false);
    },
    async markPhotoUploaded(owner: SubmissionOwner, reportId: string): Promise<void> {
      validateOwner(owner);
      return transaction<void>(factory, name, 'readwrite', store => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const record = request.result as StoredSubmission | undefined;
          if (!record || record.photoStatus !== 'sending') { store.transaction.abort(); return; }
          store.put({ ...record, photoStatus: 'available', photo: undefined, updatedAt: new Date().toISOString() });
        };
      });
    },
    async markPhotoUncertain(owner: SubmissionOwner, reportId: string): Promise<void> {
      validateOwner(owner);
      return transaction<void>(factory, name, 'readwrite', store => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const record = request.result as StoredSubmission | undefined;
          if (!record || record.photoStatus !== 'sending') { store.transaction.abort(); return; }
          store.put({ ...record, photoStatus: 'uncertain', updatedAt: new Date().toISOString() });
        };
      });
    },
    async markPhotoRejected(owner: SubmissionOwner, reportId: string): Promise<void> {
      validateOwner(owner);
      return transaction<void>(factory, name, 'readwrite', store => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const record = request.result as StoredSubmission | undefined;
          if (!record || record.photoStatus !== 'sending') { store.transaction.abort(); return; }
          store.put({ ...record, photoStatus: 'rejected', updatedAt: new Date().toISOString() });
        };
      });
    },
    async claim(owner: SubmissionOwner, reportId: string): Promise<boolean> {
      validateOwner(owner);
      return transaction(factory, name, 'readwrite', (store, setResult) => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const value = request.result as StoredSubmission | undefined;
          if (!value || value.status !== 'prepared') { setResult(false); return; }
          store.put({ ...value, status: 'sending', updatedAt: new Date().toISOString() });
          setResult(true);
        };
      });
    },
    async markUncertain(owner: SubmissionOwner, reportId: string): Promise<void> {
      validateOwner(owner);
      return transaction(factory, name, 'readwrite', (store) => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const value = request.result as StoredSubmission | undefined;
          if (!value || value.status !== 'sending') { store.transaction.abort(); return; }
          store.put({ ...value, status: 'uncertain', ...(value.automatic ? { showSent: true } : {}), updatedAt: new Date().toISOString() });
        };
      });
    },
    async retryAutomatic(owner: SubmissionOwner, reportId: string): Promise<void> {
      validateOwner(owner);
      return transaction<void>(factory, name, 'readwrite', store => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const value = request.result as StoredSubmission | undefined;
          if (!value || !value.automatic || !['sending', 'uncertain'].includes(value.status)) return;
          store.put({ ...value, status: 'prepared', showSent: true, updatedAt: new Date().toISOString() });
        };
      });
    },
    async confirmPublished(owner: SubmissionOwner, reportId: string): Promise<boolean> {
      validateOwner(owner);
      return transaction<boolean>(factory, name, 'readwrite', (store, setResult) => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const value = request.result as StoredSubmission | undefined;
          if (!value || value.status !== 'uncertain') { setResult(false); return; }
          store.delete([owner.issuer, owner.subject, reportId]);
          setResult(true);
        };
      });
    },
    async markResolved(owner: SubmissionOwner, reportId: string, outcome: 'rejected'): Promise<void> {
      validateOwner(owner);
      return transaction<void>(factory, name, 'readwrite', (store) => {
        const request = store.get([owner.issuer, owner.subject, reportId]);
        request.onsuccess = () => {
          const value = request.result as StoredSubmission | undefined;
          if (!value || value.status !== 'sending') { store.transaction.abort(); return; }
          store.put({ ...value, status: outcome, updatedAt: new Date().toISOString() });
        };
      });
    },
  };
}
