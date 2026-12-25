import type { Translator } from '@sun/i18n';
import { downloadFile } from '../data/fileDownload';
import { informeFileName, type InformeData } from './informeModel';
import { isComputer, readyPdf } from './readyPdf';
import type { ReportData } from './reportModel';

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
  const doc = createElement(InformePdf, { data, t, generated: generatedAt(t, now) });
  // pdf() expects a <Document> element; InformePdf renders one.
  return pdf(doc as Parameters<typeof pdf>[0]).toBlob();
}

/** A list report: guardias or cobros of a period, or the month of a team. */
export async function renderReportBlob(
  data: ReportData,
  t: Translator,
  now: Date = new Date(),
): Promise<Blob> {
  const [{ pdf }, { registerPdfFonts }, { ReportPdf }, { createElement }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./InformePdf'),
    import('./ReportPdf'),
    import('react'),
  ]);
  registerPdfFonts();
  const doc = createElement(ReportPdf, { data, t, generated: generatedAt(t, now) });
  return pdf(doc as Parameters<typeof pdf>[0]).toBlob();
}

function generatedAt(t: Translator, now: Date): string {
  return new Intl.DateTimeFormat(t.locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);
}

type Delivery = 'shared' | 'downloaded' | 'offered';

/** On a computer, asks what to do with the PDF. Elsewhere shares the PDF when the device can (Android/iPhone), otherwise downloads it. */
export async function deliverInforme(blob: Blob, data: InformeData): Promise<Delivery> {
  return deliverPdf(blob, informeFileName(data.institution.name, data.period));
}

export async function deliverPdf(blob: Blob, name: string): Promise<Delivery> {
  if (isComputer()) {
    readyPdf.show(blob, name);
    return 'offered';
  }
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
  await downloadFile(blob, name, 'application/pdf');
  return 'downloaded';
}
