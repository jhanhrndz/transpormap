import { expect, it, vi } from 'vitest';
import { readAlertEvents } from './alertEvents';

function stream(...chunks: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      chunks.forEach(chunk => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    },
  });
}

it('reads named notifications across fragmented line endings and ignores heartbeats', async () => {
  const received = vi.fn();
  await readAlertEvents(stream('event:ready\r', '\ndata:{}\r\n\r', '\n: ping\n\nevent:alerts-',
    'changed\ndata: {}\n\nevent:unknown\ndata:{}\n\n'), received);
  expect(received.mock.calls).toEqual([['ready'], ['alerts-changed']]);
});

it('ignores events without data and stops processing when the stream is cancelled', async () => {
  const cancel = new AbortController();
  const received = vi.fn(() => cancel.abort());
  await readAlertEvents(stream('event:ready\n\nevent:ready\ndata:{}\n\nevent:alerts-changed\ndata:{}\n\n'),
    received, cancel.signal);
  expect(received.mock.calls).toEqual([['ready']]);
});
