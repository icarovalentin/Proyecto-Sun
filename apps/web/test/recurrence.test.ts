import { describe, expect, it } from 'vitest';
import type { Guardia, InstitutionTimes } from '@sun/core';
import {
  detectRecurringConflicts,
  generateRecurringDates,
  recurringShiftRanges,
  validateRecurringRule,
} from '../src/guardias/recurrenceModel';

const TIMES: InstitutionTimes = {
  diurna: { start: '07:00', end: '19:00' },
  nocturna: { start: '19:00', end: '07:00' },
};

const existing = (overrides: Partial<Guardia>): Guardia => ({
  id: 'existing-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  institutionId: 'ips',
  date: '2026-01-05',
  start: '07:00',
  end: '19:00',
  jornada: 'diurna',
  tipoDia: 'semana',
  holidayName: null,
  hours: 12,
  rate: 100,
  suggestedAmount: 100,
  amount: 100,
  amountIsManual: false,
  note: '',
  ...overrides,
});

describe('V12-2 recurring series model', () => {
  it('generates weekly and biweekly civil dates from selected weekdays', () => {
    expect(
      generateRecurringDates({
        startDate: '2026-01-05',
        frequency: 'weekly',
        weekdays: [1, 3],
        end: { kind: 'count', value: 5 },
      }),
    ).toEqual(['2026-01-05', '2026-01-07', '2026-01-12', '2026-01-14', '2026-01-19']);

    expect(
      generateRecurringDates({
        startDate: '2026-01-05',
        frequency: 'biweekly',
        weekdays: [1],
        end: { kind: 'count', value: 3 },
      }),
    ).toEqual(['2026-01-05', '2026-01-19', '2026-02-02']);
  });

  it('generates monthly occurrences on the anchor day and skips impossible month days', () => {
    expect(
      generateRecurringDates({
        startDate: '2026-01-31',
        frequency: 'monthly',
        end: { kind: 'date', value: '2026-04-30' },
      }),
    ).toEqual(['2026-01-31', '2026-03-31']);
  });

  it('supports custom week intervals and optional month-end clamping with a horizon', () => {
    expect(
      generateRecurringDates(
        {
          startDate: '2026-12-15',
          frequency: 'custom_weeks',
          intervalWeeks: 3,
          weekdays: [2],
          end: { kind: 'count', value: 3 },
        },
        '2027-01-15',
      ),
    ).toEqual(['2026-12-15', '2027-01-05']);
    expect(
      generateRecurringDates({
        startDate: '2026-01-31',
        frequency: 'monthly',
        clampEndOfMonth: true,
        end: { kind: 'count', value: 4 },
      }),
    ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('validates count, date and weekday boundaries', () => {
    expect(
      validateRecurringRule({
        startDate: '2026-01-05',
        frequency: 'weekly',
        weekdays: [7],
        end: { kind: 'count', value: 0 },
      }),
    ).toEqual(['weekdayInvalid', 'countInvalid']);
    expect(
      validateRecurringRule({
        startDate: '2026-02-01',
        frequency: 'monthly',
        dayOfMonth: 31,
        end: { kind: 'date', value: '2026-01-31' },
      }),
    ).toEqual(['endBeforeStart']);
  });

  it('expands 24h occurrences into two civil shift ranges', () => {
    expect(
      recurringShiftRanges(['2026-01-05'], {
        blockMode: '24h',
        startWith24: 'nocturna',
        start: '19:00',
        end: '07:00',
        times: TIMES,
      }),
    ).toEqual([
      { occurrenceDate: '2026-01-05', date: '2026-01-05', start: '19:00', end: '07:00' },
      { occurrenceDate: '2026-01-05', date: '2026-01-06', start: '07:00', end: '19:00' },
    ]);
  });

  it('reports existing overlap and same-day conflicts deterministically', () => {
    const conflicts = detectRecurringConflicts(
      [
        { occurrenceDate: '2026-01-05', date: '2026-01-05', start: '07:00', end: '19:00' },
        { occurrenceDate: '2026-01-06', date: '2026-01-06', start: '08:00', end: '12:00' },
      ],
      [
        existing({ id: 'same-day', date: '2026-01-06', start: '19:00', end: '21:00' }),
        existing({ id: 'overlap', date: '2026-01-05', start: '18:00', end: '23:00' }),
      ],
    );
    expect(conflicts.map(({ existingId, level }) => [existingId, level])).toEqual([
      ['overlap', 'overlap'],
      ['same-day', 'sameDay'],
    ]);
  });
});
