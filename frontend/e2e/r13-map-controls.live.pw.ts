import { expect, test } from '@playwright/test';

test('wheel zoom changes the map viewport', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  const map = page.locator('.alert-map');
  await expect(map.locator('.leaflet-tile').first()).toBeAttached();
  const zoom = () => map.locator('.leaflet-tile').first().getAttribute('src').then(src => new URL(src!).pathname.split('/')[1]);
  const before = await zoom();
  await map.hover();
  await page.mouse.wheel(0, -250);
  await expect.poll(zoom).not.toBe(before);
  await page.getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Publicar alerta' }).locator('.report-location-map');
  await expect(picker.locator('.leaflet-tile').first()).toBeAttached();
  const pickerZoom = () => picker.locator('.leaflet-tile').first().getAttribute('src').then(src => new URL(src!).pathname.split('/')[1]);
  const pickerBefore = await pickerZoom();
  await picker.hover();
  await page.mouse.wheel(0, -250);
  await expect.poll(pickerZoom).not.toBe(pickerBefore);
});

test('a touch pinch zooms the map', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  const map = page.locator('.alert-map');
  await expect(map.locator('.leaflet-tile').first()).toBeAttached();
  const zoom = () => map.locator('.leaflet-tile').first().getAttribute('src').then(src => new URL(src!).pathname.split('/')[1]);
  const before = await zoom();
  const box = (await map.boundingBox())!;
  await cdp.send('Input.synthesizePinchGesture', { x: box.x + box.width / 2, y: box.y + box.height / 2, scaleFactor: 2, gestureSourceType: 'touch' });
  await expect.poll(zoom).not.toBe(before);
});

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
