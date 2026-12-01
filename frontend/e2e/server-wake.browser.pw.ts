import { expect, test } from '@playwright/test';

test('shows the cold-start screen and opens access after the server wakes', async ({ page }, info) => {
  let ready = false;
  let checks = 0;
  await page.route('**/v1/health', route => {
    checks++;
    return ready ? route.fulfill({ json: { status: 'up' } }) : route.fulfill({ status: 503 });
  });
  await page.route('**/v1/auth/csrf', route => route.fulfill({ json: { headerName: 'X-XSRF-TOKEN', token: 'csrf-test' } }));
  await page.route('**/v1/auth/session/refresh', route => route.fulfill({ status: 401 }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Despertando el servidor' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('despertando-servidor.png') });
  ready = true;
  await expect(page.getByRole('heading', { name: 'Inicia sesión en TransporMap' })).toBeVisible();
  expect(checks).toBeGreaterThanOrEqual(2);
});
