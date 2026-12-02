import { expect, test, type Page } from '@playwright/test';
import { observeLiveConsole } from './live-console';

type AlertResult = { items: { id: string }[]; total: number; nextCursor?: string | null };

const cajamarca = { latitude: 4.447, longitude: -75.432 };
const cajamarcaReport = '22000000-0000-4000-8000-000000000001';
const corridor = { start: { latitude: 4.447, longitude: -75.48 }, end: { latitude: 4.447, longitude: -75.38 } };

test('centra el selector del trayecto en la ubicación ya autorizada', async ({ page, context }) => {
  await context.setGeolocation(cajamarca);
  await context.grantPermissions(['geolocation']);
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByText('Buscar por cercanía o trayecto', { exact: true }).click();
  await page.getByRole('button', { name: 'Elegir A en el mapa' }).click();
  const picker = page.getByRole('dialog', { name: 'Elegir el punto A' });
  const tile = picker.locator('.leaflet-tile').first();
  await expect.poll(() => tile.getAttribute('src').then(src => src && new URL(src).pathname.split('/')[1])).toBe('8');
  await picker.getByRole('button', { name: 'Pin de ubicación' }).press('Enter');
  await picker.getByRole('button', { name: 'Usar este punto' }).click();
  await expect(page.getByLabel('Latitud A')).toHaveValue(cajamarca.latitude.toFixed(6));
  await expect(page.getByLabel('Longitud A')).toHaveValue(cajamarca.longitude.toFixed(6));
});

function waitForSearch(page: Page, path: string, kind: 'center' | 'corridor') {
  return page.waitForResponse(response => {
    if (new URL(response.url()).pathname !== path || response.request().method() !== 'POST') return false;
    const body = response.request().postDataJSON();
    return kind === 'corridor' && path.endsWith('/corridor') ? Boolean(body.start) : Boolean(body[kind]);
  });
}

async function alertIds(page: Page, attribute: 'data-alert-id' | 'data-feed-alert') {
  return page.locator(`[${attribute}]`).evaluateAll((elements, name) => elements.map(el => el.getAttribute(name)).sort(), attribute);
}

test('consulta cercanía y corredor en PostGIS con los mismos filtros en mapa y feed', async ({ page, context }, info) => {
  test.setTimeout(90_000);
  const browserConsole = observeLiveConsole(page);
  browserConsole.expectHttp('POST', '/v1/auth/session/refresh', 401);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page.locator('[data-alert-id], .alert-map-cluster').first()).toBeAttached();
  await context.setGeolocation(cajamarca);
  await context.grantPermissions(['geolocation']);
  await page.getByRole('combobox', { name: 'Severidad', exact: true }).selectOption('medium');

  const searchToggle = page.getByText('Buscar por cercanía o trayecto', { exact: true });
  await searchToggle.click();
  await page.getByRole('button', { name: 'Usar mi ubicación', exact: true }).click();
  const searchNearby = page.locator('.map-search-tools form').first();
  await expect(searchNearby.getByLabel('Latitud', { exact: true })).toHaveValue(String(cajamarca.latitude));
  const nearbyRequest = waitForSearch(page, '/v1/alerts/map', 'center');
  await searchNearby.getByRole('button', { name: 'Buscar alertas cercanas' }).click();
  const nearbyMap = await nearbyRequest;
  expect(nearbyMap.status()).toBe(200);
  expect(nearbyMap.request().postDataJSON()).toMatchObject({ center: cajamarca, radiusMeters: 20_000, severity: 'medium' });
  const nearby = await nearbyMap.json() as AlertResult;
  expect(nearby.items.map(item => item.id)).toContain(cajamarcaReport);
  await expect(searchToggle).toBeFocused();
  await expect(page.locator('.map-nearby-guide')).toBeVisible();
  await expect(page.locator('.map-heading')).toContainText(`Radio de 20 km`);
  await expect(page.locator('[data-alert-id]')).toHaveCount(nearby.items.length);
  expect(await alertIds(page, 'data-alert-id')).toEqual(nearby.items.map(item => item.id).sort());
  await page.screenshot({ path: info.outputPath('cercania-escritorio-claro.png') });
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
  await page.screenshot({ path: info.outputPath('cercania-escritorio-oscuro.png') });

  const map = (await page.locator('.alert-map').boundingBox())!;
  const pan = waitForSearch(page, '/v1/alerts/map', 'center');
  await page.mouse.move(map.x + map.width * .65, map.y + map.height * .6);
  await page.mouse.down();
  await page.mouse.move(map.x + map.width * .3, map.y + map.height * .6, { steps: 12 });
  await page.mouse.up();
  const panned = await pan;
  expect(panned.status()).toBe(200);
  expect(panned.request().postDataJSON().bounds).not.toEqual(nearbyMap.request().postDataJSON().bounds);
  const pannedResult = await panned.json() as AlertResult;
  const nearbyIds = new Set(nearby.items.map(item => item.id));
  expect(pannedResult.items.every(item => nearbyIds.has(item.id))).toBe(true);
  const nearbyFeed = waitForSearch(page, '/v1/alerts/nearby', 'center');
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  const nearbyPage = await nearbyFeed;
  expect(nearbyPage.status()).toBe(200);
  expect(nearbyPage.request().postDataJSON()).toMatchObject({ center: cajamarca, radiusMeters: 20_000, severity: 'medium' });
  const nearbyFeedResult = await nearbyPage.json() as AlertResult;
  expect(nearbyFeedResult.total).toBe(nearby.total);
  expect(nearbyFeedResult.items.map(item => item.id).sort()).toEqual(nearby.items.map(item => item.id).sort());
  await expect(page.getByText('Total de la búsqueda · Radio de 20 km')).toBeVisible();

  await page.getByRole('button', { name: 'Mapa', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await searchToggle.click();
  const searchCorridor = page.locator('.map-search-tools form').filter({ hasText: 'Punto A' });
  await searchCorridor.getByLabel('Latitud A').fill(String(corridor.start.latitude));
  await searchCorridor.getByLabel('Longitud A').fill(String(corridor.start.longitude));
  await searchCorridor.getByLabel('Latitud B').fill(String(corridor.end.latitude));
  await searchCorridor.getByLabel('Longitud B').fill(String(corridor.end.longitude));
  const corridorRequest = waitForSearch(page, '/v1/alerts/map', 'corridor');
  await searchCorridor.getByRole('button', { name: 'Buscar corredor A–B' }).click();
  const corridorMap = await corridorRequest;
  expect(corridorMap.status()).toBe(200);
  expect(corridorMap.request().postDataJSON()).toMatchObject({ corridor, severity: 'medium' });
  const line = await corridorMap.json() as AlertResult;
  expect(line.items.map(item => item.id)).toContain(cajamarcaReport);
  const guide = page.locator('.map-corridor-guide');
  await expect(guide.locator('xpath=ancestor::*[local-name()="svg"]')).toBeVisible();
  expect(await guide.evaluate(element => {
    const path = element as SVGPathElement;
    return path.getTotalLength() > 0 && parseFloat(getComputedStyle(path).strokeWidth) > 0;
  })).toBe(true);
  await expect(page.locator('.map-corridor-endpoint')).toHaveText(['A', 'B']);
  await expect(page.locator('.map-nearby-guide')).toHaveCount(0);
  const attribution = await page.locator('.leaflet-control-attribution').boundingBox();
  const searchButton = await searchToggle.boundingBox();
  expect(searchButton!.y + searchButton!.height).toBeLessThanOrEqual(attribution!.y);
  await expect(page.locator('[data-alert-id]')).toHaveCount(line.items.length);
  expect(await alertIds(page, 'data-alert-id')).toEqual(line.items.map(item => item.id).sort());
  await page.screenshot({ path: info.outputPath('corredor-movil-oscuro.png') });
  await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
  await page.screenshot({ path: info.outputPath('corredor-movil-claro.png') });

  const corridorFeed = waitForSearch(page, '/v1/alerts/corridor', 'corridor');
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  const corridorPage = await corridorFeed;
  expect(corridorPage.status()).toBe(200);
  expect(corridorPage.request().postDataJSON()).toMatchObject({ ...corridor, severity: 'medium' });
  const corridorFeedResult = await corridorPage.json() as AlertResult;
  expect(corridorFeedResult.total).toBe(line.total);
  expect(corridorFeedResult.items.map(item => item.id).sort()).toEqual(line.items.map(item => item.id).sort());
  await expect(page.locator(`[data-feed-alert="${cajamarcaReport}"]`)).toBeAttached();
  browserConsole.assertClean();
});
