import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const demoPassword = 'RutaDemo-2026!';

test('password visibility is accessible on login and registration', async ({ page }) => {
  await page.goto('/');
  for (const registration of [false, true]) {
    if (registration) await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
    const password = page.getByLabel('Contraseña', { exact: true });
    await password.fill('RutaDemo-2026!');
    const toggle = page.getByRole('button', { name: 'Mostrar contraseña' });
    await expect(password).toHaveAttribute('type', 'password');
    await toggle.focus();
    await toggle.press('Space');
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(password).toHaveAttribute('type', 'text');
    await expect(password).toHaveValue('RutaDemo-2026!');
    await toggle.press('Space');
    await expect(password).toHaveAttribute('type', 'password');
  }
});

function responseFor(page: Page, method: string, path: string) {
  return page.waitForResponse(response =>
    response.request().method() === method && new URL(response.url()).pathname === path,
  );
}

async function enterCredentials(page: Page, email: string, password = demoPassword) {
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
}

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await enterCredentials(page, email);
  const login = responseFor(page, 'POST', '/v1/auth/login');
  const profile = responseFor(page, 'GET', '/v1/me');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  expect((await login).status()).toBe(200);
  const response = await profile;
  expect(response.status()).toBe(200);
  return response.json() as Promise<{ role: string }>;
}

async function signOut(page: Page) {
  await page.locator('.account-menu summary').click();
  const logout = responseFor(page, 'POST', '/v1/auth/session/logout');
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  expect((await logout).status()).toBe(204);
  await expect(page.getByRole('button', { name: 'Iniciar sesión', exact: true })).toBeVisible();
}

test('driver reads the real workspace, restores their session after reload and signs out', async ({ page, context }) => {
  expect((await signIn(page, 'transportista@demo.invalid')).role).toBe('user');
  await expect(page.locator('.account-menu summary')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Moderación', exact: true })).toHaveCount(0);

  const initialCookie = (await context.cookies()).find(cookie => cookie.name === 'tm_refresh');
  expect(initialCookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/v1/auth/session' });
  const refresh = responseFor(page, 'POST', '/v1/auth/session/refresh');
  await page.reload();
  expect((await refresh).status()).toBe(200);
  await expect(page.locator('.account-menu summary')).toBeVisible();
  const rotated = (await context.cookies()).find(cookie => cookie.name === 'tm_refresh');
  expect(rotated).toBeDefined();
  expect(rotated?.value === initialCookie?.value).toBe(false);

  await signOut(page);
  expect((await context.cookies()).some(cookie => cookie.name === 'tm_refresh')).toBe(false);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Iniciar sesión', exact: true })).toBeVisible();
});

test('moderator opens the real moderation queue', async ({ page }) => {
  expect((await signIn(page, 'moderador@demo.invalid')).role).toBe('admin');
  const account = page.locator('.account-menu summary');
  await expect(account).toHaveAccessibleName(/^Cuenta de .+/);
  await account.click();
  const identity = page.locator('.account-menu-identity');
  await expect(identity).toContainText('Moderador');
  expect(await account.getAttribute('aria-label')).toBe('Cuenta de ' + await identity.locator('strong').textContent());
  await account.press('Escape');
  await expect(account).toBeFocused();
  await expect(page.getByRole('button', { name: 'Cerrar sesión', exact: true })).toBeHidden();
  await account.click();
  await page.getByRole('heading', { name: 'Resumen', exact: true }).click();
  await expect(account).toBeFocused();
  await expect(page.getByRole('button', { name: 'Cerrar sesión', exact: true })).toBeHidden();
  await account.click();
  const reports = responseFor(page, 'GET', '/v1/admin/moderation/reports');
  await page.getByRole('button', { name: 'Moderación', exact: true }).click();
  expect((await reports).status()).toBe(200);
  await expect(account).toBeFocused();
  await expect(page.getByRole('button', { name: 'Cerrar sesión', exact: true })).toBeHidden();
  await signOut(page);
});

test('registration persists and the new driver can sign in again', async ({ page }) => {
  const email = `browser-${randomUUID()}@demo.invalid`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click();
  await page.getByLabel('Alias').fill('Cuenta de prueba de navegador');
  await enterCredentials(page, email);
  const registration = responseFor(page, 'POST', '/v1/auth/register');
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  expect((await registration).status()).toBe(201);
  await expect(page.locator('.account-menu summary')).toBeVisible();
  await signOut(page);
  expect((await signIn(page, email)).role).toBe('user');
});

test('invalid credentials display a clear error and permit another attempt', async ({ page }) => {
  await page.goto('/');
  await enterCredentials(page, 'reclutador@demo.invalid', 'Contraseña incorrecta');
  const login = responseFor(page, 'POST', '/v1/auth/login');
  const submit = page.getByRole('button', { name: 'Iniciar sesión', exact: true });
  await submit.click();
  expect((await login).status()).toBe(401);
  await expect(page.getByRole('alert')).toContainText(/correo o contraseña/i);
  await expect(submit).toBeEnabled();
});

test('a network failure is reported separately from invalid credentials', async ({ page, context }) => {
  await page.goto('/');
  await enterCredentials(page, 'reclutador@demo.invalid');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(/servidor no está disponible/i);
});

test('logout is propagated to another open tab', async ({ page, context }) => {
  await signIn(page, 'reclutador@demo.invalid');
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.locator('.account-menu summary')).toBeVisible();
  await signOut(page);
  await expect(other.getByRole('button', { name: 'Iniciar sesión', exact: true })).toBeVisible();
});
