import { expect, test, type Locator, type TestInfo } from '@playwright/test';

async function ratio(locator: Locator) {
  return locator.evaluate(element => {
    const luminance = (color: string) => {
      const values = color.match(/\d+(?:\.\d+)?/g)!.slice(0, 3).map(Number);
      const channels = values.map(v => {
        const s = v / 255;
        return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
      });
      return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
    };
    let background = element;
    while (getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)' && background.parentElement) {
      background = background.parentElement;
    }
    const fg = luminance(getComputedStyle(element).color);
    const bg = luminance(getComputedStyle(background).backgroundColor);
    return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05);
  });
}

async function snapshot(locator: Locator, info: TestInfo, name: string) {
  await locator.page().screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
}

test('recorre el shell real y registra las vistas R1 en ambos temas', async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Inicia sesión en TransporMap' })).toBeVisible();
  await snapshot(page.locator('body'), info, 'acceso-escritorio-claro');
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Crear una cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta en TransporMap' })).toBeVisible();
  await snapshot(page.locator('body'), info, 'registro-movil-oscuro');
  await page.getByRole('button', { name: 'Volver a iniciar sesión' }).click();
  await page.getByLabel('Correo electrónico').fill('moderador@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Navegación principal' })).toBeVisible();

  for (const [device, width, height] of [['escritorio', 1440, 1000], ['movil', 390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ['claro', 'oscuro'] as const) {
      const themeControl = page.getByRole('button', { name: 'Cambiar a modo ' + theme });
      if (await themeControl.isVisible()) await themeControl.click();
      for (const [label, path] of [['Resumen', 'overview'], ['Mapa', 'map'], ['Alertas', 'alerts'], ['Perfil', 'profile'], ['Moderación', 'moderation']] as const) {
        if (device === 'movil' && (label === 'Perfil' || label === 'Moderación')) {
          await page.getByRole('button', { name: 'Más', exact: true }).click();
        }
        await page.getByRole('button', { name: label, exact: true }).click();
        await expect(page).toHaveURL(new RegExp('#' + path + '$'));
        const content = page.locator('#workspace-content');
        if (label === 'Resumen') {
          const kpi = content.locator('.kpi-strip article').first();
          await expect(kpi.getByText('Alertas en esta consulta')).toBeVisible();
          const surface = device === 'movil' ? kpi : content.locator('.kpi-strip');
          await expect(surface).toHaveCSS('background-color', theme === 'claro' ? 'rgb(255, 255, 255)' : 'rgb(32, 39, 37)');
          expect(await ratio(kpi.locator('small'))).toBeGreaterThanOrEqual(4.5);
        } else if (label === 'Mapa') {
          await expect(content.locator('[data-alert-id], .alert-map-cluster').first()).toBeAttached();
          const locate = content.getByRole('button', { name: 'Mi ubicación' });
          await expect(locate).toBeEnabled();
          const notice = content.locator('.map-tile-notice');
          if (device === 'movil' && await notice.isVisible()) {
            const locationButton = (await locate.boundingBox())!;
            const tileNotice = (await notice.boundingBox())!;
            expect(tileNotice.y + tileNotice.height).toBeLessThan(locationButton.y);
          }
        } else if (label === 'Alertas') {
          const card = content.locator('.alert-post').first();
          await expect(card).toBeVisible();
          await expect(card).toHaveCSS('background-color', theme === 'claro' ? 'rgb(255, 255, 255)' : 'rgb(32, 39, 37)');
          expect(await ratio(card.locator('.confirmation-counts span').first())).toBeGreaterThanOrEqual(4.5);
          expect(await ratio(card.locator('.post-tags span').last())).toBeGreaterThanOrEqual(4.5);
          expect(await ratio(content.locator('.feed-publish'))).toBeGreaterThanOrEqual(4.5);
          if (device === 'escritorio') {
            const feed = await content.locator('.cabina-feed').boundingBox();
            const rail = await content.locator('.feed-tools').boundingBox();
            expect(rail!.x).toBeGreaterThan(feed!.x + feed!.width);
            expect(feed!.width).toBeLessThanOrEqual(680);
          }
        } else if (label === 'Perfil') {
          await expect(content.getByLabel('Alias visible en tus publicaciones')).toBeVisible();
        } else {
          await expect(content.getByRole('heading', { name: 'Panel de moderación' })).toBeVisible();
        }
        await snapshot(content, info, path + '-' + device + '-' + theme);
        if (label === 'Mapa') {
          await content.getByRole('button', { name: /Publicar alerta/ }).click();
          const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
          await expect(dialog.getByRole('button', { name: 'Pin de ubicación' })).toBeVisible();
          await dialog.getByRole('group', { name: 'Mapa para ubicar la alerta' }).scrollIntoViewIfNeeded();
          await snapshot(dialog, info, 'publicar-' + device + '-' + theme);
          await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    }
  }
});
