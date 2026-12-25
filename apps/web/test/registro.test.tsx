// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { COUNTRIES, DEFAULT_TIMES, createRecord, holidayLookup, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { type AuthController, type AuthUser } from '../src/data/auth';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import {
  arrowStepInWeek,
  dialGradient,
  evaluateRegistro,
  holidayResetNoticeForSelection,
  parseWholeAmount,
  registroManualAmount,
  resolveWeekSwipe,
  shiftWeek,
  toggleDateSelection,
  weekHeadingFor,
  weekStripFor,
} from '../src/guardias/registroModel';
import { RegistroScreen } from '../src/screens/RegistroScreen';
import { takeUndoDelete } from '../src/ui/undo';
import * as recovery from '../src/guardias/registroRecovery';
import {
  markRegistroForReview,
  registroSubmissionClaim,
  stageRegistroSubmission,
} from '../src/guardias/registroRecovery';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  const t = Date.parse(start);
  return { now: () => new Date(t).toISOString() };
}

function makeStore(clock: Clock) {
  const db = new SunDatabase(`sun-reg-test-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock, nowDate: () => new Date('2026-12-02T12:00:00Z') });
}

async function makeCoverageStore() {
  const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
  await store.refresh();
  const institution = await store.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
      nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  const original = await store.saveInstitution({
    name: 'Sanatorio Original',
    color: '#7950F2',
    rates: {
      diurna: { semana: 70_000, finde: 75_000, feriado: 90_000 },
      nocturna: { semana: 80_000, finde: 85_000, feriado: 100_000 },
    },
    times: DEFAULT_TIMES,
    diaPago: 15,
  });
  return { store, institution, original };
}

afterEach(async () => {
  cleanup();
  for (const db of dbs.splice(0)) await db.delete();
});

it('applies and saves a recurring night shift while skipping an occupied Tuesday', async () => {
  const { store, institution } = await makeCoverageStore();
  await store.saveGuardia(institution.id, { date: '2026-12-22', start: '19:00', end: '07:00' });
  const save = vi.spyOn(store, 'saveGuardiasBatch');
  render(
    <SunProvider store={store}>
      <RegistroScreen initialDate="2026-12-15" initialBlockMode="nocturna" onNavigate={() => {}} />
    </SunProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));
  expect(screen.getByText('Ocupada')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar serie (3)' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/Semanal.*martes.*3 fechas/i)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Guardar 3/ }));

  await waitFor(() => {
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ dates: ['2026-12-15', '2026-12-29', '2027-01-05'] }),
      expect.anything(),
    );
    expect(
      store
        .getSnapshot()
        .guardias.map(({ date, jornada }) => [date, jornada])
        .sort(),
    ).toEqual([
      ['2026-12-15', 'nocturna'],
      ['2026-12-22', 'nocturna'],
      ['2026-12-29', 'nocturna'],
      ['2027-01-05', 'nocturna'],
    ]);
  });
  save.mockRestore();
});

it('always excludes dates in a paid batch from a recurring series', async () => {
  const { store, institution } = await makeCoverageStore();
  await store.saveGuardia(institution.id, { date: '2026-12-01', start: '19:00', end: '07:00' });
  await store.markBatchPaid(institution.id, '2026-12', { paidOn: '2027-01-02' });
  render(
    <SunProvider store={store}>
      <RegistroScreen initialDate="2026-12-22" initialBlockMode="nocturna" onNavigate={() => {}} />
    </SunProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));
  expect(screen.getAllByText('Cobrado')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar serie (2)' }));
  fireEvent.click(screen.getByRole('button', { name: /^Guardar 2/ }));

  await waitFor(() => {
    expect(
      store
        .getSnapshot()
        .guardias.map(({ date }) => date)
        .sort(),
    ).toEqual(['2026-12-01', '2027-01-05', '2027-01-12']);
  });
});

describe('registro: retorno assíncrono', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const shift = { date: '2027-06-13', start: '07:00', end: '19:00', note: 'B' };
  function pause() {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { gate, release };
  }

  it.each(['SunApp', 'montado', 'confirmação'])(
    'evita validações paralelas com clique duplo (%s)',
    async (mode) => {
      const { store } = await makeCoverageStore();
      const { gate, release } = pause();
      const validate = vi.spyOn(store, 'validateGuardiasBatch').mockImplementation(async () => {
        if (validate.mock.calls.length === 1) await gate;
        return {
          batchRateWarnings:
            mode !== 'confirmação'
              ? []
              : [{ tipoDia: 'semana', count: 2, rate: 150000, baseRate: 50000, ratio: 3 }],
        };
      });
      const save = vi.spyOn(store, 'saveGuardiasBatch');
      if (mode === 'SunApp') {
        render(
          <SunApp
            initialRoute="registro"
            store={store}
            remote={null}
            auth={createFakeAuthController({ id: authUser.id, email: authUser.email, name: null })}
          />,
        );
      } else {
        render(
          <SunProvider store={store} remote={null}>
            <RegistroScreen initialDates={['2027-06-11', '2027-06-12']} onNavigate={() => {}} />
          </SunProvider>,
        );
      }
      const button = await screen.findByRole('button', { name: /^Guardar/ });
      fireEvent.click(button);
      fireEvent.click(button);
      const calls = validate.mock.calls.length;
      expect(save).not.toHaveBeenCalled();
      await act(async () => {
        release();
        await validate.mock.results[0]!.value;
      });
      if (mode === 'confirmação') {
        fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
        expect(save).not.toHaveBeenCalled();
        fireEvent.click(button);
        fireEvent.click(await screen.findByRole('button', { name: /^Guardar lote/ }));
      }
      await waitFor(async () =>
        expect(await store.db.guardias.count()).toBe(mode === 'SunApp' ? 1 : 2),
      );
      expect(save).toHaveBeenCalledOnce();
      expect(calls).toBe(1);
      expect(validate).toHaveBeenCalledTimes(mode === 'confirmação' ? 2 : 1);
    },
  );

  it.each(['ativo', 'oculto', 'desmontado', 'sessão'])(
    'conclui exclusão confirmada (%s)',
    async (scenario) => {
      const { store, institution } = await makeCoverageStore();
      const target = await store.saveGuardia(institution.id, shift);
      const { gate, release } = pause();
      const remove = store.removeGuardiaForUndo.bind(store);
      const delayed = vi
        .spyOn(store, 'removeGuardiaForUndo')
        .mockImplementationOnce(async (expected) => {
          await gate;
          return remove(expected);
        });
      const navigate = vi.fn(),
        complete = vi.fn();
      let current = true;
      const view = (active: boolean) => (
        <SunProvider store={store}>
          <RegistroScreen
            editGuardiaId={target.id}
            active={active}
            isSessionCurrent={() => current}
            onNavigate={navigate}
            onComplete={complete}
          />
        </SunProvider>
      );
      const { rerender, unmount } = render(view(true));
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar guardia' }));
      expect(delayed).toHaveBeenCalledOnce();
      if (scenario === 'oculto') rerender(view(false));
      if (scenario === 'desmontado') unmount();
      if (scenario === 'sessão') current = false;
      await act(async () => {
        release();
        await delayed.mock.results[0]!.value;
      });
      const deleted = await store.db.guardias.get(target.id);
      const offer = takeUndoDelete(`${store.db.name}:guest`);
      expect(deleted?.deletedAt).toBeTruthy();
      if (current) expect(offer).toMatchObject({ before: target, deleted });
      else expect(offer).toBeNull();
      expect(navigate).toHaveBeenCalledTimes(scenario === 'ativo' ? 1 : 0);
      expect(complete).toHaveBeenCalledTimes(current && scenario !== 'desmontado' ? 1 : 0);
    },
  );

  it.each(['troca', 'oculto', 'retorno', 'sessão', 'alerta'])(
    'descarta validação de lote antiga (%s)',
    async (scenario) => {
      const { store, institution } = await makeCoverageStore();
      const b = await store.saveGuardia(institution.id, shift);
      const { gate, release } = pause();
      const delayed = vi.spyOn(store, 'validateGuardiasBatch').mockImplementationOnce(async () => {
        await gate;
        return {
          batchRateWarnings:
            scenario === 'alerta'
              ? [{ tipoDia: 'semana', count: 2, rate: 150000, baseRate: 50000, ratio: 3 }]
              : [],
        };
      });
      const stage = vi.spyOn(recovery, 'stageRegistroSubmission');
      const save = vi.spyOn(store, 'saveGuardiasBatch');
      const navigate = vi.fn(),
        complete = vi.fn();
      let current = true;
      const view = (active: boolean, id?: string) => (
        <SunProvider store={store}>
          <RegistroScreen
            active={active}
            initialDates={['2027-06-11', '2027-06-12']}
            editGuardiaId={id}
            isSessionCurrent={() => current}
            onNavigate={navigate}
            onComplete={complete}
          />
        </SunProvider>
      );
      const { rerender } = render(view(true));
      fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
      expect(delayed).toHaveBeenCalledOnce();
      if (scenario === 'troca') {
        rerender(view(true, b.id));
        fireEvent.change(screen.getByDisplayValue('B'), { target: { value: 'rascunho B' } });
      } else if (scenario === 'sessão') current = false;
      else {
        rerender(view(false));
        if (scenario !== 'oculto') rerender(view(true));
      }
      await act(async () => {
        release();
        await delayed.mock.results[0]!.value;
      });
      expect(stage).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(await store.db.guardias.toArray()).toEqual([b]);
      expect(await recovery.loadRegistroSubmission(store.db)).toBeUndefined();
      expect(screen.queryByText(/tarifas altas en el lote/i)).not.toBeInTheDocument();
      if (scenario === 'troca') expect(screen.getByDisplayValue('rascunho B')).toBeInTheDocument();
      expect(navigate).not.toHaveBeenCalled();
      expect(complete).not.toHaveBeenCalled();
      if (scenario === 'retorno') {
        fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
        await waitFor(() => expect(complete).toHaveBeenCalledOnce());
        expect(delayed).toHaveBeenCalledTimes(2);
        expect(save).toHaveBeenCalledOnce();
        expect(await store.db.guardias.count()).toBe(3);
        expect(navigate).toHaveBeenCalledWith('calendario');
      }
    },
  );
});

// Authenticated user for mandatory account mode
const authUser: AuthUser = {
  id: 'test-user',
  email: 'test@example.com',
  name: 'Test User',
  signupOnboarding: true,
};

// Create a fake auth controller for tests
function createFakeAuthController(user: AuthUser | null): AuthController {
  return {
    configured: true,
    client: null,
    getUser: async () => user,
    subscribe(listener) {
      listener(user, 'INITIAL_SESSION');
      return () => {};
    },
    watchCallbacks: () => () => {},
    isRecovering: () => false,
    updatePassword: async () => ({ ok: true }),
    cancelRecovery: async () => ({ ok: true }),
    signInWithGoogle: async () => ({ ok: true }),
    signUpWithEmail: async () => ({ ok: true }),
    signInWithEmail: async () => ({ ok: true }),
    resetPassword: async () => ({ ok: true }),
    resendConfirmation: async () => ({ ok: true }),
    signOut: async () => ({ ok: true }),
    deleteAccount: async () => ({ ok: true }),
  };
}

describe('registroModel (F1-3)', () => {
  const pyCtx = { holidays: holidayLookup('PY'), weekendDays: [0, 6] };

  it('keeps the holiday reset notice through deselection until all dates are cleared', () => {
    const dates = ['2026-12-03'] as const;
    const batch = toggleDateSelection(dates, '2026-12-04');
    const wasCleared = holidayResetNoticeForSelection(false, batch.length, 'feriado');
    expect(wasCleared).toBe(true);
    expect(holidayResetNoticeForSelection(false, batch.length, null)).toBe(false);
    const single = toggleDateSelection(batch, '2026-12-04');
    expect(holidayResetNoticeForSelection(wasCleared, single.length, null)).toBe(true);
    const empty = toggleDateSelection(single, '2026-12-03');
    expect(holidayResetNoticeForSelection(wasCleared, empty.length, null)).toBe(false);
  });

  it('distinguishes invalid manual input from an automatic amount without changing parsing', () => {
    const currency = COUNTRIES.PY.currency;
    expect(registroManualAmount('diurna', null, currency)).toEqual({
      status: 'automatic',
      amount: null,
    });
    expect(registroManualAmount('diurna', '', currency)).toEqual({
      status: 'invalid',
      amount: null,
    });
    expect(registroManualAmount('nocturna', '-1', currency)).toEqual({
      status: 'invalid',
      amount: null,
    });
    expect(registroManualAmount('diurna', '735.000', currency)).toEqual({
      status: 'manual',
      amount: 735_000,
    });
    expect(registroManualAmount('24h', '-1', currency)).toEqual({
      status: 'automatic',
      amount: null,
    });
  });

  it('builds the same Sunday-first strip for dates from Sunday to Saturday', () => {
    expect(weekStripFor('2026-12-05')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(weekStripFor('2026-12-06')[0]).toBe('2026-12-06');
  });

  it('computes 24h IPS Ingavi Caacupé total = ₲ 2.040.000 and detects overlap / sameDay / free', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const eval24 = evaluateRegistro({
      institution: ips,
      date: '2026-12-08',
      blockMode: '24h',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(eval24.totalSuggested).toBe(2_040_000);
    expect(eval24.conflicts.level).toBe('free');

    // Add a night shift on Dec 3 -> overlap when planning Dec 3 nocturna, sameDay on Dec 3 diurna
    const existing = await store.saveGuardia(ips.id, {
      date: '2026-12-03',
      start: '19:00',
      end: '07:00',
    });

    const overlapEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-03',
      blockMode: 'nocturna',
      start: '19:00',
      end: '07:00',
      startWith24: 'diurna',
      ctx: pyCtx,
      existingGuardias: [existing],
    });
    expect(overlapEval.conflicts.level).toBe('overlap');

    const sameDayEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-03',
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      ctx: pyCtx,
      existingGuardias: [existing],
    });
    expect(sameDayEval.conflicts.level).toBe('sameDay');

    // Manual holiday on weekday (2026-12-01 martes) and 24h mode
    const manualHolidayWeekday = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      holidayOverride: 'feriado',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(manualHolidayWeekday.previews[0]?.tipoDia).toBe('feriado');
    expect(manualHolidayWeekday.totalSuggested).toBe(960_000);

    const manualHoliday24h = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      blockMode: '24h',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      holidayOverride: 'feriado',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(manualHoliday24h.totalSuggested).toBe(2_040_000);

    // Unmark official holiday (2026-12-08 Caacupé -> día hábil)
    const unmarkedOfficial = evaluateRegistro({
      institution: ips,
      date: '2026-12-08',
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      holidayOverride: 'no_feriado',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(unmarkedOfficial.previews[0]?.tipoDia).toBe('semana');
    expect(unmarkedOfficial.previews[0]?.holidayName).toBeNull();
    expect(unmarkedOfficial.totalSuggested).toBe(600_000);
  });

  it('prices 12h, 24h and batch previews with the original institution rates', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const original = await store.saveInstitution({
      name: 'Sanatorio Original',
      color: '#7950F2',
      rates: {
        diurna: { semana: 70_000, finde: 75_000, feriado: 90_000 },
        nocturna: { semana: 80_000, finde: 85_000, feriado: 100_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 15,
    });
    const base = {
      institution: ips,
      institutions: [ips, original],
      institucionOriginalId: original.id,
      blockMode: 'diurna' as const,
      start: '07:00' as const,
      end: '19:00' as const,
      startWith24: 'diurna' as const,
      ctx: pyCtx,
      existingGuardias: [],
    };

    const single = evaluateRegistro({ ...base, date: '2026-12-01' });
    expect(single.totalSuggested).toBe(840_000);
    const savedSingle = await store.saveGuardia(ips.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
    });
    expect(savedSingle.amount).toBe(single.totalSuggested);

    const fullDay = evaluateRegistro({ ...base, date: '2026-12-01', blockMode: '24h' });
    expect(fullDay.totalSuggested).toBe(1_800_000);
    const saved24 = await store.save24hGuardia(ips.id, '2026-12-01', 'diurna', {
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
    });
    expect(saved24.map((guardia) => guardia.amount)).toEqual(
      fullDay.previews.map((item) => item.suggestedAmount),
    );

    const batch = evaluateRegistro({
      ...base,
      date: '2026-12-01',
      dates: ['2026-12-01', '2026-12-05', '2026-12-08'],
    });
    expect(batch.totalSuggested).toBe(2_820_000);
    const savedBatch = await store.saveGuardiasBatch({
      institutionId: ips.id,
      dates: ['2026-12-02', '2026-12-03'],
      blockMode: '24h',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
    });
    const saved24Preview = evaluateRegistro({
      ...base,
      date: '2026-12-02',
      dates: ['2026-12-02', '2026-12-03'],
      blockMode: '24h',
    });
    expect(savedBatch.map((guardia) => guardia.amount)).toEqual(
      saved24Preview.previews.map((item) => item.suggestedAmount),
    );
    expect(savedBatch.every((guardia) => guardia.institucionOriginalId === original.id)).toBe(true);
  });

  it('computes clock dial angles and active hour labels', () => {
    const dayDial = dialGradient('diurna', '07:00', '19:00', '#0F9D8A', '#E6DDCB');
    expect(dayDial.activeAngles).toEqual({ top: false, right: false, bottom: true, left: true });

    const nightDial = dialGradient('nocturna', '19:00', '07:00', '#0F9D8A', '#E6DDCB');
    expect(nightDial.activeAngles).toEqual({ top: true, right: true, bottom: false, left: false });
  });
});

describe('RegistroScreen rendering (F1-3)', () => {
  it('renders close button and full-screen preview with live institution & conflict alert', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(ips.id, { date: '2026-12-02', start: '07:00', end: '19:00' });

    const html = renderToStaticMarkup(
      <SunApp initialRoute="registro" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(html).toContain('Nueva guardia');
    expect(html).toContain('VAS A GENERAR');
    expect(html).toContain('IPS Ingavi');
    expect(html).toContain('Choque de horario');
    // R7: conflicts inform and never block — "Guardar igual" stays active
    expect(html).toContain('Guardar igual');
    expect(html).toContain('₲\u00a0600.000');
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('Automático');
    expect(html).toContain('Feriado');
    expect(html).toContain('No es feriado');
  });

  it('preserves manual holiday when editing and resets to Automático when duplicating', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const manual = await store.saveGuardia(ips.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      holidayOverride: 'feriado',
    });

    const editHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={createFakeAuthController(authUser)}>
        <RegistroScreen editGuardiaId={manual.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(editHtml).toContain('Feriado manual:');
    expect(editHtml).toContain('₲\u00a0960.000');

    const dupHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={createFakeAuthController(authUser)}>
        <RegistroScreen
          duplicateFromId={manual.id}
          initialDate="2026-12-01"
          onNavigate={() => {}}
        />
      </SunProvider>,
    );
    expect(dupHtml).toContain('Tarifa automática:');
    expect(dupHtml).toContain('₲\u00a0600.000');
  });

  it('supports week navigation across month/year boundaries, swipe thresholds, arrow keys and integer validation', () => {
    const crossesMonth = weekStripFor('2026-12-02'); // Nov 29 -> Dec 5
    expect(crossesMonth[0]).toBe('2026-11-29');
    expect(crossesMonth[6]).toBe('2026-12-05');

    const crossesYear = weekStripFor('2026-12-30'); // Dec 27 2026 -> Jan 2 2027
    expect(crossesYear[0]).toBe('2026-12-27');
    expect(crossesYear[6]).toBe('2027-01-02');
    expect(shiftWeek('2026-12-30', 1)).toBe('2027-01-06');
    expect(shiftWeek('2027-01-06', -1)).toBe('2026-12-30');

    const monthsShort: Record<string, string> = {
      '11': 'nov',
      '12': 'dic',
      '01': 'ene',
    };
    const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
      opts.month === 'long' ? (monthsShort[d.slice(5, 7)] ?? d) : (monthsShort[d.slice(5, 7)] ?? d);
    expect(weekHeadingFor(crossesMonth, '2026-12-02', fmt)).toBe('NOV – DIC');
    expect(weekHeadingFor(crossesYear, '2026-12-02', fmt)).toBe('DIC 2026 – ENE 2027');

    // Multi-date toggle adds/removes cleanly across weeks and allows empty selection
    let sel = toggleDateSelection(['2026-12-01'], '2026-12-08');
    sel = toggleDateSelection(sel, '2027-01-02');
    expect(sel).toEqual(['2026-12-01', '2026-12-08', '2027-01-02']);
    sel = toggleDateSelection(sel, '2026-12-08');
    expect(sel).toEqual(['2026-12-01', '2027-01-02']);
    sel = toggleDateSelection(toggleDateSelection(sel, '2026-12-01'), '2027-01-02');
    expect(sel).toEqual([]);

    // Swipe & keyboard step math
    expect(resolveWeekSwipe(-52, 8)).toBe(1);
    expect(resolveWeekSwipe(48, 4)).toBe(-1);
    expect(resolveWeekSwipe(-20, 4)).toBe(0);
    expect(resolveWeekSwipe(-60, 80)).toBe(0);
    expect(arrowStepInWeek('2026-12-06', 0, 'ArrowLeft')).toEqual({
      nextDate: '2026-12-05',
      weekDelta: -1,
    });
    expect(arrowStepInWeek('2026-12-12', 6, 'ArrowRight')).toEqual({
      nextDate: '2026-12-13',
      weekDelta: 1,
    });

    // Integer PYG validation rejects decimals and negatives
    const pyCurrency = COUNTRIES.PY.currency;
    expect(parseWholeAmount('100.000', pyCurrency)).toBe(100_000);
    expect(parseWholeAmount('0', pyCurrency)).toBe(0);
    expect(parseWholeAmount('10.5', pyCurrency)).toBeNull();
    expect(parseWholeAmount('-500', pyCurrency)).toBeNull();
    expect(parseWholeAmount('-₲ 0', pyCurrency)).toBeNull();
    expect(parseWholeAmount('1₲2', pyCurrency)).toBeNull();
    expect(parseWholeAmount('abc', pyCurrency)).toBeNull();
    expect(parseWholeAmount('R$ 1.000,00', COUNTRIES.BR.currency)).toBe(100_000);
    expect(parseWholeAmount('R$ 1,00,90', COUNTRIES.BR.currency)).toBeNull();
  });

  it('evaluates per-date rates + bonificación across multiple dates and renders edit bonificación controls', async () => {
    const pyCtx = { holidays: holidayLookup('PY'), weekendDays: [0, 6] };
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const multiEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      dates: ['2026-12-01', '2026-12-05', '2026-12-08'], // weekday 600k + weekend 696k + holiday 960k
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      bonificacion: 50_000,
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(multiEval.previews.map((p) => p.suggestedAmount)).toEqual([650_000, 746_000, 1_010_000]);
    expect(multiEval.totalSuggested).toBe(2_406_000);

    const emptyEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      dates: [],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      bonificacion: 50_000,
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(emptyEval.previews).toHaveLength(0);
    expect(emptyEval.totalSuggested).toBe(0);

    const edited = await store.saveGuardia(ips.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      bonificacion: 150_000,
    });
    const editHtml = renderToStaticMarkup(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={edited.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(editHtml).toContain('Semana anterior');
    expect(editHtml).toContain('Semana siguiente');
    expect(editHtml).toContain('Quitar bonificación');
    expect(editHtml).toContain('150.000');
    expect(editHtml).toContain('₲\u00a0750.000');
    expect(editHtml).toContain('Incluye + ₲\u00a0150.000 de bonificación por guardia');
    expect(editHtml).toContain('+ ₲\u00a0150.000 bonif.');

    const manual = await store.saveGuardia(ips.id, {
      date: '2026-12-02',
      start: '07:00',
      end: '19:00',
      bonificacion: 150_000,
      amount: 735_000,
    });
    const manualHtml = renderToStaticMarkup(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={manual.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(manualHtml).toContain(
      'Solo la sugerencia incluye + ₲\u00a0150.000 de bonificación por guardia',
    );
    expect(manualHtml).toContain('₲\u00a0735.000');
    expect(manualHtml).not.toContain('+ ₲\u00a0150.000 bonif.');
  });
});

describe('datas de transferência incompleta', () => {
  const holiday = () =>
    createRecord({
      countryCode: 'PY' as const,
      date: '2021-06-14',
      name: 'Traslado',
      kind: 'decree' as const,
      previousDate: '2021-06-12',
    });
  const draftFor = (institutionId: string, idempotencyKey: string) => ({
    idempotencyKey,
    institutionId,
    dates: ['2021-06-12'],
    anchorDate: '2021-06-12',
    blockMode: 'diurna' as const,
    start: '07:00',
    end: '19:00',
    startWith24: 'diurna' as const,
    bonificacion: 0,
    note: '',
  });

  it('usa somente calendário completo, não excluído e do ano e país corretos', async () => {
    const { store } = await makeCoverageStore();
    await store.db.holidays.put(holiday());
    const cal = (
      id: string,
      year: number,
      country: 'PY' | 'BR',
      updatedAt: string,
      deletedAt: string | null = null,
    ) => ({
      id,
      userId: 'local',
      version: id,
      year,
      country,
      entries: [],
      isComplete: true,
      createdAt: updatedAt,
      updatedAt,
      deletedAt,
    });
    await store.db.validatedCalendars.bulkPut([
      cal('wrong-year', 2026, 'PY', '2026-12-01'),
      cal('wrong-country', 2021, 'BR', '2026-12-02'),
      cal('deleted', 2021, 'PY', '2026-12-03', '2026-12-04'),
    ]);
    await store.refresh();
    const { rerender } = render(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2021-06-12" onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(screen.getByText(/traslado del feriado no está confirmado/i)).toBeInTheDocument();
    await store.db.validatedCalendars.bulkPut([
      cal('older', 2021, 'PY', '2026-12-05'),
      cal('newer', 2021, 'PY', '2026-12-06'),
    ]);
    await store.refresh();
    rerender(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2021-06-12" onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(screen.queryByText(/traslado del feriado no está confirmado/i)).toBeNull();
    expect(store.getSnapshot().validatedCalendars.find((c) => c.year === 2021)?.id).toBe('newer');
  });

  it('não bloqueia o segundo bloco de 24 horas que começa em 2027', async () => {
    const { store } = await makeCoverageStore();
    await store.db.holidays.put(
      createRecord({
        countryCode: 'PY' as const,
        date: '2027-01-04',
        name: 'Traslado',
        kind: 'decree' as const,
        previousDate: '2027-01-01',
      }),
    );
    await store.db.validatedCalendars.put({
      id: 'calendar-2026',
      userId: 'local',
      version: '1',
      year: 2026,
      country: 'PY',
      entries: [],
      isComplete: true,
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
      deletedAt: null,
    });
    await store.refresh();
    render(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2026-12-31" initialBlockMode="24h" onNavigate={() => {}} />
      </SunProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /más opciones/i }));
    fireEvent.click(screen.getByRole('button', { name: /empieza/i }));
    expect(screen.queryByText(/traslado del feriado no está confirmado/i)).toBeNull();
    expect(screen.getByRole('button', { name: /^Guardar/ })).toBeEnabled();
  });

  it('encaminha pendência ainda não gravada para revisão com mensagem específica', async () => {
    const { store, institution } = await makeCoverageStore();
    await stageRegistroSubmission(store.db, draftFor(institution.id, 'pending-blocked'));
    await store.db.holidays.put(holiday());
    render(
      <SunProvider store={store}>
        <RegistroScreen onNavigate={() => {}} />
      </SunProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /confirmar guardado/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /revisar borrador/i })).toBeEnabled(),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/traslado del feriado no está confirmado/i);
    expect(await store.db.guardias.count()).toBe(0);
  });

  it('reconhece recibo integral mesmo após mudança de feriado sem duplicar', async () => {
    const { store, institution } = await makeCoverageStore();
    const draft = await stageRegistroSubmission(
      store.db,
      draftFor(institution.id, 'receipt-complete'),
    );
    await store.saveGuardiasBatch(draft, registroSubmissionClaim(draft));
    await store.db.meta.put(registroSubmissionClaim(draft));
    await store.db.holidays.put(holiday());
    const onNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen onNavigate={onNavigate} />
      </SunProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /confirmar guardado/i }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('calendario'));
    expect(await store.db.guardias.count()).toBe(1);
  });

  it('recusa recibo incompleto sem criar novas guardias', async () => {
    const { store, institution } = await makeCoverageStore();
    const draft = await stageRegistroSubmission(
      store.db,
      draftFor(institution.id, 'receipt-partial'),
    );
    const [saved] = await store.saveGuardiasBatch(draft, registroSubmissionClaim(draft));
    await store.db.meta.put(registroSubmissionClaim(draft));
    await store.db.guardias.delete(saved!.id);
    await store.db.holidays.put(holiday());
    render(
      <SunProvider store={store}>
        <RegistroScreen onNavigate={() => {}} />
      </SunProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /confirmar guardado/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no se puede verificar/i);
    expect(await store.db.guardias.count()).toBe(0);
  });

  it('bloqueia lote quando feriado muda após a abertura sem gravar parcialmente', async () => {
    const { store } = await makeCoverageStore();
    render(
      <SunProvider store={store}>
        <RegistroScreen initialDates={['2021-06-11', '2021-06-12']} onNavigate={() => {}} />
      </SunProvider>,
    );
    await store.db.holidays.put(holiday());
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /revisar borrador/i })).toBeEnabled(),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/traslado del feriado no está confirmado/i);
    expect(await store.db.guardias.count()).toBe(0);
  });

  it('editação com calendário alterado após abertura mantém registro original', async () => {
    const { store, institution } = await makeCoverageStore();
    const original = await store.saveGuardia(institution.id, {
      date: '2021-06-12',
      start: '07:00',
      end: '19:00',
    });
    render(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={original.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    await store.db.holidays.put(holiday());
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    expect(await screen.findByText(/traslado del feriado no está confirmado/i)).toBeInTheDocument();
    expect(await store.db.guardias.get(original.id)).toEqual(original);
  });

  it.each(['troca', 'oculto', 'sessão'] as const)(
    'não muda a tela ao concluir gravação anterior (%s)',
    async (scenario) => {
      const { store, institution } = await makeCoverageStore();
      const shift = { date: '2021-06-11', start: '07:00', end: '19:00', note: 'A' };
      const a = await store.saveGuardia(institution.id, shift);
      const b = await store.saveGuardia(institution.id, {
        ...shift,
        date: '2021-06-12',
        note: 'B',
      });
      const save = store.saveGuardia.bind(store);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const delayed = vi.spyOn(store, 'saveGuardia').mockImplementationOnce(async (...args) => {
        await gate;
        return save(...args);
      });
      const complete = vi.fn();
      const navigate = vi.fn();
      let current = true;
      const view = (id: string, active = true) => (
        <SunProvider store={store}>
          <RegistroScreen
            editGuardiaId={id}
            active={active}
            isSessionCurrent={() => current}
            onNavigate={navigate}
            onComplete={complete}
          />
        </SunProvider>
      );
      const { rerender } = render(view(a.id));
      fireEvent.change(screen.getByDisplayValue('A'), { target: { value: 'A salvo' } });
      fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
      expect(delayed).toHaveBeenCalledOnce();
      if (scenario === 'troca') {
        rerender(view(b.id));
        fireEvent.change(screen.getByDisplayValue('B'), { target: { value: 'B rascunho' } });
      } else if (scenario === 'oculto') rerender(view(a.id, false));
      else current = false;
      await act(async () => {
        release();
        await delayed.mock.results[0]!.value;
      });
      expect(navigate).not.toHaveBeenCalled();
      expect(complete).toHaveBeenCalledTimes(scenario === 'oculto' ? 1 : 0);
      expect((await store.db.guardias.get(a.id))?.note).toBe('A salvo');
      expect(await store.db.guardias.get(b.id)).toEqual(b);
      if (scenario === 'troca') expect(screen.getByDisplayValue('B rascunho')).toBeInTheDocument();
    },
  );

  it('carrega os campos corretos ao trocar o plantão em edição', async () => {
    const { store, institution } = await makeCoverageStore();
    const first = await store.saveGuardia(institution.id, {
      date: '2021-06-11',
      start: '07:00',
      end: '19:00',
      note: 'primeiro',
    });
    const second = await store.saveGuardia(institution.id, {
      date: '2021-06-12',
      start: '07:00',
      end: '19:00',
      note: 'segundo',
    });
    const onComplete = vi.fn();
    const view = (id: string) => (
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={id} onNavigate={() => {}} onComplete={onComplete} />
      </SunProvider>
    );
    const { rerender } = render(view(first.id));
    expect(screen.getByDisplayValue('primeiro')).toBeInTheDocument();
    rerender(view(second.id));
    expect(screen.getByDisplayValue('segundo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(await store.db.guardias.get(second.id)).toMatchObject({
      date: second.date,
      note: 'segundo',
    });
    expect(await store.db.guardias.get(first.id)).toEqual(first);
  });

  it.each([
    'guardia-alterada',
    'guardia-excluida',
    'instituicao-alterada',
    'instituicao-excluida',
  ] as const)('recusa edição quando %s muda após abrir a tela', async (cenario) => {
    const { store, institution } = await makeCoverageStore();
    const original = await store.saveGuardia(institution.id, {
      date: '2021-06-11',
      start: '07:00',
      end: '19:00',
      note: 'inicial',
    });
    render(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={original.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    if (cenario === 'guardia-alterada')
      await store.db.guardias.put({ ...original, note: 'alteração concorrente' });
    if (cenario === 'guardia-excluida')
      await store.db.guardias.put({ ...original, deletedAt: '2026-12-03T00:00:00.000Z' });
    if (cenario === 'instituicao-alterada')
      await store.db.institutions.put({
        ...institution,
        rates: { ...institution.rates, diurna: { ...institution.rates.diurna, semana: 99999 } },
      });
    if (cenario === 'instituicao-excluida')
      await store.db.institutions.put({ ...institution, deletedAt: '2026-12-03T00:00:00.000Z' });
    const before = await store.db.guardias.get(original.id);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/cambió|institución/i);
    expect(await store.db.guardias.get(original.id)).toEqual(before);
    expect(await store.db.guardias.count()).toBe(1);
  });
  it.each([
    { dates: ['2021-06-12'], mode: 'diurna' as const, nextDay: false },
    { dates: ['2021-06-11', '2021-06-12'], mode: 'diurna' as const, nextDay: false },
    { dates: ['2021-06-11'], mode: '24h' as const, nextDay: true },
  ])(
    'oculta valores e bloqueia gravação para $dates, turno $mode',
    async ({ dates, mode, nextDay }) => {
      const { store } = await makeCoverageStore();
      await store.db.holidays.put(
        createRecord({
          countryCode: 'PY' as const,
          date: '2021-06-14',
          name: 'Traslado',
          kind: 'decree' as const,
          previousDate: '2021-06-12',
        }),
      );
      await store.refresh();
      render(
        <SunProvider store={store}>
          <RegistroScreen initialDates={dates} initialBlockMode={mode} onNavigate={() => {}} />
        </SunProvider>,
      );
      if (nextDay) {
        await waitFor(() => expect(screen.getByRole('button', { name: /^Guardar/ })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: /más opciones/i }));
        fireEvent.click(screen.getByRole('button', { name: /empieza/i }));
      }
      expect(await screen.findByText(/traslado del feriado no está confirmado/i)).toHaveTextContent(
        'sáb 12 jun 2021',
      );
      expect(screen.getByRole('button', { name: /^Guardar/ })).toBeDisabled();
      expect(screen.queryByText(/Tarifa automática:/)).toBeNull();
      expect(screen.queryByRole('radiogroup', { name: /feriado/i })).toBeNull();
      expect(await store.db.guardias.count()).toBe(0);
    },
  );

  it('recusa edição quando a tarifa da instituição original muda após abrir', async () => {
    const { store, institution, original } = await makeCoverageStore();
    const saved = await store.saveGuardia(institution.id, {
      date: '2021-06-11',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Ana',
      institucionOriginalId: original.id,
    });
    render(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={saved.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    await store.db.institutions.put({
      ...original,
      rates: { ...original.rates, diurna: { ...original.rates.diurna, semana: 99999 } },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/cambió/i);
    expect(await store.db.guardias.get(saved.id)).toEqual(saved);
  });
});

describe('RegistroScreen coberturas', () => {
  it('requires the covered person and saves a 12h coverage with the live original-rate preview', async () => {
    const { store, institution, original } = await makeCoverageStore();
    const onNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2026-12-01" onNavigate={onNavigate} />
      </SunProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cobertura' }));
    const coveredPerson = screen.getByLabelText('A QUIÉN CUBRÍS');
    const originalInstitution = screen.getByLabelText('INSTITUCIÓN DE LA TARIFA');
    const save = screen.getByRole('button', { name: /^Guardar/ });
    expect(coveredPerson).toBeRequired();
    expect(coveredPerson).toHaveAttribute('maxlength', '120');

    fireEvent.click(save);
    const inlineError = screen.getByRole('alert');
    expect(inlineError).toHaveTextContent('Ingresá a quién cubrís.');
    expect(coveredPerson).toHaveAttribute('aria-invalid', 'true');
    expect(coveredPerson).toHaveAttribute('aria-describedby', inlineError.id);
    expect(await store.db.guardias.count()).toBe(0);

    fireEvent.change(coveredPerson, { target: { value: 'Dra. Vera' } });
    fireEvent.change(originalInstitution, { target: { value: original.id } });
    expect(save).toHaveTextContent('₲ 840.000');
    fireEvent.click(save);

    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('calendario'));
    const saved = await store.db.guardias.toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      institutionId: institution.id,
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
      amount: 840_000,
    });
  });

  it('creates a 24h batch with coverage metadata and the previewed original rates', async () => {
    const { store, institution, original } = await makeCoverageStore();
    const onNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen
          initialDates={['2026-12-01', '2026-12-02']}
          initialBlockMode="24h"
          onNavigate={onNavigate}
        />
      </SunProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cobertura' }));
    fireEvent.change(screen.getByLabelText('A QUIÉN CUBRÍS'), {
      target: { value: 'Dra. Vera' },
    });
    fireEvent.change(screen.getByLabelText('INSTITUCIÓN DE LA TARIFA'), {
      target: { value: original.id },
    });
    const save = screen.getByRole('button', { name: /^Guardar/ });
    expect(save).toHaveTextContent('₲ 3.600.000');
    fireEvent.click(save);

    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('calendario'));
    const saved = (await store.db.guardias.toArray()).sort(
      (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start),
    );
    expect(saved).toHaveLength(4);
    expect(saved.map((guardia) => guardia.amount)).toEqual([840_000, 960_000, 840_000, 960_000]);
    expect(
      saved.every(
        (guardia) =>
          guardia.institutionId === institution.id &&
          guardia.tipo === 'cobertura' &&
          guardia.coberturaDe === 'Dra. Vera' &&
          guardia.institucionOriginalId === original.id,
      ),
    ).toBe(true);
  });

  it('preserves coverage when duplicating and clears its extra fields when edited to regular', async () => {
    const { store, institution, original } = await makeCoverageStore();
    const coverage = await store.saveGuardia(institution.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
    });

    const duplicateNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen
          duplicateFromId={coverage.id}
          initialDate="2026-12-01"
          onNavigate={duplicateNavigate}
        />
      </SunProvider>,
    );
    expect(screen.getByRole('button', { name: 'Cobertura' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByLabelText('A QUIÉN CUBRÍS')).toHaveValue('Dra. Vera');
    expect(screen.getByLabelText('INSTITUCIÓN DE LA TARIFA')).toHaveValue(original.id);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar igual' }));
    await waitFor(() => expect(duplicateNavigate).toHaveBeenCalledWith('calendario'));
    expect(await store.db.guardias.count()).toBe(2);
    cleanup();

    const editNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={coverage.id} onNavigate={editNavigate} />
      </SunProvider>,
    );
    expect(screen.getByLabelText('A QUIÉN CUBRÍS')).toHaveValue('Dra. Vera');
    expect(screen.getByLabelText('INSTITUCIÓN DE LA TARIFA')).toHaveValue(original.id);
    fireEvent.click(screen.getByRole('button', { name: 'Regular' }));
    expect(screen.queryByLabelText('A QUIÉN CUBRÍS')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar igual' }));
    await waitFor(() => expect(editNavigate).toHaveBeenCalledWith('calendario'));

    expect(await store.db.guardias.get(coverage.id)).toMatchObject({
      tipo: 'regular',
      coberturaDe: null,
      institucionOriginalId: null,
      amount: 600_000,
    });
    const duplicate = (await store.db.guardias.toArray()).find(
      (guardia) => guardia.id !== coverage.id,
    );
    expect(duplicate).toMatchObject({
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
      amount: 840_000,
    });
  });

  it('infers legacy coverage metadata when editing and duplicating without changing the rate', async () => {
    const { store, institution, original } = await makeCoverageStore();
    const legacy = await store.saveGuardia(institution.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      tipo: 'cobertura',
      coberturaDe: 'Dra. Legado',
      institucionOriginalId: original.id,
    });
    await store.db.guardias.update(legacy.id, { tipo: null });

    const duplicateNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen
          duplicateFromId={legacy.id}
          initialDate="2026-12-01"
          onNavigate={duplicateNavigate}
        />
      </SunProvider>,
    );
    expect(screen.getByRole('button', { name: 'Cobertura' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Regular' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByLabelText('A QUIÉN CUBRÍS')).toHaveValue('Dra. Legado');
    expect(screen.getByLabelText('INSTITUCIÓN DE LA TARIFA')).toHaveValue(original.id);
    const duplicateSave = screen.getByRole('button', { name: /^Guardar/ });
    expect(duplicateSave).toHaveTextContent('₲ 840.000');
    fireEvent.click(duplicateSave);
    fireEvent.click(screen.getByRole('button', { name: 'Continuar igual' }));
    await waitFor(() => expect(duplicateNavigate).toHaveBeenCalledWith('calendario'));
    const duplicate = (await store.db.guardias.toArray()).find(
      (guardia) => guardia.id !== legacy.id,
    );
    expect(duplicate).toMatchObject({
      tipo: 'cobertura',
      coberturaDe: 'Dra. Legado',
      institucionOriginalId: original.id,
      rate: 70_000,
      amount: 840_000,
    });
    cleanup();

    const editNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={legacy.id} onNavigate={editNavigate} />
      </SunProvider>,
    );
    expect(screen.getByRole('button', { name: 'Cobertura' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const editSave = screen.getByRole('button', { name: /^Guardar/ });
    expect(editSave).toHaveTextContent('₲ 840.000');
    fireEvent.click(editSave);
    fireEvent.click(screen.getByRole('button', { name: 'Continuar igual' }));
    await waitFor(() => expect(editNavigate).toHaveBeenCalledWith('calendario'));
    expect(await store.db.guardias.get(legacy.id)).toMatchObject({
      tipo: 'cobertura',
      coberturaDe: 'Dra. Legado',
      institucionOriginalId: original.id,
      rate: 70_000,
      amount: 840_000,
    });
  });

  it.each(['edit', 'duplicate'] as const)(
    'preserves legacy original institution without a colleague on %s',
    async (mode) => {
      const { store, institution, original } = await makeCoverageStore();
      const legacy = await store.saveGuardia(institution.id, {
        date: '2026-12-01',
        start: '07:00',
        end: '19:00',
        tipo: 'esporadica',
        institucionOriginalId: original.id,
      });
      await store.db.guardias.update(legacy.id, { tipo: null });
      await store.refresh();
      const onNavigate = vi.fn();
      render(
        <SunProvider store={store}>
          <RegistroScreen
            {...(mode === 'edit'
              ? { editGuardiaId: legacy.id }
              : { duplicateFromId: legacy.id, initialDate: '2026-12-01' })}
            onNavigate={onNavigate}
          />
        </SunProvider>,
      );
      expect(screen.getByRole('button', { name: 'Cobertura' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      expect(screen.getByRole('button', { name: 'Regular' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      const save = screen.getByRole('button', { name: /^Guardar/ });
      expect(save).toHaveTextContent('₲ 840.000');
      fireEvent.click(save);
      if (mode === 'duplicate')
        fireEvent.click(screen.getByRole('button', { name: 'Continuar igual' }));
      await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('calendario'));
      const saved =
        mode === 'edit'
          ? await store.db.guardias.get(legacy.id)
          : (await store.db.guardias.toArray()).find((g) => g.id !== legacy.id);
      expect(saved).toMatchObject({
        tipo: mode === 'edit' ? null : 'esporadica',
        coberturaDe: null,
        institucionOriginalId: original.id,
        rate: 70_000,
        amount: 840_000,
      });
    },
  );

  it('restores coverage fields from a pending draft and saves them after review', async () => {
    const { store, institution, original } = await makeCoverageStore();
    const draft = await stageRegistroSubmission(store.db, {
      idempotencyKey: 'coverage-review',
      institutionId: institution.id,
      dates: ['2026-12-01', '2026-12-02'],
      anchorDate: '2026-12-01',
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      bonificacion: 0,
      tipo: 'cobertura',
      coberturaDe: 'Dra. Vera',
      institucionOriginalId: original.id,
      note: '',
    });
    await markRegistroForReview(store.db, draft, ['cal.lockedHint']);
    const onNavigate = vi.fn();
    render(
      <SunProvider store={store}>
        <RegistroScreen onNavigate={onNavigate} />
      </SunProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Revisar borrador' }));
    expect(screen.getByLabelText('A QUIÉN CUBRÍS')).toHaveValue('Dra. Vera');
    expect(screen.getByLabelText('INSTITUCIÓN DE LA TARIFA')).toHaveValue(original.id);
    const save = screen.getByRole('button', { name: /^Guardar/ });
    expect(save).toHaveTextContent('₲ 1.680.000');
    fireEvent.click(save);

    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('calendario'));
    const saved = await store.db.guardias.toArray();
    expect(saved).toHaveLength(2);
    expect(
      saved.every(
        (guardia) =>
          guardia.tipo === 'cobertura' &&
          guardia.coberturaDe === 'Dra. Vera' &&
          guardia.institucionOriginalId === original.id &&
          guardia.amount === 840_000,
      ),
    ).toBe(true);
  });
});

it('offers keyboard selection for manual holiday choices on the first day of 2027', async () => {
  const { store } = await makeCoverageStore();
  render(
    <SunProvider store={store} remote={null}>
      <RegistroScreen initialDate="2027-01-01" onNavigate={() => {}} />
    </SunProvider>,
  );
  const ordinary = await screen.findByRole('radio', { name: 'No es feriado' });
  const holiday = screen.getByRole('radio', { name: 'Feriado' });
  expect(screen.queryByRole('radio', { name: 'Automático' })).toBeNull();
  expect(ordinary).toBeChecked();
  ordinary.focus();
  fireEvent.keyDown(ordinary, { key: 'ArrowRight' });
  expect(holiday).toHaveFocus();
  expect(holiday).toBeChecked();
  expect(holiday).toHaveStyle({ minHeight: '48px' });
  const announcement = screen.getByText(/Nuevo importe:/);
  expect(announcement).toHaveTextContent('960.000');
  const status = announcement.closest('[role=status]');
  expect(status).toHaveAttribute('aria-atomic', 'true');
  expect(status).toHaveAttribute('aria-live', 'assertive');
  expect(screen.getByTestId('selection-announcement')).toHaveAttribute('aria-live', 'off');
});
describe('região de status persistente do aviso de feriado', () => {
  const holiday = () =>
    createRecord({
      countryCode: 'PY' as const,
      date: '2026-12-09',
      name: 'Traslado',
      kind: 'decree' as const,
      previousDate: '2026-12-08',
    });

  it('mantém a região montada, vazia e oculta quando a tarifa está liberada', async () => {
    const { store } = await makeCoverageStore();
    render(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2026-12-07" onNavigate={() => {}} />
      </SunProvider>,
    );
    const status = await screen.findByTestId('tariff-announcement');
    expect(status).toHaveClass('sol-visually-hidden');
    expect(status).toHaveTextContent(/^$/);
  });

  it('adianta o aviso visual e cancela a fala se a data for desmarcada', async () => {
    const { store } = await makeCoverageStore();
    await store.db.holidays.put(holiday());
    await store.refresh();
    render(
      <SunProvider store={store}>
        <RegistroScreen initialDate="2026-12-07" onNavigate={() => {}} />
      </SunProvider>,
    );
    const save = await screen.findByRole('button', { name: /^Guardar/ });
    await waitFor(() => expect(save).toBeEnabled());
    const date = screen.getByRole('button', { name: /8 de diciembre de 2026/i });
    const status = screen.getByTestId('tariff-announcement');
    const warning = /traslado del feriado no está confirmado en mar 8 dic/i;
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'assertive');
    expect(status).toHaveAttribute('aria-atomic', 'true');

    vi.useFakeTimers();
    try {
      fireEvent.click(date);
      const visualWarning = screen.getByText(warning);
      expect(visualWarning.closest('[aria-live]')).toBeNull();
      expect(save).toBeDisabled();
      expect(screen.getByTestId('selection-announcement')).toHaveAttribute('aria-live', 'off');
      expect(status).toHaveTextContent(/^$/);

      act(() => vi.advanceTimersByTime(249));
      expect(status).toHaveTextContent(/^$/);
      fireEvent.click(date);
      act(() => vi.advanceTimersByTime(250));
      expect(save).toBeEnabled();
      expect(status).toHaveTextContent(/^$/);

      fireEvent.click(date);
      act(() => vi.advanceTimersByTime(250));
      expect(screen.getByTestId('tariff-announcement')).toBe(status);
      expect(status).toHaveClass('sol-visually-hidden');
      expect(status).toHaveTextContent(warning);

      fireEvent.click(date);
      expect(save).toBeEnabled();
      expect(screen.getByTestId('tariff-announcement')).toBe(status);
      expect(status).toHaveTextContent(/^$/);
      expect(screen.queryByText(warning)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('F4-1 na web: editar bloqueado', () => {
  it('abre a guardia de um lote cobrado travada na tela de registro e destrava ao desmarcar', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();
    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const guardia = await store.saveGuardia(ips.id, {
      date: '2026-11-03',
      start: '07:00',
      end: '19:00',
    });
    const cobro = await store.markBatchPaid(ips.id, '2026-11', { paidOn: '2026-12-02' });
    const locked = 'Lote cerrado. Para mover o editar, desmarcá el cobro en Finanzas.';

    render(
      <SunProvider store={store} auth={createFakeAuthController(authUser)}>
        <RegistroScreen editGuardiaId={guardia.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    await waitFor(() => expect(screen.getByText(locked)).toBeTruthy());
    expect(screen.getByText('Guardar guardia').closest('button')).toHaveProperty('disabled', true);

    await act(() => store.unmarkBatchPaid(cobro));
    await waitFor(() => expect(screen.queryByText(locked)).toBeNull());
    expect(screen.getByText('Guardar guardia').closest('button')).toHaveProperty('disabled', false);
  });
});
