import type { CSSProperties } from 'react';
import { useSun } from '../data/SunContext';
import { DISPLAY, PATH, Svg } from '../ui/sol';

const AVATAR: CSSProperties = {
  position: 'absolute',
  // 46 px content + 4 px border on each side (the reference is content-box).
  width: 54,
  height: 54,
  boxSizing: 'border-box',
  borderRadius: '50%',
  color: '#FFFFFF',
  border: '4px solid var(--hero-bg)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: DISPLAY,
  fontWeight: 800,
  fontSize: 15,
};

const SAMPLE_MEMBERS: ReadonlyArray<{ initials: string; style: CSSProperties }> = [
  { initials: 'MR', style: { left: 38, top: 52, background: 'rgb(15, 157, 138)' } },
  { initials: 'JA', style: { right: 36, top: 84, background: 'rgb(214, 51, 108)' } },
  { initials: 'CB', style: { left: 60, bottom: 34, background: 'rgb(47, 111, 237)' } },
  {
    initials: 'LG',
    style: { right: 64, bottom: 26, background: 'rgb(255, 122, 26)', color: '#1D1B2C' },
  },
];

const LOCK = (
  <>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </>
);

/**
 * Solsticio Equipos, ported 1:1 from docs/visual-reference/html/11-equipos-bloqueado.html
 * (paid v2 preview). The "Avisame cuando esté" interest toggle persists in prefs and
 * follows AEquipos.dc.html for its pressed state.
 */
export function EquiposScreen() {
  const { store, state } = useSun();
  const { t, prefs } = state;
  const notified = prefs.equiposNotify;

  const featureIcon = (children: React.ReactNode) => (
    <span
      aria-hidden="true"
      style={{
        width: 34,
        height: 34,
        borderRadius: 12,
        background: 'var(--cell)',
        color: 'var(--ink)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <Svg size={18}>{children}</Svg>
    </span>
  );
  const feature: CSSProperties = {
    display: 'flex',
    gap: 12,
    alignItems: 'center',
    fontSize: 13.5,
    fontWeight: 700,
  };

  return (
    <div
      style={{
        minHeight:
          'calc(100dvh - 112px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <section
        aria-hidden="true"
        style={{
          margin: '16px 16px 0px',
          height: 300,
          borderRadius: 32,
          background: 'var(--hero-bg)',
          position: 'relative',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 46,
            width: 196,
            height: 196,
            marginLeft: -98,
            borderRadius: '50%',
            background:
              'conic-gradient(rgb(15, 157, 138) 0deg, rgb(15, 157, 138) 105deg, rgb(214, 51, 108) 105deg, rgb(214, 51, 108) 200deg, rgb(47, 111, 237) 200deg, rgb(47, 111, 237) 285deg, rgb(255, 122, 26) 285deg, rgb(255, 122, 26) 360deg)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 64,
            width: 160,
            height: 160,
            marginLeft: -80,
            borderRadius: '50%',
            background: 'var(--hero-bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <span
            style={{
              width: 64,
              height: 64,
              borderRadius: 22,
              background: 'rgb(255, 122, 26)',
              color: '#1D1B2C',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Svg size={30} sw={2.2}>
              {LOCK}
            </Svg>
          </span>
        </div>
        {SAMPLE_MEMBERS.map((m) => (
          <span key={m.initials} style={{ ...AVATAR, ...m.style }}>
            {m.initials}
          </span>
        ))}
      </section>

      <section
        style={{ padding: '20px 22px 0px', display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        <span
          style={{
            alignSelf: 'flex-start',
            height: 26,
            padding: '0px 10px',
            borderRadius: 13,
            background: 'var(--sol-bg)',
            color: 'var(--sol-ink-badge)',
            fontSize: 11.5,
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Svg size={12} sw={2.8}>
            {LOCK}
          </Svg>
          {t.t('equipos.pill')}
        </span>
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: 34,
            fontWeight: 800,
            letterSpacing: -1.1,
            lineHeight: '1',
          }}
        >
          {t.t('equipos.heading')}
        </h1>
        <p
          style={{
            margin: 0,
            fontSize: 14.5,
            fontWeight: 600,
            lineHeight: '1.5',
            color: 'var(--ink-2)',
          }}
        >
          {t.t('equipos.desc')}
        </p>
      </section>

      <ul
        style={{
          listStyle: 'none',
          margin: '14px 22px 0px',
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <li style={feature}>
          {featureIcon(
            <>
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M3 10h18M8 3v4M16 3v4" />
            </>,
          )}
          {t.t('equipos.featCalendar')}
        </li>
        <li style={feature}>
          {featureIcon(<path d="M7 7h11l-3-3M17 17H6l3 3" />)}
          {t.t('equipos.featSwap')}
        </li>
        <li style={feature}>
          {featureIcon(
            <>
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </>,
          )}
          {t.t('equipos.featSync')}
        </li>
      </ul>

      {/* Reference: absolute, 104 px from the bottom (18 px above the 86 px nav). */}
      <div style={{ marginTop: 'auto', padding: '22px 16px 0px', marginBottom: -8 }}>
        <button
          type="button"
          aria-pressed={notified}
          onClick={() => void store.savePrefs({ equiposNotify: !notified })}
          style={{
            width: '100%',
            height: 56,
            borderRadius: 22,
            border: notified ? '2px solid #12805C' : 'none',
            background: notified ? 'transparent' : 'rgb(255, 122, 26)',
            color: notified ? 'var(--ok-ink)' : '#1D1B2C',
            font: '800 15px Manrope, sans-serif',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          {notified && (
            <Svg size={18} sw={2.6}>
              {PATH.check}
            </Svg>
          )}
          {notified ? t.t('equipos.notified') : t.t('equipos.notify')}
        </button>
      </div>
    </div>
  );
}
