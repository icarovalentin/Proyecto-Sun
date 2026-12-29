// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { settleChange } from '../src/calendar/bulkChange';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { personalSlots, rangeOfTimes } from '../src/equipos/clashes';
import { handleBack } from '../src/navigation/sheetBack';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';

const DAY = { start: '07:00', end: '19:00' };
const NIGHT = { start: '19:00', end: '07:00' };

async function setup() {
  const store = new SunStore({
    db: new SunDatabase(`bulk-${crypto.randomUUID()}`),
    nativeBridge: null,
  });
  await store.refresh();
  const add = (name: string) =>
    store.saveInstitution({
      name,
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 10_000, finde: 20_000, feriado: 30_000 },
        nocturna: { semana: 40_000, finde: 50_000, feriado: 60_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
  return { store, ips: await add('IPS'), other: await add('Migone') };
}
const live = (store: SunStore) =>
  store
    .getSnapshot()
    .guardias.map((g) => `${g.date} ${g.jornada} ${g.amount}`)
    .sort();
const plan = async (store: SunStore, change: Parameters<SunStore['planGuardiasChange']>[1]) => {
  const { guardias, institutions } = store.getSnapshot();
  const made = await store.planGuardiasChange(guardias, change);
  return { made, ...settleChange(made.pairs, personalSlots(guardias, institutions), institutions) };
};

afterEach(cleanup);

describe('several guardias at once', () => {
  it('turns nights into days with the amount of each day type, and takes it back', async () => {
    const { store, ips } = await setup();
    // Wednesday, Saturday and a holiday (8 December).
    for (const date of ['2026-12-02', '2026-12-05', '2026-12-08'])
      await store.saveGuardia(ips.id, { date, ...NIGHT });
    const before = live(store);
    const { pairs } = await plan(store, { jornada: 'diurna' });
    expect(live(store)).toEqual(before);
    const saved = await store.saveGuardiasChange(pairs, { jornada: 'diurna' });
    expect(live(store)).toEqual([
      '2026-12-02 diurna 120000',
      '2026-12-05 diurna 240000',
      '2026-12-08 diurna 360000',
    ]);
    await store.undoGuardias(saved);
    expect(live(store)).toEqual(before);
  });

  it('leaves out paid ones and the ones whose time is taken', async () => {
    const { store, ips } = await setup();
    await store.saveGuardia(ips.id, { date: '2026-11-04', ...NIGHT });
    await store.markBatchPaid(ips.id, '2026-11', { paidOn: '2026-12-01' });
    await store.save24hGuardia(ips.id, '2026-12-02');
    await store.saveGuardia(ips.id, { date: '2026-12-03', ...NIGHT });
    const { made, pairs, stopped, clashes } = await plan(store, { jornada: 'diurna' });
    expect(made.locked.map((g) => g.date)).toEqual(['2026-11-04']);
    expect(made.unchanged).toHaveLength(1);
    expect(stopped.size).toBe(1);
    expect(clashes).toEqual([]);
    expect(pairs.map((p) => p.before.date)).toEqual(['2026-12-03']);
    // The store refuses it too, whatever the screen sends, and nothing is half saved.
    const before = live(store);
    await expect(
      store.saveGuardiasChange(made.pairs, { jornada: 'diurna' }, true),
    ).rejects.toMatchObject({ errors: ['error.guardia.overlap'] });
    expect(live(store)).toEqual(before);
  });

  it('asks before another institution and never lands on a team guardia', async () => {
    const { store, ips, other } = await setup();
    await store.saveGuardia(ips.id, { date: '2026-12-02', ...NIGHT });
    await store.saveGuardia(other.id, { date: '2026-12-02', ...DAY });
    const { guardias, institutions } = store.getSnapshot();
    const night = guardias.filter((g) => g.jornada === 'nocturna');
    const { pairs } = await store.planGuardiasChange(night, { jornada: 'diurna' });
    const busy = personalSlots(guardias, institutions);
    const settled = settleChange(pairs, busy, institutions);
    expect(settled.clashes.map((s) => s.place)).toEqual(['Migone']);
    await expect(store.saveGuardiasChange(pairs, { jornada: 'diurna' })).rejects.toMatchObject({
      errors: ['error.guardia.overlapOther'],
    });
    const team = {
      id: 'team-shift',
      kind: 'team' as const,
      place: 'UTI',
      date: '2026-12-02',
      ...DAY,
      ...rangeOfTimes('2026-12-02', '07:00', '19:00'),
    };
    expect(settleChange(pairs, [...busy, team], institutions).pairs).toEqual([]);
    await store.saveGuardiasChange(pairs, { jornada: 'diurna' }, true);
    expect(live(store)).toHaveLength(2);
  });

  it('refuses a plan that is out of date', async () => {
    const { store, ips } = await setup();
    const g = await store.saveGuardia(ips.id, { date: '2026-12-02', ...NIGHT });
    const { pairs } = await plan(store, { jornada: 'diurna' });
    await store.saveGuardia(ips.id, { date: '2026-12-02', ...NIGHT, note: 'x' }, g.id);
    await expect(store.saveGuardiasChange(pairs, { jornada: 'diurna' })).rejects.toMatchObject({
      errors: ['reg.editDataChanged'],
    });
  });

  it('changes, deletes and refills the chosen days on the calendar', async () => {
    const { store, ips } = await setup();
    for (const date of ['2026-12-02', '2026-12-03', '2026-12-09'])
      await store.saveGuardia(ips.id, { date, ...NIGHT });
    const onNavigate = vi.fn();
    render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={onNavigate} />
      </SunProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Elegir días' }));
    fireEvent.click(screen.getByRole('button', { name: 'Todo el mes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));
    // All at night, so it already offers the day; one of them is left out.
    const sheet = screen.getByRole('dialog');
    fireEvent.click(within(sheet).getAllByRole('checkbox')[2]!);
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Cambiar 2 guardias' }));
    expect(await screen.findByText('2 guardias cambiadas')).toBeInTheDocument();
    expect(live(store).map((x) => x.split(' ')[1])).toEqual(['diurna', 'diurna', 'nocturna']);

    fireEvent.click(screen.getByRole('button', { name: 'Elegir días' }));
    fireEvent.click(screen.getByRole('button', { name: 'Todo el mes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar 3 guardias' }));
    await waitFor(() => expect(live(store)).toEqual([]));
    expect((await store.db.guardias.toArray()).every((g) => g.deletedAt)).toBe(true);
    // The days are still chosen, on the whole month, ready to fill again.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    expect(onNavigate).toHaveBeenCalledWith('registro', {
      date: '2026-12-02',
      dates: ['2026-12-02', '2026-12-03', '2026-12-09'],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    await waitFor(() => expect(live(store)).toHaveLength(3));
  });

  it('ends the mode with the back button, after the sheet over it, and only then leaves', async () => {
    const { store, ips } = await setup();
    await store.saveGuardia(ips.id, { date: '2026-12-02', ...NIGHT });
    render(
      <SunProvider store={store} remote={null}>
        <CalendarioScreen initialPeriod="2026-12" onNavigate={vi.fn()} />
      </SunProvider>,
    );
    const back = () => {
      let handled = false;
      act(() => void (handled = handleBack()));
      return handled;
    };
    const picking = () => screen.queryByRole('region', { name: 'Elegir días' });
    expect(back()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Elegir días' }));
    fireEvent.click(screen.getByRole('button', { name: 'Todo el mes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));
    expect(back()).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(picking()).toBeInTheDocument();
    expect(back()).toBe(true);
    expect(picking()).not.toBeInTheDocument();
    expect(back()).toBe(false);
  });
});
