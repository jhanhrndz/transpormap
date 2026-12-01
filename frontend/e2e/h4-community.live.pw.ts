import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { observeLiveConsole } from './live-console';

const password = 'RutaDemo-2026!';

async function register(client: APIRequestContext, email: string, alias: string) {
  const csrf = await client.get('/v1/auth/csrf');
  expect(csrf.ok()).toBe(true);
  const { headerName, token } = await csrf.json();
  const registration = await client.post('/v1/auth/register', { data: { email, alias, password }, headers: { [headerName]: token } });
  expect(registration.status()).toBe(201);
  return { Authorization: `Bearer ${(await registration.json()).accessToken}` };
}

async function captureThemes(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(`${name}-escritorio-claro.png`) });
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
  await page.screenshot({ path: info.outputPath(`${name}-escritorio-oscuro.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath(`${name}-movil-oscuro.png`) });
  await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
  await page.screenshot({ path: info.outputPath(`${name}-movil-claro.png`) });
  await page.setViewportSize({ width: 1280, height: 900 });
}

test('muestra reputación real y cierra una alerta sin confundirla con la expiración', async ({ page, playwright, baseURL }, info) => {
  test.setTimeout(90_000);
  const console = observeLiveConsole(page);
  console.expectHttp('POST', '/v1/auth/session/refresh', 401);
  const owner = await playwright.request.newContext({ baseURL });
  const observer = await playwright.request.newContext({ baseURL });
  const code = randomUUID().slice(0, 8);
  const email = `autor-h4-${code}@demo.invalid`;
  const title = `Paso alternado en Calarcá · ${code}`;
  const olderTitle = `Paso restablecido en La Línea · ${code}`;
  try {
    const author = await register(owner, email, 'Conductora de prueba');
    const other = await register(observer, `testigo-h4-${code}@demo.invalid`, 'Testigo de prueba');
    async function publish(title: string, observedAt: string) {
      const key = randomUUID();
      const response = await owner.post('/v1/alerts', {
        headers: { ...author, 'Idempotency-Key': key },
        data: { clientReportId: key, title, description: 'La cuadrilla guía el tránsito sobre un carril.',
          category: 'poor_road', impact: 'partial', severity: 'medium', observedAt, photoIntent: 'none',
          location: { latitude: 4.525, longitude: -75.642 } },
      });
      expect(response.status()).toBe(201);
      return response.json() as Promise<{ id: string; status: string }>;
    }
    const active = await publish(title, new Date().toISOString());
    const expired = await publish(olderTitle, new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString());
    expect(active.status).toBe('active');
    expect(expired.status).toBe('expired');
    const closure = `/v1/alerts/${active.id}/closure`;
    expect((await observer.put(closure, { headers: other })).status()).toBe(403);
    expect((await owner.put(`/v1/alerts/${expired.id}/closure`, { headers: author })).status()).toBe(409);
    const vote = `/v1/alerts/${active.id}/confirmation`;
    const first = await observer.put(vote, { headers: other, data: { value: 'still_active' } });
    const again = await observer.put(vote, { headers: other, data: { value: 'still_active' } });
    expect(first.status()).toBe(200);
    expect(again.status()).toBe(200);
    expect(await again.json()).toEqual(await first.json());

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/#profile');
    await page.getByLabel('Correo electrónico').fill(email);
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    const reputation = page.getByRole('region', { name: 'Reputación comunitaria' });
    await expect(reputation.getByText('1 alerta confirmada por la comunidad')).toBeVisible();
    await captureThemes(page, info, 'reputacion');

    await page.getByRole('button', { name: 'Mis reportes', exact: true }).click();
    const currentReport = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title }) });
    const oldReport = page.getByRole('article').filter({ has: page.getByRole('heading', { name: olderTitle }) });
    const close = currentReport.getByRole('button', { name: 'Cerrar alerta' });
    await expect(oldReport.getByText('Vencida', { exact: true })).toBeVisible();
    await expect(oldReport.getByRole('button', { name: 'Cerrar alerta' })).toHaveCount(0);
    await close.click();
    const dialog = page.getByRole('dialog', { name: 'Cerrar alerta' });
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    const done = page.waitForResponse(response => new URL(response.url()).pathname === closure && response.request().method() === 'PUT');
    await dialog.getByRole('button', { name: 'Confirmar cierre' }).click();
    const result = await done;
    expect(result.status()).toBe(200);
    expect(await result.json()).toMatchObject({ id: active.id, status: 'closed', closureReason: 'author_closed' });
    const replay = await owner.put(closure, { headers: author });
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ id: active.id, status: 'closed', closureReason: 'author_closed' });
    await expect(currentReport.getByText('Cerrada por quien la publicó.')).toBeVisible();
    await expect(currentReport.getByRole('heading', { name: title })).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: 'Alerta cerrada.' })).toBeVisible();
    await expect(page).toHaveURL(/#mine$/);
    await captureThemes(page, info, 'cierre');

    await page.getByRole('button', { name: 'Perfil', exact: true }).click();
    await expect(reputation.getByText('1 alerta confirmada por la comunidad')).toBeVisible();
    console.assertClean();
  } finally {
    await Promise.all([owner.dispose(), observer.dispose()]);
  }
});
