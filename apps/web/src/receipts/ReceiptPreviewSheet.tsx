import { useRef, useState } from 'react';
import { SolBtn, SolIcon, SolSheet } from '../components/Overlays';
import type { Translator } from '@sun/i18n';
import type { ReceiptImage } from './receiptImage';
import { receiptFileLabel } from './receiptImage';

export interface ReceiptPreviewSheetProps {
  receipt: ReceiptImage;
  institutionName: string;
  periodLabel: string;
  t: Translator;
  onClose: () => void;
  onReplace: (file: File) => void;
  onRemove: () => void;
}

export function ReceiptPreviewSheet({
  receipt,
  institutionName,
  periodLabel,
  t,
  onClose,
  onReplace,
  onRemove,
}: ReceiptPreviewSheetProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const alt = t.t('receipt.imgAlt', { inst: institutionName, period: periodLabel });
  const download = () => {
    const link = document.createElement('a');
    link.href = receipt.dataUrl;
    link.download = `sun-comprobante-${institutionName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${periodLabel}.jpg`;
    link.click();
  };
  return (
    <SolSheet onClose={onClose} label={t.t('receipt.previewTitle')} manageFocus>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>{t.t('receipt.previewTitle')}</h2>
          <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }}>
            {institutionName} · {periodLabel}
          </p>
        </div>
        <button
          type="button"
          aria-label={t.t('nav.close')}
          onClick={onClose}
          style={{ border: 0, background: 'none', color: 'var(--ink)', padding: 8 }}
        >
          <SolIcon name="close" />
        </button>
      </header>
      <div
        style={{
          background: 'var(--soft)',
          borderRadius: 18,
          maxHeight: '55dvh',
          overflow: 'auto',
          padding: 12,
          position: 'relative',
        }}
      >
        <img
          src={receipt.dataUrl}
          alt={alt}
          style={{
            display: 'block',
            width: zoomed ? '200%' : '100%',
            height: 'auto',
            objectFit: 'contain',
            transformOrigin: 'top left',
          }}
        />
        <button
          type="button"
          aria-pressed={zoomed}
          aria-label={zoomed ? t.t('receipt.zoomOut') : t.t('receipt.zoomIn')}
          onClick={() => setZoomed((value) => !value)}
          style={{
            position: 'absolute',
            right: 18,
            bottom: 18,
            border: 0,
            borderRadius: 18,
            height: 36,
            padding: '0 12px',
            background: 'var(--ink)',
            color: 'var(--bg)',
            fontWeight: 800,
          }}
        >
          {zoomed ? '2×' : '1×'}
        </button>
      </div>
      <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
        {receiptFileLabel(receipt.bytes, receipt.mimeType)} · {t.t('receipt.backupHint')}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        <SolBtn kind="ghost" h={44} icon="download" onClick={download}>
          {t.t('receipt.download')}
        </SolBtn>
        <SolBtn kind="ghost" h={44} icon="refresh" onClick={() => inputRef.current?.click()}>
          {t.t('receipt.replace')}
        </SolBtn>
        <SolBtn kind="badsoft" h={44} icon="trash" onClick={onRemove}>
          {t.t('receipt.remove')}
        </SolBtn>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-hidden="true"
        tabIndex={-1}
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onReplace(file);
        }}
      />
    </SolSheet>
  );
}
