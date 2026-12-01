import { expect, test } from '@playwright/test';

test('advierte que cerrar sesión elimina los pendientes locales y después los limpia', async ({ page }) => {
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } }));
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.goto('/e2e/auth-fixture.html#alerts');
  await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    await createSubmissionStore().save({ issuer: 'https://identity.example.test', subject: 'driver-1' }, {
      idempotencyKey: 'logout-offline-key',
      body: JSON.stringify({ clientReportId: '19ab1bc0-e13d-46c8-bb8d-34f1cb084f07', title: 'Pendiente al salir', description: 'No enviado todavía', category: 'poor_road', photoIntent: 'none' }),
    }, undefined, true);
    (window as unknown as { signInForTest(): void }).signInForTest();
  });
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cerrar sesión' });
  await expect(dialog.getByText(/se eliminarán de este dispositivo/i)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /conservar pendientes/i })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Descartar pendientes y cerrar sesión' }).click();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    return (await createSubmissionStore().listPending({ issuer: 'https://identity.example.test', subject: 'driver-1' })).length;
  })).toBe(0);
});

test('no presenta un envío completado como pendiente al cerrar sesión', async ({ page }) => {
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } }));
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.goto('/e2e/auth-fixture.html#alerts');
  await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    const reportId = '89ab1bc0-e13d-46c8-bb8d-34f1cb084f07';
    await store.save(owner, { idempotencyKey: 'completed-offline-key', body: JSON.stringify({ clientReportId: reportId, title: 'Ya enviado', description: 'Reporte ya enviado', category: 'poor_road', photoIntent: 'none' }) }, undefined, true);
    await store.claim(owner, reportId);
    await store.markAccepted(owner, reportId, 'dd3c3e2b-6ca9-4f82-9788-d04c4f1548f1');
    (window as unknown as { signInForTest(): void }).signInForTest();
  });
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Cerrar sesión' })).toHaveCount(0);
});
