import { describe, expect, it, vi } from 'vitest';
import { createAlertsApi, ApiError } from './alerts';

const validAlert = { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', title: 'Alerta válida', description: 'Una descripción válida', category: 'accident', impact: 'unknown', severity: 'unknown', location: { latitude: 10, longitude: -74 }, observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', receivedAt: '2026-01-02T14:31:00Z', expiresAt: '2026-01-03T14:30:00Z', status: 'active', photoStatus: 'none', stillActiveCount: 0, noLongerActiveCount: 0 };

describe('alerts API', () => {
  it('requests the authorized list without persisting a token', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const api = createAlertsApi('https://api.example.test', transport);
    await expect(api.list('token-de-prueba')).resolves.toEqual({ items: [] });
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/alerts', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer token-de-prueba' }),
      cache: 'no-store',
    }));
  });

  it('posts the exact previously prepared body and idempotency key', async () => {
    const transport = vi.fn(async () => new Response(JSON.stringify(validAlert), { status: 201 }));
    const api = createAlertsApi('https://api.example.test', transport);
    await api.create('token', { idempotencyKey: '1234567890123456', body: '{"clientReportId":"abc"}' });
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/alerts', expect.objectContaining({
      method: 'POST', body: '{"clientReportId":"abc"}',
      headers: expect.objectContaining({ 'Idempotency-Key': '1234567890123456' }),
    }));
  });

  it('uploads a JPEG as raw bytes and requires the backend 204 acknowledgement', async () => {
    const photo = new Blob(['jpeg-data'], { type: 'image/jpeg' });
    const transport = vi.fn(async () => new Response(null, { status: 204 }));
    await createAlertsApi('https://api.example.test', transport).uploadPhoto('token', validAlert.id, photo);
    expect(transport).toHaveBeenCalledWith(`https://api.example.test/v1/alerts/${validAlert.id}/photo`, expect.objectContaining({
      method: 'POST', body: photo, headers: expect.objectContaining({ Authorization: 'Bearer token', 'Content-Type': 'image/jpeg' }),
    }));
    const ambiguous = createAlertsApi('https://api.example.test', async () => new Response(null, { status: 202 }));
    await expect(ambiguous.uploadPhoto('token', validAlert.id, photo)).rejects.toThrow();
  });

  it('fetches authenticated evidence without caching and rejects non-JPEG responses', async () => {
    const photo = new Blob(['jpeg'], { type: 'image/jpeg' });
    const transport = vi.fn(async () => new Response(photo, { status: 200, headers: { 'Content-Type': 'image/jpeg' } }));
    await expect(createAlertsApi('https://api.example.test', transport).getPhoto('token', validAlert.id)).resolves.toMatchObject({ type: 'image/jpeg' });
    expect(transport).toHaveBeenCalledWith(`https://api.example.test/v1/alerts/${validAlert.id}/photo`, expect.objectContaining({
      method: 'GET', cache: 'no-store', headers: expect.objectContaining({ Authorization: 'Bearer token' }),
    }));
    const invalid = createAlertsApi('https://api.example.test', async () => new Response('no', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
    await expect(invalid.getPhoto('token', validAlert.id)).rejects.toThrow();
  });

  it('exposes expired authorization without turning it into an empty list', async () => {
    const api = createAlertsApi('https://api.example.test', async () => new Response(null, { status: 401 }));
    await expect(api.list('expired')).rejects.toMatchObject({ status: 401 } satisfies Partial<ApiError>);
  });

  it('exposes the current state and detail of a moderation conflict', async () => {
    const problem = {
      status: 409, code: 'INVALID_TARGET_STATE', currentState: 'hidden',
      detail: 'La alerta ya está oculta.',
    };
    const api = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify(problem), {
      status: 409, headers: { 'Content-Type': 'application/problem+json' },
    }));
    await expect(api.decideModeration('token', {
      targetType: 'ALERT', targetId: validAlert.id, action: 'HIDE', reason: 'Revisado',
    })).rejects.toMatchObject(problem);
  });

  it('bounds a stalled API request so cached access can take over', async () => {
    vi.useFakeTimers();
    try {
      const api = createAlertsApi('https://api.example.test', (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')), { once: true });
      }));
      const request = api.list('token');
      const rejection = expect(request).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(15_000);
      await rejection;
    } finally { vi.useRealTimers(); }
  });

  it('keeps the request deadline active while reading a response body', async () => {
    vi.useFakeTimers();
    try {
      const transport = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => ({
        ok: true, status: 200,
        json: () => new Promise<unknown>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Body timed out', 'AbortError')), { once: true })),
      }) as Response);
      const request = createAlertsApi('https://api.example.test', transport).list('token');
      const rejection = expect(request).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(15_000);
      await rejection;
    } finally { vi.useRealTimers(); }
  });

  it('rejects malformed list responses rather than claiming no alerts exist', async () => {
    const api = createAlertsApi('https://api.example.test', async () => new Response('{}', { status: 200 }));
    await expect(api.list('token')).rejects.toThrow();
  });

  it('rejects incomplete alert entries and publication responses', async () => {
    const malformedList = createAlertsApi('https://api.example.test', async () => new Response('{"items":[{}]}', { status: 200 }));
    await expect(malformedList.list('token')).rejects.toThrow();
    const malformedCreate = createAlertsApi('https://api.example.test', async () => new Response('{}', { status: 201 }));
    await expect(malformedCreate.create('token', { idempotencyKey: '1234567890123456', body: '{}' })).rejects.toThrow();
  });

  it('refuses insecure or credential-bearing API destinations before sending a token', () => {
    expect(() => createAlertsApi('http://api.example.test')).toThrow();
    expect(() => createAlertsApi('https://name:secret@api.example.test')).toThrow();
    expect(() => createAlertsApi('http://127.0.0.1:8080')).not.toThrow();
  });
  it('never treats 202 or a truncated alert as confirmed publication', async () => {
    for (const [status, body] of [[202, validAlert], [201, { id: validAlert.id }]] as const) {
      const api = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify(body), { status }));
      await expect(api.create('token', { idempotencyKey: '1234567890123456', body: '{}' })).rejects.toThrow();
    }
  });
  it('rejects malformed required fields on a 201 response', async () => {
    const invalid = [
      { ...validAlert, id: 'not-uuid' }, { ...validAlert, title: '' }, { ...validAlert, authorAlias: '   ' },
      { ...validAlert, category: 'invented' }, { ...validAlert, impact: 'invented' }, { ...validAlert, severity: 'invented' },
      { ...validAlert, status: 'invented' }, { ...validAlert, photoStatus: 'invented' },
      { ...validAlert, observedAt: '2026-02-30T14:30:00Z' }, { ...validAlert, expiresAt: '' },
      { ...validAlert, location: { latitude: 91, longitude: 0 } }, { ...validAlert, stillActiveCount: -1 },
      { ...validAlert, noLongerActiveCount: 1.5 },
    ];
    for (const body of invalid) {
      const api = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify(body), { status: 201 }));
      await expect(api.create('token', { idempotencyKey: '1234567890123456', body: '{}' })).rejects.toThrow();
    }
  });
  it('passes an opaque pagination cursor without changing it', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ items: [] }), { status: 200 }));
    await createAlertsApi('https://api.example.test', transport).list('token', 'a+b/=');
    expect(new URL(transport.mock.calls[0][0] as string).searchParams.get('cursor')).toBe('a+b/=');
  });
  it('loads the current account through the protected profile endpoint', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' }), { status: 200 }));
    await createAlertsApi('https://api.example.test', transport).profile('token');
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/me', expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer token' }) }));
  });
  it('updates only the authenticated profile alias with a PATCH request', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Nuevo alias', role: 'user' }), { status: 200 }));
    const profile = await createAlertsApi('https://api.example.test', transport).updateAlias('token', 'Nuevo alias');
    expect(profile.alias).toBe('Nuevo alias');
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/me', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ alias: 'Nuevo alias' }), headers: expect.objectContaining({ Authorization: 'Bearer token' }) }));
  });
  it('rejects an invalid profile response after alias update', async () => {
    const api = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify({ id: '', alias: 'Otro', role: 'admin' }), { status: 200 }));
    await expect(api.updateAlias('token', 'Otro')).rejects.toThrow();
  });
  it('does not treat an accepted-but-unconfirmed alias update as successful', async () => {
    const api = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify({ id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Nuevo alias', role: 'user' }), { status: 202 }));
    await expect(api.updateAlias('token', 'Nuevo alias')).rejects.toThrow();
  });
  it('rejects list entries with missing or out-of-range coordinates', async () => {
    for (const location of [undefined, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: -181 }]) {
      const api = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify({ items: [{ ...validAlert, location }] }), { status: 200 }));
      await expect(api.list('token')).rejects.toThrow();
    }
  });
  it('posts an explicit nearby center and cursor without including them in the URL', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 }));
    await createAlertsApi('https://api.example.test', transport).nearby('token', { latitude: 10, longitude: -74 }, 'cursor-value');
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/alerts/nearby', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ center: { latitude: 10, longitude: -74 }, radiusMeters: 20000, limit: 25, cursor: 'cursor-value' }),
      headers: expect.objectContaining({ Authorization: 'Bearer token' }),
    }));
  });
  it('sends and removes the current user confirmation with authorization', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'DELETE' ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ value: 'still_active', updatedAt: '2026-01-02T14:31:00Z' }), { status: 200 }));
    const api = createAlertsApi('https://api.example.test', transport);
    const id = 'bfffcf41-d512-479c-b56a-1aac0dbdfb33';
    await api.confirm('token', id, 'still_active');
    expect(transport).toHaveBeenLastCalledWith(`https://api.example.test/v1/alerts/${id}/confirmation`, expect.objectContaining({ method: 'PUT', body: '{"value":"still_active"}', headers: expect.objectContaining({ Authorization: 'Bearer token' }) }));
    await api.removeConfirmation('token', id);
    expect(transport).toHaveBeenLastCalledWith(`https://api.example.test/v1/alerts/${id}/confirmation`, expect.objectContaining({ method: 'DELETE' }));
  });
  it('reads the current user confirmation and author flag', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ isAuthor: true, confirmation: null }), { status: 200 }));
    await expect(createAlertsApi('https://api.example.test', transport).myConfirmation('token', 'id')).resolves.toEqual({ isAuthor: true, confirmation: null });
  });
  it('rejects 202 confirmation responses even with an apparently valid body', async () => {
    const api = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify({ value: 'still_active', updatedAt: '2026-01-02T14:31:00Z' }), { status: 202 }));
    await expect(api.confirm('token', 'id', 'still_active')).rejects.toThrow();
    await expect(api.removeConfirmation('token', 'id')).rejects.toThrow();
  });
  it('includes selected filters in regular and nearby requests', async () => {
    const transport = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const api = createAlertsApi('https://api.example.test', transport);
    await api.list('token', 'page', { category: 'accident', severity: 'high' });
    const url = new URL(transport.mock.calls[0][0] as string);
    expect([url.searchParams.get('category'), url.searchParams.get('severity'), url.searchParams.get('cursor')]).toEqual(['accident', 'high', 'page']);
    await api.nearby('token', { latitude: 10, longitude: -74 }, undefined, { category: 'accident', severity: 'high' });
    expect(JSON.parse(transport.mock.calls[1][1]?.body as string)).toMatchObject({ category: 'accident', severity: 'high' });
  });
  it('submits an authenticated abuse report and handles an idempotent replay', async () => {
    const targetId = 'c3a83f18-49ab-4750-bfc8-664ef540f3ed';
    const transport = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({ id: 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39', created: false }), { status: 200 }));
    const receipt = await createAlertsApi('https://api.example.test', transport).reportAbuse('token', 'ALERT', targetId, '  Reporte engañoso  ');
    expect(receipt.created).toBe(false);
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/moderation/reports', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ targetType: 'ALERT', targetId, reason: 'Reporte engañoso' }), cache: 'no-store',
      headers: expect.objectContaining({ Authorization: 'Bearer token' }),
    }));
  });
  it('rejects malformed moderation receipts and decisions that were not committed', async () => {
    const invalidReceipt = createAlertsApi('https://api.example.test', async () => new Response('{"id":"invalid","created":true}', { status: 201 }));
    await expect(invalidReceipt.reportAbuse('token', 'ALERT', 'c3a83f18-49ab-4750-bfc8-664ef540f3ed', 'Abuso')).rejects.toThrow();
    const uncertain = createAlertsApi('https://api.example.test', async () => new Response(null, { status: 202 }));
    await expect(uncertain.decideModeration('token', { targetType: 'ALERT', targetId: 'c3a83f18-49ab-4750-bfc8-664ef540f3ed', action: 'HIDE', reason: 'Revisión' })).rejects.toThrow();
  });
  it('loads and validates the administrator moderation queue', async () => {
    const report = { id: 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39', reporterId: '3af6d915-e52e-42e3-b98c-16f55c2a996f',
      target: { type: 'ALERT', id: 'c3a83f18-49ab-4750-bfc8-664ef540f3ed', ownerId: 'c035a491-b99c-40ba-9cd1-c272d0b3c77d' },
      reporterAlias: 'Testigo vial', targetLabel: 'Cierre en Guaduas', status: 'open',
      reason: 'Contenido contradictorio', createdAt: '2026-11-23T12:00:00Z' };
    const response = { items: [report], nextCursor: 'después', total: 2 };
    const transport = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify(response), { status: 200 }));
    const reports = await createAlertsApi('https://api.example.test', transport).moderationReports('token', 'open', 'Guaduas', 'anterior');
    expect(reports).toEqual(response);
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/admin/moderation/reports?state=open&limit=20&search=Guaduas&cursor=anterior', expect.objectContaining({ cache: 'no-store' }));
  });
  it('accepts a current moderation detail only for the requested report', async () => {
    const id = 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39';
    const ownerId = 'c035a491-b99c-40ba-9cd1-c272d0b3c77d';
    const report = { id, reporterId: '3af6d915-e52e-42e3-b98c-16f55c2a996f',
      target: { type: 'ACCOUNT', id: ownerId, ownerId }, reporterAlias: 'Testigo vial', targetLabel: 'Transportista',
      status: 'open', reason: 'Contenido contradictorio', createdAt: '2026-11-23T12:00:00Z' };
    const payload = { report, owner: { id: ownerId, alias: 'Transportista', state: 'ACTIVE', role: 'USER' },
      alert: null, decision: null, allowedActions: ['SUSPEND', 'DISMISS'] };
    const transport = vi.fn(async () => new Response(JSON.stringify(payload)));
    const api = createAlertsApi('https://api.example.test', transport);
    await expect(api.moderationReport('token', id)).resolves.toEqual(payload);
    await expect(api.moderationReport('token', ownerId)).rejects.toThrow();
  });
  it('loads only well-formed paged audit history without caching and sends its search and cursor', async () => {
    const decision = { id: 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39', reportId: null,
      moderatorId: '3af6d915-e52e-42e3-b98c-16f55c2a996f', targetType: 'ALERT',
      targetId: 'c3a83f18-49ab-4750-bfc8-664ef540f3ed', action: 'HIDE', reason: 'Revisión confirmada',
      createdAt: '2026-11-23T12:00:00Z', moderatorAlias: 'Moderadora', targetLabel: 'Tramo en obras',
      reverses: null, reverted: false, reversible: true };
    const page = { items: [decision], total: 2, nextCursor: 'siguiente' };
    const transport = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify(page), { status: 200 }));
    const history = await createAlertsApi('https://api.example.test', transport).moderationDecisions('token', 'Tramo', 'anterior');
    expect(history).toEqual(page);
    expect(transport).toHaveBeenCalledWith('https://api.example.test/v1/admin/moderation/decisions?limit=20&search=Tramo&cursor=anterior', expect.objectContaining({ cache: 'no-store' }));
    const malformed = createAlertsApi('https://api.example.test', async () => new Response(JSON.stringify({
      ...page, items: [{ ...decision, action: 'GRANT_ADMIN' }],
    }), { status: 200 }));
    await expect(malformed.moderationDecisions('token')).rejects.toThrow();
  });

  it('requires a reason and a no-content confirmation for a linked moderation reversal', async () => {
    const id = 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39';
    const transport = vi.fn(async (_input: RequestInfo | URL) => new Response(null, { status: 204 }));
    const api = createAlertsApi('https://api.example.test', transport);
    await expect(api.reverseModeration('token', id, '   ')).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
    await api.reverseModeration('token', id, '  Estado verificado  ');
    expect(transport).toHaveBeenCalledWith(`https://api.example.test/v1/admin/moderation/decisions/${id}/reversal`,
      expect.objectContaining({ body: JSON.stringify({ reason: 'Estado verificado' }), method: 'POST' }));
    const uncertain = createAlertsApi('https://api.example.test', async () => new Response('{}', { status: 200 }));
    await expect(uncertain.reverseModeration('token', id, 'Estado verificado')).rejects.toThrow();
  });
});
