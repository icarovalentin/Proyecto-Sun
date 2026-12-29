// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { parsePersonalNotices, reconcilePersonalNotices } from '../src/notices/personalNotices';
import { RegistroScreen } from '../src/screens/RegistroScreen';

const DAY = { start: '07:00', end: '19:00' };
const NIGHT = { start: '19:00', end: '07:00' };
const TAKEN = { errors: ['error.guardia.overlap'] };

async function setup() {
  const store = new SunStore({
    db: new SunDatabase(`no-overlap-${crypto.randomUUID()}`),
    nativeBridge: null,
  });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: 'IPS',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 25_000, finde: null, feriado: null },
      nocturna: { semana: 25_000, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  return { store, inst };
}
const live = (store: SunStore) => store.getSnapshot().guardias.length;

afterEach(cleanup);

describe('nobody works two guardias at the same time', () => {
  it('refuses a new one, alone, in a batch or as 24 h, and lets the next turn in', async () => {
    const { store, inst } = await setup();
    await store.saveGuardia(inst.id, { date: '2026-12-02', ...DAY });
    await expect(
      store.saveGuardia(inst.id, { date: '2026-12-02', start: '18:00', end: '22:00' }),
    ).rejects.toMatchObject(TAKEN);
    await expect(
      store.saveGuardiasBatch({
        institutionId: inst.id,
        dates: ['2026-12-01', '2026-12-02'],
        blockMode: 'diurna',
        ...DAY,
      }),
    ).rejects.toMatchObject(TAKEN);
    await expect(store.save24hGuardia(inst.id, '2026-12-02')).rejects.toMatchObject(TAKEN);
    expect(live(store)).toBe(1);
    await store.saveGuardia(inst.id, { date: '2026-12-02', ...NIGHT });
    expect(live(store)).toBe(2);
  });

  it('refuses moving or editing one onto a taken time', async () => {
    const { store, inst } = await setup();
    await store.saveGuardia(inst.id, { date: '2026-12-02', ...DAY });
    const other = await store.saveGuardia(inst.id, { date: '2026-12-03', ...DAY });
    await expect(store.moveGuardia(other.id, '2026-12-02')).rejects.toMatchObject(TAKEN);
    await expect(
      store.saveGuardia(inst.id, { date: '2026-12-02', ...DAY }, other.id),
    ).rejects.toMatchObject(TAKEN);
    expect((await store.db.guardias.get(other.id))?.date).toBe('2026-12-03');
  });

  it('refuses bringing one back from the trash when its time was taken', async () => {
    const { store, inst } = await setup();
    const first = await store.saveGuardia(inst.id, { date: '2026-12-07', ...NIGHT });
    await store.removeGuardia(first.id);
    const second = await store.saveGuardia(inst.id, { date: '2026-12-07', ...NIGHT });
    const trashed = store.getSnapshot().deletedGuardias[0]!;
    await expect(store.restoreGuardia(trashed, trashed)).rejects.toMatchObject(TAKEN);
    expect(live(store)).toBe(1);
    await store.removeGuardia(second.id);
    await store.restoreGuardia(trashed, trashed);
    expect(live(store)).toBe(1);
  });

  it('still corrects a pair that already existed, and the bell tells it once', async () => {
    const { store, inst } = await setup();
    const g = await store.saveGuardia(inst.id, { date: '2026-12-02', ...DAY });
    await store.db.guardias.put({ ...g, id: crypto.randomUUID() });
    await store.refresh();
    const edited = await store.saveGuardia(
      inst.id,
      { date: '2026-12-02', ...DAY, note: 'x' },
      g.id,
    );
    expect(edited.note).toBe('x');

    const calendar = {
      guardias: store.getSnapshot().guardias,
      institutions: [inst],
      today: '2026-12-29',
      now: '2026-12-29T12:00:00.000Z',
    };
    const told = reconcilePersonalNotices([], calendar);
    expect(told).toMatchObject([{ kind: 'overlap', count: 2, date: '2026-12-02' }]);
    expect(parsePersonalNotices(JSON.stringify(told))).toEqual(told);
    expect(reconcilePersonalNotices(told, calendar)).toHaveLength(1);
    expect(
      reconcilePersonalNotices(told, { ...calendar, guardias: calendar.guardias.slice(0, 1) }),
    ).toEqual([]);
  });

  it('the form explains the clash and offers no way to save it', async () => {
    const { store, inst } = await setup();
    await store.saveGuardia(inst.id, { date: '2026-12-02', ...DAY });
    const onNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2026-12-02" onNavigate={onNavigate} />
      </SunProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Ya tenés guardia en ese horario');
    expect(screen.queryByRole('button', { name: /igual/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Volver y revisar' }));
    expect(live(store)).toBe(1);
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
