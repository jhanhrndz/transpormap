import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { observeLiveConsole } from './live-console';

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

const decisionPath = '/v1/admin/moderation/decisions';
const isDecision = (method: string, url: string) => method === 'POST' && new URL(url).pathname === decisionPath;

async function openModeration(page: Page, search: string) {
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill('moderador@demo.invalid');
  await page.getByLabel('Contraseña', { exact: true }).fill('RutaDemo-2026!');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByRole('button', { name: 'Moderación', exact: true }).click();
  await page.getByLabel('Buscar', { exact: true }).fill(search);
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
}

test('modera un reporte real y conserva la decisión vigente en otra sesión', async ({ page, browser, playwright, baseURL }, info) => {
  const console = observeLiveConsole(page);
  console.expectHttp('POST', '/v1/auth/session/refresh', 401);
  const author = await playwright.request.newContext({ baseURL });
  const reporter = await playwright.request.newContext({ baseURL });
  const second = await browser.newContext();
  const secondPage = await second.newPage();
  const otherConsole = observeLiveConsole(secondPage);
  otherConsole.expectHttp('POST', '/v1/auth/session/refresh', 401);
  const titles = ['Puente', 'Glorieta'].map(place => `${place} · ${randomUUID().slice(0, 8)}`);
  const search = 'Ronda de moderación ' + randomUUID().slice(0, 8);
  try {
    const authorHeaders = await register(author, 'Autor de prueba');
    const reporterHeaders = await register(reporter, 'Reportante de prueba');
    const targetIds: string[] = [];
    for (const title of titles) {
      const id = randomUUID();
      const alert = await author.post('/v1/alerts', {
        headers: { ...authorHeaders, 'Idempotency-Key': id },
        data: { clientReportId: id, title, description: 'Prueba de revisión de un cierre reportado.',
        category: 'poor_road', impact: 'unknown', severity: 'unknown', observedAt: new Date().toISOString(),
        photoIntent: 'none', location: { latitude: 4.711, longitude: -74.072 } },
      });
      expect(alert.status()).toBe(201);
      const { id: targetId } = await alert.json() as { id: string };
      targetIds.push(targetId);
      const report = await reporter.post('/v1/moderation/reports', {
        headers: reporterHeaders, data: { targetType: 'ALERT', targetId, reason: search },
      });
      expect(report.status()).toBe(201);
    }
    const firstTitle = titles[0]!;
    const nextTitle = titles[1]!;
    await openModeration(page, search);
    await openModeration(secondPage, search);
    for (const tab of [page, secondPage]) {
      await tab.getByRole('button', { name: new RegExp(firstTitle) }).click();
      await expect(tab.getByRole('heading', { name: firstTitle })).toBeVisible();
      await expect(tab.getByRole('heading', { name: 'Detalle del reporte' })).toBeFocused();
      await expect(tab.getByRole('button', { name: 'Ocultar alerta' })).toBeDisabled();
      await tab.getByLabel('Motivo de moderación').fill('La evidencia confirma que el reporte debe resolverse.');
    }
    await page.screenshot({ path: info.outputPath('moderacion-escritorio-claro.png') });
    await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
    await page.screenshot({ path: info.outputPath('moderacion-escritorio-oscuro.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: info.outputPath('moderacion-movil-oscuro.png') });
    await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
    await page.screenshot({ path: info.outputPath('moderacion-movil-claro.png') });
    await page.setViewportSize({ width: 1280, height: 900 });

    let requests = 0;
    page.on('request', request => { if (isDecision(request.method(), request.url())) requests++; });
    const action = page.getByRole('button', { name: 'Ocultar alerta' });
    await action.click();
    const confirmation = page.getByRole('dialog', { name: 'Ocultar alerta' });
    await expect(confirmation.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(action).toBeFocused();
    expect(requests).toBe(0);
    await action.click();
    const decision = page.waitForResponse(response => isDecision(response.request().method(), response.url()));
    await confirmation.getByRole('button', { name: 'Confirmar decisión' }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    expect((await decision).status()).toBe(204);
    expect(requests).toBe(1);
    await expect(page.getByRole('heading', { name: nextTitle })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Detalle del reporte' })).toBeFocused();
    await expect(page.getByLabel('Motivo de moderación')).toHaveValue('');
    await expect(page.locator('.toast').getByRole('status').filter({ hasText: 'Alerta ocultada.' })).toBeVisible();

    await secondPage.getByRole('button', { name: 'Ocultar alerta' }).click();
    otherConsole.expectHttp('POST', decisionPath, 409);
    const rejected = secondPage.waitForResponse(response => isDecision(response.request().method(), response.url()));
    await secondPage.getByRole('dialog', { name: 'Ocultar alerta' }).getByRole('button', { name: 'Confirmar decisión' }).click();
    const conflict = await rejected;
    expect(conflict.status()).toBe(409);
    expect(conflict.headers()['content-type']).toContain('application/problem+json');
    expect(await conflict.json()).toMatchObject({ code: 'REPORT_ALREADY_RESOLVED', currentState: 'resolved' });
    await expect(secondPage.locator('.toast').getByRole('alert')).toBeVisible();
    await expect(secondPage.getByRole('heading', { name: 'Resolución' })).toBeVisible();
    await expect(secondPage.getByText('Oculta · solo moderación')).toBeVisible();
    await expect(secondPage.getByRole('heading', { name: 'Detalle del reporte' })).toBeFocused();
    await expect(secondPage).toHaveURL(/#moderation$/);
    await expect(page).toHaveURL(/#moderation$/);
    await expect(page.locator('.workspace-nav [aria-current=page]')).toHaveText('Moderación');
    const feed = await reporter.get('/v1/alerts', { headers: reporterHeaders });
    expect(feed.ok()).toBe(true);
    expect((await feed.json()).items.some((entry: { id: string }) => entry.id === targetIds[0])).toBe(false);
    console.assertClean();
    otherConsole.assertClean();
  } finally { await Promise.all([author.dispose(), reporter.dispose(), second.close()]); }
});

test('restaura y reactiva con auditoría enlazada contra la API real', async ({ page, playwright, baseURL }, info) => {
  const console = observeLiveConsole(page);
  console.expectHttp('POST', '/v1/auth/session/refresh', 401);
  const owner = await playwright.request.newContext({ baseURL });
  const reporter = await playwright.request.newContext({ baseURL });
  const key = randomUUID().slice(0, 8);
  const alias = 'Transportista ' + key;
  const titles = ['Puente del Magdalena ' + key, 'Acceso al puerto ' + key];
  const queueSearch = 'Revisión de evidencia ' + key;
  const nav = page.getByRole('navigation', { name: 'Secciones de moderación' });
  async function search(text: string) {
    await page.getByLabel('Buscar', { exact: true }).fill(text);
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  }
  async function resolve(title: string, action: string) {
    await page.getByRole('button', { name: new RegExp(title) }).click();
    await page.getByLabel('Motivo de moderación').fill(queueSearch);
    await page.getByRole('button', { name: action, exact: true }).click();
    const saved = page.waitForResponse(response => isDecision(response.request().method(), response.url()));
    await page.getByRole('dialog', { name: action }).getByRole('button', { name: 'Confirmar decisión' }).click();
    expect((await saved).status()).toBe(204);
  }
  async function reverse(target: string, action: string, reason: string) {
    const entry = page.locator('article').filter({ has: page.getByRole('heading', { name: target, exact: true }) });
    await entry.getByRole('button', { name: action, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: action });
    const submit = dialog.getByRole('button', { name: 'Registrar decisión' });
    await expect(submit).toBeDisabled();
    await expect(dialog.getByLabel('Motivo obligatorio')).toBeFocused();
    await dialog.getByLabel('Motivo obligatorio').fill(reason);
    const saved = page.waitForResponse(response => response.request().method() === 'POST' && /\/decisions\/[^/]+\/reversal$/.test(new URL(response.url()).pathname));
    await submit.click();
    expect((await saved).status()).toBe(204);
    await expect(dialog).toBeHidden();
  }
  try {
    const headers = await register(owner, alias);
    const reporterHeaders = await register(reporter, 'Reporter ' + key);
    for (const title of titles) {
      const id = randomUUID();
      const created = await owner.post('/v1/alerts', {
        headers: { ...headers, 'Idempotency-Key': id },
        data: { clientReportId: id, title, description: 'Cierre parcial. Se verifica la fuente del reporte.',
          category: 'poor_road', impact: 'unknown', severity: 'unknown', observedAt: new Date().toISOString(),
          photoIntent: 'none', location: { latitude: 4.711, longitude: -74.072 } },
      });
      expect(created.status()).toBe(201);
      const report = await reporter.post('/v1/moderation/reports', {
        headers: reporterHeaders, data: { targetType: 'ALERT', targetId: (await created.json()).id, reason: queueSearch },
      });
      expect(report.status()).toBe(201);
    }
    await openModeration(page, queueSearch);
    await resolve(titles[0]!, 'Ocultar alerta');
    await resolve(titles[1]!, 'Suspender autor');
    await nav.getByRole('button', { name: 'Alertas ocultas' }).click();
    await search(titles[0]!);
    await expect(page.getByRole('heading', { name: titles[0], exact: true })).toBeVisible();
    await reverse(titles[0]!, 'Restaurar alerta', 'Vía reabierta ' + key);
    await expect(page.locator('.toast').getByText('Alerta restaurada.')).toBeVisible();
    await expect(page.getByText('No hay resultados para esta búsqueda.')).toBeVisible();
    await nav.getByRole('button', { name: 'Cuentas suspendidas' }).click();
    await search(alias);
    await expect(page.getByRole('heading', { name: alias, exact: true })).toBeVisible();
    await reverse(alias, 'Reactivar cuenta', 'Evidencia aclarada ' + key);
    await expect(page.locator('.toast').getByText('Cuenta reactivada.')).toBeVisible();
    await expect(page.getByText('No hay resultados para esta búsqueda.')).toBeVisible();
    await nav.getByRole('button', { name: 'Historial' }).click();
    await search(key);
    await expect(page.locator('article').filter({ hasText: 'Vía reabierta ' + key }).getByText(/Revierte «Alerta ocultada»/)).toBeVisible();
    await expect(page.locator('article').filter({ hasText: 'Evidencia aclarada ' + key }).getByText(/Revierte «Cuenta suspendida»/)).toBeVisible();
    await expect(page.getByText('Revertida', { exact: true })).toHaveCount(2);
    await expect(page).toHaveURL(/#moderation$/);
    await page.screenshot({ path: info.outputPath('historial-escritorio-claro.png') });
    await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).click();
    await page.screenshot({ path: info.outputPath('historial-escritorio-oscuro.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: info.outputPath('historial-movil-oscuro.png') });
    await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
    await page.screenshot({ path: info.outputPath('historial-movil-claro.png') });
    console.assertClean();
  } finally { await Promise.all([owner.dispose(), reporter.dispose()]); }
});
