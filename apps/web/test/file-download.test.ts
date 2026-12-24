// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const { writeFile, state } = vi.hoisted(() => ({
  writeFile:
    vi.fn<(options: { filename: string; mimeType: string; data: string }) => Promise<void>>(),
  state: { platform: 'android' as 'android' | 'web' },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => state.platform },
  registerPlugin: () => ({ writeFile }),
}));

import { downloadFile } from '../src/data/fileDownload';

afterEach(() => {
  state.platform = 'android';
  writeFile.mockReset();
  vi.restoreAllMocks();
});

describe('downloadFile', () => {
  it.each([
    ['text/csv', 'sun.csv', 'fecha;institución\n2026-12-01;Ñandutí'],
    ['application/json', 'sun.json', '{"ok":true}'],
    ['application/pdf', 'sun.pdf', '%PDF-1.7'],
  ])('writes %s through SunDownload on Android', async (mimeType, filename, content) => {
    writeFile.mockResolvedValueOnce();
    await downloadFile(content, filename, mimeType);
    expect(writeFile).toHaveBeenCalledWith({
      filename,
      mimeType,
      data: btoa(unescape(encodeURIComponent(content))),
    });
  });

  it('gives Android a bare type, so a repeated CSV keeps its .csv ending', async () => {
    writeFile.mockResolvedValueOnce();
    await downloadFile('a;b', 'sun-guardias-2026.csv', 'text/csv;charset=utf-8');
    expect(writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'sun-guardias-2026.csv', mimeType: 'text/csv' }),
    );
  });

  it('chunks base64 input safely for content larger than 32 KB', async () => {
    const content = 'á'.repeat(40_000);
    writeFile.mockResolvedValueOnce();
    await downloadFile(content, 'large.json', 'application/json');
    const encoded = writeFile.mock.calls[0]![0].data;
    expect(encoded).toBe(btoa(unescape(encodeURIComponent(content))));
    expect(encoded.length).toBeGreaterThan(32_768);
  });

  it('propagates native write failures', async () => {
    const error = new Error('Downloads unavailable');
    writeFile.mockRejectedValueOnce(error);
    await expect(downloadFile('{}', 'sun.json', 'application/json')).rejects.toBe(error);
  });

  it('uses the browser download fallback outside Android', async () => {
    state.platform = 'web';
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await downloadFile('hello', 'sun.txt', 'text/plain');
    expect(writeFile).not.toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
  });
});
