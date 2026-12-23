import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { CobroPhoto } from '@sun/data';
import type { Translator } from '@sun/i18n';
import { SolBtn, SolDialog, SolLink } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { downloadFile } from '../data/fileDownload';
import { DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';

/** V12-1 (approved drawing "Foto do comprovante"): pick, show and open the receipt photo. */

export type PickedPhoto = Pick<CobroPhoto, 'dataUrl' | 'width' | 'height'>;

/** Longest side kept for a receipt: sharp enough to read, small enough for the JSON backup. */
export const PHOTO_MAX_SIDE = 1600;

/** Scales a photo down to PHOTO_MAX_SIDE and re-encodes it as JPEG. */
export async function compressPhoto(file: Blob): Promise<PickedPhoto> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image'));
      el.src = url;
    });
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, 0, width, height);
    return { dataUrl: canvas.toDataURL('image/jpeg', 0.8), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const CAMERA = (
  <>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </>
);

function Thumb({ src, size, label }: { src: string; size: number; label: string }) {
  return (
    <img
      src={src}
      alt={label}
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: 14, objectFit: 'cover', flexShrink: 0 }}
    />
  );
}

/** A file input that opens the camera or the gallery and hands back a reduced photo. */
function usePhotoInput(onPicked: (photo: PickedPhoto) => void, onError: () => void) {
  const input = useRef<HTMLInputElement>(null);
  const element = (
    <input
      ref={input}
      type="file"
      accept="image/*"
      hidden
      data-testid="comprobante-input"
      onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (!file) return;
        compressPhoto(file).then(onPicked, onError);
      }}
    />
  );
  return { open: () => input.current?.click(), element };
}

/** Optional field in the "¿Te pagaron este lote?" sheet. */
export function ComprobantePicker({
  t,
  value,
  onChange,
}: {
  t: Translator;
  value: PickedPhoto | null;
  onChange: (photo: PickedPhoto | null) => void;
}) {
  const [error, setError] = useState(false);
  const picker = usePhotoInput(
    (photo) => {
      setError(false);
      onChange(photo);
    },
    () => setError(true),
  );
  const small: CSSProperties = {
    height: 36,
    padding: '0px 12px',
    borderRadius: 12,
    border: 'none',
    background: 'var(--soft)',
    color: 'var(--ink)',
    font: '800 12.5px Manrope, sans-serif',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={eyebrow}>{t.t('cobro.photoLabel')}</span>
      {picker.element}
      {value ? (
        <div
          style={{
            padding: 8,
            borderRadius: 16,
            background: 'var(--cell)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <Thumb src={value.dataUrl} size={56} label={t.t('cobro.photoPickedTitle')} />
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <b style={{ fontSize: 14 }}>{t.t('cobro.photoPickedTitle')}</b>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('cobro.photoPickedSub')}
            </span>
          </span>
          <button type="button" style={small} onClick={picker.open}>
            {t.t('cobro.photoChange')}
          </button>
          <button
            type="button"
            aria-label={t.t('cobro.photoRemove')}
            style={{ ...small, width: 36, padding: 0 }}
            onClick={() => onChange(null)}
          >
            <Svg size={16} sw={2.4}>
              {PATH.close}
            </Svg>
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={picker.open}
            style={{
              height: 56,
              borderRadius: 16,
              border: '1.5px dashed var(--dashed)',
              background: 'transparent',
              color: 'var(--ink)',
              font: '800 14px Manrope, sans-serif',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              cursor: 'pointer',
            }}
          >
            <Svg size={20} sw={2}>
              {CAMERA}
            </Svg>
            {t.t('cobro.photoAdd')}
          </button>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('cobro.photoAddHint')}
          </span>
        </>
      )}
      {error && (
        <span role="alert" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--bad)' }}>
          {t.t('cobro.photoError')}
        </span>
      )}
    </div>
  );
}

/** The saved photo of a cobro, kept fresh when it is saved or removed anywhere. */
export function useCobroPhoto(cobroId: string | null): CobroPhoto | null {
  const { store } = useSun();
  const [photo, setPhoto] = useState<CobroPhoto | null>(null);
  useEffect(() => {
    if (!cobroId) {
      setPhoto(null);
      return;
    }
    let live = true;
    const load = () => {
      void store.getCobroPhoto(cobroId).then((p) => {
        if (live) setPhoto(p);
      });
    };
    load();
    const stop = store.subscribeCobroPhotos(load);
    return () => {
      live = false;
      stop();
    };
  }, [store, cobroId]);
  return photo;
}

/** "Comprobante" card on a paid lote: the thumbnail and Ver, or Sin comprobante and Agregar. */
export function ComprobanteCard({
  t,
  cobroId,
  paidLabel,
  viewerSubtitle,
  inset = 16,
}: {
  t: Translator;
  cobroId: string;
  /** e.g. "2 dic". */
  paidLabel: string;
  /** e.g. "IPS Ingavi · Noviembre · cobrado el 2 dic". */
  viewerSubtitle: string;
  inset?: number;
}) {
  const { store } = useSun();
  const photo = useCobroPhoto(cobroId);
  const [viewing, setViewing] = useState(false);
  const [error, setError] = useState(false);
  const picker = usePhotoInput(
    (picked) => {
      setError(false);
      store.saveCobroPhoto(cobroId, picked).catch(() => setError(true));
    },
    () => setError(true),
  );
  const action: CSSProperties = {
    height: 38,
    padding: '0px 14px',
    borderRadius: 13,
    border: 'none',
    font: '800 13px Manrope, sans-serif',
    display: 'flex',
    alignItems: 'center',
    cursor: 'pointer',
  };

  return (
    <>
      <section
        aria-label={t.t('lote.photoTitle')}
        style={{
          margin: `10px ${inset}px 0px`,
          padding: '10px 12px 10px 10px',
          borderRadius: 22,
          background: 'var(--cell)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        {picker.element}
        {photo ? (
          <Thumb src={photo.dataUrl} size={64} label={t.t('lote.photoTitle')} />
        ) : (
          <span
            aria-hidden="true"
            style={{
              width: 64,
              height: 64,
              borderRadius: 14,
              border: '1.5px dashed var(--dashed)',
              boxSizing: 'border-box',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--muted)',
              flexShrink: 0,
            }}
          >
            <Svg size={24} sw={2}>
              {CAMERA}
            </Svg>
          </span>
        )}
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <b style={{ fontSize: 14.5 }}>{photo ? t.t('lote.photoTitle') : t.t('lote.photoNone')}</b>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
            {photo ? t.t('lote.photoSaved', { date: paidLabel }) : t.t('lote.photoNoneSub')}
          </span>
          {error && (
            <span role="alert" style={{ fontSize: 12, fontWeight: 700, color: 'var(--bad)' }}>
              {t.t('cobro.photoError')}
            </span>
          )}
        </span>
        {photo ? (
          <button
            type="button"
            style={{ ...action, background: 'var(--soft)', color: 'var(--ink)' }}
            onClick={() => setViewing(true)}
          >
            {t.t('lote.photoView')}
          </button>
        ) : (
          <button
            type="button"
            style={{ ...action, background: 'var(--ink)', color: 'var(--bg)' }}
            onClick={picker.open}
          >
            {t.t('lote.photoAdd')}
          </button>
        )}
      </section>
      {viewing && photo && (
        <ComprobanteViewer
          t={t}
          photo={photo}
          subtitle={viewerSubtitle}
          onClose={() => setViewing(false)}
          onRemoved={() => setViewing(false)}
        />
      )}
    </>
  );
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head ?? '')?.[1] ?? 'image/jpeg';
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: mime });
}

/** Full-screen photo with Compartir and Quitar foto (asks first). */
export function ComprobanteViewer({
  t,
  photo,
  subtitle,
  onClose,
  onRemoved,
}: {
  t: Translator;
  photo: CobroPhoto;
  subtitle: string;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const { store } = useSun();
  const [confirm, setConfirm] = useState(false);
  const filename = `comprobante-${photo.cobroId.slice(0, 8)}.jpg`;

  const share = async () => {
    const blob = dataUrlToBlob(photo.dataUrl);
    try {
      const file = new File([blob], filename, { type: blob.type });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: t.t('photo.viewerTitle') });
        return;
      }
    } catch {
      // Share cancelled or unsupported: fall back to saving the file.
    }
    await downloadFile(blob, filename, blob.type).catch(() => undefined);
  };

  const bigBtn: CSSProperties = {
    flex: 1,
    height: 54,
    borderRadius: 20,
    font: '800 15px Manrope, sans-serif',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    cursor: 'pointer',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.t('photo.viewerTitle')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: '#0E0D14',
        color: '#F4EFE6',
        display: 'flex',
        flexDirection: 'column',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16 }}>
        <button
          type="button"
          aria-label={t.t('photo.close')}
          onClick={onClose}
          style={{
            width: 44,
            height: 44,
            borderRadius: '50%',
            border: 'none',
            background: 'rgba(244, 239, 230, 0.12)',
            color: 'inherit',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Svg size={20} sw={2.2}>
            {PATH.close}
          </Svg>
        </button>
        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <b style={{ fontFamily: DISPLAY, fontSize: 17, fontWeight: 800 }}>
            {t.t('photo.viewerTitle')}
          </b>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: '#A39DB0' }}>{subtitle}</span>
        </span>
      </header>
      <div
        style={{
          flex: '1 1 0%',
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0px 16px',
        }}
      >
        <img
          src={photo.dataUrl}
          alt={t.t('photo.viewerTitle')}
          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 12 }}
        />
      </div>
      <div style={{ display: 'flex', gap: 10, padding: '16px 16px 28px' }}>
        <button
          type="button"
          onClick={() => void share()}
          style={{ ...bigBtn, border: 'none', background: '#FF7A1A', color: '#1D1B2C' }}
        >
          <Svg size={18} sw={2.2}>
            <path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
          </Svg>
          {t.t('photo.share')}
        </button>
        <button
          type="button"
          onClick={() => setConfirm(true)}
          style={{
            ...bigBtn,
            border: '1.5px solid rgba(244, 239, 230, 0.35)',
            background: 'transparent',
            color: 'inherit',
          }}
        >
          <Svg size={18} sw={2.2}>
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </Svg>
          {t.t('photo.remove')}
        </button>
      </div>
      {confirm && (
        <SolDialog
          icon="trash"
          kind="bad"
          onClose={() => setConfirm(false)}
          title={t.t('photo.removeTitle')}
          text={t.t('photo.removeText')}
          actions={
            <>
              <SolBtn
                kind="bad"
                h={54}
                onClick={() => {
                  setConfirm(false);
                  void store.removeCobroPhoto(photo.cobroId).then(onRemoved);
                }}
              >
                {t.t('photo.remove')}
              </SolBtn>
              <SolLink onClick={() => setConfirm(false)}>{t.t('common.cancel')}</SolLink>
            </>
          }
        />
      )}
    </div>
  );
}
