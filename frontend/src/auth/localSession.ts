import type { AuthSession, SessionSource } from './session';

export type AuthStatus = 'loading' | 'ready' | 'expired' | 'unavailable' | 'limited' | 'forbidden';
type Operation = 'login' | 'register' | 'refresh' | 'logout';
const issuer = 'urn:transpormap:local';

export interface AuthController extends SessionSource {
  getStatus(): AuthStatus;
  restore(): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, alias: string): Promise<void>;
  signOut(): Promise<void>;
}

export class AuthError extends Error {
  constructor(readonly status: number, readonly retryAfter: number | null = null) {
    super('La operación de sesión no pudo completarse.');
  }
}

export function authErrorMessage(error: unknown): string {
  const code = error instanceof AuthError ? error.status : 0;
  if (code === 401) return 'Correo o contraseña incorrectos. Revisa tus datos e inténtalo de nuevo.';
  if (code === 403) return 'Tu cuenta no tiene permiso para continuar. Prueba con otra cuenta.';
  if (code === 429) {
    const delay = error instanceof AuthError && error.retryAfter ? error.retryAfter : 60;
    return `Demasiados intentos. Espera ${delay} segundos antes de volver a intentarlo.`;
  }
  if (code === 409) return 'No se pudo crear la cuenta con ese correo. Intenta iniciar sesión o usa otro correo.';
  if (code >= 400 && code < 500) return 'Revisa los datos ingresados e inténtalo de nuevo.';
  return 'El servidor no está disponible. Revisa tu conexión e inténtalo de nuevo.';
}

function claimsIn(token: string): { subject: string; expiresAt: number | null } | null {
  try {
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const claims = JSON.parse(atob(payload)) as { iss?: string; sub?: string; exp?: number };
    if (claims.iss !== issuer || typeof claims.sub !== 'string' || !claims.sub) return null;
    return {
      subject: claims.sub,
      expiresAt: typeof claims.exp === 'number' && Number.isFinite(claims.exp) ? claims.exp * 1000 : null,
    };
  } catch { return null; }
}

export function createLocalSession(transport: typeof fetch = fetch, browser?: Window): AuthController {
  let session: AuthSession | null = null;
  let status: AuthStatus = 'loading';
  let csrf: { headerName: string; token: string } | null = null;
  let refreshInFlight: Promise<void> | null = null;
  let revision = 0;
  const listeners = new Set<() => void>();
  const channel = browser && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('transpormap-session') : null;
  const notify = () => listeners.forEach(listener => listener());
  const locks = browser?.navigator.locks;
  let queue: Promise<unknown> = Promise.resolve();

  function ordered<T>(task: () => Promise<T>): Promise<T> {
    if (locks) return locks.request('transpormap-session', task);
    const next = queue.then(task);
    queue = next.catch(() => {});
    return next;
  }

  function clear(next: AuthStatus = 'ready') {
    session = null;
    status = next;
    notify();
  }

  if (channel) channel.onmessage = ({ data }) => {
    if (data === 'session-closed' || data === 'session-expired') {
      revision++;
      csrf = null;
      clear(data === 'session-expired' ? 'expired' : 'ready');
    }
  };

  async function send(path: string, init: RequestInit = {}): Promise<Response> {
    let response: Response;
    try {
      response = await transport('/v1/auth' + path, { ...init, credentials: 'same-origin', cache: 'no-store',
        redirect: 'error', signal: AbortSignal.timeout(12_000) });
    } catch { throw new AuthError(0); }
    if (!response.ok) throw new AuthError(response.status, Number(response.headers.get('Retry-After')) || null);
    return response;
  }

  async function post(operation: Operation, body?: Record<string, string>): Promise<Response> {
    const path = operation === 'refresh' || operation === 'logout' ? '/session/' + operation : '/' + operation;
    async function submit() {
      csrf ??= await (await send('/csrf')).json();
      if (!csrf?.headerName || !csrf.token) throw new AuthError(0);
      const headers: HeadersInit = { [csrf.headerName]: csrf.token };
      if (body) headers['Content-Type'] = 'application/json';
      return send(path, { method: 'POST', headers, body: body ? JSON.stringify(body) : undefined });
    }
    try { return await submit(); }
    catch (error) {
      if (!(error instanceof AuthError) || error.status !== 403) throw error;
      // Spring rejects a stale CSRF token before running the session operation.
      csrf = null;
      return submit();
    }
  }

  async function accept(response: Response, expectedRevision: number) {
    const token: { accessToken?: string; expiresIn?: number } = await response.json();
    const subject = token.accessToken ? claimsIn(token.accessToken)?.subject : null;
    if (!subject || !token.accessToken || !Number.isFinite(token.expiresIn) || token.expiresIn! <= 0) throw new AuthError(0);
    if (revision !== expectedRevision) return;
    csrf = null;
    session = { issuer, subject, accessToken: token.accessToken };
    status = 'ready';
    notify();
  }

  function refresh(): Promise<void> {
    if (refreshInFlight) return refreshInFlight;
    const expectedRevision = revision;
    refreshInFlight = ordered(async () => {
      if (revision !== expectedRevision) return;
      await accept(await post('refresh'), expectedRevision);
    }).finally(() => { refreshInFlight = null; });
    return refreshInFlight;
  }

  async function authenticate(operation: 'login' | 'register', credentials: Record<string, string>) {
    const expectedRevision = ++revision;
    await ordered(async () => { await accept(await post(operation, credentials), expectedRevision); });
  }

  function expire(expectedRevision: number) {
    if (revision !== expectedRevision || !session) return;
    revision++;
    csrf = null;
    clear('expired');
    channel?.postMessage('session-expired');
  }

  return {
    getSnapshot: () => session,
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async restore() {
      const expectedRevision = revision;
      status = 'loading'; notify();
      try { await refresh(); }
      catch (error) {
        if (revision !== expectedRevision) return;
        const code = error instanceof AuthError ? error.status : 0;
        clear(code === 401 ? 'ready' : code === 429 ? 'limited' : code === 403 ? 'forbidden' : 'unavailable');
      }
    },
    signIn(email, password) { return authenticate('login', { email, password }); },
    signUp(email, password, alias) { return authenticate('register', { email, password, alias }); },
    async signOut() {
      revision++;
      await ordered(async () => {
        await post('logout');
        csrf = null;
        clear();
        channel?.postMessage('session-closed');
      });
    },
    async request(input, init) {
      const headers = new Headers(init?.headers);
      const previous = headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
      const subject = claimsIn(previous)?.subject;
      if (!session || session.subject !== subject) return new Response(null, { status: 401 });
      const expectedRevision = revision;
      const sendWith = (token: string) => {
        const requestHeaders = new Headers(headers);
        requestHeaders.set('Authorization', 'Bearer ' + token);
        return transport(input, { ...init, headers: requestHeaders });
      };
      const renew = async () => {
        try {
          await refresh();
          return null;
        } catch (error) {
          if (error instanceof AuthError && (error.status === 401 || error.status === 403)) expire(expectedRevision);
          if (error instanceof AuthError && error.status > 0) return new Response(null, { status: error.status,
            headers: error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : undefined });
          throw error;
        }
      };
      const expiresAt = claimsIn(session.accessToken)?.expiresAt;
      // Refresh ahead of expiry to cover a token expiring in transit.
      const renewBeforeRequest = expiresAt != null && expiresAt <= Date.now() + 5_000;
      if (renewBeforeRequest) {
        const failure = await renew();
        if (failure) return failure;
      }
      if (!session || session.subject !== subject || revision !== expectedRevision) return new Response(null, { status: 401 });
      const attempted = session.accessToken;
      const response = await sendWith(attempted);
      if (response.status !== 401 || !session || session.subject !== subject || revision !== expectedRevision) return response;
      if (renewBeforeRequest) {
        if (session.accessToken === attempted) expire(expectedRevision);
        return response;
      }
      if (session.accessToken === attempted) {
        const failure = await renew();
        if (failure) return failure;
      }
      if (!session || session.subject !== subject || revision !== expectedRevision) return response;
      const renewed = session.accessToken;
      const retried = await sendWith(renewed);
      if (retried.status === 401 && session?.accessToken === renewed) expire(expectedRevision);
      return retried;
    },
  };
}
