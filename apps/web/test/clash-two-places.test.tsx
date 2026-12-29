// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { addDays, DEFAULT_TIMES, todayIn, type IsoDate } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { ongoingClashes, rangeOfTimes, type BusySlot } from '../src/equipos/clashes';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';
import { RegistroScreen } from '../src/screens/RegistroScreen';

const DAY = { start: '07:00', end: '19:00' };
const TAKEN = { errors: ['error.guardia.overlap'] };
const ELSEWHERE = { errors: ['error.guardia.overlapOther'] };
const today = todayIn('America/Asuncion');

async function setup() {
  const store = new SunStore({
    db: new SunDatabase(`two-places-${crypto.randomUUID()}`),
    nativeBridge: null,
  });
  await store.refresh();
  const place = (name: string) =>
    store.saveInstitution({
      name,
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 25_000, finde: null, feriado: null },
        nocturna: { semana: 25_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
  return { store, a: await place('IPS'), b: await place('Clínica Sur') };
}
const live = (store: SunStore) => store.getSnapshot().guardias.length;
const acceptBoth = () => {
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Ya tenés guardia en ese horario');
  fireEvent.click(screen.getByRole('button', { name: 'Continuar igual' }));
  expect(screen.getByRole('alertdialog')).toHaveTextContent('¿Seguro?');
  fireEvent.click(screen.getByRole('button', { name: 'Sí, dejar las dos' }));
};

afterEach(cleanup);

describe('two institutions at the same time', () => {
  it('the store asks for the acceptance, and never takes it for the same institution', async () => {
    const { store, a, b } = await setup();
    const first = await store.saveGuardia(a.id, { date: '2026-12-02', ...DAY });
    await expect(store.saveGuardia(b.id, { date: '2026-12-02', ...DAY })).rejects.toMatchObject(
      ELSEWHERE,
    );
    await store.saveGuardia(b.id, { date: '2026-12-02', ...DAY, acceptClash: true });
    expect(live(store)).toBe(2);
    await expect(
      store.saveGuardia(a.id, { date: '2026-12-02', ...DAY, acceptClash: true }),
    ).rejects.toMatchObject(TAKEN);
    // Changing the place to the one already busy at that time is a new time there too.
    await expect(
      store.saveGuardia(b.id, { date: '2026-12-02', ...DAY, acceptClash: true }, first.id),
    ).rejects.toMatchObject(TAKEN);

    const other = await store.saveGuardia(b.id, { date: '2026-12-03', ...DAY });
    await store.saveGuardia(a.id, { date: '2026-12-04', ...DAY });
    await expect(store.moveGuardia(other.id, '2026-12-04')).rejects.toMatchObject(ELSEWHERE);
    await store.moveGuardia(other.id, '2026-12-04', true);
    expect((await store.db.guardias.get(other.id))?.date).toBe('2026-12-04');
  });

  it('the form warns while choosing and twice more before saving', async () => {
    const { store, b } = await setup();
    await store.saveGuardia(b.id, { date: '2026-12-02', ...DAY });
    render(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2026-12-02" onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('Clínica Sur');
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    acceptBoth();
    await waitFor(() => expect(live(store)).toBe(2));
  });

  it('the trash gives it back only after both warnings', async () => {
    const { store, a, b } = await setup();
    const first = await store.saveGuardia(a.id, { date: '2026-12-02', ...DAY });
    await store.removeGuardia(first.id);
    await store.saveGuardia(b.id, { date: '2026-12-02', ...DAY });
    render(
      <SunProvider store={store}>
        <PapeleraScreen onBack={() => {}} />
      </SunProvider>,
    );
    const restore = await screen.findByRole('button', { name: /^Restaurar/ });
    await waitFor(() => expect(restore).toBeEnabled());
    fireEvent.click(restore);
    fireEvent.click(screen.getByRole('button', { name: 'Volver y revisar' }));
    expect(live(store)).toBe(1);
    fireEvent.click(restore);
    acceptBoth();
    await waitFor(() => expect(live(store)).toBe(2));
  });

  it('a notice names both above the calendar until one of them goes', async () => {
    const { store, a, b } = await setup();
    const date = addDays(today, 1);
    await store.saveGuardia(a.id, { date, ...DAY });
    const second = await store.saveGuardia(b.id, {
      date,
      start: '13:00',
      end: '19:00',
      acceptClash: true,
    });
    const { container } = render(
      <SunProvider store={store}>
        <CalendarioScreen onNavigate={() => {}} />
      </SunProvider>,
    );
    const pin = screen.getByRole('region', { name: 'Guardias en el mismo horario' });
    expect(pin).toHaveTextContent('IPS y Clínica Sur');
    expect(pin).toHaveTextContent('13:00 → 19:00');
    expect(container.querySelector('[data-cal-top]')).toContainElement(pin);
    expect(within(pin).getAllByRole('button')).toHaveLength(1);
    await store.removeGuardia(second.id);
    await waitFor(() => expect(pin).not.toBeInTheDocument());
  });
});

describe('ongoingClashes', () => {
  const slot = (id: string, date: IsoDate, start: string, end: string): BusySlot => ({
    id,
    kind: id === 'team' ? 'team' : 'personal',
    place: id,
    date,
    start,
    end,
    ...rangeOfTimes(date, start, end),
  });

  it('tells the shared stretch, across midnight, and leaves once the day has passed', () => {
    const slots = [
      slot('team', '2026-12-31', '01:00', '13:00'),
      slot('night', '2026-12-30', '19:00', '07:00'),
      slot('next', '2026-12-31', '13:00', '19:00'),
    ];
    expect(ongoingClashes(slots, '2026-12-31')).toMatchObject([
      {
        date: '2026-12-31',
        start: '01:00',
        end: '07:00',
        slots: [{ id: 'night' }, { id: 'team' }],
      },
    ]);
    expect(ongoingClashes(slots, '2027-01-01')).toEqual([]);
  });
});
