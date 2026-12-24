import type { CSSProperties } from 'react';
import type { Translator } from '@sun/i18n';
import { DISPLAY, Rich, SolSheet, sheetDragLabels } from './Overlays';

interface NavigatorLike {
  userAgent?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
}

interface WindowLike {
  matchMedia?: (query: string) => { matches: boolean };
}

/**
 * Returns true when running inside iOS Safari outside standalone mode,
 * which is the only environment where Safari's Share -> Add to Home Screen tip applies.
 */
export function isIosSafariNotStandalone(
  nav: NavigatorLike | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
  win: WindowLike | undefined = typeof window !== 'undefined' ? window : undefined,
): boolean {
  if (!nav) return false;
  const ua = nav.userAgent ?? '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && (nav.maxTouchPoints ?? 0) > 1);
  if (!isIos) return false;
  const isSafari = ua.includes('Safari') && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua);
  if (!isSafari) return false;
  const standalone =
    nav.standalone === true ||
    Boolean(win?.matchMedia && win.matchMedia('(display-mode: standalone)').matches);
  return !standalone;
}

const numBadge: CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: '50%',
  background: 'var(--ink)',
  color: 'var(--bg)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 13,
  fontWeight: 800,
  flexShrink: 0,
};

const iconBox: CSSProperties = {
  width: 36,
  height: 36,
  borderRadius: 10,
  background: 'var(--soft)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const stepText: CSSProperties = {
  flex: 1,
  fontSize: 14,
  fontWeight: 600,
  lineHeight: 1.4,
};

/** 1:1 port of docs/visual-reference/html/45-instalar-iphone.html. */
export function InstalarIphoneSheet({ t, onDismiss }: { t: Translator; onDismiss: () => void }) {
  return (
    <SolSheet draggableLabels={sheetDragLabels(t)} compactDrag gap={12} onClose={onDismiss}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <svg width="44" height="44" viewBox="0 0 30 30" role="img" aria-label={t.t('app.name')}>
          <circle cx="15" cy="15" r="14" fill="var(--ink)" />
          <path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="var(--sol)" />
        </svg>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span
            style={{
              ...DISPLAY,
              fontSize: 22,
              fontWeight: 800,
              letterSpacing: -0.5,
            }}
          >
            {t.t('ios.title')}
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('ios.subtitle')}
          </span>
        </div>
      </div>

      <div
        style={{
          margin: 0,
          padding: 0,
          borderRadius: 22,
          background: 'var(--card)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            padding: '12px 14px',
            borderBottom: '1px solid var(--line-soft)',
          }}
        >
          <span style={numBadge}>1</span>
          <span style={stepText}>
            <Rich text={t.t('ios.step1')} />
          </span>
          <span style={{ ...iconBox, color: 'var(--ink)' }}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
            </svg>
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            padding: '12px 14px',
            borderBottom: '1px solid var(--line-soft)',
          }}
        >
          <span style={numBadge}>2</span>
          <span style={stepText}>
            <Rich text={t.t('ios.step2')} />
          </span>
          <span style={iconBox}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="4" width="16" height="16" rx="4" />
              <path d="M12 8v8M8 12h8" />
            </svg>
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            padding: '12px 14px',
          }}
        >
          <span style={numBadge}>3</span>
          <span style={stepText}>{t.t('ios.step3')}</span>
          <span style={{ ...iconBox, background: 'var(--ink)' }}>
            <svg width="26" height="26" viewBox="0 0 30 30" role="img" aria-label={t.t('app.name')}>
              <circle cx="15" cy="15" r="14" fill="var(--bg)" />
              <path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="var(--sol)" />
            </svg>
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          onClick={onDismiss}
          style={{
            flex: 1,
            height: 50,
            borderRadius: 18,
            border: 0,
            background: 'var(--soft)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 800,
            fontSize: 14,
            fontFamily: 'inherit',
            cursor: 'pointer',
          }}
        >
          {t.t('ios.later')}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          style={{
            flex: 1.4,
            height: 50,
            borderRadius: 18,
            border: 0,
            background: 'var(--ink)',
            color: 'var(--bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 800,
            fontSize: 14,
            fontFamily: 'inherit',
            cursor: 'pointer',
          }}
        >
          {t.t('ios.gotIt')}
        </button>
      </div>

      <span
        style={{
          alignSelf: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          color: 'var(--sol)',
          marginBottom: -16,
        }}
      >
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
        </svg>
      </span>
    </SolSheet>
  );
}
