import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { observeLiveConsole } from './live-console';

test.use({ geolocation: { latitude: 4.711, longitude: -74.072, accuracy: 15 }, permissions: ['geolocation'] });

test('publica una ubicación con referencia y la encuentra tras recargar', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 1000 });
  const title = `Control de carril ${randomUUID().slice(0, 8)}`;
  const reference = 'Km 19 · entrada al retorno';
  await page.goto('/');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Prueba de recorrido');
  await page.getByLabel('Correo electrónico').fill(`h2-${randomUUID()}@demo.invalid`);
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Reportar aquí' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mi ubicación', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: /Publicar alerta/ }).click();
  const report = page.getByRole('dialog', { name: 'Publicar alerta' });
  await expect(report).toBeVisible();
  await expect(report.getByRole('spinbutton')).toHaveCount(0);
  await report.getByText('Detalles avanzados', { exact: true }).click();
  await expect(report.getByLabel('Latitud del pin')).toHaveText(/^-?\d+\.\d+$/);
  await report.getByText('Detalles avanzados', { exact: true }).click();
  const picker = report.getByRole('group', { name: 'Mapa para ubicar la alerta' });
  await expect(picker.locator('.report-location-outline')).toBeVisible();
  await picker.click({ position: { x: 120, y: 110 } });
  await expect(report.getByRole('status')).toContainText('Pin colocado.');
  await report.getByRole('button', { name: 'Usar mi ubicación', exact: true }).click();
  await expect(report.getByText(/±\s*15\s*m/)).toBeVisible();
  const pin = report.getByRole('button', { name: 'Pin de ubicación', exact: true });
  const pinBounds = (await pin.boundingBox())!;
  await page.mouse.move(pinBounds.x + pinBounds.width / 2, pinBounds.y + pinBounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(pinBounds.x + pinBounds.width / 2 + 12, pinBounds.y + pinBounds.height / 2, { steps: 4 });
  await page.mouse.up();
  await pin.press('ArrowRight');
  await report.getByLabel('Título').fill(title);
  await report.getByLabel('Descripción').fill('Trabajos en la berma y paso a un carril. Prueba sintética del recorrido.');
  await report.getByLabel('Referencia del lugar').fill(reference);
  await page.screenshot({ path: testInfo.outputPath('selector-escritorio-claro.png') });

  const creation = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/v1/alerts');
  await report.getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  const response = await creation;
  expect(response.status()).toBe(201);
  const created = await response.json() as { id: string; placeReference: string; location: { longitude: number; latitude: number } };
  expect(created.placeReference).toBe(reference);
  expect(created.location.latitude).toBeCloseTo(4.711, 2);
  expect(created.location.longitude).toBeGreaterThan(-74.072);

  await page.reload();
  await page.getByRole('button', { name: 'Alertas', exact: true }).first().click();
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(card.getByText(`Referencia del lugar: ${reference}`, { exact: true })).toBeVisible();
  const cards = page.locator('.cabina-feed .alert-post');
  await expect(cards.nth(1)).toBeAttached();
  const first = await cards.nth(0).boundingBox();
  const second = await cards.nth(1).boundingBox();
  expect(first?.x).toBe(second?.x);
  expect(second!.y).toBeGreaterThan(first!.y);
  await page.screenshot({ path: testInfo.outputPath('feed-escritorio-claro.png') });
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
  await page.screenshot({ path: testInfo.outputPath('feed-escritorio-oscuro.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('feed-movil-oscuro.png') });
  await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
  await page.screenshot({ path: testInfo.outputPath('feed-movil-claro.png') });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Mapa', exact: true }).first().click();
  const marker = page.locator(`[data-alert-id="${created.id}"]`);
  await expect(marker).toBeVisible();
  await marker.press('Enter');
  const pinTitle = page.locator('.leaflet-popup').getByRole('button', { name: title, exact: true });
  await expect(pinTitle).toBeFocused();
  await pinTitle.press('Enter');
  const details = page.getByRole('dialog', { name: 'Detalle de alerta' });
  const closeDetails = details.getByRole('button', { name: 'Cerrar' });
  await expect(closeDetails).toBeFocused();
  await expect(details.getByRole('heading', { name: title })).toBeVisible();
  await expect(details.getByText(`Referencia del lugar: ${reference}`)).toBeVisible();
  await expect(details.getByText('Severidad: Por confirmar')).toBeVisible();
  await expect(details.getByText('Confirmación de la comunidad')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('detalle-escritorio.png') });
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await expect(pinTitle).toBeFocused();
  const originalTitle = await pinTitle.elementHandle();
  const refreshedMap = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/v1/alerts/map' && response.ok());
  await page.setViewportSize({ width: 390, height: 844 });
  await refreshedMap;
  await expect(page.locator('.map-state')).toHaveCount(0);
  expect(await pinTitle.evaluate((element, original) => element === original, originalTitle)).toBe(true);
  await expect(pinTitle).toBeFocused();
  const zoom = (await page.locator('.leaflet-control-zoom-in').boundingBox())!;
  const locate = (await page.getByRole('button', { name: 'Mi ubicación', exact: true }).boundingBox())!;
  expect(locate.x).toBeCloseTo(zoom.x, 0);
  expect(locate.width).toBe(zoom.width);
  expect(locate.height).toBe(zoom.height);
  await pinTitle.click();
  await expect(closeDetails).toBeFocused();
  const sheet = (await details.boundingBox())!;
  expect(sheet.y + sheet.height).toBeCloseTo(844, 0);
  await page.screenshot({ path: testInfo.outputPath('detalle-movil.png') });
  await closeDetails.click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
  await page.getByRole('button', { name: 'Publicar alerta', exact: false }).click();
  await expect(report).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('selector-escritorio-oscuro.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await report.getByRole('group', { name: 'Mapa para ubicar la alerta' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('selector-movil-oscuro.png') });
  await report.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
  await page.getByRole('button', { name: 'Publicar alerta', exact: false }).click();
  await expect(report).toBeVisible();
  await report.getByRole('group', { name: 'Mapa para ubicar la alerta' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('selector-movil-claro.png') });
});

test('muestra solo los reportes de la cuenta en el historial real', async ({ page, playwright, baseURL }, info) => {
  const browserConsole = observeLiveConsole(page);
  browserConsole.expectHttp('POST', '/v1/auth/session/refresh', 401);
  const owner = await playwright.request.newContext({ baseURL });
  const other = await playwright.request.newContext({ baseURL });
  const key = randomUUID().slice(0, 8);
  const title = 'Paso alternado en la Ruta 45 · ' + key;
  const foreignTitle = 'Cierre preventivo en la Ruta 25 · ' + key;
  const reference = 'Km 25 · peaje';
  const password = 'RutaDemo-2026!';

  async function publish(client: APIRequestContext, email: string, title: string) {
    const csrf = await client.get('/v1/auth/csrf');
    expect(csrf.ok()).toBe(true);
    const { headerName, token } = await csrf.json();
    const registration = await client.post('/v1/auth/register', {
      headers: { [headerName]: token }, data: { alias: 'Conductor ' + key, email, password },
    });
    expect(registration.status()).toBe(201);
    const { accessToken } = await registration.json();
    const id = randomUUID();
    const options = {
      headers: { Authorization: 'Bearer ' + accessToken, 'Idempotency-Key': id },
      data: { clientReportId: id, title, description: 'Hay señalización de obra y paso en un solo carril.',
        category: 'poor_road', impact: 'partial', severity: 'medium', photoIntent: 'none',
        observedAt: new Date().toISOString(), location: { latitude: 4.711, longitude: -74.072 },
        placeReference: reference },
    };
    const publication = await client.post('/v1/alerts', options);
    expect(publication.status()).toBe(201);
    const replay = await client.post('/v1/alerts', options);
    expect(replay.status()).toBe(200);
    expect((await replay.json()).id).toBe((await publication.json()).id);
  }
  try {
    const email = 'historial-' + key + '@demo.invalid';
    await publish(owner, email, title);
    await publish(other, 'otra-cuenta-' + key + '@demo.invalid', foreignTitle);
    await page.goto('/');
    await page.getByLabel('Correo electrónico').fill(email);
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    await page.getByRole('button', { name: 'Alertas', exact: true }).click();
    await expect(page.getByRole('heading', { name: foreignTitle })).toBeVisible();
    await page.getByLabel(/Filtrar por severidad/).selectOption('high');
    const history = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/me/alerts' && response.ok());
    await page.getByRole('button', { name: 'Mis reportes', exact: true }).click();
    const response = await history;
    expect(await response.json()).toMatchObject({ total: 1, nextCursor: null, items: [{ title, placeReference: reference, isAuthor: true }] });
    const personal = page.getByRole('region', { name: 'Mis reportes' });
    await expect(personal.getByRole('heading', { name: title })).toBeVisible();
    await expect(personal.getByText(reference)).toBeVisible();
    await expect(personal.getByText(foreignTitle)).toHaveCount(0);
    await page.reload();
    await expect(personal.getByRole('heading', { name: title })).toHaveCount(1);
    await expect(personal.getByLabel('Total de reportes publicados')).toHaveText('1');
    await expect(page.getByRole('heading', { name: 'Borradores y envíos pendientes' })).toBeVisible();
    await expect(page).toHaveURL(/#mine$/);
    await page.screenshot({ path: info.outputPath('mis-reportes-escritorio-claro.png') });
    await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
    await page.screenshot({ path: info.outputPath('mis-reportes-escritorio-oscuro.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: info.outputPath('mis-reportes-movil-oscuro.png') });
    await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
    await page.screenshot({ path: info.outputPath('mis-reportes-movil-claro.png') });
    expect(await page.locator('body').evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(390);
    browserConsole.assertClean();
  } finally { await Promise.all([owner.dispose(), other.dispose()]); }
});
