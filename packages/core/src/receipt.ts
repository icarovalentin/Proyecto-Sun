import type { ReceiptAttachment } from './schema';

export const RECEIPT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const RECEIPT_MAX_BYTES = 500 * 1024;
const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]*={0,2})$/;

export function isReceiptMimeType(value: unknown): value is ReceiptAttachment['mimeType'] {
  return RECEIPT_MIME_TYPES.includes(value as ReceiptAttachment['mimeType']);
}

export function isReceiptDataUrl(value: unknown, mimeType?: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATA_URL_RE.exec(value);
  return (
    !!match &&
    (mimeType === undefined || match[1] === mimeType) &&
    byteLength(value) <= RECEIPT_MAX_BYTES
  );
}

export function byteLength(dataUrl: string): number {
  const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return (
    Math.floor((encoded.length * 3) / 4) -
    (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0)
  );
}

export function isReceiptAttachment(value: unknown): value is ReceiptAttachment {
  if (!value || typeof value !== 'object') return false;
  const attachment = value as Partial<ReceiptAttachment>;
  return (
    isReceiptMimeType(attachment.mimeType) &&
    isReceiptDataUrl(attachment.dataUrl, attachment.mimeType) &&
    typeof attachment.updatedAt === 'string' &&
    !Number.isNaN(Date.parse(attachment.updatedAt))
  );
}
