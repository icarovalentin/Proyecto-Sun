import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { useSun } from '../data/SunContext';
import { SunMark } from '../components/Icons';
import { DISPLAY, PATH, Svg, circleBtn, eyebrow } from '../ui/sol';

declare const __SUN_VERSION__: string;
declare const __SUN_COMMIT__: string;
declare const __SUN_BUILD__: string;

type AndroidBuildInfo = { version: string; build: string };

const appInfo = registerPlugin<{ getInfo(): Promise<AndroidBuildInfo> }>('SunAppInfo');

/** Ref 55 (`55-sobre.html`): logo, name and the installed version, for support. */
export function SobreScreen({ onBack }: { onBack: () => void }) {
  const {
    state: { t },
  } = useSun();
  const [androidInfo, setAndroidInfo] = useState<AndroidBuildInfo>();
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || !Capacitor.isNativePlatform()) return;
    let active = true;
    void appInfo.getInfo().then(
      (info) => {
        if (active) setAndroidInfo(info);
      },
      () => {
        // Older native builds can still show the bundle metadata.
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const version =
    androidInfo?.version || (typeof __SUN_VERSION__ === 'string' ? __SUN_VERSION__ : '');
  const commit = typeof __SUN_COMMIT__ === 'string' ? __SUN_COMMIT__ : '';
  const build = androidInfo?.build || (typeof __SUN_BUILD__ === 'string' ? __SUN_BUILD__ : '');
  const rows: { label: string; value: string; mono?: boolean }[] = [
    { label: t.t('sobre.version'), value: version || t.t('sobre.unavailable') },
    ...(build ? [{ label: t.t('sobre.build'), value: build }] : []),
    { label: t.t('sobre.commit'), value: commit || t.t('sobre.unavailable'), mono: !!commit },
  ];
  return (
    <div
      style={{
        minHeight: '100dvh',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
        paddingBottom: 24,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 16px 0px',
        }}
      >
        <button type="button" aria-label={t.t('nav.back')} onClick={onBack} style={circleBtn}>
          <Svg size={20}>{PATH.back}</Svg>
        </button>
        <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 }}>
          {t.t('sobre.title')}
        </h1>
        <span style={{ width: 44 }} />
      </header>
      <section
        style={{
          margin: '14px 16px 0px',
          padding: '26px 16px 22px',
          borderRadius: 22,
          background: 'var(--cell)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <SunMark size={64} />
        <span
          style={{
            fontFamily: DISPLAY,
            fontSize: 34,
            fontWeight: 800,
            letterSpacing: -1,
            lineHeight: 1,
          }}
        >
          {t.t('app.name')}
        </span>
        {version && (
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>
            {t.t('sobre.version')} {version}
          </span>
        )}
      </section>
      <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('sobre.installLabel')}</h2>
      <dl
        style={{
          margin: '0px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        {rows.map(({ label, value, mono }, index) => (
          <div
            key={label}
            style={{
              minHeight: 52,
              padding: '10px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              boxSizing: 'border-box',
              borderBottom: index < rows.length - 1 ? '1px solid var(--line-soft)' : 'none',
            }}
          >
            <dt style={{ flex: 1, fontSize: 14.5, fontWeight: 700, color: 'var(--muted)' }}>
              {label}
            </dt>
            <dd
              style={{
                margin: 0,
                fontWeight: 800,
                textAlign: 'right',
                overflowWrap: 'anywhere',
                ...(mono
                  ? { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13 }
                  : { fontSize: 14.5 }),
              }}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
