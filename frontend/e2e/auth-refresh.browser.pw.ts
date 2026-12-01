import { expect, test, type Page } from '@playwright/test';

const now = new Date('2026-11-26T12:00:00Z');
const second = 1_000;
const accountId = 'bfffcf41-d512-479c-b56a-1aac0dbdfb33';

function token(remainingSeconds: number) {
  const claims = Buffer.from(JSON.stringify({
    iss: 'urn:transpormap:local',
    sub: accountId,
    exp: now.getTime() / second + remainingSeconds,
  })).toString('base64url');
  return `test.${claims}.signature`;
}

async function openWorkspace(page: Page, refreshStatus: 200 | 401) {
  const original = token(60);
  const renewed = token(300);
  let refreshes = 0;
  const filtered: Array<{ status: number; bearer: string | undefined }> = [];

  await page.clock.setFixedTime(now);
  await page.route('**/v1/health', route => route.fulfill({ json: { status: 'up' } }));
  await page.route('**/tile.openstreetmap.org/**', route => route.abort());
  await page.route('**/v1/auth/csrf', route => route.fulfill({ json: { token: 'test-csrf', headerName: 'X-XSRF-TOKEN' } }));
  await page.route('**/v1/auth/login', route => route.fulfill({ json: { accessToken: original, expiresIn: 60 } }));
  await page.route('**/v1/auth/session/refresh', route => {
    refreshes++;
    if (refreshes === 1 || refreshStatus === 401) return route.fulfill({ status: 401 });
    return route.fulfill({ json: { accessToken: renewed, expiresIn: 300 } });
  });
  await page.route('**/v1/me', route => route.fulfill({ json: { id: accountId, alias: 'Transportista de prueba', role: 'user' } }));
  await page.route('**/v1/alerts**', route => {
    const isFiltered = new URL(route.request().url()).searchParams.get('severity') === 'medium';
    if (!isFiltered) return route.fulfill({ json: { items: [] } });
    const bearer = route.request().headers().authorization;
    const status = bearer === `Bearer ${renewed}` ? 200 : 401;
    filtered.push({ status, bearer });
    return route.fulfill({ status, json: { items: [] } });
  });
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('contraseña de prueba');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mapa de alertas' })).toBeVisible();
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();

  await page.clock.setFixedTime(new Date(now.getTime() + 70 * second));
  await page.getByRole('combobox', { name: 'Filtrar por severidad' }).selectOption('medium');
  return { filtered, refreshes: () => refreshes, renewed };
}

test('a known expired token renews before the filtered alert request without a visible 401', async ({ page }) => {
  const probes = await openWorkspace(page, 200);
  await expect.poll(() => probes.filtered.length).toBeGreaterThan(0);
  expect(probes.refreshes()).toBe(2); // Initial restore and one in-session refresh.
  expect(probes.filtered.every(result => result.status === 200 && result.bearer === `Bearer ${probes.renewed}`)).toBe(true);
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
  await expect(page.getByText('Tu cuenta no tiene permiso')).toHaveCount(0);
});

test('an invalid refresh ends the session and shows a clear message', async ({ page }) => {
  const probes = await openWorkspace(page, 401);
  await expect(page.getByRole('heading', { name: 'Inicia sesión en TransporMap' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('No pudimos renovar tu sesión. Vuelve a iniciar sesión.');
  expect(probes.refreshes()).toBe(2);
  expect(probes.filtered).toEqual([]);
});
