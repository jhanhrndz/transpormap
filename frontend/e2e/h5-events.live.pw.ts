import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { observeLiveConsole } from './live-console';

function waitForStream(page: Page) {
  return page.waitForResponse(response => new URL(response.url()).pathname === '/v1/alerts/events'
    && response.status() === 200 && response.headers()['content-type']?.startsWith('text/event-stream'));
}

test('actualiza otra sesión al publicar y recupera novedades al reconectar', async ({ page, context, playwright, baseURL }, info) => {
  test.setTimeout(90_000);
  const console = observeLiveConsole(page);
  console.expectHttp('POST', '/v1/auth/session/refresh', 401);
  const publisher = await playwright.request.newContext({ baseURL });
  const unique = randomUUID().slice(0, 8);
  const password = 'RutaDemo-2026!';
  try {
    const csrf = await publisher.get('/v1/auth/csrf');
    const { headerName, token } = await csrf.json();
    const account = await publisher.post('/v1/auth/register', {
      headers: { [headerName]: token },
      data: { email: `eventos-${unique}@demo.invalid`, alias: 'Conductora de eventos', password },
    });
    expect(account.status()).toBe(201);
    const { accessToken } = await account.json();

    async function publish(title: string) {
      const id = randomUUID();
      const data = { clientReportId: id, title, description: 'Paso controlado por un carril cerca del kilómetro 20.',
        category: 'poor_road', impact: 'partial', severity: 'medium', observedAt: new Date().toISOString(),
        photoIntent: 'none', location: { latitude: 4.711, longitude: -74.072 } };
      const send = () => publisher.post('/v1/alerts', {
        headers: { Authorization: 'Bearer ' + accessToken, 'Idempotency-Key': id }, data,
      });
      const created = await send();
      expect(created.status()).toBe(201);
      return { id: (await created.json()).id as string, send };
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/#alerts');
    await page.getByLabel('Correo electrónico').fill('transportista@demo.invalid');
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    const opened = waitForStream(page);
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    const stream = await opened;
    expect(new URL(stream.url()).search).toBe('');
    expect(await stream.request().headerValue('Authorization')).toMatch(/^Bearer [^.]+\.[^.]+\.[^.]+$/);
    const published = await publish(`Fresado de calzada · ${unique}`);
    const card = page.locator(`[data-feed-alert="${published.id}"]`);
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('heading')).toContainText(unique);
    const replay = await published.send();
    expect(replay.status()).toBe(200);
    expect((await replay.json()).id).toBe(published.id);
    // LocalAuthSecurityIT verifies synchronously that replay emits no additional publication event.
    await expect(card).toHaveCount(1);

    console.expectDisconnection(true);
    await context.setOffline(true);
    await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
    const missed = await publish(`Desvío temporal · ${unique}`);
    await expect(page.locator(`[data-feed-alert="${missed.id}"]`)).toHaveCount(0);
    const reopened = waitForStream(page);
    await context.setOffline(false);
    await reopened;
    await expect(page.locator(`[data-feed-alert="${missed.id}"]`)).toHaveCount(1);
    await expect(card).toHaveCount(1);
    await expect(page).toHaveURL(/#alerts$/);
    console.expectDisconnection(false);
    for (const [device, width, height] of [['escritorio', 1280, 900], ['movil', 390, 844]] as const) {
      await page.setViewportSize({ width, height });
      for (const [name, theme] of [['claro', 'light'], ['oscuro', 'dark']] as const) {
        const toggle = page.getByRole('button', { name: 'Cambiar a modo ' + name });
        if (await toggle.isVisible()) await toggle.click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.screenshot({ path: info.outputPath(`eventos-${device}-${name}.png`), animations: 'disabled' });
      }
    }
    console.assertClean();
  } finally {
    await publisher.dispose();
  }
});
