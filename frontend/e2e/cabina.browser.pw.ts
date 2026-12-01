import { expect, test, type Locator } from '@playwright/test';

async function contrast(foreground: Locator, background: Locator, property: 'color' | 'borderTopColor' = 'color') {
  const fg = await foreground.evaluate((element, name) => getComputedStyle(element)[name], property);
  const bg = await background.evaluate(element => getComputedStyle(element).backgroundColor);
  const luminance = (color: string) => {
    const channels = color.match(/\d+(?:\.\d+)?/g)!.slice(0, 3).map(Number);
    const linear = channels.map(value => {
      const channel = value / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
  };
  const [a, b] = [luminance(fg), luminance(bg)].sort((first, second) => second - first);
  return (a + .05) / (b + .05);
}

test('uses Cabina themes without horizontal scrolling and supports keyboard registration', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/e2e/auth-fixture.html');
  const cabina = page.locator('.cabina-access');
  const panel = page.getByRole('region', { name: 'Inicia sesión en TransporMap' });
  const login = page.getByRole('button', { name: 'Iniciar sesión', exact: true });
  await expect(cabina).toHaveAttribute('data-cabina-theme', 'dark');
  const intro = page.getByText('Consulta y reporta alertas de carretera.');
  expect(await contrast(intro, panel)).toBeGreaterThanOrEqual(4.5);
  expect(await contrast(login, login)).toBeGreaterThanOrEqual(4.5);
  expect(await contrast(page.getByLabel('Correo electrónico'), panel, 'borderTopColor')).toBeGreaterThanOrEqual(3);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Ir al contenido' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.getByRole('button', { name: 'Crear una cuenta' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta en TransporMap' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Alias', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Contraseña', { exact: true })).toHaveAccessibleDescription('Usa al menos 12 caracteres.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
  await expect(cabina).toHaveAttribute('data-cabina-theme', 'light');
  const register = page.getByRole('button', { name: 'Crear cuenta', exact: true });
  const registerPanel = page.getByRole('region', { name: 'Crea tu cuenta en TransporMap' });
  expect(await contrast(register, register)).toBeGreaterThanOrEqual(4.5);
  expect(await contrast(page.getByText('Usa al menos 12 caracteres.'), registerPanel)).toBeGreaterThanOrEqual(4.5);
  expect(await contrast(page.getByLabel('Correo electrónico'), registerPanel, 'borderTopColor')).toBeGreaterThanOrEqual(3);
  await page.getByRole('button', { name: 'Volver a iniciar sesión' }).click();
  await expect(panel.getByRole('heading')).toBeFocused();
});

test('centers the branded login card in the desktop content area', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/e2e/auth-fixture.html');
  const card = page.getByRole('region', { name: 'Inicia sesión en TransporMap' });
  const main = page.getByRole('main');
  await expect(card).toBeVisible();
  const cardBounds = (await card.boundingBox())!;
  const mainBounds = (await main.boundingBox())!;
  expect(Math.abs(cardBounds.x + cardBounds.width / 2 - mainBounds.x - mainBounds.width / 2)).toBeLessThan(2);
  expect(Math.abs(cardBounds.y + cardBounds.height / 2 - mainBounds.y - mainBounds.height / 2)).toBeLessThan(2);
  await expect(card.getByRole('button', { name: 'Crear una cuenta' })).toHaveAttribute('data-variant', 'secondary');
  await expect(page.locator('body')).not.toContainText(/cabina/i);
});
