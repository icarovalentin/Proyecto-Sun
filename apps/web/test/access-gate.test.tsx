import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import {
  hasExistingGuestData,
  hasMigratableGuestData,
  requiresAccountEntry,
} from '../src/data/accessGate';
import { SunStore } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function makeGuestStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-access-gate-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock: fakeClock(nowIso), nowDate: () => new Date(nowIso) });
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('account access requirement & guest preservation', () => {
  it('gates new unauthenticated visitors on onboarding + email auth', async () => {
    const store = makeGuestStore();
    await store.refresh();
    const snap = store.getSnapshot();

    expect(hasExistingGuestData(snap)).toBe(false);
    expect(requiresAccountEntry({ user: null, authLoading: false, ready: true, state: snap })).toBe(
      true,
    );
    expect(
      requiresAccountEntry({
        user: {
          id: 'u1',
          email: 'ana@example.com',
          name: 'Ana',
          signupOnboarding: true,
        },
        authLoading: false,
        ready: true,
        state: snap,
      }),
    ).toBe(false);

    // Even when targeting main routes (#/calendario or #/finanzas), fresh visitor gets Onboarding (step 1) without guest skip
    const calHtml = renderToStaticMarkup(<SunApp initialRoute="calendario" store={store} />);
    expect(calHtml).toContain('Paso 1 de 5');
    expect(calHtml).toContain('Empezar');

    // Account login/recovery routes stay reachable for unauthenticated users
    const entrarHtml = renderToStaticMarkup(<SunApp initialRoute="entrar" store={store} />);
    expect(entrarHtml).toContain('Hola de nuevo');
    expect(entrarHtml).toContain('¿Olvidaste tu contraseña?');
  });

  it('preserves existing guest data and offers safe account migration without deleting anything', async () => {
    const store = makeGuestStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-01', start: '07:00', end: '19:00' });

    const snap = store.getSnapshot();
    expect(hasExistingGuestData(snap)).toBe(true);
    expect(requiresAccountEntry({ user: null, authLoading: false, ready: true, state: snap })).toBe(
      false,
    );
    expect(
      hasMigratableGuestData({ user: null, authLoading: false, ready: true, state: snap }),
    ).toBe(true);

    const html = renderToStaticMarkup(<SunApp initialRoute="calendario" store={store} />);
    expect(html).toContain('Respaldá tus guardias en una cuenta');
    expect(html).toContain('Crear cuenta y migrar');
    expect(html).not.toContain('Paso 1 de 5');
    expect(store.getSnapshot().guardias).toHaveLength(1);
  });
});
