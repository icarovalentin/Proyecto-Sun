import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { hasMigratableGuestData, requiresAccountEntry } from '../src/data/accessGate';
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

describe('account access requirement — mandatory account for all access (guest mode removed)', () => {
  it('gates new unauthenticated visitors on onboarding + email auth', async () => {
    const store = makeGuestStore();
    await store.refresh();
    const snap = store.getSnapshot();

    // New visitor has no existing guest data
    expect(requiresAccountEntry({ user: null, authLoading: false, ready: true, state: snap })).toBe(
      true,
    );
    expect(
      requiresAccountEntry({
        user: {
          id: 'u1',
          email: 'ana@example.com',
          name: 'Ana',
          signupOnboarding: true as const,
        },
        authLoading: false,
        ready: true,
        state: snap,
      }),
    ).toBe(false);

    // Even when targeting main routes (#/calendario or #/finanzas), fresh visitor gets Onboarding (step 1) without guest skip
    const calHtml = renderToStaticMarkup(<SunApp initialRoute="calendario" store={store} />);
    expect(calHtml).toContain('Página 1 de 3');
    expect(calHtml).toContain('¿Primera vez en Sun? Empezá acá');

    // Account login/recovery routes stay reachable for unauthenticated users
    const entrarHtml = renderToStaticMarkup(<SunApp initialRoute="entrar" store={store} />);
    expect(entrarHtml).toContain('Hola de nuevo');
    expect(entrarHtml).toContain('¿Olvidaste tu contraseña?');
  });

  it('preserves existing guest data and shows mandatory migration/export screen (no dismiss)', async () => {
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
    // Now ALL unauthenticated access requires account (no guest exception)
    expect(requiresAccountEntry({ user: null, authLoading: false, ready: true, state: snap })).toBe(
      true,
    );
    expect(
      hasMigratableGuestData({ user: null, authLoading: false, ready: true, state: snap }),
    ).toBe(true);

    const html = renderToStaticMarkup(<SunApp initialRoute="calendario" store={store} />);
    // Shows full-screen mandatory migration screen with 3 options
    expect(html).toContain('Respaldá tus guardias en una cuenta');
    expect(html).toContain('Crear cuenta y migrar');
    expect(html).toContain('Ya tengo cuenta');
    expect(html).toContain('Exportar copia JSON');
    // No "Más tarde" dismiss option
    expect(html).not.toContain('Más tarde');
    // Does not show onboarding step 1
    expect(html).not.toContain('Página 1 de 3');
    expect(store.getSnapshot().guardias).toHaveLength(1);
  });

  it('allows export without account creation', async () => {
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
    expect(
      hasMigratableGuestData({ user: null, authLoading: false, ready: true, state: snap }),
    ).toBe(true);

    // The export button should be available in the mandatory screen
    const html = renderToStaticMarkup(<SunApp initialRoute="calendario" store={store} />);
    expect(html).toContain('Exportar copia JSON');
  });

  it('blocks local access entirely without account — no guest data read before confirmation', async () => {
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
    expect(
      hasMigratableGuestData({ user: null, authLoading: false, ready: true, state: snap }),
    ).toBe(true);

    // Unauthenticated user cannot access any route except entrar/recuperar/confirmar
    const html = renderToStaticMarkup(<SunApp initialRoute="finanzas" store={store} />);
    expect(html).toContain('Respaldá tus guardias en una cuenta');
    expect(html).toContain('Crear cuenta y migrar');
    expect(html).not.toContain('Página 1 de 3');
  });
});
