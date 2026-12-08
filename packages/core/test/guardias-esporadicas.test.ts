import { describe, it, expect } from 'vitest';
import type { Institution, Guardia } from '../src/schema';
import {
  guardiaTipo,
  isCobertura,
  normalizeCoberturaDe,
  findPricingInstitution,
  createGuardia,
  create24h,
  snapshotV5,
  createGuardiaV5,
  rescheduleGuardiaV5,
} from '../src/guardias';
import { systemClock, randomIds } from '../src/schema';
import type { ValidatedCalendar, HolidayRow, GuardiaInput, GuardiaTipo } from '../src/types';

const MOCK_INSTITUTION: Pick<Institution, 'id' | 'rates' | 'times'> = {
  id: 'inst-1',
  rates: {
    diurna: { semana: 50000, finde: 60000, feriado: 70000 },
    nocturna: { semana: 60000, finde: 70000, feriado: 80000 },
  },
  times: { diurna: { start: '07:00', end: '19:00' }, nocturna: { start: '19:00', end: '07:00' } },
};

const MOCK_OTHER_INST: Pick<Institution, 'id' | 'rates'> = {
  id: 'inst-2',
  rates: {
    diurna: { semana: 80000, finde: 90000, feriado: 100000 },
    nocturna: { semana: 90000, finde: 100000, feriado: 110000 },
  },
};

const MOCK_CALENDAR: ValidatedCalendar = {
  id: 'cal-1',
  userId: 'user-1',
  version: '2026-PY-v1',
  year: 2026,
  country: 'PY',
  entries: [{ date: '2026-05-01', name: 'Día del Trabajador', kind: 'fixed' }],
  isComplete: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  deletedAt: null,
};

const MOCK_HOLIDAYS: readonly HolidayRow[] = [
  { countryCode: 'PY', date: '2026-05-01', name: 'Día del Trabajador', kind: 'fixed' },
];

const MOCK_CTX = {
  holidays: (d: string) => (d === '2026-05-01' ? 'Día del Trabajador' : null),
  weekendDays: [0, 6] as const,
};

function makeGuardia(overrides: Partial<GuardiaInput> = {}): Guardia {
  return createGuardia(
    MOCK_INSTITUTION,
    { date: '2026-05-02', start: '07:00', end: '19:00', ...overrides },
    MOCK_CTX,
    systemClock,
    randomIds,
  );
}

describe('guardias esporádicas: tipos e normalização', () => {
  it('guardiaTipo: ausente/null/empty → regular', () => {
    expect(guardiaTipo({})).toBe('regular');
    expect(guardiaTipo({ tipo: null })).toBe('regular');
    expect(guardiaTipo({ tipo: undefined })).toBe('regular');
  });

  it('guardiaTipo: valores válidos passam', () => {
    expect(guardiaTipo({ tipo: 'regular' })).toBe('regular');
    expect(guardiaTipo({ tipo: 'esporadica' })).toBe('esporadica');
    expect(guardiaTipo({ tipo: 'cobertura' })).toBe('cobertura');
  });

  it('guardiaTipo: valor inválido → regular (fail-closed)', () => {
    expect(guardiaTipo({ tipo: 'invalido' as GuardiaTipo | null | undefined })).toBe('regular');
    expect(guardiaTipo({ tipo: '' as GuardiaTipo | null | undefined })).toBe('regular');
  });

  it('isCobertura: true para esporadica e cobertura', () => {
    expect(isCobertura({ tipo: 'regular' })).toBe(false);
    expect(isCobertura({ tipo: 'esporadica' })).toBe(true);
    expect(isCobertura({ tipo: 'cobertura' })).toBe(true);
  });

  it('normalizeCoberturaDe: trim e null para vazio', () => {
    expect(normalizeCoberturaDe(' Dr. Javier ')).toBe('Dr. Javier');
    expect(normalizeCoberturaDe('')).toBe(null);
    expect(normalizeCoberturaDe(null)).toBe(null);
    expect(normalizeCoberturaDe(undefined)).toBe(null);
  });
});

describe('findPricingInstitution', () => {
  it('retorna target quando id não informado', () => {
    expect(findPricingInstitution(MOCK_INSTITUTION, [], null)).toBe(MOCK_INSTITUTION);
    expect(findPricingInstitution(MOCK_INSTITUTION, [], undefined)).toBe(MOCK_INSTITUTION);
  });

  it('retorna target quando id é o mesmo', () => {
    expect(findPricingInstitution(MOCK_INSTITUTION, [MOCK_OTHER_INST], 'inst-1')).toBe(
      MOCK_INSTITUTION,
    );
  });

  it('retorna outra instituição quando id conhecido', () => {
    expect(findPricingInstitution(MOCK_INSTITUTION, [MOCK_OTHER_INST], 'inst-2')).toBe(
      MOCK_OTHER_INST,
    );
  });

  it('retorna null quando id desconhecido', () => {
    expect(findPricingInstitution(MOCK_INSTITUTION, [MOCK_OTHER_INST], 'inst-999')).toBeNull();
  });
});

describe('createGuardia com campos esporádicos', () => {
  it('cria regular sem campos extras', () => {
    const g = makeGuardia();
    expect(g.tipo).toBe('regular');
    expect(g.coberturaDe).toBeNull();
    expect(g.institucionOriginalId).toBeNull();
  });

  it('cria esporadica com tipo', () => {
    const g = makeGuardia({ tipo: 'esporadica' });
    expect(g.tipo).toBe('esporadica');
  });

  it('cria cobertura com coberturaDe e institucionOriginalId', () => {
    const g = makeGuardia({
      tipo: 'cobertura',
      coberturaDe: ' Dr. Javier ',
      institucionOriginalId: 'inst-2',
    });
    expect(g.tipo).toBe('cobertura');
    expect(g.coberturaDe).toBe('Dr. Javier');
    expect(g.institucionOriginalId).toBe('inst-2');
  });

  it('cobertura sem coberturaDe normaliza para null (validação posterior bloqueia)', () => {
    const g = makeGuardia({ tipo: 'cobertura', coberturaDe: '' });
    expect(g.coberturaDe).toBeNull();
  });
});

describe('create24h propaga campos esporádicos para ambas guardias', () => {
  it('regular por padrão', () => {
    const [a, b] = create24h(MOCK_INSTITUTION, '2026-05-02', MOCK_CTX);
    expect(a.tipo).toBe('regular');
    expect(b.tipo).toBe('regular');
  });

  it('esporadica/cobertura propagam para ambas', () => {
    const [a, b] = create24h(
      MOCK_INSTITUTION,
      '2026-05-02',
      MOCK_CTX,
      'diurna',
      systemClock,
      randomIds,
      {
        tipo: 'cobertura',
        coberturaDe: 'Dra. Ana',
        institucionOriginalId: 'inst-2',
      },
    );
    expect(a.tipo).toBe('cobertura');
    expect(a.coberturaDe).toBe('Dra. Ana');
    expect(a.institucionOriginalId).toBe('inst-2');
    expect(b.tipo).toBe('cobertura');
    expect(b.coberturaDe).toBe('Dra. Ana');
    expect(b.institucionOriginalId).toBe('inst-2');
  });
});

describe('snapshotV5: pricingInstitution substitui tarifas', () => {
  it('usa tarifas da instituição original quando fornecida', () => {
    const snap = snapshotV5({
      institution: MOCK_INSTITUTION,
      shift: { date: '2026-05-02', start: '07:00', end: '19:00' },
      holidayTable: MOCK_HOLIDAYS,
      validatedCalendar: MOCK_CALENDAR,
      manualAmount: undefined,
      country: 'PY',
      pricingInstitution: MOCK_OTHER_INST,
    });
    // 2026-05-02 is a Saturday → tipoDia = 'finde' → inst-2 diurna.finde = 90000, 12h = 1080000
    expect(snap.rate).toBe(90000);
    expect(snap.suggestedAmount).toBe(1080000);
  });

  it('usa tarifas da target quando pricingInstitution não fornecida', () => {
    const snap = snapshotV5({
      institution: MOCK_INSTITUTION,
      shift: { date: '2026-05-02', start: '07:00', end: '19:00' },
      holidayTable: MOCK_HOLIDAYS,
      validatedCalendar: MOCK_CALENDAR,
      manualAmount: undefined,
      country: 'PY',
    });
    // 2026-05-02 is a Saturday → tipoDia = 'finde' → inst-1 diurna.finde = 60000, 12h = 720000
    expect(snap.rate).toBe(60000);
    expect(snap.suggestedAmount).toBe(720000);
  });
});

describe('createGuardiaV5: cria cobertura precificada por outra instituição', () => {
  it('guarda pertence à targetInstitution mas usa rates da pricingInstitution', () => {
    const g = createGuardiaV5(
      MOCK_INSTITUTION,
      {
        date: '2026-05-02',
        start: '07:00',
        end: '19:00',
        tipo: 'cobertura',
        coberturaDe: 'Dr. X',
        institucionOriginalId: 'inst-2',
      },
      MOCK_HOLIDAYS,
      MOCK_CALENDAR,
      'PY',
      MOCK_OTHER_INST,
    );
    expect(g.institutionId).toBe('inst-1');
    // 2026-05-02 is a Saturday → tipoDia = 'finde' → inst-2 diurna.finde = 90000
    expect(g.rate).toBe(90000);
    expect(g.tipo).toBe('cobertura');
    expect(g.coberturaDe).toBe('Dr. X');
    expect(g.institucionOriginalId).toBe('inst-2');
  });
});

describe('rescheduleGuardiaV5 preserva campos esporádicos', () => {
  it('mantém tipo e coberturaDe ao reagendar', () => {
    const original = createGuardia(
      MOCK_INSTITUTION,
      {
        date: '2026-05-02',
        start: '07:00',
        end: '19:00',
        tipo: 'cobertura',
        coberturaDe: 'Dr. X',
        institucionOriginalId: 'inst-2',
      },
      MOCK_CTX,
    );

    const updated = rescheduleGuardiaV5(
      original,
      MOCK_INSTITUTION,
      { date: '2026-05-03', start: '19:00', end: '07:00' },
      MOCK_HOLIDAYS,
      MOCK_CALENDAR,
      'PY',
      systemClock,
    );

    expect(updated.tipo).toBe('cobertura');
    expect(updated.coberturaDe).toBe('Dr. X');
    expect(updated.institucionOriginalId).toBe('inst-2');
    expect(updated.date).toBe('2026-05-03');
    expect(updated.start).toBe('19:00');
  });
});
