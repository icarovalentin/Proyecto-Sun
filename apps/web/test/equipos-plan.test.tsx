import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createTranslator } from '@sun/i18n';
import { buildMonthGrid } from '../src/calendar/calendarModel';
import { calendarTeamShifts, withTeamShifts } from '../src/equipos/calendarTeamShifts';
import {
  classifyEquiposError,
  createSupabaseEquiposApi,
  type TeamPlanOffer,
} from '../src/equipos/equiposClient';
import { equiposErrorMessageKey, planQuote } from '../src/equipos/equiposModel';
import { TeamPlanSheet } from '../src/equipos/EquiposPanels';
import { parseMyTeamShifts } from '../src/equipos/useMyTeamShifts';

const OFFER: TeamPlanOffer = { currency: 'PYG', base: 500_000, perSeatMonth: 15_000, days: 365 };
const NOW = Date.parse('2026-12-10T00:00:00Z');
const SHIFT = {
  id: 's1',
  teamId: 't1',
  teamName: 'Urgencias Ingavi',
  role: 'Clínica',
  // 19:00 on 10/12 to 07:00 on 11/12 in Asunción.
  startsAt: '2026-12-10T22:00:00Z',
  endsAt: '2026-12-11T10:00:00Z',
  amount: 960_000,
};

describe('Equipos: plan de quien administra', () => {
  it('cobra la base anual más 15.000 por mes por cada persona', () => {
    expect(planQuote(OFFER, undefined, 10, NOW)).toMatchObject({ months: 12, total: 2_300_000 });
  });

  it('al sumar personas con el plan en curso cobra solo las nuevas por los meses que faltan', () => {
    const plan = { active: true, activeUntil: '2027-06-10T00:00:00Z', seats: 3, seatsUsed: 3 };
    expect(planQuote(OFFER, plan, 5, NOW)).toMatchObject({ base: 0, people: 2, months: 6 });
    // Same people, or close to the end: a full period again.
    expect(planQuote(OFFER, plan, 3, NOW).total).toBe(1_040_000);
    expect(planQuote(OFFER, plan, 5, Date.parse('2027-05-01T00:00:00Z')).base).toBe(500_000);
  });

  it('muestra el total y no ofrece pagar donde no se puede', () => {
    const t = createTranslator('PY');
    const props = { t, offer: OFFER, busy: false, error: null, onClose: () => {} };
    const plan = { active: false, activeUntil: null, seats: 0, seatsUsed: 0 };
    const app = renderToStaticMarkup(<TeamPlanSheet {...props} plan={plan} note="Pronto" />);
    expect(app).toContain(t.money(1_400_000));
    expect(app).not.toContain(t.t('equipos.planPayTransfer'));

    const web = { ...props, plan, offer: { ...OFFER, transferInfo: 'Banco X' }, onTransfer() {} };
    const ask = renderToStaticMarkup(<TeamPlanSheet {...web} />);
    expect(ask).toContain(t.t('equipos.planPayTransfer'));
    expect(ask).not.toContain('Banco X');

    const order = { code: 'SUN-1A2B3C4D', amount: 860_000, seats: 3, method: 'transfer' };
    const waiting = renderToStaticMarkup(<TeamPlanSheet {...web} order={order} />);
    expect(waiting).toContain('SUN-1A2B3C4D');
    expect(waiting).toContain('Banco X');
    expect(waiting).toContain(t.money(860_000));
  });

  it('explica los rechazos del servidor por falta de plan o de lugares', () => {
    for (const [code, key] of [
      ['PLAN_REQUIRED', 'equipos.err.planRequired'],
      ['SEATS_FULL', 'equipos.err.seatsFull'],
    ] as const) {
      const err = classifyEquiposError({ message: code, code: 'P0001' });
      expect(err.code).toBe(code);
      expect(equiposErrorMessageKey(err.code)).toBe(key);
    }
  });

  it('manda la gestión de miembros a su propia función', async () => {
    const rpc = vi.fn(async () => ({ data: {}, error: null }));
    const api = createSupabaseEquiposApi({ rpc } as unknown as SupabaseClient);
    await api.action('leave_team', { requestId: 'r', teamId: 't' });
    expect(rpc).toHaveBeenCalledWith('sun_team_manage', expect.anything());
  });
});

describe('Equipos: mis guardias en el calendario personal', () => {
  const grid = () =>
    buildMonthGrid({
      period: '2026-12',
      guardias: [],
      institutionsById: new Map(),
      cobros: [],
      today: '2026-12-03',
      holidays: () => null,
      filterInstitutionId: null,
    });

  it('pinta la mitad correcta del día de inicio sin crear guardias propias', () => {
    const cells = withTeamShifts(grid(), calendarTeamShifts([SHIFT]));
    const day = cells.find((c) => c.date === '2026-12-10')!;
    expect(day.bottomInstitutions).toMatchObject([{ name: 'Urgencias Ingavi', count: 1 }]);
    expect(day.topInstitutions).toHaveLength(0);
    expect(day.nocturnas).toHaveLength(0);
    expect(cells.find((c) => c.date === '2026-12-11')!.bottomInstitutions).toHaveLength(0);
  });

  it('descarta datos que no tienen la forma esperada', () => {
    expect(parseMyTeamShifts([SHIFT, { id: 'x' }, null])).toEqual([SHIFT]);
    expect(parseMyTeamShifts('nada')).toEqual([]);
  });
});
