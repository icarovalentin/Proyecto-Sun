import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { GuardiaConflictError, SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { LoadingScreen, OfflineBanner, SyncErrorCard } from '../src/components/SyncStates';
import { isFullscreenRoute, parseHashRoute } from '../src/routes';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function createStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-sync-states-test-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock: fakeClock(nowIso), nowDate: () => new Date(nowIso) });
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('Sync, loading, offline & Papelera states (refs 36–39)', () => {
  it('registers papelera as a fullscreen hash route', () => {
    expect(isFullscreenRoute('papelera')).toBe(true);
    expect(parseHashRoute('#/papelera')).toBe('papelera');
  });

  it('renders OfflineBanner (ref 36), SyncErrorCard (ref 37) and LoadingScreen (ref 38)', () => {
    const t = createTranslator('PY', 'es-PY');

    const offHtml = renderToStaticMarkup(<OfflineBanner pendingChanges={3} t={t} />);
    expect(offHtml).toContain('Sin conexión');
    expect(offHtml).toContain('3 cambios');

    const errHtml = renderToStaticMarkup(
      <SyncErrorCard
        lastAttempt="hace 5 min"
        pendingCount={2}
        items={[{ title: 'Nocturna · Migone', meta: 'Nueva · hace 12 min' }]}
        onRetry={() => {}}
        t={t}
      />,
    );
    expect(errHtml).toContain('No se pudo sincronizar');
    expect(errHtml).toContain('Reintentar ahora');
    expect(errHtml).toContain('CAMBIOS SIN SUBIR');

    const loadHtml = renderToStaticMarkup(<LoadingScreen t={t} />);
    expect(loadHtml).toContain('Cargando tus guardias…');
  });

  it('tracks deletedGuardias in store, renders Papelera (ref 39), and restores soft-deleted shifts', async () => {
    const store = createStore();
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const g = await store.saveGuardia(ips.id, { date: '2026-12-01', start: '07:00', end: '19:00' });
    await store.removeGuardia(g.id);

    const deletedSnap = store.getSnapshot();
    expect(deletedSnap.guardias).toHaveLength(0);
    expect(deletedSnap.deletedGuardias).toHaveLength(1);

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <PapeleraScreen onBack={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('ELIMINADAS');
    expect(html).not.toContain('(30 DÍAS)');
    expect(html).toContain('IPS Ingavi');
    expect(html).toContain('Restaurar');

    await store.restoreGuardia(deletedSnap.deletedGuardias[0]!, deletedSnap.deletedGuardias[0]!);
    expect(store.getSnapshot().guardias).toHaveLength(1);
    expect(store.getSnapshot().deletedGuardias).toHaveLength(0);
  });
  it('rejects a stale deleted version without overwriting a concurrent change', async () => {
    const store = createStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Ficticia',
      color: '#123456',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const shift = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });
    await store.removeGuardiaForUndo(shift);
    const shown = store.getSnapshot().deletedGuardias[0]!;
    await store.db.guardias.put({ ...shown, note: 'edición concurrente' });
    const queuedBefore = await store.db.outbox.count();
    await expect(store.restoreGuardia(shown, shown)).rejects.toBeInstanceOf(GuardiaConflictError);
    expect(await store.db.guardias.get(shift.id)).toMatchObject({
      note: 'edición concurrente',
      deletedAt: shown.deletedAt,
    });
    expect(await store.db.outbox.count()).toBe(queuedBefore);
  });
});
