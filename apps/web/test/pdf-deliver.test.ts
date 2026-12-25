// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const { writeFile } = vi.hoisted(() => ({
  writeFile:
    vi.fn<(options: { filename: string; mimeType: string; data: string }) => Promise<void>>(),
}));

const state = vi.hoisted(() => ({ platform: 'android' as 'android' | 'web' }));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => state.platform },
  registerPlugin: () => ({ writeFile }),
}));

import { deliverInforme } from '../src/pdf/generate';
import { readyPdf } from '../src/pdf/readyPdf';
import type { InformeData } from '../src/pdf/informeModel';

function informe(institutionName: string): InformeData {
  return {
    period: '2026-12',
    institution: { name: institutionName },
  } as unknown as InformeData;
}

const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
const fileName = 'sun-informe-clinica-nanduti-2026-12.pdf';

type ShareData = { files: File[]; title: string };

function stubShare(
  overrides: Partial<{ canShare: boolean; share: (data: ShareData) => Promise<void> }>,
) {
  const share = vi.fn<({ files, title }: ShareData) => Promise<void>>(
    overrides.share ?? (async () => {}),
  );
  vi.stubGlobal('navigator', {
    canShare: vi.fn(() => overrides.canShare ?? true),
    share,
  });
  return share;
}

afterEach(() => {
  state.platform = 'android';
  writeFile.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('deliverInforme', () => {
  it('shares the PDF through the native share sheet on Android when supported', async () => {
    const share = stubShare({ canShare: true });
    const result = await deliverInforme(blob, informe('Clínica Ñandutí'));
    expect(result).toBe('shared');
    expect(writeFile).not.toHaveBeenCalled();
    expect(share).toHaveBeenCalledTimes(1);
    const payload = share.mock.calls[0]![0];
    expect(payload.title).toBe(fileName);
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0]!.name).toBe(fileName);
    expect(payload.files[0]!.type).toBe('application/pdf');
    expect(await payload.files[0]!.text()).toBe('%PDF-1.7');
  });

  it('treats a cancelled share sheet as shared without downloading', async () => {
    const abort = new DOMException('cancelled', 'AbortError');
    stubShare({
      canShare: true,
      share: async () => {
        throw abort;
      },
    });
    await expect(deliverInforme(blob, informe('Clínica Ñandutí'))).resolves.toBe('shared');
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('falls back to an Android download when the share sheet fails', async () => {
    writeFile.mockResolvedValueOnce();
    stubShare({
      canShare: true,
      share: async () => {
        throw new DOMException('denied', 'NotAllowedError');
      },
    });
    const result = await deliverInforme(blob, informe('Clínica Ñandutí'));
    expect(result).toBe('downloaded');
    expect(writeFile).toHaveBeenCalledWith({
      filename: fileName,
      mimeType: 'application/pdf',
      data: btoa('%PDF-1.7'),
    });
  });

  it('downloads via SunDownload on Android when files cannot be shared', async () => {
    writeFile.mockResolvedValueOnce();
    const share = stubShare({ canShare: false });
    const result = await deliverInforme(blob, informe('Clínica Ñandutí'));
    expect(result).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(writeFile).toHaveBeenCalledWith({
      filename: fileName,
      mimeType: 'application/pdf',
      data: btoa('%PDF-1.7'),
    });
  });

  it('downloads on Android when navigator.share is unavailable', async () => {
    writeFile.mockResolvedValueOnce();
    vi.stubGlobal('navigator', {});
    const result = await deliverInforme(blob, informe('Clínica Ñandutí'));
    expect(result).toBe('downloaded');
    expect(writeFile).toHaveBeenCalledTimes(1);
  });

  it('propagates a native download failure after the share fallback', async () => {
    const error = new Error('Downloads unavailable');
    writeFile.mockRejectedValueOnce(error);
    stubShare({ canShare: false });
    await expect(deliverInforme(blob, informe('Clínica Ñandutí'))).rejects.toBe(error);
  });

  it('uses the browser download fallback when File is unavailable', async () => {
    state.platform = 'web';
    vi.stubGlobal('File', undefined);
    const createObjectURL = vi.fn(() => 'blob:pdf');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const result = await deliverInforme(blob, informe('Clínica Ñandutí'));
    expect(result).toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(1);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('on a computer offers what to do with the PDF and never opens the share window', async () => {
    state.platform = 'web';
    const share = stubShare({ canShare: true });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('pointer: fine') }));
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:pdf' });
    await expect(deliverInforme(blob, informe('Clínica Ñandutí'))).resolves.toBe('offered');
    expect(share).not.toHaveBeenCalled();
    expect(readyPdf.get()).toEqual({ blob, name: fileName, url: 'blob:pdf' });
    readyPdf.close();
    expect(readyPdf.get()).toBeNull();
  });
});
