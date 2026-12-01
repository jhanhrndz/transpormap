export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_BYTES = MAX_PHOTO_BYTES;
const MAX_PIXELS = 20_000_000;
const DIMENSIONS = [2560, 2048, 1638, 1310, 1048, 838] as const;
const QUALITIES = [0.82, 0.72, 0.62, 0.52] as const;

type EncodedImage = { blob: Blob; width: number; height: number };
export type PhotoEncoder = (file: File, maxDimension: number, quality: number) => Promise<EncodedImage>;

function browserEncoder(): PhotoEncoder {
  return async (file, maxDimension, quality) => {
    if (typeof createImageBitmap !== 'function') throw new Error('Este navegador no puede procesar fotos para envío offline.');
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      if (image.width < 1 || image.height < 1 || image.width * image.height > MAX_PIXELS) throw new Error('La foto supera el límite de resolución permitido.');
      const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('No se pudo procesar la foto.');
      context.drawImage(image, 0, 0, width, height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('No se pudo codificar la foto.')), 'image/jpeg', quality));
      return { blob, width, height };
    } finally { image.close(); }
  };
}

export async function processPhoto(file: File, encode: PhotoEncoder = browserEncoder()): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Selecciona una imagen JPEG, PNG o WebP.');
  if (file.size < 1 || file.size > MAX_INPUT_BYTES) throw new Error('La foto original debe ocupar como máximo 5 MiB.');
  for (const dimension of DIMENSIONS) {
    for (const quality of QUALITIES) {
      const result = await encode(file, dimension, quality);
      if (result.blob.type !== 'image/jpeg' || result.width < 1 || result.height < 1 || result.width > dimension || result.height > dimension) {
        throw new Error('El navegador no generó una foto JPEG válida.');
      }
      if (result.blob.size > 0 && result.blob.size <= MAX_PHOTO_BYTES) return result.blob;
    }
  }
  throw new Error('No fue posible reducir la foto a 5 MiB. Elige una imagen más pequeña.');
}
