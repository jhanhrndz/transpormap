import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.use({ geolocation: { latitude: 4.711, longitude: -74.072, accuracy: 15 }, permissions: ['geolocation'] });

test('recarga sin conexión y envía el reporte guardado al regresar la conexión', async ({ page, context }) => {
  test.setTimeout(90000);
  await page.goto('/#alerts');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Conductora offline');
  await page.getByLabel('Correo electrónico').fill(`offline-${randomUUID()}@demo.invalid`);
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await expect(page.locator('[data-feed-alert]').first()).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page.locator('[data-feed-alert]').first()).toBeVisible();
  const other = await context.newPage();
  await other.goto('/#mine');
  await expect(other.getByRole('heading', { name: 'Mis reportes', level: 1 })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await expect(page.locator('.connection-indicator')).toContainText('Sin conexión');
  await expect(page.locator('[data-feed-alert]').first()).toBeVisible();
  await page.getByRole('button', { name: /Publicar alerta/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  const title = `Incidente sin conexión ${randomUUID().slice(0, 8)}`;
  await dialog.getByLabel('Título').fill(title);
  await dialog.getByLabel('Descripción').fill('Paso reducido observado desde un lugar seguro.');
  await dialog.getByRole('button', { name: 'Pin de ubicación' }).press('Enter');
  await dialog.getByRole('button', { name: 'Guardar para enviar' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Enviar reporte guardado' })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.pending-report').filter({ hasText: title })).toBeVisible();
  await expect(page.locator('.connection-indicator')).toContainText('1 pendiente');
  const attempts: Array<{ key: string | undefined; body: string | null; status: number }> = [];
  await context.route('**/v1/alerts', async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const response = await route.fetch();
    attempts.push({ key: request.headers()['idempotency-key'], body: request.postData(), status: response.status() });
    if (attempts.length === 1) return route.abort('failed');
    return route.fulfill({ response });
  });
  await context.setOffline(false);
  await expect.poll(() => attempts.length, { timeout: 45000 }).toBeGreaterThanOrEqual(2);
  expect(attempts.map(item => item.status)).toEqual([201, 200]);
  expect(attempts[0].key).toBeTruthy();
  expect(attempts[1].key).toBe(attempts[0].key);
  expect(attempts[1].body).toBe(attempts[0].body);
  const original = JSON.parse(attempts[0].body!);
  expect(original.observedAt).toBeTruthy();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).click();
  await expect(page.getByText(title).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mis reportes' }).getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  await expect(page.locator('.pending-report').filter({ hasText: title })).toHaveCount(0);
  await expect(page.locator('.connection-indicator')).toContainText('En línea');
  await expect(page.locator('.connection-indicator')).not.toContainText('pendiente');
  await expect(other.locator('.pending-report').filter({ hasText: title })).toHaveCount(0);
  await expect(other.getByRole('region', { name: 'Mis reportes' }).getByRole('heading', { name: title, exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  await page.getByRole('button', { name: /Publicar alerta/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'Publicar alerta' }).getByLabel('Título')).toHaveValue('');
});

test('avisa y elimina el reporte local al cerrar el acceso offline', async ({ page, context }) => {
  await page.goto('/#alerts');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Conductora offline');
  await page.getByLabel('Correo electrónico').fill(`offline-${randomUUID()}@demo.invalid`);
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await expect(page.locator('[data-feed-alert]').first()).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page.locator('[data-feed-alert]').first()).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await page.getByRole('button', { name: /Publicar alerta/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  await dialog.getByLabel('Título').fill('Reporte sin conexión');
  await dialog.getByLabel('Descripción').fill('Paso reducido observado desde un lugar seguro.');
  await dialog.getByRole('button', { name: 'Pin de ubicación' }).press('Enter');
  await dialog.getByRole('button', { name: 'Guardar para enviar' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Cerrar acceso offline' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Cerrar acceso offline' });
  await expect(confirmation.getByText(/eliminarán de este dispositivo/i)).toBeVisible();
  await confirmation.getByRole('button', { name: 'Eliminar y cerrar' }).click();
  await expect(page.getByRole('heading', { name: 'No se pudo comprobar la sesión' })).toBeVisible();
  const remaining = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('transpormap-submissions');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return await new Promise<number>((resolve, reject) => {
      const request = db.transaction('submissions').objectStore('submissions').count();
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
    });
  });
  expect(remaining).toBe(0);
});

test('reintenta una respuesta perdida en línea sin bloquear ni duplicar la alerta', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/#alerts');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Conductora de prueba');
  await page.getByLabel('Correo electrónico').fill(`online-${randomUUID()}@demo.invalid`);
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await expect(page.locator('[data-feed-alert]').first()).toBeVisible();
  const attempts: Array<{ key: string | undefined; status: number }> = [];
  await page.route('**/v1/alerts', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    attempts.push({ key: route.request().headers()['idempotency-key'], status: response.status() });
    if (attempts.length === 1) return route.abort('failed');
    return route.fulfill({ response });
  });
  await page.getByRole('button', { name: /Publicar alerta/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  const title = `Paso intermitente ${randomUUID().slice(0, 8)}`;
  await dialog.getByLabel('Título').fill(title);
  await dialog.getByLabel('Descripción').fill('Paso reducido observado desde un lugar seguro.');
  await dialog.getByRole('button', { name: 'Pin de ubicación' }).press('Enter');
  await dialog.getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  await expect(page.getByText(/reintentará automáticamente/)).toBeVisible();
  await expect.poll(() => attempts.length, { timeout: 45000 }).toBeGreaterThanOrEqual(2);
  expect(attempts.map(item => item.status)).toEqual([201, 200]);
  expect(attempts[0].key).toBeTruthy();
  expect(attempts[1].key).toBe(attempts[0].key);
  await expect(page.locator('.toast').getByText('Reporte enviado automáticamente.')).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mis reportes' }).getByRole('heading', { name: title, exact: true })).toHaveCount(1);
});

test('adjunta una foto en línea sin guardarla en la cola local', async ({ page }) => {
  await page.goto('/#alerts');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Transportista de prueba');
  await page.getByLabel('Correo electrónico').fill(`foto-${randomUUID()}@demo.invalid`);
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await expect(page.locator('[data-feed-alert]').first()).toBeVisible();
  await page.getByRole('button', { name: /Publicar alerta/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  await dialog.getByLabel('Título').fill('Fotografía de la vía');
  await dialog.getByLabel('Descripción').fill('Reporte de prueba con fotografía sintética.');
  await dialog.getByRole('button', { name: 'Pin de ubicación' }).press('Enter');
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 3; canvas.height = 3;
    canvas.getContext('2d')!.fillRect(0, 0, 3, 3);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await dialog.getByLabel('Foto opcional').setInputFiles({ name: 'via.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  const photo = page.waitForResponse(response => response.request().method() === 'POST' && /\/v1\/alerts\/[^/]+\/photo$/.test(new URL(response.url()).pathname));
  await dialog.getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  expect((await photo).status()).toBe(204);
  await expect(page.getByText(/La foto también se adjuntó/)).toBeVisible();
  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('transpormap-submissions');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    return await new Promise<number>((resolve, reject) => {
      const request = db.transaction('submissions').objectStore('submissions').getAll();
      request.onsuccess = () => { const count = request.result.filter(record => record.photo instanceof Blob).length; db.close(); resolve(count); };
      request.onerror = () => reject(request.error);
    });
  });
  expect(stored).toBe(0);
});
