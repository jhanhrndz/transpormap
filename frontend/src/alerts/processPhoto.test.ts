import { describe, expect, it, vi } from 'vitest';
import { MAX_PHOTO_BYTES, processPhoto } from './processPhoto';

describe('processPhoto', () => {
  it('rejects non-image input before decoding', async () => {
    await expect(processPhoto(new File(['text'], 'note.txt', { type: 'text/plain' }), async () => {
      throw new Error('decoder should not run');
    })).rejects.toThrow(/imagen/i);
  });

  it('re-encodes to JPEG and reduces dimensions until the sanitized file is at most 5 MiB', async () => {
    const sizes: number[] = [];
    const output = await processPhoto(new File(['image'], 'photo.png', { type: 'image/png' }), async (_file, maxDimension, quality) => {
      sizes.push(maxDimension);
      return { blob: new Blob([new Uint8Array(quality > 0.7 ? MAX_PHOTO_BYTES + 1 : 100)], { type: 'image/jpeg' }), width: maxDimension, height: 1200 };
    });
    expect(output.type).toBe('image/jpeg');
    expect(output.size).toBeLessThanOrEqual(MAX_PHOTO_BYTES);
    expect(sizes).toEqual([2560, 2560, 2560]);
  });

  it('rejects empty/unsupported output and oversized originals', async () => {
    await expect(processPhoto(new File(['image'], 'bad.jpg', { type: 'image/jpeg' }), async () => ({ blob: new Blob([], { type: 'image/jpeg' }), width: 1, height: 1 }))).rejects.toThrow();
    const tooLarge = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.jpg', { type: 'image/jpeg' });
    const decode = vi.fn(async () => ({ blob: new Blob(['small'], { type: 'image/jpeg' }), width: 1, height: 1 }));
    await expect(processPhoto(tooLarge, decode)).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
  });
});
