import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Translator } from '@sun/i18n';
import type { SwUpdateState } from '../pwa/swUpdate';
import { DISPLAY, Rich, SolIcon, SolNote } from './Overlays';
import { SunMark } from './Icons';
import { eyebrow } from '../ui/sol';

const SKELETON_CELLS = Array.from({ length: 35 }, (_, i) => i);

/** From the bottom safe area to the offline toast's lower edge, above the round Calendario button. */
const OFFLINE_TOAST_BOTTOM = 120;
/** Gap kept between the last item of a page and the toast. */
const OFFLINE_TOAST_GAP = 12;
const OFFLINE_TOAST_MIN_HEIGHT = 52;
/** After this the label at the top is enough: a long guardia without internet is normal. */
export const OFFLINE_TOAST_MS = 8000;

/**
 * While the toast is up, every page gets room at its end to scroll its last item above the toast
 * (Questão, 24/12: with Ajustes scrolled to the end, the toast covered "Cerrar sesión").
 */
function useRoomAboveToast() {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const update = () => {
      const height = Math.max(
        ref.current?.getBoundingClientRect().height ?? 0,
        OFFLINE_TOAST_MIN_HEIGHT,
      );
      root.style.setProperty(
        '--sun-offline-room',
        `${Math.ceil(OFFLINE_TOAST_BOTTOM + height + OFFLINE_TOAST_GAP)}px`,
      );
    };
    update();
    root.classList.add('sun-offline');
    const observer =
      typeof ResizeObserver !== 'undefined' && ref.current ? new ResizeObserver(update) : null;
    if (observer && ref.current) observer.observe(ref.current);
    return () => {
      observer?.disconnect();
      root.classList.remove('sun-offline');
      root.style.removeProperty('--sun-offline-room');
    };
  }, []);
  return ref;
}

/**
 * Ref 36 (`36-sin-conexion.html`): top offline pill + bottom status toast. The pill stays; the
 * toast explains and leaves, and comes back when something else is saved without internet.
 */
export function OfflineBanner({ pendingChanges, t }: { pendingChanges: number; t: Translator }) {
  const toastRef = useRoomAboveToast();
  const [hiddenFor, setHiddenFor] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setHiddenFor(pendingChanges), OFFLINE_TOAST_MS);
    return () => clearTimeout(timer);
  }, [pendingChanges]);
  return (
    <>
      <span
        style={{
          position: 'fixed',
          left: '50%',
          transform: 'translateX(-50%)',
          top: 22,
          height: 28,
          padding: '0 10px',
          borderRadius: 14,
          background: 'var(--hero-bg)',
          color: '#FFB27A',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 11.5,
          fontWeight: 800,
          zIndex: 60,
          whiteSpace: 'nowrap',
        }}
      >
        <SolIcon name="wifi_off" size={14} sw={2.4} />
        {t.t('state.offlinePill')}
      </span>
      <div
        ref={toastRef}
        role="status"
        aria-live="polite"
        style={{
          position: 'fixed',
          left: 14,
          right: 14,
          bottom: `calc(${OFFLINE_TOAST_BOTTOM}px + env(safe-area-inset-bottom, 0px))`,
          maxWidth: 480,
          marginInline: 'auto',
          minHeight: OFFLINE_TOAST_MIN_HEIGHT,
          padding: '8px 14px',
          borderRadius: 20,
          background: 'var(--hero-bg)',
          color: '#F6F1E7',
          display: hiddenFor === pendingChanges ? 'none' : 'flex',
          alignItems: 'center',
          gap: 10,
          boxSizing: 'border-box',
          boxShadow: '0 10px 30px rgba(29,27,44,.25)',
          zIndex: 60,
        }}
      >
        <SolIcon name="cloud_off" size={18} sw={2.4} color="#7FD8B4" style={{ flexShrink: 0 }} />
        <span style={{ flex: '1 1 0%', fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
          <Rich
            text={
              pendingChanges > 0
                ? t.t('state.offlineToast', { count: pendingChanges })
                : t.t('state.offlineToastZero')
            }
          />
        </span>
      </div>
    </>
  );
}

/** Ref 38 (`38-cargando.html`): initial loading skeleton while local DB initializes. */
export function LoadingScreen({ t }: { t: Translator }) {
  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg)', color: 'var(--ink)' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '18px 20px 0px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SunMark size={30} label={t.t('app.name')} />
          <span style={{ ...DISPLAY, fontWeight: 800, fontSize: 22, letterSpacing: -0.5 }}>
            {t.t('app.name')}
          </span>
        </div>
        <span
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 800,
            color: 'var(--muted)',
          }}
        >
          <SolIcon name="refresh" size={14} sw={2.4} />
          {t.t('state.loading')}
        </span>
      </header>

      <section style={{ padding: '18px 20px 0px' }}>
        <span
          style={{
            display: 'block',
            width: '62%',
            height: 36,
            borderRadius: 10,
            background: 'var(--soft)',
          }}
        />
        <span
          style={{
            display: 'block',
            width: '40%',
            height: 14,
            borderRadius: 7,
            background: 'var(--soft)',
            marginTop: 12,
          }}
        />
      </section>

      <div
        style={{
          margin: '16px 10px 0',
          height: 88,
          borderRadius: 26,
          background: 'var(--soft)',
        }}
      />

      <div
        aria-hidden="true"
        style={{
          margin: '18px 4px 0',
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          gap: 3,
        }}
      >
        {SKELETON_CELLS.map((i) => (
          <span
            key={i}
            style={{
              height: 64,
              borderRadius: 12,
              background: i % 3 === 0 ? 'var(--soft)' : 'var(--cell)',
              border: '1.5px solid var(--line-soft)',
              boxSizing: 'border-box',
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** Ref 37 (`37-error-sincronizacion.html`): sync error summary & unsynced queue (wired in F3). */
export function SyncErrorCard({
  lastAttempt,
  pendingCount,
  items,
  onRetry,
  onDetail,
  t,
}: {
  lastAttempt: string;
  pendingCount: number;
  items: ReadonlyArray<{ title: string; meta: string }>;
  onRetry: () => void;
  onDetail?: () => void;
  t: Translator;
}) {
  return (
    <>
      <div
        style={{
          margin: '0px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '14px 16px',
            display: 'flex',
            gap: 14,
            alignItems: 'center',
            borderBottom: '1px solid var(--line-soft)',
          }}
        >
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: 'var(--bad-bg)',
              color: 'var(--bad)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <SolIcon name="cloud_off" size={18} sw={2.2} />
          </span>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 700 }}>{t.t('syncErr.title')}</span>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('syncErr.sub', { when: lastAttempt, count: pendingCount })}
            </span>
          </div>
        </div>
        <div
          style={{ padding: '12px 16px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.45, color: 'var(--ink-2)' }}>
            {t.t('syncErr.body')}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onRetry}
              style={{
                height: 40,
                padding: '0 16px',
                borderRadius: 20,
                border: 'none',
                background: 'var(--ink)',
                color: 'var(--bg)',
                font: '800 13px Manrope, sans-serif',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <SolIcon name="refresh" size={16} sw={2.4} />
              {t.t('syncErr.retry')}
            </button>
            {onDetail && (
              <button
                type="button"
                onClick={onDetail}
                style={{
                  height: 40,
                  padding: '0 16px',
                  borderRadius: 20,
                  border: '1.5px solid var(--line)',
                  background: 'transparent',
                  color: 'var(--ink)',
                  font: '800 13px Manrope, sans-serif',
                }}
              >
                {t.t('syncErr.detail')}
              </button>
            )}
          </div>
        </div>
      </div>

      {items.length > 0 && (
        <>
          <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('syncErr.pendingHeading')}</h2>
          <div
            style={{
              margin: '0px 16px',
              borderRadius: 22,
              background: 'var(--cell)',
              overflow: 'hidden',
            }}
          >
            {items.map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                style={{
                  minHeight: 58,
                  padding: '10px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  borderBottom: idx === items.length - 1 ? 'none' : '1px solid var(--line-soft)',
                  boxSizing: 'border-box',
                }}
              >
                <div style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>
                    {item.title}
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                    {item.meta}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <SolNote icon="info" margin="14px 16px 0px">
        {t.t('syncErr.clockNote')}
      </SolNote>
    </>
  );
}

/** Non-intrusive Solsticio prompt for waiting SW updates that protects forms and offline work. */
export function SwUpdateBanner({
  state,
  t,
  onUpdate,
  onDismiss,
}: {
  state: SwUpdateState;
  t: Translator;
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  if (state.phase === 'idle' || state.dismissed) return null;
  const isActivating = state.phase === 'activating';
  const showDirtyWarn = state.confirmDirty || state.phase === 'awaiting-safe-reload';
  const isOffline = state.phase === 'offline-deferred';

  const body = isOffline
    ? t.t('sw.updateOfflineDeferred')
    : state.phase === 'awaiting-safe-reload'
      ? t.t('sw.updateAwaitingReload')
      : showDirtyWarn
        ? t.t('sw.updateDirtyWarn')
        : t.t('sw.updateSub');

  const actionLabel = isActivating
    ? t.t('sw.updateUpdating')
    : showDirtyWarn
      ? t.t('sw.updateDirtyConfirm')
      : t.t('sw.updateNow');

  return (
    <div
      data-testid="sw-update-banner"
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        left: 14,
        right: 14,
        bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
        maxWidth: 480,
        marginInline: 'auto',
        padding: '12px 14px',
        borderRadius: 20,
        background: 'var(--hero-bg)',
        color: '#F6F1E7',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        boxSizing: 'border-box',
        boxShadow: '0 10px 30px rgba(29,27,44,.28)',
        zIndex: 75,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <SolIcon
          name={isOffline ? 'wifi_off' : showDirtyWarn ? 'alert' : 'refresh'}
          size={18}
          sw={2.4}
          color={showDirtyWarn ? '#FFB27A' : '#7FD8B4'}
          style={{ flexShrink: 0, marginTop: 2 }}
        />
        <div style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <b style={{ fontSize: 13.5, fontWeight: 800, lineHeight: 1.25 }}>
            {t.t('sw.updateTitle')}
          </b>
          <span style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.35, opacity: 0.9 }}>
            {body}
          </span>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        {!isActivating && (
          <button
            type="button"
            onClick={onDismiss}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 16,
              border: '1px solid rgba(255,255,255,0.22)',
              background: 'transparent',
              color: '#F6F1E7',
              font: '700 12px Manrope, sans-serif',
              cursor: 'pointer',
            }}
          >
            {t.t('sw.updateLater')}
          </button>
        )}
        {!isOffline && (
          <button
            type="button"
            disabled={isActivating}
            onClick={onUpdate}
            style={{
              height: 32,
              padding: '0 14px',
              borderRadius: 16,
              border: 'none',
              background: showDirtyWarn ? '#FFB27A' : '#7FD8B4',
              color: '#1D1B2C',
              font: '800 12px Manrope, sans-serif',
              cursor: isActivating ? 'default' : 'pointer',
              opacity: isActivating ? 0.7 : 1,
            }}
          >
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
