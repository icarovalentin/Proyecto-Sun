import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { useSun } from '../data/SunContext';
import { DISPLAY, PATH, Svg, circleBtn } from '../ui/sol';

declare const __SUN_VERSION__: string;
declare const __SUN_COMMIT__: string;
declare const __SUN_BUILD__: string;

type AndroidBuildInfo = { version: string; build: string };

const appInfo = registerPlugin<{ getInfo(): Promise<AndroidBuildInfo> }>('SunAppInfo');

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
  const rows = [
    [t.t('sobre.version'), version || t.t('sobre.unavailable')],
    [t.t('sobre.commit'), commit || t.t('sobre.unavailable')],
    ...(build ? [[t.t('sobre.build'), build]] : []),
  ];
  return (
    <div
      style={{ minHeight: '100dvh', padding: '16px', color: 'var(--ink)', background: 'var(--bg)' }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button type="button" aria-label={t.t('nav.back')} onClick={onBack} style={circleBtn}>
          <Svg size={20}>{PATH.back}</Svg>
        </button>
        <h1 style={{ fontFamily: DISPLAY, fontSize: 26, margin: 0 }}>{t.t('sobre.title')}</h1>
      </header>
      <dl style={{ marginTop: 20, padding: 16, borderRadius: 20, background: 'var(--cell)' }}>
        {rows.map(([label, value]) => (
          <div key={label} style={{ padding: '8px 0' }}>
            <dt style={{ fontWeight: 800 }}>{label}</dt>
            <dd style={{ margin: '4px 0 0', overflowWrap: 'anywhere' }}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
