// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_TIMES, type Clock, type Guardia } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';
import { markConflictSeen, unseenGuardiaConflict } from '../src/ui/conflictNotice';

// F3-4 / ref 52: editing the same guardia on two devices keeps the newest version and moves the
// other to the Papelera. The calendar now says so once, with Ver opening the Papelera.

const dbs: SunDatabase[] = [];

afterEach(async () => {
  cleanup();
  window.localStorage.clear();
  for (const db of dbs.splice(0)) await db.delete();
});

async function setup() {
  const nowIso = '2026-12-02T12:00:00Z';
  const db = new SunDatabase(`sun-calendar-conflict-notice-${dbs.length + 1}`);
  dbs.push(db);
  const clock: Clock = { now: () => nowIso };
  const store = new SunStore({ db, clock, nowDate: () => new Date(nowIso) });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'Sanatorio Migone',
    color: '#D6336C',
    rates: {
      diurna: { semana: 75_000, finde: null, feriado: null },
      nocturna: { semana: 90_000, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  const guardia = await store.saveGuardia(inst.id, {
    date: '2026-12-03',
    start: '19:00',
    end: '07:00',
  });
  return { db, store, guardia };
}

async function addConflict(db: SunDatabase, lost: Guardia) {
  await db.trash.add({
    entity: 'guardias',
    record: lost,
    lostAt: '2026-12-02T11:00:00Z',
    source: 'sync',
  });
}

/** The notice's status region; its text is split across Rich fragments. */
function conflictStatus(): HTMLElement | undefined {
  return screen
    .queryAllByRole('status')
    .find((el) => /en dos dispositivos/.test(el.textContent ?? ''));
}

async function renderCalendar(store: SunStore, onNavigate = vi.fn()) {
  await store.refresh();
  render(
    <SunProvider store={store} remote={null}>
      <CalendarioScreen initialPeriod="2026-12" onNavigate={onNavigate} />
    </SunProvider>,
  );
  await act(async () => {});
  return onNavigate;
}

describe('conflict notice on the calendar (ref 52)', () => {
  it('names the guardia, says where the other version went and opens the Papelera', async () => {
    const { db, store, guardia } = await setup();
    await addConflict(db, { ...guardia, amount: 1_000_000, amountIsManual: true });

    const onNavigate = await renderCalendar(store);

    const notice = conflictStatus();
    expect(notice).toBeDefined();
    expect(notice).toHaveTextContent(/Editaste la nocturna de Migone del/);
    expect(notice).toHaveTextContent(/Quedó la más nueva; la otra está en la Papelera\./);

    fireEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(onNavigate).toHaveBeenCalledWith('papelera', { returnTo: 'calendario' });
    expect(conflictStatus()).toBeUndefined();
  });

  it('shows each conflict once, and again only for a newer one', async () => {
    const { db, store, guardia } = await setup();
    await addConflict(db, guardia);

    await renderCalendar(store);
    expect(conflictStatus()).toBeDefined();
    cleanup();

    await renderCalendar(store);
    expect(conflictStatus()).toBeUndefined();
    cleanup();

    await addConflict(db, { ...guardia, amount: 500_000 });
    await renderCalendar(store);
    expect(conflictStatus()).toBeDefined();
  });

  it('says nothing about versions a backup import replaced', async () => {
    const { db, store, guardia } = await setup();
    await db.trash.add({
      entity: 'guardias',
      record: guardia,
      lostAt: '2026-12-02T11:00:00Z',
      source: 'import',
    });
    await renderCalendar(store);
    expect(conflictStatus()).toBeUndefined();
  });

  it('shows nothing when there is no conflict', async () => {
    const { store } = await setup();
    await renderCalendar(store);
    expect(conflictStatus()).toBeUndefined();
  });
});

describe('unseenGuardiaConflict', () => {
  const lost = { id: 'g1' } as Guardia;

  it('picks the newest sync conflict not yet seen, ignoring imports and other entities', () => {
    const items = [
      { seq: 1, entity: 'guardias' as const, record: lost, lostAt: '', source: 'sync' as const },
      {
        seq: 3,
        entity: 'institutions' as const,
        record: lost as never,
        lostAt: '',
        source: 'sync' as const,
      },
      { seq: 2, entity: 'guardias' as const, record: lost, lostAt: '', source: 'sync' as const },
      { seq: 4, entity: 'guardias' as const, record: lost, lostAt: '', source: 'import' as const },
      { seq: 5, entity: 'guardias' as const, record: lost, lostAt: '' },
    ];
    expect(unseenGuardiaConflict(items, 'owner-a')?.seq).toBe(2);
    markConflictSeen('owner-a', 2);
    expect(unseenGuardiaConflict(items, 'owner-a')).toBeNull();
    expect(unseenGuardiaConflict(items, 'owner-b')?.seq).toBe(2);
  });
});
