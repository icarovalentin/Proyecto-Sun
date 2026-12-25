import { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { Translator } from '@sun/i18n';
import { SolBtn, SolSheet } from '../components/Overlays';
import { downloadFile } from '../data/fileDownload';
import { readyPdf, type ReadyPdf } from './readyPdf';

/** On a computer: see, save, print or share the PDF, instead of the system share window. */
export function PdfReadySheet({ t }: { t: Translator }) {
  const pdf = useSyncExternalStore(readyPdf.subscribe, readyPdf.get, readyPdf.get);
  // In the body, after the sheet that asked for the PDF: otherwise it opens behind it.
  return pdf && createPortal(<PdfActions key={pdf.url} t={t} pdf={pdf} />, document.body);
}

function PdfActions({ t, pdf }: { t: Translator; pdf: ReadyPdf }) {
  const [blocked, setBlocked] = useState(false);
  const title = t.t('pdf.readyTitle');
  const file = new File([pdf.blob], pdf.name, { type: 'application/pdf' });
  const canShare = navigator.canShare?.({ files: [file] }) ?? false;

  const open = (print: boolean) => {
    const tab = window.open(pdf.url, '_blank');
    setBlocked(!tab);
    if (tab && print) tab.addEventListener('load', () => tab.print(), { once: true });
  };

  return (
    <SolSheet label={title} onClose={readyPdf.close}>
      <div>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 24 }}>{title}</h2>
        <p style={{ margin: '4px 0 0', color: 'var(--muted)', overflowWrap: 'anywhere' }}>
          {pdf.name}
        </p>
      </div>
      <SolBtn kind="sun" h={52} icon="eye" onClick={() => open(false)}>
        {t.t('pdf.view')}
      </SolBtn>
      <SolBtn
        kind="ghost"
        h={52}
        icon="download"
        onClick={() => void downloadFile(pdf.blob, pdf.name, 'application/pdf')}
      >
        {t.t('pdf.download')}
      </SolBtn>
      <SolBtn kind="ghost" h={52} icon="print" onClick={() => open(true)}>
        {t.t('pdf.print')}
      </SolBtn>
      {canShare && (
        <SolBtn
          kind="ghost"
          h={52}
          icon="share"
          // Closing the system window without sharing is not a failure.
          onClick={() => void navigator.share({ files: [file], title: pdf.name }).catch(() => {})}
        >
          {t.t('pdf.share')}
        </SolBtn>
      )}
      {blocked && (
        <div className="sol-csv-error" role="alert">
          {t.t('pdf.blocked')}
        </div>
      )}
      <SolBtn kind="ghost" h={52} onClick={readyPdf.close}>
        {t.t('nav.close')}
      </SolBtn>
    </SolSheet>
  );
}
