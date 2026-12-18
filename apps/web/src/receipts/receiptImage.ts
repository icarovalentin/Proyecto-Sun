export const RECEIPT_MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const RECEIPT_MAX_OUTPUT_BYTES = 500 * 1024;
export const RECEIPT_MAX_SIDE = 1280;

export interface ReceiptImage {
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/webp';
  bytes: number;
  updatedAt: string;
}

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function dataUrlBytes(dataUrl: string): number {
  const encoded = dataUrl.split(',')[1] ?? '';
  return (
    Math.floor((encoded.length * 3) / 4) -
    (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0)
  );
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('read'));
    };
    image.src = url;
  });
}

export async function compressReceiptImage(file: File): Promise<ReceiptImage> {
  if (!ACCEPTED_TYPES.has(file.type)) throw new Error('type');
  if (file.size > RECEIPT_MAX_INPUT_BYTES) throw new Error('size');
  const image = await loadImage(file);
  const scale = Math.min(1, RECEIPT_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('read');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  let quality = 0.78;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrlBytes(dataUrl) > RECEIPT_MAX_OUTPUT_BYTES && quality > 0.65) {
    quality -= 0.04;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrlBytes(dataUrl) > RECEIPT_MAX_OUTPUT_BYTES) throw new Error('size');
  return {
    dataUrl,
    mimeType: 'image/jpeg',
    bytes: dataUrlBytes(dataUrl),
    updatedAt: new Date().toISOString(),
  };
}

export function receiptFileLabel(bytes: number, mimeType: string): string {
  const ext = mimeType.split('/')[1]?.toUpperCase() ?? 'JPG';
  return `${ext} · ${Math.max(1, Math.round(bytes / 1024))} KB`;
}
