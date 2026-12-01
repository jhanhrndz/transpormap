import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';

async function register(request: APIRequestContext, alias: string) {
  const csrf = await request.get('/v1/auth/csrf');
  expect(csrf.ok()).toBe(true);
  const { headerName, token } = await csrf.json() as { headerName: string; token: string };
  const response = await request.post('/v1/auth/register', {
    headers: { [headerName]: token },
    data: { alias, email: 'h2-moderacion-' + randomUUID() + '@demo.invalid', password: 'RutaDemo-2026!' },
  });
  expect(response.status()).toBe(201);
  const session = await response.json() as { accessToken: string };
  return { Authorization: 'Bearer ' + session.accessToken };
}

test('modera un reporte real y permanece en la cola', async ({ page, playwright, baseURL }) => {
  const author = await playwright.request.newContext({ baseURL });
  const reporter = await playwright.request.newContext({ baseURL });
  try {
    const authorHeaders = await register(author, 'Autor de prueba');
    const reporterHeaders = await register(reporter, 'Reportante de prueba');
    const id = randomUUID();
    const alert = await author.post('/v1/alerts', {
      headers: { ...authorHeaders, 'Idempotency-Key': id },
      data: { clientReportId: id, title: 'Aviso sintético de moderación', description: 'Prueba de revisión de un cierre reportado.',
        category: 'poor_road', impact: 'unknown', severity: 'unknown', observedAt: new Date().toISOString(),
        photoIntent: 'none', location: { latitude: 4.711, longitude: -74.072 } },
    });
    expect(alert.status()).toBe(201);
    const { id: targetId } = await alert.json() as { id: string };
    const reason = 'Reportante de prueba ' + id.slice(0, 8);
    const report = await reporter.post('/v1/moderation/reports', {
      headers: reporterHeaders, data: { targetType: 'ALERT', targetId, reason },
    });
    expect(report.status()).toBe(201);

    await page.goto('/');
    await page.getByLabel('Correo electrónico').fill('moderador@demo.invalid');
    await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    await page.getByRole('button', { name: 'Moderación', exact: true }).click();
    const item = page.getByRole('article').filter({ hasText: reason });
    await item.getByLabel('Motivo de moderación').fill('El reporte sintético se verificó para el recorrido R1.');
    const decision = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/v1/admin/moderation/decisions');
    await item.getByRole('button', { name: 'Ocultar alerta reportada' }).click();
    expect((await decision).status()).toBe(204);
    await expect(page).toHaveURL(/#moderation$/);
    await expect(item.getByText('Acción administrativa registrada.')).toBeVisible();
    await expect(page.locator('.moderation-toast').getByRole('status')).toHaveText('Acción administrativa registrada.');
    const feed = await reporter.get('/v1/alerts', { headers: reporterHeaders });
    expect(feed.ok()).toBe(true);
    expect((await feed.json()).items.some((entry: { id: string }) => entry.id === targetId)).toBe(false);
  } finally { await Promise.all([author.dispose(), reporter.dispose()]); }
});
