import { expect, test, vi } from 'vitest';
import { createLocalSession } from './localSession';

function jwt(mark: string) {
  return 'head.' + btoa(JSON.stringify({ iss: 'urn:transpormap:local', sub: 'driver', mark })) + '.sig';
}

function access(mark: string) {
  return Response.json({ accessToken: jwt(mark), expiresIn: 300 });
}

const csrf = (token: string) => Response.json({ token, headerName: 'X-XSRF-TOKEN' });

test('restores a session through same-origin CSRF and refresh, then clears it on logout', async () => {
  const transport = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(csrf('first')).mockResolvedValueOnce(access('restored'))
    .mockResolvedValueOnce(csrf('second')).mockResolvedValueOnce(new Response(null, { status: 204 }));
  const auth = createLocalSession(transport);

  expect(auth.getStatus()).toBe('loading');
  await auth.restore();
  expect(auth.getSnapshot()).toMatchObject({ accessToken: jwt('restored') });
  expect(transport).toHaveBeenNthCalledWith(2, '/v1/auth/session/refresh', expect.objectContaining({
    credentials: 'same-origin', method: 'POST', headers: { 'X-XSRF-TOKEN': 'first' },
  }));
  await auth.signOut();
  expect(auth.getSnapshot()).toBeNull();
  expect(transport.mock.calls[3][0]).toBe('/v1/auth/session/logout');
});

test('refreshes a stale CSRF token once before retrying the guarded POST', async () => {
  const transport = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(csrf('old')).mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(csrf('new')).mockResolvedValueOnce(access('logged-in'));
  const auth = createLocalSession(transport);
  await auth.signIn('driver@example.invalid', 'demo');

  expect(transport).toHaveBeenNthCalledWith(4, '/v1/auth/login', expect.objectContaining({
    headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': 'new' },
  }));
  expect(auth.getSnapshot()?.accessToken).toBe(jwt('logged-in'));
});

test('renews an expired bearer and retries the protected request with the current bearer', async () => {
  const transport = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(csrf('first')).mockResolvedValueOnce(access('old'))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(csrf('second')).mockResolvedValueOnce(access('fresh'))
    .mockResolvedValueOnce(Response.json({ id: 'driver' }));
  const auth = createLocalSession(transport);
  await auth.restore();

  const response = await auth.request!('/v1/me', { headers: { Authorization: 'Bearer ' + jwt('old') } });
  expect(response.status).toBe(200);
  expect(new Headers(transport.mock.calls[5][1]?.headers).get('Authorization')).toBe('Bearer ' + jwt('fresh'));
});

test('distinguishes an unavailable service from a missing session on startup', async () => {
  const offline = createLocalSession(vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')));
  await offline.restore();
  expect(offline.getStatus()).toBe('unavailable');
  const anonymous = createLocalSession(vi.fn<typeof fetch>()
    .mockResolvedValueOnce(csrf('first')).mockResolvedValueOnce(new Response(null, { status: 401 })));
  await anonymous.restore();
  expect(anonymous.getStatus()).toBe('ready');
  expect(anonymous.getSnapshot()).toBeNull();
});
