import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { observeLiveConsole } from './live-console';

const password = 'RutaDemo-2026!';
const location = { latitude: 4.711, longitude: -74.072 };
test.use({ geolocation: location, permissions: ['geolocation'], viewport: { width: 1366, height: 900 } });

function waitForApi(page: Page, method: string, pathname: string) {
  return page.waitForResponse(response => response.request().method() === method && new URL(response.url()).pathname === pathname);
}

async function section(page: Page, name: string, hash: string) {
  await expect.soft(page).toHaveURL(new RegExp(`#${hash}$`));
  await expect.soft(page.getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page');
}

async function credentials(page: Page, email: string) {
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
}

async function createAlert(request: APIRequestContext, title: string) {
  const csrf = await request.get('/v1/auth/csrf');
  expect(csrf.status()).toBe(200);
  const { headerName, token } = await csrf.json() as { headerName: string; token: string };
  const registration = await request.post('/v1/auth/register', { headers: { [headerName]: token }, data: {
    email: `r13-${randomUUID()}@demo.invalid`, alias: 'Conductora de prueba', password,
  } });
  expect(registration.status()).toBe(201);
  const { accessToken } = await registration.json() as { accessToken: string };
  const id = randomUUID();
  const creation = await request.post('/v1/alerts', { headers: {
    Authorization: `Bearer ${accessToken}`, 'Idempotency-Key': id,
  }, data: {
    clientReportId: id, title, description: 'Un carril en servicio. Aviso sintético del recorrido R1.3.',
    category: 'poor_road', impact: 'partial', severity: 'medium', observedAt: new Date().toISOString(), photoIntent: 'none', location,
  } });
  expect(creation.status()).toBe(201);
  return ((await creation.json()) as { id: string }).id;
}

test('publicar desde el mapa y guardar el perfil conservan la sección activa', async ({ page }) => {
  const console = observeLiveConsole(page);
  console.expectHttp('POST', '/v1/auth/session/refresh', 401);
  await page.goto('/');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Conductora de recorrido');
  await credentials(page, `r13-${randomUUID()}@demo.invalid`);
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();

  await page.getByRole('button', { name: /Publicar alerta/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  await dialog.getByLabel('Título').fill(`Carril habilitado ${randomUUID().slice(0, 8)}`);
  await dialog.getByLabel('Descripción').fill('Prueba de publicación desde el mapa y conservación de la sección.');
  const publication = waitForApi(page, 'POST', '/v1/alerts');
  await dialog.getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  expect((await publication).status()).toBe(201);
  await expect(dialog).toBeHidden();
  await expect.soft(page.locator('.toast').getByRole('status').filter({ hasText: 'Alerta publicada.' })).toBeVisible();
  await expect.soft(page.locator('#workspace-content').getByText(/^Alerta publicada\./)).toHaveCount(0);
  await section(page, 'Mapa', 'map');

  await page.getByRole('button', { name: 'Perfil', exact: true }).click();
  await page.getByLabel('Alias visible en tus publicaciones').fill('Conductora ruta Caribe');
  const profile = waitForApi(page, 'PATCH', '/v1/me');
  await page.getByRole('button', { name: 'Guardar alias' }).click();
  expect((await profile).status()).toBe(200);
  await expect(page.getByText('Alias actualizado.', { exact: true }).first()).toBeVisible();
  await section(page, 'Perfil', 'profile');
  console.assertClean();
});

test('publicar un pendiente al volver la conexión conserva Mis reportes', async ({ page, context }) => {
  const console = observeLiveConsole(page);
  console.expectHttp('POST', '/v1/auth/session/refresh', 401);
  await page.goto('/');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Conductora sin conexión');
  await credentials(page, `r13-${randomUUID()}@demo.invalid`);
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  const title = `Pendiente en carretera ${randomUUID().slice(0, 8)}`;
  await page.getByRole('button', { name: /Publicar alerta/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  await dialog.getByLabel('Título').fill(title);
  await dialog.getByLabel('Descripción').fill('Prueba de envío de un reporte guardado mientras faltaba conexión.');
  console.expectDisconnection(true);
  await context.setOffline(true);
  await dialog.getByRole('button', { name: 'Guardar para enviar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await section(page, 'Mapa', 'map');
  const submission = waitForApi(page, 'POST', '/v1/alerts');
  await context.setOffline(false);
  console.expectDisconnection(false);

  await page.getByRole('button', { name: 'Mis reportes', exact: true }).click();
  const pending = page.locator('.pending-report').filter({ hasText: title });
  expect((await submission).status()).toBe(201);
  await expect(pending).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Mis reportes' }).getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  await section(page, 'Mis reportes', 'mine');
  console.assertClean();
});

test('confirmar, retirar y reportar no vuelven a la sección de Moderación', async ({ page, request }) => {
  const title = `Carril restringido ${randomUUID().slice(0, 8)}`;
  const alertId = await createAlert(request, title);
  const console = observeLiveConsole(page);
  console.expectHttp('POST', '/v1/auth/session/refresh', 401);
  await page.goto('/');
  await credentials(page, 'moderador@demo.invalid');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByRole('button', { name: 'Moderación', exact: true }).click();
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const confirmationPath = `/v1/alerts/${alertId}/confirmation`;

  const confirm = waitForApi(page, 'PUT', confirmationPath);
  await card.getByRole('button', { name: 'Sigue vigente', exact: true }).click();
  expect((await confirm).status()).toBe(200);
  await expect(card.getByRole('button', { name: 'Sigue vigente', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await section(page, 'Alertas', 'alerts');

  const markResolved = waitForApi(page, 'PUT', confirmationPath);
  await card.getByRole('button', { name: 'Ya no está vigente', exact: true }).click();
  expect((await markResolved).status()).toBe(200);
  await expect(card.getByRole('button', { name: 'Ya no está vigente', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await section(page, 'Alertas', 'alerts');

  const remove = waitForApi(page, 'DELETE', confirmationPath);
  await card.getByRole('button', { name: 'Retirar mi confirmación', exact: true }).click();
  expect((await remove).status()).toBe(204);
  await expect(card.getByRole('button', { name: 'Retirar mi confirmación', exact: true })).toHaveCount(0);
  await section(page, 'Alertas', 'alerts');

  await card.getByText('Reportar contenido', { exact: true }).click();
  await card.getByLabel('Motivo del reporte').fill('El contenido se envía a revisión desde el listado de alertas.');
  const abuse = waitForApi(page, 'POST', '/v1/moderation/reports');
  await card.getByRole('button', { name: 'Enviar reporte', exact: true }).click();
  expect((await abuse).status()).toBe(201);
  await expect(page.getByText('Reporte recibido para revisión.', { exact: true }).first()).toBeVisible();
  await section(page, 'Alertas', 'alerts');
  console.assertClean();
});
