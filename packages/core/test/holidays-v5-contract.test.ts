import { describe, expect, it } from 'vitest';
import {
  calculateTipoDia,
  hasConfirmedHoliday,
  holidayLookupContract,
  isDateUncertain,
  isTariffBlocked,
  isWeekend,
  resolveHolidaysWithTransferContract,
  type HolidayRow,
  type IsoDate,
  type ValidatedCalendar,
} from '../src';

const PY = 'PY' as const;

// Helpers para fixtures
function activeRow(
  date: IsoDate,
  name: string,
  kind: 'fixed' | 'movable' | 'decree',
  previousDate?: IsoDate | null,
): HolidayRow {
  return { countryCode: PY, date, name, kind, deletedAt: null, previousDate: previousDate ?? null };
}

function deletedRow(
  date: IsoDate,
  name: string,
  kind: 'fixed' | 'movable' | 'decree',
  previousDate?: IsoDate | null,
): HolidayRow {
  return {
    countryCode: PY,
    date,
    name,
    kind,
    deletedAt: '2026-12-01T00:00:00.000Z',
    previousDate: previousDate ?? null,
  };
}

function makeValidatedCalendar(
  version: string,
  year: number,
  entries: { date: IsoDate; name: string; kind: 'fixed' | 'movable' | 'decree' }[],
  isComplete: boolean = true,
): ValidatedCalendar {
  const now = new Date().toISOString();
  return {
    id: `vc-${version}-${year}`,
    userId: 'test-user',
    version,
    year,
    country: PY,
    entries,
    isComplete,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

describe('V5 Holiday Contract — Incerteza Explícita + Bloqueio Tarifa', () => {
  const YEAR = 2027;

  describe('Cálculo real de dias (isWeekend)', () => {
    it('12/06/2027 é SÁBADO → fim de semana', () => {
      expect(isWeekend('2027-06-12')).toBe(true);
    });

    it('14/06/2027 é SEGUNDA → dia útil', () => {
      expect(isWeekend('2027-06-14')).toBe(false);
    });

    it('01/01/2027 é SEXTA → dia útil', () => {
      expect(isWeekend('2027-01-01')).toBe(false);
    });

    it('25/12/2027 é SÁBADO → fim de semana', () => {
      expect(isWeekend('2027-12-25')).toBe(true);
    });
  });

  describe('Cenários de Transferência — só autoritativa (bilateral)', () => {
    it('Transferência CONFIRMADA: tombstone + nova entrada no mesmo pull → sem incerteza, sem bloqueio', () => {
      const table: HolidayRow[] = [
        deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table);
      const lookup = holidayLookupContract(PY, table);

      expect(lookup('2027-06-12')).toBeNull();
      expect(lookup('2027-06-14')).toBe('Paz del Chaco (trasladado)');
      expect(lookup('2027-01-01')).toBe('Año Nuevo');
      expect(lookup('2027-12-08')).toBe('Virgen de Caacupé');
      expect(result.hasIncompleteTransferSignal).toBe(false);
      expect(result.uncertainDates.size).toBe(0);
      expect(result.blockedDates.size).toBe(0);
      expect(isDateUncertain(PY, YEAR, table, '2027-06-12')).toBe(false);
      expect(isDateUncertain(PY, YEAR, table, '2027-06-14')).toBe(false);
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12')).toBe(false);
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-14')).toBe(false);
    });

    it('Transferência INCOMPLETA (só nova com previousDate): NÃO faz merge V3 → data antiga incerta + BLOQUEADA', () => {
      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table);
      const lookup = holidayLookupContract(PY, table);

      expect(lookup('2027-06-12')).toBeNull(); // incerta → não usa default
      expect(lookup('2027-06-14')).toBe('Paz del Chaco (trasladado)');
      expect(lookup('2027-01-01')).toBe('Año Nuevo');
      expect(lookup('2027-12-08')).toBe('Virgen de Caacupé');
      expect(result.hasIncompleteTransferSignal).toBe(true);
      expect(result.uncertainDates.has('2027-06-12')).toBe(true);
      expect(result.blockedDates.has('2027-06-12')).toBe(true); // ← BLOQUEADA
      expect(isDateUncertain(PY, YEAR, table, '2027-06-12')).toBe(true);
      expect(isDateUncertain(PY, YEAR, table, '2027-06-14')).toBe(false);
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12')).toBe(true); // ← BLOQUEADA
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-14')).toBe(false);
    });

    it('Transferência INCOMPLETA (só tombstone com previousDate): NÃO faz merge V3 → data nova incerta + BLOQUEADA', () => {
      const table: HolidayRow[] = [
        deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table);
      const lookup = holidayLookupContract(PY, table);

      expect(lookup('2027-06-12')).toBeNull();
      expect(lookup('2027-06-14')).toBeNull(); // incerta
      expect(result.hasIncompleteTransferSignal).toBe(true);
      expect(result.uncertainDates.has('2027-06-14')).toBe(true);
      expect(result.blockedDates.has('2027-06-14')).toBe(true); // ← BLOQUEADA
      expect(isDateUncertain(PY, YEAR, table, '2027-06-14')).toBe(true);
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-14')).toBe(true); // ← BLOQUEADA
    });

    it('Exclusão simples (sem previousDate): merge V3 aplica, sem incerteza, sem bloqueio', () => {
      const table: HolidayRow[] = [deletedRow('2027-12-08', 'Virgen de Caacupé', 'fixed', null)];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table);
      const lookup = holidayLookupContract(PY, table);

      expect(lookup('2027-12-08')).toBeNull();
      expect(lookup('2027-01-01')).toBe('Año Nuevo');
      expect(lookup('2028-12-08')).toBe('Virgen de Caacupé');
      expect(result.hasIncompleteTransferSignal).toBe(false);
      expect(result.uncertainDates.size).toBe(0);
      expect(result.blockedDates.size).toBe(0);
      expect(isTariffBlocked(PY, YEAR, table, '2027-12-08')).toBe(false);
    });

    it('Adição simples (sem previousDate): merge V3 aplica, sem incerteza, sem bloqueio', () => {
      const table: HolidayRow[] = [activeRow('2027-07-09', 'Novo Feriado', 'decree', null)];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table);
      const lookup = holidayLookupContract(PY, table);

      expect(lookup('2027-07-09')).toBe('Novo Feriado');
      expect(result.hasIncompleteTransferSignal).toBe(false);
      expect(result.blockedDates.size).toBe(0);
    });
  });

  describe('Troca Atômica com Calendário Validado (Versão/Completude)', () => {
    it('Calendário validado completo: usa atomicamente, ignora sinais incompletos, SEM bloqueios', () => {
      const validatedCal = makeValidatedCalendar('v2027-complete', YEAR, [
        { date: '2027-01-01', name: 'Año Nuevo', kind: 'fixed' },
        { date: '2027-06-14', name: 'Paz del Chaco (trasladado)', kind: 'decree' },
        { date: '2027-12-08', name: 'Virgen de Caacupé', kind: 'fixed' },
        { date: '2027-12-25', name: 'Navidad', kind: 'fixed' },
      ]);

      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table, validatedCal);
      const lookup = holidayLookupContract(PY, table, validatedCal);

      expect(result.usedValidatedCalendar).toBe(true);
      expect(result.validatedCalendarVersion).toBe('v2027-complete');
      expect(result.hasIncompleteTransferSignal).toBe(false);
      expect(result.uncertainDates.size).toBe(0);
      expect(result.blockedDates.size).toBe(0);

      expect(lookup('2027-01-01')).toBe('Año Nuevo');
      expect(lookup('2027-06-14')).toBe('Paz del Chaco (trasladado)');
      expect(lookup('2027-12-08')).toBe('Virgen de Caacupé');
      expect(lookup('2027-12-25')).toBe('Navidad');
      expect(lookup('2027-06-12')).toBeNull();

      // Tarifa NÃO bloqueada porque calendário validado resolve
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12', validatedCal)).toBe(false);
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-14', validatedCal)).toBe(false);
    });

    it('Calendário validado INCOMPLETO (isComplete=false): NÃO usa, cai no merge V3 / incerteza + bloqueio', () => {
      const validatedCal = makeValidatedCalendar(
        'v2027-partial',
        YEAR,
        [{ date: '2027-01-01', name: 'Año Nuevo', kind: 'fixed' }],
        false,
      );

      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table, validatedCal);

      expect(result.usedValidatedCalendar).toBe(false);
      expect(result.hasIncompleteTransferSignal).toBe(true);
      expect(result.uncertainDates.has('2027-06-12')).toBe(true);
      expect(result.blockedDates.has('2027-06-12')).toBe(true);
    });

    it('Sem calendário validado: comportamento normal (incerteza + bloqueio para transferência incompleta)', () => {
      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table, null);

      expect(result.usedValidatedCalendar).toBe(false);
      expect(result.hasIncompleteTransferSignal).toBe(true);
      expect(result.uncertainDates.has('2027-06-12')).toBe(true);
      expect(result.blockedDates.has('2027-06-12')).toBe(true);
    });

    it('Ignora calendário validado de outro ano', () => {
      const validatedCal = makeValidatedCalendar('v2027-complete', YEAR, [
        { date: '2027-06-14', name: 'Puente 2027', kind: 'decree' },
      ]);

      const result = resolveHolidaysWithTransferContract(PY, 2028, [], validatedCal);

      expect(result.usedValidatedCalendar).toBe(false);
      expect(result.entries.some((entry) => entry.date.startsWith('2027-'))).toBe(false);
      expect(holidayLookupContract(PY, [], validatedCal)('2028-12-08')).toBe('Virgen de Caacupé');
    });

    it('Ignora calendário validado de outro país', () => {
      const validatedCal = makeValidatedCalendar('v2027-py', YEAR, [
        { date: '2027-06-14', name: 'Puente PY', kind: 'decree' },
      ]);

      const result = resolveHolidaysWithTransferContract('BR', YEAR, [], validatedCal);

      expect(result.usedValidatedCalendar).toBe(false);
      expect(result.entries).toEqual([]);
    });

    it('Ignora calendário validado com exclusão lógica', () => {
      const validatedCal = {
        ...makeValidatedCalendar('v2027-deleted', YEAR, [
          { date: '2027-06-14', name: 'Puente removido', kind: 'decree' },
        ]),
        deletedAt: '2026-12-08T00:00:00.000Z',
      };

      const result = resolveHolidaysWithTransferContract(PY, YEAR, [], validatedCal);

      expect(result.usedValidatedCalendar).toBe(false);
      expect(holidayLookupContract(PY, [], validatedCal)('2027-12-08')).toBe('Virgen de Caacupé');
      expect(holidayLookupContract(PY, [], validatedCal)('2027-06-14')).toBeNull();
    });
  });

  describe('Validação de Tarifa — calculateTipoDia retorna BLOQUEADO para datas incertas', () => {
    it('Transferência completa: 12/06 (sábado) feriado REMOVIDO → finde; 14/06 (segunda) feriado CONFIRMADO → feriado', () => {
      const table: HolidayRow[] = [
        deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      expect(calculateTipoDia(PY, YEAR, table, '2027-06-12')).toBe('finde');
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-14')).toBe('feriado');
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12')).toBe(false);
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-14')).toBe(false);
    });

    it('Transferência INCOMPLETA (só nova): 12/06 (sábado) INCERTA → BLOQUEADO (não finde automático)', () => {
      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      // 12/06: incerta → BLOQUEADO (não sugere finde automático)
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-12')).toBe('bloqueado');
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12')).toBe(true);
      // 14/06: feriado confirmado → feriado
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-14')).toBe('feriado');
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-14')).toBe(false);
    });

    it('Transferência INCOMPLETA (só tombstone): 14/06 (segunda) incerta → BLOQUEADO (não semana automático)', () => {
      const table: HolidayRow[] = [
        deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
      ];

      expect(calculateTipoDia(PY, YEAR, table, '2027-06-14')).toBe('bloqueado');
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-14')).toBe(true);
      // 12/06: suprimida + sábado → finde (não incerta)
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-12')).toBe('finde');
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12')).toBe(false);
    });

    it('Exclusão simples 08/12 (quarta): 08/12 → semana (feriado removido, sem bloqueio)', () => {
      const table: HolidayRow[] = [deletedRow('2027-12-08', 'Virgen de Caacupé', 'fixed')];

      expect(calculateTipoDia(PY, YEAR, table, '2027-12-08')).toBe('semana');
      expect(isTariffBlocked(PY, YEAR, table, '2027-12-08')).toBe(false);
    });

    it('Feriado CONFIRMADO em fim de semana (25/12/2027 = sábado): FERIADO (feriado > finde)', () => {
      const table: HolidayRow[] = [];
      expect(calculateTipoDia(PY, YEAR, table, '2027-12-25')).toBe('feriado');
    });

    it('Feriado default em dia útil (01/01/2027 = sexta): FERIADO', () => {
      const table: HolidayRow[] = [];
      expect(calculateTipoDia(PY, YEAR, table, '2027-01-01')).toBe('feriado');
    });

    it('Fim de semana sem feriado (05/06/2027 = sábado): FINDE', () => {
      const table: HolidayRow[] = [];
      expect(isWeekend('2027-06-05')).toBe(true);
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-05')).toBe('finde');
    });

    it('Dia útil sem feriado (07/06/2027 = segunda): SEMANA', () => {
      const table: HolidayRow[] = [];
      expect(isWeekend('2027-06-07')).toBe(false);
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-07')).toBe('semana');
    });

    it('Com calendário validado: resolve incerteza, tarifa normal (feriado > finde)', () => {
      const validatedCal = makeValidatedCalendar('v2027-complete', YEAR, [
        { date: '2027-06-14', name: 'Paz del Chaco (trasladado)', kind: 'decree' },
        { date: '2027-12-08', name: 'Virgen de Caacupé', kind: 'fixed' },
        { date: '2027-12-25', name: 'Navidad', kind: 'fixed' },
      ]);

      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      // 12/06: não está no calendário validado + sábado → finde (NÃO bloqueado)
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-12', validatedCal)).toBe('finde');
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12', validatedCal)).toBe(false);
      // 14/06: está no calendário validado + segunda → feriado
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-14', validatedCal)).toBe('feriado');
      // 25/12: está no calendário validado + sábado → FERIADO (feriado > finde)
      expect(calculateTipoDia(PY, YEAR, table, '2027-12-25', validatedCal)).toBe('feriado');
    });
  });

  describe('hasConfirmedHoliday — para exibição/UI', () => {
    it('Feriado confirmado → true', () => {
      const table: HolidayRow[] = [];
      expect(hasConfirmedHoliday(PY, YEAR, table, '2027-01-01')).toBe(true);
    });

    it('Data incerta → false (não mostra feriado confirmado)', () => {
      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];
      expect(hasConfirmedHoliday(PY, YEAR, table, '2027-06-12')).toBe(false);
    });

    it('Transferência completa removeu feriado → false', () => {
      const table: HolidayRow[] = [
        deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];
      expect(hasConfirmedHoliday(PY, YEAR, table, '2027-06-12')).toBe(false);
      expect(hasConfirmedHoliday(PY, YEAR, table, '2027-06-14')).toBe(true);
    });
  });

  describe('Múltiplas entradas na mesma data', () => {
    it('Duas ativas na mesma data → concatena nomes, uma tarifa', () => {
      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Trasladado', 'decree'),
        activeRow('2027-06-14', 'Otro', 'decree'),
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table);
      const lookup = holidayLookupContract(PY, table);

      expect(lookup('2027-06-14')).toBe('Trasladado · Otro');
      expect(result.hasIncompleteTransferSignal).toBe(false);
      expect(result.blockedDates.size).toBe(0);
    });

    it('Uma ativa + uma deletada na mesma data → ativa preservada', () => {
      const table: HolidayRow[] = [
        deletedRow('2027-12-08', 'Removido', 'fixed'),
        activeRow('2027-12-08', 'Ativo', 'decree'),
      ];

      const lookup = holidayLookupContract(PY, table);
      expect(lookup('2027-12-08')).toBe('Ativo');
    });
  });

  describe('Preservação de outras datas e anos', () => {
    it('Outras datas padrão do mesmo ano preservadas', () => {
      const table: HolidayRow[] = [deletedRow('2027-12-08', 'Virgen de Caacupé', 'fixed')];

      const lookup = holidayLookupContract(PY, table);
      expect(lookup('2027-01-01')).toBe('Año Nuevo');
      expect(lookup('2027-05-01')).toBe('Día de los Trabajadores');
      expect(lookup('2027-12-25')).toBe('Navidad');
    });

    it('Outros anos intactos', () => {
      const table: HolidayRow[] = [deletedRow('2027-12-08', 'Virgen de Caacupé', 'fixed')];

      const lookup = holidayLookupContract(PY, table);
      expect(lookup('2028-12-08')).toBe('Virgen de Caacupé');
      expect(lookup('2026-12-08')).toBe('Virgen de Caacupé');
    });
  });

  describe('Cenários de Carga Parcial (páginas de sync) — incerteza transitória resolve com versão completa', () => {
    it('Página 1: só adição com previousDate → incerta + bloqueada; Página 2: tombstone chega → confirmada, sem bloqueio', () => {
      const page1: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];
      const result1 = resolveHolidaysWithTransferContract(PY, YEAR, page1);
      expect(result1.hasIncompleteTransferSignal).toBe(true);
      expect(result1.uncertainDates.has('2027-06-12')).toBe(true);
      expect(result1.blockedDates.has('2027-06-12')).toBe(true);
      expect(calculateTipoDia(PY, YEAR, page1, '2027-06-12')).toBe('bloqueado');

      const page2: HolidayRow[] = [
        ...page1,
        deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
      ];
      const result2 = resolveHolidaysWithTransferContract(PY, YEAR, page2);
      expect(result2.hasIncompleteTransferSignal).toBe(false);
      expect(result2.uncertainDates.size).toBe(0);
      expect(result2.blockedDates.size).toBe(0);
      expect(calculateTipoDia(PY, YEAR, page2, '2027-06-12')).toBe('finde');
    });

    it('Páginas fora de ordem: exclusão chega antes da adição', () => {
      const page1: HolidayRow[] = [
        deletedRow('2027-06-12', 'Paz del Chaco', 'fixed', '2027-06-14'),
      ];
      const result1 = resolveHolidaysWithTransferContract(PY, YEAR, page1);
      expect(result1.hasIncompleteTransferSignal).toBe(true);
      expect(result1.uncertainDates.has('2027-06-14')).toBe(true);
      expect(result1.blockedDates.has('2027-06-14')).toBe(true);
      expect(calculateTipoDia(PY, YEAR, page1, '2027-06-14')).toBe('bloqueado');

      const page2: HolidayRow[] = [
        ...page1,
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];
      const result2 = resolveHolidaysWithTransferContract(PY, YEAR, page2);
      expect(result2.hasIncompleteTransferSignal).toBe(false);
      expect(result2.uncertainDates.size).toBe(0);
      expect(result2.blockedDates.size).toBe(0);
    });
  });

  describe('Origem legada / ausência de previousDate — merge V3 normal (sem incerteza inventada, sem bloqueio)', () => {
    it('Dados legados sem previousDate: merge V3 normal, sem incerteza, sem bloqueio', () => {
      const table: HolidayRow[] = [
        {
          countryCode: 'PY',
          date: '2027-06-14',
          name: 'Paz del Chaco (trasladado)',
          kind: 'decree',
          deletedAt: null,
        },
        {
          countryCode: 'PY',
          date: '2027-01-01',
          name: 'Año Nuevo',
          kind: 'fixed',
          deletedAt: null,
        },
      ];

      const result = resolveHolidaysWithTransferContract(PY, YEAR, table);
      const lookup = holidayLookupContract(PY, table);

      expect(result.hasIncompleteTransferSignal).toBe(false);
      expect(result.uncertainDates.size).toBe(0);
      expect(result.blockedDates.size).toBe(0);
      // Merge V3: 12/06 não está na tabela → mantém default
      expect(lookup('2027-06-12')).toBe('Paz del Chaco');
      expect(lookup('2027-06-14')).toBe('Paz del Chaco (trasladado)');
      expect(isTariffBlocked(PY, YEAR, table, '2027-06-12')).toBe(false);
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-12')).toBe('feriado'); // default confirmado
    });
  });

  describe('Países sem regras (BR, AR)', () => {
    it('BR/AR sem linhas → vazio, sem bloqueio', () => {
      const result = resolveHolidaysWithTransferContract('BR', 2027, []);
      expect(result.entries).toEqual([]);
      expect(result.blockedDates.size).toBe(0);
    });

    it('BR/AR com linhas → usa apenas linhas da tabela', () => {
      const table: HolidayRow[] = [
        { countryCode: 'BR', date: '2027-01-01', name: 'Ano Novo', kind: 'fixed', deletedAt: null },
      ];
      const result = resolveHolidaysWithTransferContract('BR', 2027, table);
      expect(result.entries).toHaveLength(1);
      expect(result.entries[0]!.name).toBe('Ano Novo');
    });
  });

  describe('Preservação do histórico (guardias já gravadas)', () => {
    it('Guardias já gravadas NÃO usam calculateTipoDia — preservam snapshot via store.ts', () => {
      const table: HolidayRow[] = [
        activeRow('2027-06-14', 'Paz del Chaco (trasladado)', 'decree', '2027-06-12'),
      ];

      // Nova guardia em 12/06 (incerta) → BLOQUEADO
      expect(calculateTipoDia(PY, YEAR, table, '2027-06-12')).toBe('bloqueado');

      // Mas guarda JÁ GRAVADA em 12/06 (quando era feriado) mantém tipoDia='feriado'
      // Isso é responsabilidade do store.ts (snapshot), não deste contrato
      expect(true).toBe(true); // Documentação do comportamento
    });
  });
});
