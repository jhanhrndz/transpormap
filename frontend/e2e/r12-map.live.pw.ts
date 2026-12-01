import { expect, test, type Page } from '@playwright/test';

type Item = { id: string };
type MapResult = { items: Item[]; total: number; truncated: boolean };
function mapResponse(page: Page, filter: Record<string, unknown> = {}) {
  return page.waitForResponse(response => {
    if (new URL(response.url()).pathname !== '/v1/alerts/map' || response.request().method() !== 'POST') return false;
    const body = response.request().postDataJSON() as Record<string, unknown>;
    return Object.entries(filter).every(([key, value]) => body[key] === value);
  });
}

async function expectMappedCount(page: Page, expected: number) {
  await expect.poll(() => page.locator('[data-alert-id], .alert-map-cluster').evaluateAll(nodes =>
    nodes.reduce((total, node) => total + (node.hasAttribute('data-alert-id') ? 1 : Number(node.textContent)), 0),
  )).toBe(expected);
}

test('draws all matching map pins independently of feed pagination', async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  const initial = mapResponse(page);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  const allResponse = await initial;
  expect(allResponse.status()).toBe(200);
  const all = await allResponse.json() as MapResult;
  const seeded = (result: MapResult) => result.items.filter(item => item.id.startsWith('22000000-')).map(item => item.id);
  expect(seeded(all)).toHaveLength(36);
  expect(all.truncated).toBe(false);
  await expectMappedCount(page, all.total);
  const categorySelect = page.getByRole('combobox', { name: 'Tipo', exact: true });
  const categories = await categorySelect.evaluate(select =>
    Array.from((select as HTMLSelectElement).options, option => option.value).filter(Boolean));
  expect(categories).toHaveLength(7);
  const perType: string[] = [];
  for (const category of categories) {
    const queried = mapResponse(page, { category });
    await categorySelect.selectOption(category);
    const result = await (await queried).json() as MapResult;
    await expectMappedCount(page, result.total);
    perType.push(...seeded(result));
  }
  expect(perType.sort()).toEqual(seeded(all).sort());

  const medium = mapResponse(page, { severity: 'medium' });
  await categorySelect.selectOption('');
  await page.getByRole('combobox', { name: 'Severidad', exact: true }).selectOption('medium');
  const filtered = await (await medium).json() as MapResult;
  await expectMappedCount(page, filtered.total);
  const resultIds = await page.locator('[data-alert-id]').evaluateAll(pins => pins.map(pin => pin.getAttribute('data-alert-id')));
  const expectedIds = filtered.items.map(item => item.id).sort();
  if (resultIds.length === filtered.total) expect(resultIds.sort()).toEqual(expectedIds);
  else expect(expectedIds).toEqual(expect.arrayContaining(resultIds));
  await page.screenshot({ path: info.outputPath('mapa-filtro-escritorio.png') });
  const feedLoaded = page.waitForResponse(response => {
    const url = new URL(response.url());
    return response.request().method() === 'GET' && url.pathname === '/v1/alerts' && url.searchParams.get('severity') === 'medium';
  });
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  expect((await feedLoaded).status()).toBe(200);
  await expect(page.getByRole('combobox', { name: 'Filtrar por severidad' })).toHaveValue('medium');
  await expect(page.locator('[data-feed-alert]').first()).toBeAttached();
  for (;;) {
    const more = page.getByRole('button', { name: 'Cargar más alertas' });
    if (!(await more.count())) break;
    await more.click();
    await expect(page.getByRole('button', { name: 'Cargando…' })).toHaveCount(0);
  }
  const feedIds = await page.locator('[data-feed-alert]').evaluateAll(items => items.map(item => item.getAttribute('data-feed-alert')));
  expect(feedIds.sort()).toEqual(expectedIds);
  await page.evaluate(() => window.scrollTo(0, 350));
  await expect(page.locator('.feed-desktop-title')).toHaveAttribute('data-compact', 'true');
  await expect(page.locator('.feed-desktop-title .context')).toBeHidden();
  await expect(page.locator('.feed-desktop-title h1')).toBeInViewport();
  await page.screenshot({ path: info.outputPath('feed-encabezado-compacto.png') });
});
