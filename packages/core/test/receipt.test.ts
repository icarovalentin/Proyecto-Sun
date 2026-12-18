import { describe, expect, it } from 'vitest';
import { isReceiptAttachment, isReceiptDataUrl, RECEIPT_MAX_BYTES } from '../src';

describe('receipt attachment contract', () => {
  it('accepts a small JPEG data URL and rejects unsupported MIME', () => {
    const dataUrl = 'data:image/jpeg;base64,' + 'A'.repeat(16);
    expect(isReceiptDataUrl(dataUrl, 'image/jpeg')).toBe(true);
    expect(isReceiptDataUrl(dataUrl.replace('jpeg', 'svg'), 'image/svg+xml')).toBe(false);
    expect(RECEIPT_MAX_BYTES).toBe(500 * 1024);
  });

  it('validates attachment metadata and size', () => {
    const attachment = {
      dataUrl: 'data:image/png;base64,AAAA',
      mimeType: 'image/png',
      updatedAt: '2026-12-18T00:00:00.000Z',
    } as const;
    expect(isReceiptAttachment(attachment)).toBe(true);
    expect(
      isReceiptAttachment({
        ...attachment,
        dataUrl: 'data:image/png;base64,' + 'A'.repeat(700_000),
      }),
    ).toBe(false);
  });
});
