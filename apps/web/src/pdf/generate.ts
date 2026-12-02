import type { Translator } from '@sun/i18n';
import { informeFileName, type InformeData } from './informeModel';

/**
 * Builds the monthly PDF in the browser. @react-pdf/renderer (~1 MB) is loaded only when the
 * user asks for a report, so the app shell stays small.
 */
export async function renderInformeBlob(
  data: InformeData,
  t: Translator,
  now: Date = new Date(),
): Promise<Blob> {
  const [{ pdf }, { InformePdf, registerPdfFonts }, { createElement }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./InformePdf'),
    import('react'),
  ]);
  registerPdfFonts();
  const generated = new Intl.DateTimeFormat(t.locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);
  const doc = createElement(InformePdf, { data, t, generated });
  // pdf() expects a <Document> element; InformePdf renders one.
  return pdf(doc as Parameters<typeof pdf>[0]).toBlob();
}

/** Shares the PDF when the device can (Android/iPhone), otherwise downloads it. */
export async function deliverInforme(
  blob: Blob,
  data: InformeData,
): Promise<'shared' | 'downloaded'> {
  const name = informeFileName(data.institution.name, data.period);
  const file =
    typeof File !== 'undefined' ? new File([blob], name, { type: 'application/pdf' }) : null;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (file && nav?.canShare?.({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file], title: name });
      return 'shared';
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return 'shared';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}
