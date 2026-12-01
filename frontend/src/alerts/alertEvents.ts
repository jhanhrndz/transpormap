import { useEffect, useRef } from 'react';
import type { SessionSource } from '../auth/session';

type AlertEvent = 'ready' | 'alerts-changed';

export async function readAlertEvents(body: ReadableStream<Uint8Array>,
    receive: (event: AlertEvent) => void, signal?: AbortSignal) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  let pending = '';
  try {
    while (!signal?.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      let boundary: RegExpExecArray | null;
      while (!signal?.aborted && (boundary = /\r?\n\r?\n/.exec(pending))) {
        const lines = pending.slice(0, boundary.index).split(/\r?\n/);
        pending = pending.slice(boundary.index + boundary[0].length);
        const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
        if ((event === 'ready' || event === 'alerts-changed') && lines.some(line => line.startsWith('data:'))) {
          receive(event);
        }
      }
      if (pending.length > 16_384) throw new Error('Formato de eventos inválido.');
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function useAlertEvents(source: SessionSource, enabled: boolean, onChange: () => void, onDenied: () => void) {
  const callbacks = useRef({ onChange, onDenied });
  useEffect(() => { callbacks.current = { onChange, onDenied }; }, [onChange, onDenied]);
  useEffect(() => {
    const request = source.request;
    if (!enabled || !request) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let backoff = 1_000;

    async function connect() {
      const token = source.getSnapshot()?.accessToken;
      if (controller.signal.aborted || !token) return;
      let retryAfter = 0;
      const attempt = new AbortController();
      const signal = AbortSignal.any([controller.signal, attempt.signal]);
      const openTimeout = window.setTimeout(() => attempt.abort(), 15_000);
      try {
        const response = await request!('/v1/alerts/events', {
          credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
          headers: { Accept: 'text/event-stream', Authorization: 'Bearer ' + token },
        });
        if (response.status === 401 || response.status === 403) {
          if (!controller.signal.aborted) callbacks.current.onDenied();
          return;
        }
        const suggestedDelay = response.headers.get('Retry-After');
        if (suggestedDelay && /^\d{1,5}$/.test(suggestedDelay)) retryAfter = Math.min(Number(suggestedDelay), 60) * 1000;
        if (response.ok && response.body && response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
          await readAlertEvents(response.body, event => {
            if (event === 'ready') {
              window.clearTimeout(openTimeout);
              backoff = 1_000;
            }
            callbacks.current.onChange();
          }, signal);
        } else {
          await response.body?.cancel();
        }
      } catch {
        // REST remains available while the event stream reconnects.
      } finally {
        window.clearTimeout(openTimeout);
      }
      if (!controller.signal.aborted) {
        timer = window.setTimeout(connect, Math.max(retryAfter, backoff));
        backoff = Math.min(backoff * 2, 15_000);
      }
    }

    void connect();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [enabled, source]);
}
