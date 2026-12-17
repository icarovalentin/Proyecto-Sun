import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock, type Guardia } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import {
  DELETED_WINDOW_DAYS,
  PapeleraScreen,
  daysSinceDeletion,
  deletedWithinWindow,
} from '../src/screens/PapeleraScreen';

const dbs: SunDatabase[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('daysSinceDeletion (ref 39: "eliminada hace 2 días")', () => {
  const tz = 'America/Asuncion';

  it('counts calendar days in the country time zone', () => {
    expect(daysSinceDeletion('2026-12-15T15:00:00Z', '2026-12-17', tz)).toBe(2);
    // 01:00Z on the 4th is still the evening of the 3rd in Asunción (UTC-3).
    expect(daysSinceDeletion('2026-12-04T01:00:00Z', '2026-12-04', tz)).toBe(1);
    expect(daysSinceDeletion('2026-12-04T13:00:00Z', '2026-12-04', tz)).toBe(0);
  });

  it('never goes below zero and gives up on an unreadable time', () => {
    expect(daysSinceDeletion('2026-12-20T13:00:00Z', '2026-12-17', tz)).toBe(0);
    expect(daysSinceDeletion('not a date', '2026-12-17', tz)).toBeNull();
  });
});

describe('Papelera deleted list shows how long ago each guardia was deleted', () => {
  it('renders "eliminada hoy", then "eliminada hace 2 días" two days later', async () => {
    let now = '2026-12-15T15:00:00Z';
    const db = new SunDatabase(`sun-papelera-deleted-ago-${dbs.length + 1}`);
    dbs.push(db);
    const clock: Clock = { now: () => now };
    const store = new SunStore({ db, clock, nowDate: () => new Date(now) });
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const g = await store.saveGuardia(inst.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
    });
    await store.removeGuardia(g.id);

    const render = () =>
      renderToStaticMarkup(
        <SunProvider store={store}>
          <PapeleraScreen onBack={() => {}} />
        </SunProvider>,
      );

    expect(render()).toContain('Diurna · eliminada hoy');

    now = '2026-12-17T15:00:00Z';
    await store.refresh();
    const html = render();
    expect(html).toContain('Diurna · eliminada hace 2 días');
    expect(html).not.toContain('eliminada el');

    // Ref 39: "ELIMINADAS (30 DÍAS)". Day 30 still shows it; day 31 drops it from the list.
    now = '2027-01-14T15:00:00Z';
    await store.refresh();
    expect(render()).toContain('Diurna · eliminada hace 30 días');
    now = '2027-01-15T15:00:00Z';
    await store.refresh();
    expect(render()).not.toContain('Diurna · eliminada');
  });
});

describe('deletedWithinWindow (ref 39: "ELIMINADAS (30 DÍAS)")', () => {
  const tz = 'America/Asuncion';
  const deleted = (id: string, deletedAt: string | undefined) => ({ id, deletedAt }) as Guardia;

  it('keeps guardias deleted up to 30 days ago and hides older ones', () => {
    expect(DELETED_WINDOW_DAYS).toBe(30);
    const list = [
      deleted('hoy', '2026-12-17T13:00:00Z'),
      deleted('treinta', '2026-11-17T13:00:00Z'),
      deleted('treinta-y-uno', '2026-11-16T13:00:00Z'),
    ];
    expect(deletedWithinWindow(list, '2026-12-17', tz).map((g) => g.id)).toEqual([
      'hoy',
      'treinta',
    ]);
  });

  it('keeps a guardia whose deletion time is missing or unreadable', () => {
    const list = [deleted('sin-fecha', undefined), deleted('ilegible', 'not a date')];
    expect(deletedWithinWindow(list, '2026-12-17', tz).map((g) => g.id)).toEqual([
      'sin-fecha',
      'ilegible',
    ]);
  });
});
