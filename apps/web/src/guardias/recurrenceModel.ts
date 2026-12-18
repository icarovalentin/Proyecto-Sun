import {
  addDays,
  conflictsFor,
  dayOfWeek,
  daysBetween,
  isIsoDate,
  split24,
  type ConflictLevel,
  type Guardia,
  type HHMM,
  type InstitutionTimes,
  type IsoDate,
  type Jornada,
} from '@sun/core';

export type RecurrenceFrequency = 'weekly' | 'biweekly' | 'custom_weeks' | 'monthly';
export type RecurrenceEnd = { kind: 'date'; value: IsoDate } | { kind: 'count'; value: number };

export interface RecurrenceRule {
  startDate: IsoDate;
  frequency: RecurrenceFrequency;
  /** 0 = Sunday … 6 = Saturday. Required for weekly and biweekly rules. */
  weekdays?: readonly number[];
  /** Calendar day for monthly rules. Defaults to the start date's day. */
  dayOfMonth?: number;
  intervalWeeks?: number;
  clampEndOfMonth?: boolean;
  end: RecurrenceEnd;
}

export type RecurringBlockMode = 'diurna' | 'nocturna' | '24h';

export interface RecurringShiftSpec {
  blockMode: RecurringBlockMode;
  start: HHMM;
  end: HHMM;
  startWith24?: Jornada;
  times: InstitutionTimes;
}

export interface RecurringShiftRange {
  occurrenceDate: IsoDate;
  date: IsoDate;
  start: HHMM;
  end: HHMM;
}

export interface RecurringSeriesConflict {
  occurrenceDate: IsoDate;
  candidateDate: IsoDate;
  candidateStart: HHMM;
  candidateEnd: HHMM;
  existingId: string;
  existingDate: IsoDate;
  level: Exclude<ConflictLevel, 'free'>;
}

export class RecurringSeriesConflictError extends Error {
  constructor(readonly conflicts: readonly RecurringSeriesConflict[]) {
    super(`Recurring series conflicts: ${conflicts.length}`);
    this.name = 'RecurringSeriesConflictError';
  }
}

export const RECURRENCE_ERROR_CODES = [
  'startDateInvalid',
  'frequencyInvalid',
  'weekdaysRequired',
  'weekdayInvalid',
  'dayOfMonthInvalid',
  'intervalWeeksInvalid',
  'endInvalid',
  'endDateInvalid',
  'endBeforeStart',
  'countInvalid',
] as const;

export type RecurrenceErrorCode = (typeof RECURRENCE_ERROR_CODES)[number];

export function validateRecurringRule(rule: RecurrenceRule): RecurrenceErrorCode[] {
  const errors: RecurrenceErrorCode[] = [];
  if (!isIsoDate(rule.startDate)) errors.push('startDateInvalid');
  if (!['weekly', 'biweekly', 'custom_weeks', 'monthly'].includes(rule.frequency)) {
    errors.push('frequencyInvalid');
  }

  if (rule.frequency !== 'monthly') {
    if (!rule.weekdays || rule.weekdays.length === 0) errors.push('weekdaysRequired');
    else if (
      rule.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6) ||
      new Set(rule.weekdays).size !== rule.weekdays.length
    ) {
      errors.push('weekdayInvalid');
    }
  }
  if (
    rule.frequency === 'custom_weeks' &&
    (!Number.isInteger(rule.intervalWeeks) ||
      (rule.intervalWeeks ?? 0) < 2 ||
      (rule.intervalWeeks ?? 0) > 8)
  )
    errors.push('intervalWeeksInvalid');
  if (
    rule.frequency === 'monthly' &&
    rule.dayOfMonth !== undefined &&
    (!Number.isInteger(rule.dayOfMonth) || rule.dayOfMonth < 1 || rule.dayOfMonth > 31)
  ) {
    errors.push('dayOfMonthInvalid');
  }

  if (!rule.end || (rule.end.kind !== 'date' && rule.end.kind !== 'count')) {
    errors.push('endInvalid');
  } else if (rule.end.kind === 'date') {
    if (!isIsoDate(rule.end.value)) errors.push('endDateInvalid');
    else if (isIsoDate(rule.startDate) && daysBetween(rule.startDate, rule.end.value) < 0) {
      errors.push('endBeforeStart');
    }
  } else if (!Number.isSafeInteger(rule.end.value) || rule.end.value < 1) {
    errors.push('countInvalid');
  }
  return errors;
}

export class RecurrenceValidationError extends Error {
  constructor(readonly errors: readonly RecurrenceErrorCode[]) {
    super(`Invalid recurring series: ${errors.join(', ')}`);
    this.name = 'RecurrenceValidationError';
  }
}

/** Generates occurrence dates from civil dates only. Count means occurrence days, not shifts. */
export function generateRecurringDates(rule: RecurrenceRule, through?: IsoDate): IsoDate[] {
  const errors = validateRecurringRule(rule);
  if (errors.length) throw new RecurrenceValidationError(errors);

  const dates: IsoDate[] = [];
  const targetCount = rule.end.kind === 'count' ? rule.end.value : Number.POSITIVE_INFINITY;
  const endDate = rule.end.kind === 'date' ? rule.end.value : null;
  const weekdays = new Set(rule.weekdays ?? []);
  const intervalWeeks =
    rule.frequency === 'custom_weeks'
      ? (rule.intervalWeeks ?? 1)
      : rule.frequency === 'biweekly'
        ? 2
        : 1;
  const monthlyDay = rule.dayOfMonth ?? Number(rule.startDate.slice(8, 10));

  for (
    let date = rule.startDate;
    (!endDate || date <= endDate) && (!through || date <= through);
    date = addDays(date, 1)
  ) {
    const elapsedDays = daysBetween(rule.startDate, date);
    const matches =
      rule.frequency === 'monthly'
        ? Number(date.slice(8, 10)) === monthlyDay ||
          (rule.clampEndOfMonth === true &&
            Number(date.slice(8, 10)) < monthlyDay &&
            addDays(date, 1).endsWith('-01'))
        : Math.floor(elapsedDays / 7) % intervalWeeks === 0 && weekdays.has(dayOfWeek(date));
    if (matches) {
      dates.push(date);
      if (dates.length >= targetCount) break;
    }
  }

  return dates;
}

/** Expands one occurrence day into one 12 h range or the two ranges of a 24 h pair. */
export function recurringShiftRanges(
  dates: readonly IsoDate[],
  spec: RecurringShiftSpec,
): RecurringShiftRange[] {
  const ranges: RecurringShiftRange[] = [];
  for (const occurrenceDate of dates) {
    const shifts =
      spec.blockMode === '24h'
        ? split24(occurrenceDate, spec.times, spec.startWith24 ?? 'diurna')
        : [{ date: occurrenceDate, start: spec.start, end: spec.end }];
    for (const shift of shifts) {
      ranges.push({ occurrenceDate, date: shift.date, start: shift.start, end: shift.end });
    }
  }
  return ranges;
}

/** Finds overlap and same-day conflicts against persisted guardias in deterministic order. */
export function detectRecurringConflicts(
  ranges: readonly RecurringShiftRange[],
  existing: readonly Pick<Guardia, 'id' | 'date' | 'start' | 'end' | 'deletedAt'>[],
): RecurringSeriesConflict[] {
  const conflicts: RecurringSeriesConflict[] = [];
  for (const range of ranges) {
    const report = conflictsFor(range, existing);
    for (const item of [...report.overlaps, ...report.sameDay]) {
      conflicts.push({
        occurrenceDate: range.occurrenceDate,
        candidateDate: range.date,
        candidateStart: range.start,
        candidateEnd: range.end,
        existingId: item.id ?? '',
        existingDate: item.date,
        level: report.overlaps.includes(item) ? 'overlap' : 'sameDay',
      });
    }
  }
  return conflicts.sort(
    (a, b) =>
      a.candidateDate.localeCompare(b.candidateDate) ||
      a.candidateStart.localeCompare(b.candidateStart) ||
      a.level.localeCompare(b.level) ||
      a.existingDate.localeCompare(b.existingDate) ||
      a.existingId.localeCompare(b.existingId),
  );
}
