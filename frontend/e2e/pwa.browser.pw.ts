import { expect, test } from '@playwright/test';

test('links a valid installable manifest with Android-sized PNG icons', async ({ page }) => {
  await page.goto('/');

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBe('/manifest.webmanifest');

  const response = await page.request.get(manifestHref!);
  expect(response.status()).toBe(200);
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    id: '/',
    name: 'TransporMap',
    short_name: 'TransporMap',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#125e66',
    background_color: '#f4f7f6',
  });

  const requiredSizes = ['192x192', '512x512'];
  for (const size of requiredSizes) {
    const icon = manifest.icons.find((candidate: { sizes: string }) => candidate.sizes === size);
    expect(icon, `missing ${size} PWA icon`).toBeTruthy();
    expect(icon.type).toBe('image/png');
    expect(icon.purpose.split(' ')).toContain('maskable');
    const iconResponse = await page.request.get(new URL(icon.src, page.url()).href);
    expect(iconResponse.status()).toBe(200);
    expect(iconResponse.headers()['content-type']).toContain('image/png');
    const dimensions = await page.evaluate(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return `${image.naturalWidth}x${image.naturalHeight}`;
    }, icon.src);
    expect(dimensions).toBe(size);
  }
});
