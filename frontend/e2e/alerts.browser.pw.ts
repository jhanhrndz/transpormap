import { expect, test, type Page } from '@playwright/test';

async function openComposer(page: Page) {
  await page.getByRole('button', { name: /Publicar alerta/ }).click();
  await expect(page.getByRole('dialog', { name: 'Publicar alerta' })).toBeVisible();
}

async function placeReportPin(page: Page) {
  await page.getByLabel('Pin de ubicación').press('Enter');
}

test.beforeEach(async ({ page }) => {
  await page.route('**/v1/me/alerts', route => route.fulfill({ json: { items: [], total: 0, nextCursor: null } }));
  await page.route('**/v1/me/reputation', route => route.fulfill({ json: { confirmedAlerts: 0 } }));
  await page.route('**/v1/admin/moderation/indicators', route => route.fulfill({ json: { openReports: 0, resolvedReports: 0, hiddenAlerts: 0, suspendedAccounts: 0 } }));
  await page.route('**/tile.openstreetmap.org/**', route => route.abort());
  await page.route('**/v1/alerts/map', route => route.fulfill({ json: { items: [], total: 0, truncated: false } }));
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } }));
  await page.route('**/v1/alerts/*/confirmation/me', route => route.fulfill({ json: { isAuthor: false, confirmation: null } }));
});

test('closes only the selected personal report and keeps the section and focus', async ({ page }) => {
  const alert = { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb35', title: 'Cierre en el kilómetro 19',
    status: 'active', isAuthor: true, description: 'Intervención en el carril derecho', category: 'poor_road',
    authorAlias: 'Conductor', location: { latitude: 10, longitude: -74 }, observedAt: '2026-11-02T14:30:00Z',
    receivedAt: '2026-11-02T14:31:00Z', expiresAt: '2026-11-02T19:00:00Z',
    impact: 'partial', severity: 'medium', photoStatus: 'none', stillActiveCount: 1, noLongerActiveCount: 0 };
  let writes = 0;
  await page.route('**/v1/me/alerts', route => route.fulfill({ json: { items: [alert, {
    ...alert, id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb36', title: 'Reporte vencido', status: 'expired',
  }], total: 2, nextCursor: null } }));
  await page.route(`**/v1/alerts/${alert.id}/closure`, route => {
    expect(route.request().method()).toBe('PUT');
    writes++;
    return route.fulfill({ json: { ...alert, status: 'closed', closureReason: 'author_closed' } });
  });
  await page.goto('/e2e/alerts-fixture.html#mine');
  const report = page.getByRole('article').filter({ has: page.getByRole('heading', { name: alert.title }) });
  const opener = report.getByRole('button', { name: 'Cerrar alerta' });
  const dialog = page.getByRole('dialog', { name: 'Cerrar alerta' });
  await opener.click();
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  expect(writes).toBe(0);
  await opener.press('Enter');
  await dialog.getByRole('button', { name: 'Confirmar cierre' }).click();
  await expect(report.getByText('Cerrada por quien la publicó.')).toBeVisible();
  await expect(report.getByRole('heading', { name: alert.title })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Alerta cerrada.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Reporte vencido' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cerrar alerta' })).toHaveCount(0);
  await expect(page).toHaveURL(/#mine$/);
  expect(writes).toBe(1);
});

test('reports community reputation from the API with a recoverable error state', async ({ page }) => {
  let succeeded = false;
  await page.route('**/v1/me/reputation', route => succeeded
    ? route.fulfill({ json: { confirmedAlerts: 2 } }) : route.fulfill({ status: 503 }));
  await page.goto('/e2e/alerts-fixture.html#profile');
  const reputation = page.getByRole('region', { name: 'Reputación comunitaria' });
  await expect(reputation.getByText('No se pudo consultar la reputación.')).toBeVisible();
  succeeded = true;
  await reputation.getByRole('button', { name: 'Reintentar' }).click();
  await expect(reputation.getByText('2 alertas confirmadas por la comunidad')).toBeVisible();
});

test('refreshes the card after a closing conflict and explains the expiry', async ({ page }) => {
  const alert = { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb35', title: 'Incidente en la glorieta',
    status: 'active', isAuthor: true, description: 'Atención en el carril derecho', category: 'poor_road',
    authorAlias: 'Conductor', location: { latitude: 10, longitude: -74 }, observedAt: '2026-11-02T14:30:00Z',
    receivedAt: '2026-11-02T14:31:00Z', expiresAt: '2026-11-02T19:00:00Z',
    impact: 'partial', severity: 'medium', photoStatus: 'none', stillActiveCount: 1, noLongerActiveCount: 0 };
  await page.route('**/v1/me/alerts', route => route.fulfill({ json: { items: [alert], total: 1, nextCursor: null } }));
  await page.route(`**/v1/alerts/${alert.id}/closure`, route => route.fulfill({ status: 409,
    contentType: 'application/problem+json', json: { title: 'Alerta vencida', detail: 'La alerta ya venció.' },
  }));
  await page.route(`**/v1/alerts/${alert.id}`, route => route.fulfill({ json: { ...alert, status: 'expired' } }));
  await page.goto('/e2e/alerts-fixture.html#mine');
  await page.getByRole('button', { name: 'Cerrar alerta' }).click();
  await page.getByRole('dialog', { name: 'Cerrar alerta' }).getByRole('button', { name: 'Confirmar cierre' }).click();
  await expect(page.getByText('Vencida', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'La alerta ya venció.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cerrar alerta' })).toHaveCount(0);
  await expect(page).toHaveURL(/#mine$/);
});

test('lets an administrator close an alert from the pin detail', async ({ page }) => {
  const alert = { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb35', title: 'Choque en la variante',
    status: 'active', isAuthor: false, myConfirmation: null, description: 'Reducción de carril', category: 'accident',
    authorAlias: 'Conductora', location: { latitude: 10, longitude: -74 }, observedAt: '2026-11-02T14:30:00Z',
    receivedAt: '2026-11-02T14:31:00Z', expiresAt: '2026-11-02T19:00:00Z',
    impact: 'partial', severity: 'medium', photoStatus: 'none', stillActiveCount: 1, noLongerActiveCount: 0 };
  const closed = { ...alert, status: 'closed', closureReason: 'admin_closed' };
  let written = false;
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Admin', role: 'admin' } }));
  await page.route('**/v1/alerts/map', route => route.fulfill({ json: { items: [written ? closed : alert], total: 1, truncated: false } }));
  await page.route(`**/v1/alerts/${alert.id}/closure`, route => {
    written = true;
    return route.fulfill({ json: closed });
  });
  await page.goto('/e2e/alerts-fixture.html#map');
  await page.locator(`[data-alert-id="${alert.id}"]`).press('Enter');
  await page.locator('.map-popup-title').press('Enter');
  const details = page.getByRole('dialog', { name: 'Detalle de alerta' });
  await details.getByRole('button', { name: 'Cerrar alerta' }).click();
  await page.getByRole('dialog', { name: 'Cerrar alerta' }).getByRole('button', { name: 'Confirmar cierre' }).click();
  await expect(details.getByText('Cerrada por moderación.')).toBeVisible();
  await expect(details.getByRole('heading', { name: alert.title })).toBeFocused();
  await expect(page).toHaveURL(/#map$/);
});

test('loads the personal history independently of community filters and advances its own cursor', async ({ page }) => {
  const driver = 'bfffcf41-d512-479c-b56a-1aac0dbdfb33';
  const record = (id: string, title: string, status: string, isAuthor = true) => ({
    id, title, status, isAuthor, description: 'Reporte de prueba', category: 'poor_road', authorAlias: 'Conductor',
    location: { latitude: 10, longitude: -74 }, observedAt: '2026-11-02T14:30:00Z',
  });
  await page.route('**/v1/alerts**', route => {
    if (new URL(route.request().url()).pathname !== '/v1/alerts') return route.fallback();
    return route.fulfill({ json: { items: [record(driver, 'Publicación de otra cuenta', 'active', false)], total: 1, nextCursor: null } });
  });
  await page.route(/\/v1\/me\/alerts(?:\?.*)?$/, route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.has('severity')).toBe(false);
    const cursor = url.searchParams.get('cursor');
    return route.fulfill({ json: { total: 2, nextCursor: cursor ? null : 'personal-cursor',
      items: cursor ? [record('bfffcf41-d512-479c-b56a-1aac0dbdfb34', 'Mi alerta vencida', 'expired')] :
        [record('bfffcf41-d512-479c-b56a-1aac0dbdfb35', 'Mi alerta actual', 'active')] } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Publicación de otra cuenta')).toBeVisible();
  await page.getByLabel(/Filtrar por severidad/).selectOption('high');
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mi alerta actual' })).toBeVisible();
  await expect(page.getByText('Publicación de otra cuenta')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cargar más reportes' }).click();
  await expect(page.getByRole('heading', { name: 'Mi alerta vencida' })).toBeVisible();
  await expect(page.getByText('Vencida', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mi alerta actual' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Cargar más reportes' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Borradores y envíos pendientes' })).toBeVisible();
  await expect(page).toHaveURL(/#mine$/);
});

test('hides private alert data after profile update is denied', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'private-item', title: 'Alerta privada cargada', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 }, isAuthor: false, myConfirmation: null }] } }));
  await page.route('**/v1/me', route => route.request().method() === 'PATCH' ? route.fulfill({ status: 403, json: { title: 'Forbidden' } }) : route.fallback());
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Alerta privada cargada')).toBeVisible();
  await page.getByRole('button', { name: 'Perfil', exact: true }).click();
  await page.getByLabel('Alias visible en tus publicaciones').fill('Nombre actualizado');
  await page.getByRole('button', { name: 'Guardar alias' }).click();
  await expect(page.getByRole('heading', { name: 'Tu cuenta no tiene permiso' })).toBeVisible();
  await expect(page.getByText('Alerta privada cargada')).toHaveCount(0);
});

test('refreshes the feed after the profile alias is changed', async ({ page }) => {
  let alias = 'Conductor';
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'own-alias', title: 'Mi alerta', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: alias, status: 'active', location: { latitude: 10, longitude: -74 }, isAuthor: true, myConfirmation: null }] } }));
  await page.route('**/v1/me', route => { if (route.request().method() !== 'PATCH') return route.fallback(); alias = 'Nombre actualizado'; return route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias, role: 'user' } }); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  const article = page.locator('article').filter({ hasText: 'Mi alerta' });
  await expect(article.getByText(/Conductor/)).toBeVisible();
  await page.getByRole('button', { name: 'Perfil', exact: true }).click();
  await page.getByLabel('Alias visible en tus publicaciones').fill('Nombre actualizado');
  await page.getByRole('button', { name: 'Guardar alias' }).click();
  await expect(page.locator('.toast').getByText('Alias actualizado.')).toBeVisible();
  await expect(page).toHaveURL(/#profile$/);
  await expect(page.getByRole('button', { name: 'Perfil', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  await expect(article.getByText(/Nombre actualizado/)).toBeVisible();
  await expect(article.getByText(/Conductor/)).toHaveCount(0);
});

test('toasts honour reading time, independent pointer and focus pauses, and manual close', async ({ page }) => {
  let fail = false;
  await page.route('**/v1/me', route => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    return fail ? route.fulfill({ status: 503 }) : route.fulfill({ json: {
      id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user',
    } });
  });
  await page.clock.install({ time: 0 });
  await page.goto('/e2e/alerts-fixture.html#profile');
  const save = page.getByRole('button', { name: 'Guardar alias' });
  await expect(save).toBeVisible();
  await page.clock.pauseAt(60_000);
  await save.click();
  const success = page.locator('.toast').filter({ has: page.getByText('Alias actualizado.') });
  await expect(success.getByRole('status')).toBeVisible();
  await page.clock.runFor(2000);
  await success.hover();
  await success.getByRole('button', { name: 'Cerrar aviso' }).focus();
  await page.clock.runFor(7000);
  await page.mouse.move(1, 1);
  await page.clock.runFor(7000);
  await expect(success).toBeVisible();
  await save.focus();
  await page.clock.runFor(2999);
  await expect(success).toBeVisible();
  await page.clock.runFor(1);
  await expect(success).toHaveCount(0);

  fail = true;
  await save.click();
  const error = page.locator('.toast').getByRole('alert');
  await expect(error).toContainText('No se confirmó la actualización');
  await page.clock.runFor(9999);
  await expect(error).toBeVisible();
  await page.clock.runFor(1);
  await expect(error).toHaveCount(0);

  await save.click();
  const close = page.getByRole('button', { name: 'Cerrar aviso' });
  await expect(save).toBeEnabled();
  await save.focus();
  await close.focus();
  await close.press('Enter');
  await expect(error).toHaveCount(0);
  await expect(save).toBeFocused();
});

test('cancels draft discard with Escape and restores focus through both dialogs', async ({ page }) => {
  await page.goto('/e2e/alerts-fixture.html#alerts');
  const publish = page.getByRole('button', { name: 'Publicar alerta', exact: true });
  await publish.click();
  const composer = page.getByRole('dialog', { name: 'Publicar alerta' });
  const close = composer.getByRole('button', { name: 'Cerrar', exact: true });
  await composer.getByLabel('Título').fill('Borrador por revisar');
  await close.click();
  const discard = page.getByRole('dialog', { name: 'Descartar borrador' });
  await expect(discard.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(discard).toBeHidden();
  await expect(close).toBeFocused();
  await expect(composer.getByLabel('Título')).toHaveValue('Borrador por revisar');
  await close.click();
  await discard.getByRole('button', { name: 'Descartar cambios' }).click();
  await expect(composer).toBeHidden();
  await expect(publish).toBeFocused();
  await expect(page).toHaveURL(/#alerts$/);
});

test('shows server-confirmed vote state and prevents author self-confirmation', async ({ page }) => {
  let perItemCalls = 0;
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'own', title: 'Mi alerta', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 }, isAuthor: true, myConfirmation: null }, { id: 'other', title: 'Otra alerta', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Otro', status: 'active', location: { latitude: 10, longitude: -74 }, isAuthor: false, myConfirmation: { value: 'still_active', updatedAt: '2026-01-02T14:31:00Z' } }] } }));
  await page.route('**/v1/alerts/*/confirmation/me', route => { perItemCalls++; return route.abort(); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  const own = page.locator('article').filter({ hasText: 'Mi alerta' });
  const other = page.locator('article').filter({ hasText: 'Otra alerta' });
  await expect(own.getByRole('button', { name: 'Sigue vigente' })).toHaveCount(0);
  await expect(other.getByRole('button', { name: 'Sigue vigente' })).toHaveAttribute('aria-pressed', 'true');
  await expect(other.getByRole('button', { name: 'Retirar mi confirmación' })).toBeEnabled();
  expect(perItemCalls).toBe(0);
});

test('disables confirmation if the page has no author and own vote fields', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'old', title: 'Alerta antigua', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('No se pudo consultar tu confirmación.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sigue vigente' })).toHaveCount(0);
});

test('changing filters resets pagination and requests the selected category', async ({ page }) => {
  let last = '';
  await page.route('**/v1/alerts**', route => { last = route.request().url(); return route.fulfill({ json: { items: [] } }); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.getByLabel('Filtrar por tipo').selectOption('accident');
  await expect.poll(() => new URL(last).searchParams.get('category')).toBe('accident');
  expect(new URL(last).searchParams.has('cursor')).toBe(false);
});

test('uses location only on request and allows manual correction', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { locationCalls: 0 });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(success: (position: { coords: { latitude: number; longitude: number; accuracy: number } }) => void) { (window as unknown as { locationCalls: number }).locationCalls++; success({ coords: { latitude: 10.99, longitude: -74.8, accuracy: 15 } }); } } });
  });
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await expect(page.getByLabel('Latitud del pin')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { locationCalls: number }).locationCalls)).toBe(0);
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  expect(await page.evaluate(() => (window as unknown as { locationCalls: number }).locationCalls)).toBe(1);
  await expect(page.getByText(/Precisión estimada: ±15 m/)).toBeVisible();
  await page.getByText('Detalles avanzados').click();
  await expect(page.getByLabel('Latitud del pin')).toHaveText('10.99000');
  await expect(page.getByLabel('Longitud del pin')).toHaveText('-74.80000');
  await page.getByLabel('Pin de ubicación').press('ArrowUp');
  await expect(page.getByLabel('Latitud del pin')).toHaveText('10.99100');
});

test('places the pin on click and drag without editable coordinates', async ({ page }) => {
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  const map = dialog.getByRole('group', { name: 'Mapa para ubicar la alerta' });
  const pin = dialog.getByLabel('Pin de ubicación');
  await expect(pin).toBeVisible();
  await expect(dialog.locator('input[name="latitude"], input[name="longitude"]')).toHaveCount(0);
  const frame = await map.boundingBox();
  if (!frame) throw new Error('El selector debe tener una superficie visible');
  await map.click({ position: { x: frame.width / 2 + 30, y: frame.height / 2 - 44 } });
  await expect(dialog.getByText('Pin colocado.')).toBeVisible();
  const original = await dialog.getByLabel('Longitud del pin').textContent();
  const marker = await pin.boundingBox();
  if (!marker) throw new Error('El pin debe permanecer visible tras seleccionar un punto');
  await page.mouse.move(marker.x + marker.width / 2, marker.y + marker.height / 2);
  await page.mouse.down();
  await page.mouse.move(marker.x + marker.width / 2 + 24, marker.y + marker.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(dialog.getByLabel('Longitud del pin')).not.toHaveText(original!);
});

test('rejects reporting without setting the pin', async ({ page }) => {
  let posts = 0;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'POST') posts++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  const dialog = page.getByRole('dialog', { name: 'Publicar alerta' });
  await dialog.getByLabel('Título').fill('Cierre de prueba');
  await dialog.getByLabel('Descripción').fill('Cierre sintético de prueba');
  await dialog.getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  await expect(dialog.getByText('Coloca el pin en el mapa antes de publicar.')).toBeVisible();
  expect(posts).toBe(0);
});

test('keeps manual coordinates on denied location permission', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(_success: unknown, error: (e: { code: number }) => void) { error({ code: 1 }); } } });
  });
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  await expect(page.getByText(/No se concedió permiso de ubicación/)).toBeVisible();
  await placeReportPin(page);
  await expect(page.getByText('Pin colocado.')).toBeVisible();
});

test('does not overwrite coordinates edited while location is pending', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(success: (position: { coords: { latitude: number; longitude: number } }) => void) { setTimeout(() => success({ coords: { latitude: 10.99, longitude: -74.8 } }), 500); } } });
  });
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  await placeReportPin(page);
  await expect(page.getByLabel('Latitud del pin')).toHaveText('4.70000');
  await expect(page.getByLabel('Longitud del pin')).toHaveText('-74.10000');
});

test('does not publish while a requested location is pending', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(success: (position: { coords: { latitude: number; longitude: number } }) => void) { setTimeout(() => success({ coords: { latitude: 10.99, longitude: -74.8 } }), 600); } } });
  });
  let posts = 0;
  await page.route('**/v1/alerts', route => { if (route.request().method() === 'POST') posts++; return route.fulfill({ json: { items: [] } }); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await placeReportPin(page);
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  await expect(page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true })).toBeDisabled();
  await expect(page.getByText(/Pin colocado/)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true })).toBeEnabled();
  expect(posts).toBe(0);
});

test('prevents requesting report location while publication is in flight', async ({ page }) => {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waiting = new Promise<void>(resolve => { started = resolve; });
  await page.route('**/v1/alerts', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [] } });
    started(); await gate; return route.abort();
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.getByLabel('Título').fill('Cierre de prueba');
  await page.getByLabel('Descripción').fill('Cierre sintético de prueba');
  await placeReportPin(page);
  await page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  await waiting;
  await expect(page.getByRole('button', { name: 'Usar mi ubicación' })).toBeDisabled();
  release();
  await expect(page.getByText(/No se pudo confirmar el envío/)).toBeVisible();
});

test('retains manual location when geolocation throws synchronously', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition() { throw new Error('Unavailable'); } } });
  });
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await placeReportPin(page);
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  await expect(page.getByText(/No pudimos obtener la ubicación/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Usar mi ubicación' })).toBeEnabled();
  await expect(page.getByLabel('Latitud del pin')).not.toHaveText('Sin seleccionar');
});

test('searches nearby only on explicit action and restores the general list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let searches = 0;
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/alerts/map', route => {
    if (!route.request().postDataJSON().center) return route.fallback();
    searches++;
    const { bounds } = route.request().postDataJSON();
    expect(bounds.west).toBeLessThan(-74.18);
    expect(bounds.east).toBeGreaterThan(-73.82);
    expect(route.request().postDataJSON()).toMatchObject({ center: { latitude: 10, longitude: -74 }, radiusMeters: 20_000 });
    return route.fulfill({ json: { items: [{ id: 'near', title: 'Cercana', description: 'Descripción sintética', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }], total: 1, truncated: false } });
  });
  await page.goto('/e2e/alerts-fixture.html#map');
  await page.locator('.alert-map .leaflet-control-zoom-in').waitFor();
  await page.getByText('Buscar por cercanía o trayecto').click();
  await page.locator('.nearby-form').first().getByLabel('Latitud').fill('10');
  await page.locator('.nearby-form').first().getByLabel('Longitud').fill('-74');
  expect(searches).toBe(0);
  await page.getByRole('button', { name: 'Buscar alertas cercanas' }).click();
  await expect(page.locator('[data-alert-id="near"]')).toBeVisible();
  await expect(page.locator('.map-nearby-guide')).toBeVisible();
  expect(searches).toBe(1);
  await expect(page.getByText('Buscar por cercanía o trayecto')).toBeFocused();
  await page.getByText('Buscar por cercanía o trayecto').click();
  await page.getByRole('button', { name: 'Quitar búsqueda' }).click();
  await expect(page.locator('[data-alert-id="near"]')).toHaveCount(0);
  await expect(page.locator('.map-nearby-guide')).toHaveCount(0);
});

test('can fill the nearby center from GPS without performing a search', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(success: (position: { coords: { latitude: number; longitude: number } }) => void) { success({ coords: { latitude: 10, longitude: -74 } }); } } });
  });
  let searches = 0;
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/alerts/map', route => { if (!route.request().postDataJSON().center) return route.fallback(); searches++; return route.fulfill({ json: { items: [], total: 0, truncated: false } }); });
  await page.goto('/e2e/alerts-fixture.html#map');
  await page.getByText('Buscar por cercanía o trayecto').click();
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  await expect(page.locator('.nearby-form').first().getByLabel('Latitud')).toHaveValue('10');
  expect(searches).toBe(0);
  await page.getByRole('button', { name: 'Buscar alertas cercanas' }).click();
  await expect(page.getByText('0 alertas en esta zona')).toBeVisible();
  expect(searches).toBe(1);
});

test('nearby network failure remains an error rather than an empty result', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/alerts/map', route => route.request().postDataJSON().center ? route.abort() : route.fallback());
  await page.goto('/e2e/alerts-fixture.html#map');
  await page.getByText('Buscar por cercanía o trayecto').click();
  await page.locator('.nearby-form').first().getByLabel('Latitud').fill('10');
  await page.locator('.nearby-form').first().getByLabel('Longitud').fill('-74');
  await page.getByRole('button', { name: 'Buscar alertas cercanas' }).click();
  await expect(page.getByText('No se pudieron cargar alertas. Revisa la conexión o consulta Alertas.')).toBeVisible();
  await expect(page.getByText('No hay alertas activas en esta zona.')).toHaveCount(0);
});

test('nearby access denial hides previously loaded alerts', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'a1', title: 'Alerta visible', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.route('**/v1/alerts/map', route => route.request().postDataJSON().center ? route.fulfill({ status: 403 }) : route.fulfill({ json: { items: [{ id: 'a1', title: 'Alerta visible', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }], total: 1, truncated: false } }));
  await page.goto('/e2e/alerts-fixture.html#map');
  await page.getByText('Buscar por cercanía o trayecto').click();
  await expect(page.locator('[data-alert-id="a1"]')).toBeVisible();
  await page.locator('.nearby-form').first().getByLabel('Latitud', { exact: true }).fill('10');
  await page.locator('.nearby-form').first().getByLabel('Longitud', { exact: true }).fill('-74');
  await page.getByRole('button', { name: 'Buscar alertas cercanas' }).click();
  await expect(page.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  await expect(page.locator('[data-alert-id="a1"]')).toHaveCount(0);
});

test('updates only the selected confirmation card without moving the feed', async ({ page }) => {
  const id = 'bfffcf41-d512-479c-b56a-1aac0dbdfb33';
  let choice: 'still_active' | 'no_longer_active' | null = null;
  let feedReads = 0;
  const alert = (alertId: string, title: string) => ({
    id: alertId, title, description: 'Dato sintético', category: 'full_closure', observedAt: '2026-01-02T14:30:00Z',
    impact: 'closed', severity: 'high', photoStatus: 'none', receivedAt: '2026-01-02T14:30:00Z', expiresAt: '2026-01-03T14:30:00Z',
    authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 },
    stillActiveCount: choice === 'still_active' ? 1 : 0, noLongerActiveCount: choice === 'no_longer_active' ? 1 : 0,
    isAuthor: false, myConfirmation: choice ? { value: choice, updatedAt: '2026-01-02T14:31:00Z' } : null,
  });
  await page.route('**/v1/alerts', route => {
    feedReads++;
    const items = Array.from({ length: 20 }, (_, i) => alert(`alert-${i}`, `Alerta ${i}`));
    items.splice(10, 0, alert(id, 'Cierre comunitario'));
    return route.fulfill({ json: { items } });
  });
  await page.route(`**/v1/alerts/${id}`, route => route.fulfill({ json: alert(id, 'Cierre comunitario') }));
  await page.route('**/v1/alerts/*/confirmation', route => {
    if (route.request().method() === 'DELETE') { choice = null; return route.fulfill({ status: 204 }); }
    choice = route.request().postDataJSON().value;
    return route.fulfill({ json: { value: choice, updatedAt: '2026-01-02T14:31:00Z' } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Cierre comunitario' }) });
  const followingCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Alerta 10', exact: true }) });
  await expect(card.getByText('0 la reportan vigente')).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await card.getByRole('button', { name: 'Sigue vigente' }).scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(100);
  for (const [action, count, feedback] of [
    ['Sigue vigente', '1 la reportan vigente', 'Confirmación guardada.'],
    ['Ya no está vigente', '1 la reportan superada', 'Confirmación guardada.'],
    ['Retirar mi confirmación', '0 la reportan superada', 'Confirmación retirada.'],
  ]) {
    await card.getByRole('button', { name: action, exact: true }).click();
    await expect(card.getByText(count, { exact: true })).toBeVisible();
    await expect(page.locator('.toast').getByText(feedback).last()).toBeVisible();
    await expect(page).toHaveURL(/#alerts$/);
    await expect(followingCard.getByText('0 la reportan vigente')).toBeVisible();
    await expect(followingCard.getByRole('status')).toHaveCount(0);
    expect(feedReads).toBe(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
  }
});

test('does not request alerts if the profile request is forbidden', async ({ page }) => {
  let reads = 0;
  await page.route('**/v1/me', route => route.fulfill({ status: 403 }));
  await page.route('**/v1/alerts**', route => { reads++; return route.abort(); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  expect(reads).toBe(0);
});

test('does not request alerts after an unauthorized profile request', async ({ page }) => {
  let reads = 0;
  await page.route('**/v1/me', route => route.fulfill({ status: 401 }));
  await page.route('**/v1/alerts**', route => { reads++; return route.abort(); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  expect(reads).toBe(0);
});

test('retries a temporarily unavailable profile request before loading alerts', async ({ page }) => {
  let provisions = 0;
  let reads = 0;
  await page.route('**/v1/me', route => {
    provisions++;
    return provisions === 1 ? route.fulfill({ status: 503 }) : route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } });
  });
  await page.route('**/v1/alerts**', route => { reads++; return route.fulfill({ json: { items: [] } }); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByRole('heading', { name: 'No se pudo validar la cuenta' })).toBeVisible();
  expect(reads).toBe(0);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Todavía no hay alertas disponibles.')).toBeVisible();
  expect(provisions).toBe(2);
  expect(reads).toBe(1);
});

test('shows authorized alerts and removes them after sign out', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'a1', title: 'Cierre de prueba', description: 'Alerta sintética de prueba', category: 'full_closure', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Cierre de prueba')).toBeVisible();
  await page.evaluate(() => (window as unknown as { signOutForTest(): void }).signOutForTest());
  await expect(page.getByText('Cierre de prueba')).toHaveCount(0);
  await expect(page.getByText('El acceso a la cuenta aún no está disponible.')).toBeVisible();
});

test('map markers use the same IDs as the accessible list and tile errors keep the list', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'map-1', title: 'Cierre en mapa', description: 'Alerta sintética de prueba', category: 'full_closure', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.route('**/v1/alerts/map', route => route.fulfill({ json: { items: [{ id: 'map-1', title: 'Cierre en mapa', description: 'Alerta sintética de prueba', category: 'full_closure', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }], total: 1, truncated: false } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByRole('heading', { name: 'Cierre en mapa' })).toBeVisible();
  await page.getByRole('button', { name: 'Mapa', exact: true }).click();
  await expect(page.locator('[data-alert-id="map-1"]')).toHaveCount(1);
  await expect(page.getByText(/No se pudo cargar el mapa de calles/)).toBeVisible();
  await expect(page.getByText('OpenStreetMap contributors')).toBeVisible();
});

test('does not confuse unauthorized with an empty feed', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ status: 401 }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  await expect(page.getByText('Todavía no hay alertas disponibles.')).toHaveCount(0);
});

test('persists before sending and posts the prepared alert with the authorization header', async ({ page }) => {
  let posted = false;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [] } });
    const body = route.request().postDataJSON();
    expect(body.title).toBe('Cierre de prueba');
    expect(route.request().headers().authorization).toBe('Bearer test-token');
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    posted = true;
    return route.fulfill({ status: 201, json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', title: 'Cierre de prueba', description: 'Cierre sintético de prueba', category: 'poor_road', impact: 'unknown', severity: 'unknown', location: { latitude: 10.99, longitude: -74.8 }, observedAt: '2026-01-02T09:30:00-05:00', authorAlias: 'Conductor', receivedAt: '2026-01-02T14:31:00Z', expiresAt: '2026-01-03T14:30:00Z', status: 'active', photoStatus: 'none', stillActiveCount: 0, noLongerActiveCount: 0 } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.getByLabel('Título').fill('Cierre de prueba');
  await page.getByLabel('Descripción').fill('Cierre sintético de prueba');
  await placeReportPin(page);
  await page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  await expect(page.locator('.toast').getByText('Alerta publicada.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/#alerts$/);
  expect(posted).toBe(true);
});

test('loads available evidence as the card enters view and displays an accessible image', async ({ page }) => {
  const id = 'd3b07384-d9a0-4d22-a765-2ab7f51a5c44';
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id, title: 'Cierre con evidencia', description: 'Alerta con foto privada', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 }, photoStatus: 'available' }] } }));
  let requests = 0;
  await page.route(`**/v1/alerts/${id}/photo`, async route => {
    requests++;
    expect(route.request().headers().authorization).toBe('Bearer test-token');
    const dataUrl = await page.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
      const context = canvas.getContext('2d')!; context.fillStyle = '#aa2200'; context.fillRect(0, 0, 2, 2);
      return await new Promise<string>(resolve => canvas.toBlob(blob => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsDataURL(blob!); }, 'image/jpeg'));
    });
    return route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from(dataUrl.split(',')[1], 'base64') });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.getByText('Cierre con evidencia').scrollIntoViewIfNeeded();
  await expect(page.getByRole('img', { name: 'Evidencia fotográfica de: Cierre con evidencia' })).toBeVisible();
  expect(requests).toBe(1);
});

test('hides the private workspace and already loaded evidence after photo access is denied', async ({ page }) => {
  const id = 'd3b07384-d9a0-4d22-a765-2ab7f51a5c45';
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id, title: 'Privada con evidencia', description: 'Alerta de cuenta activa', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 }, photoStatus: 'available' }] } }));
  await page.route(`**/v1/alerts/${id}/photo`, route => route.fulfill({ status: 403, json: { title: 'Forbidden' } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  await expect(page.getByText('Privada con evidencia')).toHaveCount(0);
});

test('keeps a lost response for review after reload and does not resend it', async ({ page }) => {
  let posts = 0;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [] } });
    posts++;
    return route.abort('timedout');
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.getByLabel('Título').fill('Cierre de prueba');
  await page.getByLabel('Descripción').fill('Cierre sintético de prueba');
  await placeReportPin(page);
  await page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  await expect(page.getByText(/No se pudo confirmar el envío/)).toBeVisible();
  await page.reload();
  await openComposer(page);
  await expect(page.getByRole('heading', { name: 'Reportes pendientes de revisión' })).toBeVisible();
  await expect(page.getByText('Cierre de prueba')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true })).toBeDisabled();
  await expect(page.getByText(/Antes de publicar otra alerta, revisa si este reporte ya aparece/)).toBeVisible();
  await expect(page.getByText(/El servidor pudo haber guardado este reporte/)).toBeVisible();
  expect(posts).toBe(1);
});

test('allows correction after a definitive 400 response', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.request().method() === 'GET' ? route.fulfill({ json: { items: [] } }) : route.fulfill({ status: 400 }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.getByLabel('Título').fill('Cierre de prueba');
  await page.getByLabel('Descripción').fill('Cierre sintético de prueba');
  await placeReportPin(page);
  await page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  await expect(page.getByText('El servidor rechazó el reporte. Revisa los datos y vuelve a intentarlo.')).toBeVisible();
  await expect(page.getByLabel('Título')).toHaveValue('Cierre de prueba');
  await expect(page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true })).toBeEnabled();
  await page.reload();
  await openComposer(page);
  await expect(page.getByRole('heading', { name: 'Reportes pendientes de revisión' })).toBeVisible();
  await expect(page.getByText('Cierre de prueba')).toBeVisible();
  await expect(page.getByText('Cierre sintético de prueba')).toBeVisible();
  await expect(page.getByText(/rechazado; puedes revisar/)).toBeVisible();
});

test('loads the second page of a 21-alert feed without repeating entries', async ({ page }) => {
  const alert = (n: number) => ({ id: `id-${n}`, title: `Alerta ${n}`, description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } });
  await page.route('**/v1/alerts**', route => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    return route.fulfill({ json: cursor ? { items: [alert(20), alert(21)] } : { items: Array.from({ length: 20 }, (_, i) => alert(i + 1)), nextCursor: 'page-two' } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Alerta 20', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cargar más alertas' }).click();
  await expect(page.getByText('Alerta 21', { exact: true })).toBeVisible();
  await expect(page.getByText('Alerta 20', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Cargar más alertas' })).toHaveCount(0);
});

test('ignores a stale page response after a publication refresh', async ({ page }) => {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waiting = new Promise<void>(resolve => { started = resolve; });
  let reads = 0;
  const alert = (id: string) => ({ id, title: id, description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } });
  const created = { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', title: 'Cierre de prueba', description: 'Cierre sintético de prueba', category: 'poor_road', impact: 'unknown', severity: 'unknown', location: { latitude: 10.99, longitude: -74.8 }, observedAt: '2026-01-02T09:30:00-05:00', authorAlias: 'Conductor', receivedAt: '2026-01-02T14:31:00Z', expiresAt: '2026-01-03T14:30:00Z', status: 'active', photoStatus: 'none', stillActiveCount: 0, noLongerActiveCount: 0 };
  await page.route('**/v1/alerts**', async route => {
    if (route.request().method() === 'POST') return route.fulfill({ status: 201, json: created });
    if (new URL(route.request().url()).searchParams.has('cursor')) { started(); await gate; return route.fulfill({ json: { items: [alert('Página obsoleta')], nextCursor: 'stale' } }); }
    reads++;
    return route.fulfill({ json: reads === 1 ? { items: [alert('Inicial')], nextCursor: 'old' } : { items: [alert('Actualizada')] } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.getByRole('button', { name: 'Cargar más alertas' }).click();
  await waiting;
  await openComposer(page);
  await page.getByLabel('Título').fill('Cierre de prueba');
  await page.getByLabel('Descripción').fill('Cierre sintético de prueba');
  await placeReportPin(page);
  await page.getByRole('dialog', { name: 'Publicar alerta' }).getByRole('button', { name: 'Publicar alerta', exact: true }).click();
  await expect(page.getByText('Actualizada', { exact: true })).toBeVisible();
  const staleResponse = page.waitForResponse(response => new URL(response.url()).searchParams.get('cursor') === 'old');
  release();
  await staleResponse;
  await expect(page.getByRole('button', { name: 'Cargar más alertas' })).toHaveCount(0);
  await expect(page.getByText('Página obsoleta')).toHaveCount(0);
});

test('opens the account scoped cached feed after online validation becomes unavailable', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'offline-alert', title: 'Alerta previamente consultada', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await expect(page.getByText('Alerta previamente consultada')).toBeVisible();
  await page.unroute('**/v1/alerts');
  await page.route('**/v1/me', route => route.abort('failed'));
  await page.reload();
  await openComposer(page);
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await expect(page.getByText('Alerta previamente consultada')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar para enviar' })).toBeEnabled();
});

test('queues a report offline and sends it only after explicit confirmation', async ({ page }) => {
  let posts = 0;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [] } });
    posts++;
    return route.fulfill({ status: 201, json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', title: 'Reporte en cola', description: 'Dato sintético de prueba', category: 'poor_road', impact: 'unknown', severity: 'unknown', location: { latitude: 10.99, longitude: -74.8 }, observedAt: '2026-01-02T09:30:00-05:00', authorAlias: 'Conductor', receivedAt: '2026-01-02T14:31:00Z', expiresAt: '2026-01-03T14:30:00Z', status: 'active', photoStatus: 'none', stillActiveCount: 0, noLongerActiveCount: 0 } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await expect(page.getByText('Todavía no hay alertas disponibles.')).toBeVisible();
  await page.route('**/v1/me', route => route.abort('failed'));
  await page.reload();
  await openComposer(page);
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await page.getByLabel('Título').fill('Reporte en cola');
  await page.getByLabel('Descripción').fill('Dato sintético de prueba');
  await placeReportPin(page);
  await page.getByRole('button', { name: 'Guardar para enviar' }).click();
  await expect(page.getByText('Reporte guardado en este dispositivo. Aún no se ha enviado.').filter({ visible: true })).toBeVisible();
  expect(posts).toBe(0);
  await page.unroute('**/v1/me');
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } }));
  await page.getByRole('button', { name: 'Revalidar conexión' }).click();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Enviar reporte guardado' })).toBeEnabled();
  await page.getByRole('button', { name: 'Enviar reporte guardado' }).click();
  await expect(page.getByText('Reporte enviado.').filter({ visible: true })).toBeVisible();
  expect(posts).toBe(1);
});

test('records a server publication rate limit as a definitive rejection, not an uncertain send', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.request().method() === 'GET'
    ? route.fulfill({ json: { items: [] } })
    : route.fulfill({ status: 429, headers: { 'Retry-After': '3600' }, contentType: 'application/problem+json', body: '{"status":429}' }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await expect(page.getByText('Todavía no hay alertas disponibles.')).toBeVisible();
  await page.route('**/v1/me', route => route.abort('failed'));
  await page.reload();
  await openComposer(page);
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await page.getByLabel('Título').fill('Reporte limitado');
  await page.getByLabel('Descripción').fill('Reporte sintético para probar el límite.');
  await placeReportPin(page);
  await page.getByRole('button', { name: 'Guardar para enviar' }).click();
  await page.unroute('**/v1/me');
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } }));
  await page.getByRole('button', { name: 'Revalidar conexión' }).click();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await page.getByRole('button', { name: 'Enviar reporte guardado' }).click();
  await expect(page.getByText(/límite de publicaciones por hora/i).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/quedó en revisión/i)).toHaveCount(0);
  await expect(page.getByText('Reporte limitado', { exact: true })).toBeVisible();
});

test('queues more than one offline report without overwriting or sending the earlier one', async ({ page }) => {
  let posts = 0;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'POST') posts++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await expect(page.getByText('Todavía no hay alertas disponibles.')).toBeVisible();
  await page.route('**/v1/me', route => route.abort('failed'));
  await page.reload();
  await openComposer(page);
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  const saveReport = async (title: string) => {
    await page.getByLabel('Título').fill(title);
    await page.getByLabel('Descripción').fill(`Descripción de ${title}`);
    await placeReportPin(page);
    await page.getByRole('button', { name: 'Guardar para enviar' }).click();
    await expect(page.getByText('Reporte guardado en este dispositivo. Aún no se ha enviado.').filter({ visible: true })).toBeVisible();
  };
  await saveReport('Primer reporte offline');
  await openComposer(page);
  await saveReport('Segundo reporte offline');
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByText('Primer reporte offline', { exact: true })).toBeVisible();
  await expect(page.getByText('Segundo reporte offline', { exact: true })).toBeVisible();
  expect(posts).toBe(0);
});

test('retains a batch of twenty offline reports and five photos across reload', async ({ page }) => {
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  const beforeReload = await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    for (let index = 0; index < 20; index++) {
      const reportId = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
      const hasPhoto = index < 5;
      await store.save(owner, {
        idempotencyKey: `batch-report-key-${index}`,
        body: JSON.stringify({ clientReportId: reportId, title: `Reporte de prueba ${index + 1}`, description: 'Prueba local de cola', category: 'poor_road', photoIntent: hasPhoto ? 'pending' : 'none' }),
      }, hasPhoto ? new Blob([`jpeg-${index}`], { type: 'image/jpeg' }) : undefined);
    }
    const records = await store.listPending(owner);
    let photoCount = 0;
    for (const record of records) if (await store.getPhoto(owner, record.clientReportId)) photoCount++;
    return { reports: records.length, photos: photoCount };
  });
  expect(beforeReload).toEqual({ reports: 20, photos: 5 });
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Borradores y envíos pendientes' })).toBeVisible();
  await expect(page.locator('.mine-screen .pending-report')).toHaveCount(20);
  await expect(page.getByText('Foto: pendiente de envío', { exact: true })).toHaveCount(5);
  const afterReload = await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    const records = await store.listPending(owner);
    let photoCount = 0;
    for (const record of records) if (await store.getPhoto(owner, record.clientReportId)) photoCount++;
    return { reports: records.length, photos: photoCount };
  });
  expect(afterReload).toEqual({ reports: 20, photos: 5 });
});

test('keeps a definitively rejected photo for review and does not offer a retry', async ({ page }) => {
  const reportId = 'd5a21384-019b-48df-bef2-62d7385ce3bf';
  const alertId = '0a9f2690-2338-4bc2-84c8-85d32f9d8afd';
  let attempts = 0;
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/alerts/*/photo', route => { attempts++; return route.fulfill({ status: 404, json: { title: 'Not found' } }); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.evaluate(async ({ reportId, alertId }) => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    await store.save(owner, { idempotencyKey: 'rejected-photo-key-123', body: JSON.stringify({ clientReportId: reportId, title: 'Alerta histórica', description: 'Foto rechazada', category: 'poor_road', photoIntent: 'pending' }) }, new Blob(['synthetic-jpeg'], { type: 'image/jpeg' }));
    await store.claim(owner, reportId);
    await store.markAccepted(owner, reportId, alertId);
  }, { reportId, alertId });
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await page.getByRole('button', { name: 'Reintentar carga de foto' }).click();
  await expect(page.getByText('El servidor rechazó la foto. Se conserva en este dispositivo para revisión y no se reintentará.').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Foto: rechazada por el servidor; copia local conservada para revisión', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar carga de foto' })).toHaveCount(0);
  expect(attempts).toBe(1);
  const localPhoto = await page.evaluate(async reportId => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    return createSubmissionStore().getPhoto({ issuer: 'https://identity.example.test', subject: 'driver-1' }, reportId).then((photo: Blob | undefined) => photo?.size ?? 0);
  }, reportId);
  expect(localPhoto).toBeGreaterThan(0);
});

test('asks whether to preserve or discard account-scoped pending reports before sign-out', async ({ page }) => {
  await page.goto('/e2e/auth-fixture.html#alerts');
  await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    const store = createSubmissionStore();
    await store.save({ issuer: 'https://identity.example.test', subject: 'driver-1' }, {
      idempotencyKey: 'logout-preserve-key-123',
      body: JSON.stringify({ clientReportId: '19ab1bc0-e13d-46c8-bb8d-34f1cb084f07', title: 'Pendiente al salir', description: 'Debe conservarse', category: 'poor_road', photoIntent: 'none' }),
    });
    (window as unknown as { signInForTest(): void }).signInForTest();
  });
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('dialog', { name: 'Cerrar sesión' })).toBeVisible();
  await expect(page.getByText('1 reporte pendiente')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar sesión y conservar pendientes' }).click();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  const remaining = await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    return createSubmissionStore().listPending({ issuer: 'https://identity.example.test', subject: 'driver-1' });
  });
  expect(remaining).toHaveLength(1);
});

test('makes explicit discard available for uncertain reports with a clear warning', async ({ page }) => {
  await page.goto('/e2e/auth-fixture.html#alerts');
  await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    const reportId = '594d1ed7-a98a-4305-bfd4-b61a90b90bab';
    await store.save(owner, { idempotencyKey: 'logout-uncertain-key-123', body: JSON.stringify({ clientReportId: reportId, title: 'Resultado incierto', description: 'No borrar sin decisión', category: 'poor_road', photoIntent: 'none' }) });
    await store.claim(owner, reportId);
    await store.markUncertain(owner, reportId);
    (window as unknown as { signInForTest(): void }).signInForTest();
  });
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByText(/1 reporte.*resultado incierto/)).toBeVisible();
  await page.getByRole('button', { name: 'Descartar pendientes y cerrar sesión' }).click();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    return (await createSubmissionStore().listPending({ issuer: 'https://identity.example.test', subject: 'driver-1' })).length;
  })).toBe(0);
  const remaining = await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    return createSubmissionStore().listPending({ issuer: 'https://identity.example.test', subject: 'driver-1' });
  });
  expect(remaining).toHaveLength(0);
});

test('preserves queued data if local sign-out fails during an explicit discard', async ({ page }) => {
  await page.goto('/e2e/auth-fixture.html#alerts');
  await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    const reportId = '76cf6d5c-10d0-4f88-9659-3f8953add7e6';
    await store.save(owner, { idempotencyKey: 'logout-failure-key-123', body: JSON.stringify({ clientReportId: reportId, title: 'No borrar si falla salida', description: 'Debe permanecer local', category: 'poor_road', photoIntent: 'none' }) });
    (window as unknown as { signInForTest(): void }).signInForTest();
  });
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('dialog', { name: 'Cerrar sesión' })).toBeVisible();
  await page.evaluate(() => { (window as unknown as { failSignOut: boolean }).failSignOut = true; });
  await page.getByRole('button', { name: 'Descartar pendientes y cerrar sesión' }).click();
  await expect(page.getByRole('dialog', { name: 'Cerrar sesión' }).getByRole('alert').last()).toContainText('No se pudo cerrar sesión');
  const remaining = await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    return createSubmissionStore().listPending({ issuer: 'https://identity.example.test', subject: 'driver-1' });
  });
  expect(remaining).toHaveLength(1);
  await page.evaluate(() => { (window as unknown as { failSignOut: boolean }).failSignOut = false; });
  await page.getByRole('button', { name: 'Cancelar' }).click();
});

test('shows a dismissible error toast if local cleanup fails after the session closes', async ({ page }) => {
  await page.goto('/e2e/auth-fixture.html#alerts');
  await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    await createSubmissionStore().save({ issuer: 'https://identity.example.test', subject: 'driver-1' }, {
      idempotencyKey: 'cleanup-failure-key-123',
      body: JSON.stringify({ clientReportId: 'e29c6e54-88f9-4ff6-a7b1-4781462a089a', title: 'Pendiente tras limpieza fallida', description: 'Se conserva para revisión', category: 'poor_road', photoIntent: 'none' }),
    });
    (window as unknown as { signInForTest(): void }).signInForTest();
  });
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('dialog', { name: 'Cerrar sesión' })).toBeVisible();
  await page.evaluate(() => {
    const prototype = IDBFactory.prototype as unknown as { open: (name: string, version?: number) => IDBOpenDBRequest };
    const original = prototype.open;
    prototype.open = function(name, version) {
      if (name === 'transpormap-offline-access') throw new Error('Synthetic local cleanup failure');
      return original.call(this, name, version);
    };
  });
  await page.getByRole('button', { name: 'Cerrar sesión y conservar pendientes' }).click();
  const cleanup = page.locator('.toast').filter({ hasText: /La sesión se cerró, pero no se pudo completar la limpieza local/ });
  await expect(cleanup.getByRole('alert')).toBeVisible();
  await cleanup.getByRole('button', { name: 'Cerrar aviso' }).click();
  await expect(cleanup).toHaveCount(0);
  const remaining = await page.evaluate(async () => {
    const modulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(modulePath);
    return createSubmissionStore().listPending({ issuer: 'https://identity.example.test', subject: 'driver-1' });
  });
  expect(remaining).toHaveLength(1);
});

test('preserves a sanitized photo with an offline report and uploads it only after alert creation', async ({ page }) => {
  let alertPosts = 0;
  let photoUploads = 0;
  const alertId = 'd3b07384-d9a0-4d22-a765-2ab7f51a5c44';
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [] } });
    alertPosts++;
    expect(route.request().postDataJSON().photoIntent).toBe('pending');
    return route.fulfill({ status: 201, json: { id: alertId, title: 'Alerta con evidencia', description: 'Reporte offline con evidencia', category: 'poor_road', impact: 'unknown', severity: 'unknown', location: { latitude: 10.99, longitude: -74.8 }, observedAt: '2026-01-02T09:30:00-05:00', authorAlias: 'Conductor', receivedAt: '2026-01-02T14:31:00Z', expiresAt: '2026-01-03T14:30:00Z', status: 'active', photoStatus: 'pending', stillActiveCount: 0, noLongerActiveCount: 0 } });
  });
  await page.route('**/v1/alerts/*/photo', route => { photoUploads++; expect(route.request().method()).toBe('POST'); expect(route.request().headers()['content-type']).toBe('image/jpeg'); expect(route.request().postDataBuffer()?.length).toBeGreaterThan(0); return route.fulfill({ status: 204 }); });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await expect(page.getByText('Todavía no hay alertas disponibles.')).toBeVisible();
  await page.route('**/v1/me', route => route.abort('failed'));
  await page.reload();
  await openComposer(page);
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await page.getByLabel('Título').fill('Alerta con evidencia');
  await page.getByLabel('Descripción').fill('Reporte offline con evidencia');
  await placeReportPin(page);
  const pngData = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2; canvas.height = 2;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#c00'; context.fillRect(0, 0, 2, 2);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Foto opcional').setInputFiles({ name: 'evidence.png', mimeType: 'image/png', buffer: Buffer.from(pngData, 'base64') });
  await page.getByRole('button', { name: 'Guardar para enviar' }).click();
  await expect(page.getByText('Reporte guardado en este dispositivo. Aún no se ha enviado.').filter({ visible: true })).toBeVisible();
  expect(alertPosts).toBe(0);
  expect(photoUploads).toBe(0);
  await page.unroute('**/v1/me');
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } }));
  await page.getByRole('button', { name: 'Revalidar conexión' }).click();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Enviar reporte guardado' })).toBeEnabled();
  await page.getByRole('button', { name: 'Enviar reporte guardado' }).click();
  await expect(page.getByText(/Reporte enviado\. La foto también se adjuntó\./).filter({ visible: true })).toBeVisible();
  expect(alertPosts).toBe(1);
  expect(photoUploads).toBe(1);
});

test('recovers an interrupted photo upload after reload and retries only the photo', async ({ page }) => {
  const reportId = '965f6d5b-9447-44cd-bb46-c3e64df1a9f4';
  const alertId = 'd3b07384-d9a0-4d22-a765-2ab7f51a5c46';
  let alertPosts = 0;
  let photoUploads = 0;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'POST') alertPosts++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.route(`**/v1/alerts/${alertId}/photo`, route => {
    photoUploads++;
    expect(route.request().method()).toBe('POST');
    return route.fulfill({ status: 204 });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await page.evaluate(async ({ reportId, alertId }) => {
    const storeModulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(storeModulePath);
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    const store = createSubmissionStore();
    const prepared = { idempotencyKey: 'photo-resume-key-12345', body: JSON.stringify({ clientReportId: reportId, title: 'Alerta recuperable', description: 'Texto guardado antes de caer', category: 'poor_road', impact: 'unknown', severity: 'medium', location: { latitude: 10, longitude: -74 }, observedAt: '2026-01-02T14:30:00Z', photoIntent: 'pending' }) };
    await store.save(owner, prepared, new Blob(['jpeg-data'], { type: 'image/jpeg' }));
    await store.claim(owner, reportId);
    await store.markAccepted(owner, reportId, alertId);
    await store.claimPhoto(owner, reportId);
  }, { reportId, alertId });
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByText('resultado incierto; requiere reintento manual')).toBeVisible();
  await page.getByRole('button', { name: 'Reintentar carga de foto' }).click();
  await expect(page.getByText('Foto adjuntada a la alerta.').filter({ visible: true })).toBeVisible();
  expect(photoUploads).toBe(1);
  expect(alertPosts).toBe(0);
});

test('converts an abandoned alert submission to manual review without reposting it', async ({ page }) => {
  const reportId = '965f6d5b-9447-44cd-bb46-c3e64df1a9f5';
  let alertPosts = 0;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'POST') alertPosts++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.evaluate(async reportId => {
    const storeModulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(storeModulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    await store.save(owner, { idempotencyKey: 'lost-alert-key-123456', body: JSON.stringify({ clientReportId: reportId, title: 'Alerta incierta', description: 'La respuesta pudo perderse', category: 'poor_road', impact: 'unknown', severity: 'medium', location: { latitude: 10, longitude: -74 }, observedAt: '2026-01-02T14:30:00Z', photoIntent: 'none' }) });
    await store.claim(owner, reportId);
  }, reportId);
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByText('resultado incierto')).toBeVisible();
  await expect(page.getByText('El servidor pudo haber guardado este reporte. Comprueba primero el mapa o las publicaciones; no se reenviará automáticamente para evitar duplicados.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar reporte guardado' })).toHaveCount(0);
  expect(alertPosts).toBe(0);
});

test('blocks new alert submissions while an earlier result remains uncertain', async ({ page }) => {
  const reportId = '1b36d4e6-e6b5-4d2a-8c34-506407ba61f4';
  let alertPosts = 0;
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'POST') alertPosts++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.evaluate(async reportId => {
    const storeModulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(storeModulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    await store.save(owner, { idempotencyKey: 'uncertain-block-key-123', body: JSON.stringify({ clientReportId: reportId, title: 'Resultado pendiente', description: 'No reenviar', category: 'poor_road', photoIntent: 'none' }) });
    await store.claim(owner, reportId);
    await store.markUncertain(owner, reportId);
  }, reportId);
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByText('Resultado pendiente')).toBeVisible();
  await page.getByRole('button', { name: 'Alertas', exact: true }).first().click();
  await openComposer(page);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Publicar alerta' })).toBeDisabled();
  await page.locator('.composer form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await expect(page.getByText('Resuelve primero el resultado incierto de tu reporte anterior antes de publicar otra alerta.')).toBeVisible();
  expect(alertPosts).toBe(0);
});

test('lets the driver clear only the local copy after confirming the alert is already published', async ({ page }) => {
  const reportId = 'd280a736-08e5-4a54-9c4d-23b43a958d99';
  let alertPosts = 0;
  await page.setViewportSize({ width: 360, height: 764 });
  await page.route('**/v1/alerts', route => {
    if (route.request().method() === 'POST') alertPosts++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.evaluate(async reportId => {
    const storeModulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(storeModulePath);
    const store = createSubmissionStore();
    const owner = { issuer: 'https://identity.example.test', subject: 'driver-1' };
    await store.save(owner, { idempotencyKey: 'already-posted-key-123', body: JSON.stringify({ clientReportId: reportId, title: 'Alerta ya publicada', description: 'La respuesta pudo perderse', category: 'poor_road', photoIntent: 'none' }) });
    await store.claim(owner, reportId);
    await store.markUncertain(owner, reportId);
  }, reportId);
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await page.getByRole('button', { name: 'Ya encontré la alerta publicada' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirmar que ya está publicada' });
  await expect(dialog).toContainText('Se borrarán solo el reporte y la foto guardados en este dispositivo');
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Sí, borrar copia local' }).click();
  await expect(page.getByText('La copia local se borró. La alerta publicada no se modificó.').filter({ visible: true })).toBeVisible();
  await expect(page).toHaveURL(/#mine$/);
  await expect(page.getByText('Alerta ya publicada')).toHaveCount(0);
  expect(alertPosts).toBe(0);
});

test('reminds about a month-old offline draft without deleting it', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.evaluate(async () => {
    const storeModulePath = '/src/alerts/submissionStore.ts';
    const { createSubmissionStore } = await import(storeModulePath);
    const store = createSubmissionStore();
    await store.save({ issuer: 'https://identity.example.test', subject: 'driver-1' }, {
      idempotencyKey: 'old-offline-key-123456',
      body: JSON.stringify({ clientReportId: 'f91f8bb4-8913-4cc9-a7f8-5b441411ecdc', title: 'Borrador de hace un mes', description: 'Pendiente', category: 'poor_road', impact: 'unknown', severity: 'medium', location: { latitude: 10, longitude: -74 }, observedAt: '2025-12-01T12:00:00Z', photoIntent: 'none' }),
    });
  });
  await page.clock.setFixedTime(new Date('2026-02-02T12:00:00Z'));
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByText(/lleva al menos 30 días/)).toBeVisible();
  await expect(page.getByText('Borrador de hace un mes')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Mis reportes', exact: true }).first().click();
  await expect(page.getByText('Borrador de hace un mes')).toBeVisible();
});

test('uses the latest persisted feed after a connection loss without remounting the account', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'fresh-offline', title: 'Caché más reciente', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Caché más reciente')).toBeVisible();
  await page.unroute('**/v1/alerts');
  await page.route('**/v1/alerts', route => route.abort('failed'));
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await expect(page.getByText('Caché más reciente')).toBeVisible();
});

test('clears the offline grant after an authorization denial', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'private-denial', title: 'Dato privado que debe borrarse', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Dato privado que debe borrarse')).toBeVisible();
  await page.route('**/v1/me', route => route.fulfill({ status: 403, json: { title: 'Forbidden' } }));
  await page.getByRole('button', { name: 'Perfil', exact: true }).click();
  await page.getByLabel('Alias visible en tus publicaciones').fill('Alias nuevo');
  await page.getByRole('button', { name: 'Guardar alias' }).click();
  await expect(page.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  await page.route('**/v1/me', route => route.abort('failed'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No se pudo validar la cuenta' })).toBeVisible();
  await expect(page.getByText('Dato privado que debe borrarse')).toHaveCount(0);
});

test('closes offline access when its seven day window elapses in an open tab', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-23T12:00:00Z') });
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: 'expiring', title: 'Alerta temporal', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Alerta temporal')).toBeVisible();
  await page.route('**/v1/me', route => route.abort('failed'));
  await page.reload();
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await page.clock.fastForward(7 * 24 * 60 * 60 * 1000 + 1000);
  await expect(page.getByRole('heading', { name: 'La sesión offline venció' })).toBeVisible();
  await expect(page.getByText('Alerta temporal')).toHaveCount(0);
});

test('expires cached-feed access even when the profile was validated online', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-23T12:00:00Z') });
  let feedUnavailable = false;
  await page.route('**/v1/alerts', route => feedUnavailable
    ? route.abort('failed')
    : route.fulfill({ json: { items: [{ id: 'feed-expiring', title: 'Caché con perfil online', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Caché con perfil online')).toBeVisible();
  feedUnavailable = true;
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await page.clock.fastForward(7 * 24 * 60 * 60 * 1000 + 1000);
  await expect(page.getByRole('heading', { name: 'La sesión offline venció' })).toBeVisible();
  await expect(page.getByText('Caché con perfil online')).toHaveCount(0);
});

test('hides a cached page as soon as its own seven day cache window expires', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-23T12:00:00Z') });
  let feedUnavailable = false;
  await page.route('**/v1/alerts', route => feedUnavailable
    ? route.abort('failed')
    : route.fulfill({ json: { items: [{ id: 'old-cached-alert', title: 'Alerta con caché antigua', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-11-23T12:00:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } }] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Alerta con caché antigua')).toBeVisible();
  await page.clock.fastForward(6 * 24 * 60 * 60 * 1000);
  feedUnavailable = true;
  await page.reload();
  await expect(page.getByText('Alerta con caché antigua')).toBeVisible();
  await expect(page.getByText('Consulta offline de solo lectura')).toBeVisible();
  await page.clock.fastForward(24 * 60 * 60 * 1000 + 1000);
  await expect(page.getByText('Alerta con caché antigua')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Publicaciones de la comunidad' })).toBeVisible();
});

test('propagates a known account revocation to another open tab', async ({ page }) => {
  const alert = { id: 'cross-tab-private', title: 'Privada entre pestañas', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } };
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [alert] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Privada entre pestañas')).toBeVisible();
  const otherTab = await page.context().newPage();
  await otherTab.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } }));
  await otherTab.route('**/v1/alerts', route => route.fulfill({ json: { items: [alert] } }));
  await otherTab.route('**/v1/alerts/*/confirmation/me', route => route.fulfill({ json: { isAuthor: false, confirmation: null } }));
  await otherTab.goto('/e2e/alerts-fixture.html#alerts');
  await expect(otherTab.getByText('Privada entre pestañas')).toBeVisible();
  await page.route('**/v1/me', route => route.fulfill({ status: 403, json: { title: 'Forbidden' } }));
  await page.getByRole('button', { name: 'Perfil', exact: true }).click();
  await page.getByLabel('Alias visible en tus publicaciones').fill('Alias revocado');
  await page.getByRole('button', { name: 'Guardar alias' }).click();
  await expect(page.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  await expect(otherTab.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  await expect(otherTab.getByText('Privada entre pestañas')).toHaveCount(0);
  await otherTab.close();
});

test('does not restore offline access when an older profile response arrives after revocation', async ({ page }) => {
  const alert = { id: 'loading-revocation', title: 'Privada durante validación', description: 'Dato sintético', category: 'poor_road', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active', location: { latitude: 10, longitude: -74 } };
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [alert] } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await expect(page.getByText('Privada durante validación')).toBeVisible();
  const otherTab = await page.context().newPage();
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waiting = new Promise<void>(resolve => { started = resolve; });
  await otherTab.route('**/v1/me', async route => {
    started(); await gate;
    return route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Conductor', role: 'user' } });
  });
  await otherTab.route('**/v1/alerts', route => route.fulfill({ json: { items: [alert] } }));
  await otherTab.route('**/v1/alerts/*/confirmation/me', route => route.fulfill({ json: { isAuthor: false, confirmation: null } }));
  await otherTab.goto('/e2e/alerts-fixture.html#alerts');
  await waiting;
  await page.route('**/v1/me', route => route.fulfill({ status: 403, json: { title: 'Forbidden' } }));
  await page.getByRole('button', { name: 'Perfil', exact: true }).click();
  await page.getByLabel('Alias visible en tus publicaciones').fill('Alias revocado');
  await page.getByRole('button', { name: 'Guardar alias' }).click();
  await expect(otherTab.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  release();
  await expect(otherTab.getByRole('heading', { name: /Acceso no disponible|Tu cuenta no tiene permiso/ })).toBeVisible();
  await expect(otherTab.getByText('Privada durante validación')).toHaveCount(0);
  await otherTab.close();
});

test('reports abuse from the feed without returning to the previously open moderation section', async ({ page }) => {
  const alertId = 'c3a83f18-49ab-4750-bfc8-664ef540f3ed';
  let reportPosts = 0;
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Moderador', role: 'admin' } }));
  await page.route('**/v1/admin/moderation/**', route => route.fulfill({ json: { items: [], total: 0, nextCursor: null } }));
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{ id: alertId, title: 'Cierre no señalizado', description: 'La vía aparece cerrada sin aviso previo.', category: 'full_closure', observedAt: '2026-11-23T12:00:00Z', authorAlias: 'Transportista', status: 'active', location: { latitude: 10, longitude: -74 }, isAuthor: false, myConfirmation: null }] } }));
  await page.route('**/v1/moderation/reports', async route => {
    reportPosts++;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ targetType: 'ALERT', targetId: alertId, reason: 'La alerta no coincide con el cierre observado.' });
    return route.fulfill({ status: 201, json: { id: 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39', created: true } });
  });
  await page.goto('/e2e/alerts-fixture.html#moderation');
  await page.getByRole('button', { name: 'Alertas', exact: true }).click();
  await expect(page.getByText('Cierre no señalizado')).toBeVisible();
  await page.getByText('Reportar contenido').click();
  await page.getByLabel('Motivo del reporte').fill('La alerta no coincide con el cierre observado.');
  await page.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(page.locator('.toast').getByText('Reporte recibido para revisión.')).toBeVisible();
  await expect(page).toHaveURL(/#alerts$/);
  await expect(page.getByRole('button', { name: 'Alertas', exact: true })).toHaveAttribute('aria-current', 'page');
  expect(reportPosts).toBe(1);
});

test('shows the moderation queue only for an administrator and records an alert hide decision', async ({ page }) => {
  const alertId = 'c3a83f18-49ab-4750-bfc8-664ef540f3ed';
  const reportId = 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39';
  const nextId = '10e30af4-f4bc-4bd6-a692-01543fd7fd39';
  const owner = { id: 'c035a491-b99c-40ba-9cd1-c272d0b3c77d', alias: 'Ruta Norte', role: 'USER', state: 'ACTIVE' };
  const first = { id: reportId, reporterId: '3af6d915-e52e-42e3-b98c-16f55c2a996f',
    reporterAlias: 'MartaVía', targetLabel: 'Cierre en Honda', target: { type: 'ALERT', id: alertId, ownerId: owner.id },
    reason: 'Cierre contradictorio', createdAt: '2026-11-23T12:00:00Z', status: 'open' };
  const next = { ...first, id: nextId, targetLabel: 'Reporte siguiente', reason: 'Ubicación equivocada' };
  let queueReads = 0;
  let decisions = 0;
  await page.route('**/v1/me', route => route.fulfill({ json: { id: 'bfffcf41-d512-479c-b56a-1aac0dbdfb33', alias: 'Admin', role: 'admin' } }));
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/admin/moderation/reports?state=open&limit=20', route => {
    queueReads++;
    const items = queueReads === 1 ? [first, next] : [next];
    return route.fulfill({ json: { items, total: items.length, nextCursor: null } });
  });
  await page.route(`**/v1/admin/moderation/reports/${reportId}`, route => route.fulfill({ json: {
    report: first, owner, decision: null, allowedActions: ['HIDE', 'SUSPEND', 'DISMISS'],
    alert: { id: alertId, authorAlias: owner.alias, title: first.targetLabel, description: 'Cierre parcial.',
      observedAt: first.createdAt, status: 'active', category: 'full_closure', location: { latitude: 5, longitude: -74 } },
  } }));
  await page.route(`**/v1/admin/moderation/reports/${nextId}`, route => route.fulfill({ json: {
    report: next, owner, decision: null, alert: null, allowedActions: ['DISMISS'],
  } }));
  await page.route('**/v1/admin/moderation/decisions', async route => {
    decisions++;
    expect(route.request().postDataJSON()).toEqual({ targetType: 'ALERT', targetId: alertId, reportId, action: 'HIDE', reason: 'Revisión confirmó la contradicción.' });
    return route.fulfill({ status: 204 });
  });
  await page.goto('/e2e/alerts-fixture.html#moderation');
  await expect(page.getByRole('heading', { name: 'Panel de moderación' })).toBeVisible();
  await expect(page.getByText('Cierre contradictorio')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ocultar alerta', exact: true })).toBeDisabled();
  await page.getByLabel('Motivo de moderación').fill('Revisión confirmó la contradicción.');
  await page.getByRole('button', { name: 'Ocultar alerta', exact: true }).click();
  await page.getByRole('dialog', { name: 'Ocultar alerta' }).getByRole('button', { name: 'Confirmar decisión' }).click();
  await expect(page.getByLabel('Motivo de moderación')).toHaveValue('');
  await expect(page.getByRole('button', { name: /Reporte siguiente/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Detalle del reporte' })).toBeFocused();
  await expect(page).toHaveURL(/#moderation$/);
  await expect(page.locator('.toast').getByText('Alerta ocultada.')).toBeVisible();
  expect(decisions).toBe(1);
  expect(queueReads).toBe(2);
});

test('restores the map view and uses its current center to start publication', async ({ page }) => {
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: [{
    id: 'road-1', title: 'Alerta en Bogotá', description: 'Cierre sintético', category: 'accident',
    observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active',
    location: { latitude: 4.711, longitude: -74.072 },
  }] } }));
  await page.route('**/v1/alerts/map', route => route.fulfill({ json: { items: [{
    id: 'road-1', title: 'Alerta en Bogotá', description: 'Cierre sintético', category: 'accident',
    observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor', status: 'active',
    location: { latitude: 4.711, longitude: -74.072 },
  }], total: 1, truncated: false } }));
  await page.addInitScript(() => {
    Object.assign(window, { locationCalls: 0 });
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'prompt' }) } });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition(success: (position: { coords: { latitude: number; longitude: number } }) => void) {
        (window as Window & { locationCalls?: number }).locationCalls!++;
        success({ coords: { latitude: 6.24, longitude: -75.58 } });
      },
    } });
  });
  await page.goto('/e2e/alerts-fixture.html#map');
  await expect(page.locator('[data-alert-id="road-1"]')).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { locationCalls?: number }).locationCalls)).toBe(0);
  await openComposer(page);
  await expect(page.getByLabel('Latitud del pin')).toHaveText(/^-?\d+\.\d+$/);
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('button', { name: 'Mi ubicación', exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('transpormap-map-view') ?? '{}').latitude)).toBeCloseTo(6.24, 4);
  await expect(page.getByText('Mapa centrado en tu ubicación.')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Mi ubicación', exact: true })).toBeEnabled();
  await openComposer(page);
  await expect(page.getByLabel('Latitud del pin')).toHaveText('6.24000');
  await expect(page.getByLabel('Longitud del pin')).toHaveText('-75.58000');
  await expect(page.getByText(/La alerta se publicará en este punto/)).toBeVisible();
});

test('uses an already-granted Colombian position when opening from the feed', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted' }) } });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition(success: (position: { coords: { latitude: number; longitude: number } }) => void) {
        success({ coords: { latitude: 3.45, longitude: -76.53 } });
      },
    } });
  });
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await openComposer(page);
  await expect(page.getByLabel('Latitud del pin')).toHaveText('3.45000');
});

test('scrolls the page and toggles the sticky filter header on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/v1/alerts', route => route.fulfill({ json: { items: Array.from({ length: 12 }, (_, index) => ({
    id: 'r1-' + index, title: 'Alerta de interfaz ' + index, description: 'Situación de prueba en la vía.',
    category: 'roadworks', observedAt: '2026-01-02T14:30:00Z', authorAlias: 'Conductor',
    status: 'active', location: { latitude: 4.711, longitude: -74.072 },
    isAuthor: false, stillActiveCount: 2, noLongerActiveCount: 0,
  })) } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  const filters = page.getByRole('button', { name: 'Filtros', exact: true });
  const rail = page.getByRole('complementary', { name: 'Controles de alertas' });
  await expect(page.getByLabel('Filtrar por tipo')).toBeHidden();
  await filters.click();
  await expect(page.getByLabel('Filtrar por tipo')).toBeVisible();
  await filters.click();
  await expect(page.getByRole('heading', { name: 'Alerta de interfaz 0' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect(rail).toHaveCSS('opacity', '0');
  await page.evaluate(() => window.scrollTo(0, 250));
  await expect(rail).toHaveCSS('opacity', '1');
  await expect(rail).toHaveCSS('position', 'sticky');
  expect(await page.evaluate(() => window.scrollY)).toBe(250);
});

test('restores a hidden alert and shows its linked audit entry', async ({ page }) => {
  const id = '5f902cb1-65a7-46b0-905e-3b19fd006b01';
  const decisionId = '5f902cb1-65a7-46b0-905e-3b19fd006b02';
  const timestamp = '2026-11-28T10:00:00Z';
  const decision = { id: decisionId, action: 'HIDE', reason: 'Datos contradictorios', moderatorAlias: 'Moderación', createdAt: timestamp };
  const alert = { id, title: 'Paso por la quebrada', category: 'poor_road', placeReference: null, authorAlias: 'Ana',
    hiddenAt: timestamp, latestDecision: decision, reversalDecisionId: decisionId };
  let restored = false;
  await page.route('**/v1/me', route => route.fulfill({ json: { id, alias: 'Moderación', role: 'admin' } }));
  await page.route('**/v1/admin/moderation/reports?**', route => route.fulfill({ json: { items: [], total: 0, nextCursor: null } }));
  await page.route('**/v1/admin/moderation/indicators', route => route.fulfill({
    json: { openReports: 0, resolvedReports: 1, hiddenAlerts: restored ? 0 : 1, suspendedAccounts: 0 },
  }));
  await page.route('**/v1/admin/moderation/hidden-alerts?**', route => route.fulfill({
    json: { items: restored ? [] : [alert], total: restored ? 0 : 1, nextCursor: null },
  }));
  await page.route('**/v1/admin/moderation/decisions?**', route => route.fulfill({ json: {
    items: [{ id: '5f902cb1-65a7-46b0-905e-3b19fd006b03', reportId: null, moderatorId: id,
      moderatorAlias: 'Moderación', targetType: 'ALERT', targetId: id, targetLabel: alert.title,
      action: 'RESTORE', reason: 'Verificado en campo', createdAt: timestamp, reverses: decision, reverted: false, reversible: false }],
    total: 1, nextCursor: null,
  }}));
  await page.route(`**/v1/admin/moderation/decisions/${decisionId}/reversal`, route => {
    expect(route.request().postDataJSON()).toEqual({ reason: 'Verificado en campo' });
    restored = true;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/e2e/alerts-fixture.html#moderation');
  const nav = page.getByRole('navigation', { name: 'Secciones de moderación' });
  await nav.getByRole('button', { name: 'Alertas ocultas' }).click();
  await expect(page.getByRole('heading', { name: alert.title })).toBeVisible();
  const opener = page.getByRole('button', { name: 'Restaurar alerta' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Restaurar alerta' });
  await expect(dialog.getByLabel('Motivo obligatorio')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Registrar decisión' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await opener.click();
  await dialog.getByLabel('Motivo obligatorio').fill('Verificado en campo');
  await dialog.getByRole('button', { name: 'Registrar decisión' }).click();
  await expect(page.getByText('Alerta restaurada.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Alertas ocultas' })).toBeFocused();
  await nav.getByRole('button', { name: 'Historial' }).click();
  await expect(page.getByText(/Revierte .*Alerta ocultada/)).toBeVisible();
});

test('refreshes the moderation detail on a conflicting decision', async ({ page }) => {
  const target = 'c3a83f18-49ab-4750-bfc8-664ef540f3ed';
  const reportId = 'fe0e30af-f4bc-4bd6-a692-01543fd7fd39';
  const report = { id: reportId, reporterId: '3af6d915-e52e-42e3-b98c-16f55c2a996f',
    target: { type: 'ACCOUNT', id: target, ownerId: target }, reporterAlias: 'Testigo vial', targetLabel: 'Cuenta reportada',
    reason: 'Contenido contradictorio', createdAt: '2026-11-23T12:00:00Z', status: 'open' };
  let decisions = 0;
  await page.route('**/v1/me', route => route.fulfill({ json: { id: target, alias: 'Admin', role: 'admin' } }));
  await page.route('**/v1/admin/moderation/reports?state=open&limit=20', route => route.fulfill({ json: {
    items: decisions ? [] : [report], total: decisions ? 0 : 1, nextCursor: null,
  } }));
  await page.route(`**/v1/admin/moderation/reports/${reportId}`, route => route.fulfill({ json: {
    report: { ...report, status: decisions ? 'dismissed' : 'open' }, owner: null, alert: null,
    decision: decisions ? { id: '10e30af4-f4bc-4bd6-a692-01543fd7fd39', reportId, moderatorId: target,
      moderatorAlias: 'Otra moderadora', targetType: 'ACCOUNT', targetId: target, action: 'DISMISS',
      reason: 'Revisión ya registrada', createdAt: '2026-11-23T12:01:00Z' } : null,
    allowedActions: decisions ? [] : ['DISMISS'],
  } }));
  await page.route('**/v1/admin/moderation/decisions', route => {
    decisions++;
    return route.fulfill({ status: 409, contentType: 'application/problem+json',
      json: { code: 'REPORT_ALREADY_RESOLVED', currentState: 'dismissed', detail: 'El reporte ya fue resuelto.' } });
  });
  await page.goto('/e2e/alerts-fixture.html#moderation');
  await page.getByLabel('Motivo de moderación').fill('Motivo de prueba');
  await page.getByRole('button', { name: 'Descartar reporte' }).click();
  await page.getByRole('dialog', { name: 'Descartar reporte' }).getByRole('button', { name: 'Confirmar decisión' }).click();
  await expect(page.locator('.toast').getByRole('alert')).toHaveText('El reporte ya fue resuelto.');
  await expect(page.getByRole('heading', { name: 'Resolución' })).toBeVisible();
  await expect(page.getByText('Revisión ya registrada')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Detalle del reporte' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Descartar reporte' })).toHaveCount(0);
  await expect(page).toHaveURL(/#moderation$/);
});

test('selects the corridor endpoints with the map and keeps its filter in the feed', async ({ page }) => {
  await page.route('**/v1/alerts/corridor', route => route.fulfill({ json: { items: [], total: 0, nextCursor: null } }));
  await page.goto('/e2e/alerts-fixture.html#alerts');
  await page.getByText('Buscar por cercanía o trayecto', { exact: true }).click();
  const search = page.locator('.search-tools form').filter({ has: page.getByRole('button', { name: 'Buscar corredor A–B' }) });
  await search.getByRole('button', { name: 'Elegir A en el mapa' }).click();
  const picker = page.getByRole('dialog', { name: 'Elegir el punto A' });
  await picker.getByRole('button', { name: 'Pin de ubicación' }).press('Enter');
  await picker.getByRole('button', { name: 'Usar este punto' }).click();
  await expect(search.getByLabel('Latitud A')).toHaveValue('4.700000');
  await search.getByLabel('Latitud B').fill('5.1');
  await search.getByLabel('Longitud B').fill('-74.2');
  const request = page.waitForRequest(req => req.url().endsWith('/v1/alerts/corridor') && req.method() === 'POST');
  await search.getByRole('button', { name: 'Buscar corredor A–B' }).click();
  expect((await request).postDataJSON()).toMatchObject({
    start: { latitude: 4.7, longitude: -74.1 },
    end: { latitude: 5.1, longitude: -74.2 },
  });
  await expect(page.getByRole('button', { name: 'Quitar búsqueda' })).toBeVisible();
});
