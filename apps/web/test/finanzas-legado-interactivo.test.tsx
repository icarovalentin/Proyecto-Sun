// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { FinanzasScreen } from '../src/screens/FinanzasScreen';

it('filters legacy coverage and recalculates totals without changing saved data', async () => {
  const db = new SunDatabase(`finance-legacy-${crypto.randomUUID()}`);
  const store = new SunStore({ db, nowDate: () => new Date('2026-12-02T12:00:00Z') });
  try {
    await store.refresh();
    const rates = {
      diurna: { semana: 50000, finde: 50000, feriado: 50000 },
      nocturna: { semana: 50000, finde: 50000, feriado: 50000 },
    };
    const inst = await store.saveInstitution({
      name: 'Institución ficticia',
      color: '#123456',
      rates,
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const original = await store.saveInstitution({
      name: 'Tarifa ficticia',
      color: '#654321',
      rates: {
        diurna: { semana: 70000, finde: 70000, feriado: 70000 },
        nocturna: { semana: 70000, finde: 70000, feriado: 70000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, {
      date: '2026-12-14',
      start: '07:00',
      end: '19:00',
      tipo: 'regular',
    });
    const legacy = await store.saveGuardia(inst.id, {
      date: '2026-12-15',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dra. Ejemplo',
      institucionOriginalId: original.id,
    });
    await db.guardias.update(legacy.id, { tipo: null });
    await store.refresh();
    render(
      <SunProvider store={store}>
        <FinanzasScreen activeLens="guardias" onNavigate={() => {}} />
      </SunProvider>,
    );
    const toggle = screen.getByRole('button', {
      name: 'Solo habituales: sin esporádicas ni coberturas',
    });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText(/Cobertura.*840\.000/)).toBeInTheDocument();
    expect(document.querySelector('.sol-visually-hidden')?.textContent).toMatch(
      /1 cobertura:.*840\.000/,
    );
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText(/Cobertura.*840\.000/)).toBeNull();
    expect(document.querySelector('.sol-visually-hidden')?.textContent).toMatch(/0 coberturas:.*0/);
    expect(document.querySelector('.sol-visually-hidden')?.textContent).toMatch(
      /1 habitual:.*600\.000/,
    );
    fireEvent.click(toggle);
    expect(screen.getByLabelText(/Cobertura.*840\.000/)).toBeInTheDocument();
    expect(await db.guardias.get(legacy.id)).toMatchObject({
      tipo: null,
      coberturaDe: 'Dra. Ejemplo',
      institucionOriginalId: original.id,
      amount: 840000,
    });
  } finally {
    cleanup();
    await db.delete();
  }
});
