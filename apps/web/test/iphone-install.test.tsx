import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import {
  InstalarIphoneSheet,
  isIosSafariNotStandalone,
} from '../src/components/InstalarIphoneSheet';
import { SunStore } from '../src/data/store';

const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(now: string): Clock {
  return { now: () => now };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('InstalarIphoneSheet (ref 45 / F1-12)', () => {
  it('detects iOS Safari outside standalone mode only', () => {
    expect(isIosSafariNotStandalone({ userAgent: IPHONE_SAFARI_UA })).toBe(true);
    expect(isIosSafariNotStandalone({ userAgent: IPHONE_SAFARI_UA, standalone: true })).toBe(false);
    expect(
      isIosSafariNotStandalone(
        { userAgent: IPHONE_SAFARI_UA },
        { matchMedia: () => ({ matches: true }) },
      ),
    ).toBe(false);
    expect(
      isIosSafariNotStandalone({
        userAgent: IPHONE_SAFARI_UA.replace('Safari/604.1', 'CriOS/130.0 Safari/604.1'),
      }),
    ).toBe(false);
    expect(
      isIosSafariNotStandalone({
        userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
      }),
    ).toBe(false);
  });

  it('renders the three Safari installation steps matching ref 45', () => {
    const t = createTranslator('PY');
    const html = renderToStaticMarkup(<InstalarIphoneSheet t={t} onDismiss={() => {}} />);

    expect(html).toContain('Instalá Sun en tu iPhone');
    expect(html).toContain('Abre como app, sin la barra de Safari');
    expect(html).toContain('Compartir');
    expect(html).toContain('Agregar a inicio');
    expect(html).toContain('Abrí Sun desde tu pantalla de inicio');
    expect(html).toContain('Ahora no');
    expect(html).toContain('Entendido');
  });

  it('persists installTipDismissed preference across store reloads', async () => {
    const dbName = `sun-iphone-persist-${++seq}`;
    const db1 = new SunDatabase(dbName);
    const store1 = new SunStore({ db: db1, clock: fakeClock('2026-12-02T12:00:00Z') });
    await store1.refresh();
    expect(store1.getSnapshot().prefs.installTipDismissed).toBe(false);

    await store1.savePrefs({ installTipDismissed: true });
    expect(store1.getSnapshot().prefs.installTipDismissed).toBe(true);

    const db2 = new SunDatabase(dbName);
    dbs.push(db2);
    const store2 = new SunStore({ db: db2, clock: fakeClock('2026-12-02T12:00:00Z') });
    await store2.refresh();
    expect(store2.getSnapshot().prefs.installTipDismissed).toBe(true);
  });
});
