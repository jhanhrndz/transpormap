import { expect, type Page } from '@playwright/test';

type ExpectedHttpError = { method: string; path: string; status: number };

export function observeLiveConsole(page: Page) {
  const messages: string[] = [];
  const failedResources: { url: string; detail: string }[] = [];
  const unexpectedResponses: string[] = [];
  const expectedErrors: ExpectedHttpError[] = [];
  const observedErrors = new Set<string>();
  let deliberatelyOffline = false;

  page.on('pageerror', error => messages.push(error.message));
  page.on('console', message => {
    const detail = message.text();
    if (message.type() !== 'error' && !/Pattern attribute value .* is not a valid regular expression/.test(detail)) return;
    const url = message.location().url;
    if (!detail.startsWith('Failed to load resource:')) { messages.push(detail); return; }
    if (deliberatelyOffline && detail.endsWith('net::ERR_INTERNET_DISCONNECTED')) return;
    if (!url.startsWith('https://tile.openstreetmap.org/')) failedResources.push({ url, detail });
  });
  page.on('response', response => {
    const { pathname } = new URL(response.url());
    if (response.status() < 400 || !pathname.startsWith('/v1/')) return;
    const method = response.request().method();
    const expected = expectedErrors.findIndex(item => item.method === method && item.path === pathname && item.status === response.status());
    if (expected < 0) unexpectedResponses.push(`${method} ${pathname} → ${response.status()}`);
    else {
      expectedErrors.splice(expected, 1);
      observedErrors.add(`${response.url()} ${response.status()}`);
    }
  });

  return {
    expectHttp(method: string, path: string, status: number) { expectedErrors.push({ method, path, status }); },
    expectDisconnection(offline: boolean) { deliberatelyOffline = offline; },
    assertClean() {
      const failures = failedResources.filter(({ url, detail }) => {
        const status = detail.match(/status of (\d{3})\b/)?.[1];
        return !status || !observedErrors.has(`${url} ${status}`);
      });
      expect(expectedErrors, 'respuestas HTTP esperadas').toEqual([]);
      expect([...messages, ...unexpectedResponses, ...failures], 'errores inesperados del navegador').toEqual([]);
    },
  };
}
