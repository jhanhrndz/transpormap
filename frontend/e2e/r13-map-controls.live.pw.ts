import { expect, test } from '@playwright/test';

test('map controls stay compact on desktop and open on demand on mobile', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  const controls = page.locator('.map-control-strip');
  const severity = controls.getByRole('combobox', { name: 'Severidad' });
  const zoom = page.getByRole('button', { name: /Acercar|Zoom in/i });
  await expect(severity).toBeVisible();
  await expect(zoom).toBeVisible();
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 950 });
    expect((await controls.boundingBox())!.height).toBeLessThanOrEqual(96);
    expect((await controls.boundingBox())!.y + (await controls.boundingBox())!.height)
      .toBeLessThanOrEqual((await zoom.boundingBox())!.y);
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  await expect(page.locator('[data-alert-id]').first()).toBeAttached();
  await page.screenshot({ path: info.outputPath('mapa-escritorio-claro.png') });
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
  await page.screenshot({ path: info.outputPath('mapa-escritorio-oscuro.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  const filters = controls.getByRole('button', { name: 'Filtros', exact: true });
  await expect(severity).toBeHidden();
  await expect(page.locator('[data-alert-id]').first()).toBeAttached();
  expect((await filters.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await filters.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await filters.click();
  await page.screenshot({ path: info.outputPath('mapa-movil-oscuro.png') });
  await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
  await expect(severity).toBeHidden();
  await filters.click();
  await page.screenshot({ path: info.outputPath('mapa-movil-claro.png') });
  const response = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/v1/alerts/map'
    && response.request().postDataJSON().severity === 'medium');
  await severity.selectOption('medium');
  expect((await response).status()).toBe(200);
  for (const control of [severity, controls.getByRole('button', { name: 'Publicar alerta' })]) {
    const bounds = (await control.boundingBox())!;
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.width).toBeGreaterThanOrEqual(44);
  }
  await severity.press('Tab');
  await page.keyboard.press('Escape');
  await expect(filters).toBeFocused();
  await expect(severity).toBeHidden();
});
