import { describe, expect, it } from 'vitest';
import {
  createGuardia,
  guardiaBonificacion,
  rescheduleGuardia,
  resetGuardiaAmount,
  setGuardiaAmount,
  setGuardiaBonificacion,
  softDelete,
} from '../src';
import { IPS, PY, fixedClock, seqIds } from './fixtures';

describe('R6 editable amount (la foto)', () => {
  it('a manual amount is what counts', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00', amount: 1_000_000 },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g).toMatchObject({ suggestedAmount: 600_000, amount: 1_000_000, amountIsManual: true });
  });
  it('typing the suggested value is not manual', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00', amount: 600_000 },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g.amountIsManual).toBe(false);
  });
  it('set and reset bump updatedAt', () => {
    const clock = fixedClock();
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00' },
      PY,
      clock,
      seqIds(),
    );
    clock.advance(1000);
    const edited = setGuardiaAmount(g, 650_000, clock);
    expect(edited).toMatchObject({ amount: 650_000, amountIsManual: true });
    expect(edited.updatedAt > g.updatedAt).toBe(true);
    const back = resetGuardiaAmount(edited, clock);
    expect(back).toMatchObject({ amount: 600_000, amountIsManual: false });
  });
  it('rejects fractional or negative amounts', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(() => setGuardiaAmount(g, 10.5)).toThrow();
    expect(() => setGuardiaAmount(g, -1)).toThrow();
  });
});

describe('rescheduling (drag in calendar)', () => {
  it('moving with an explicit feriado mark recomputes type and amount', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    const moved = rescheduleGuardia(
      g,
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
      PY,
    );
    expect(moved).toMatchObject({
      id: g.id,
      date: '2026-12-08',
      tipoDia: 'feriado',
      amount: 960_000,
    });
  });
  it('moving to an official holiday without mark pays weekday', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    const moved = rescheduleGuardia(
      g,
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00' },
      PY,
    );
    expect(moved).toMatchObject({ date: '2026-12-08', tipoDia: 'semana', amount: 600_000 });
  });
  it('a manual amount survives the move', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00', amount: 700_000 },
      PY,
      fixedClock(),
      seqIds(),
    );
    const moved = rescheduleGuardia(
      g,
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00' },
      PY,
    );
    expect(moved).toMatchObject({
      suggestedAmount: 600_000,
      amount: 700_000,
      amountIsManual: true,
    });
  });
  it('soft delete keeps the record', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    const d = softDelete(g, fixedClock('2026-12-03T00:00:00.000Z'));
    expect(d.deletedAt).toBe('2026-12-03T00:00:00.000Z');
    expect(d.updatedAt).toBe(d.deletedAt);
  });
});

describe('optional bonificación per guardia', () => {
  it('adds whole integer bonificación on top of suggestedAmount and disables cleanly at 0', () => {
    const clock = fixedClock();
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00', bonificacion: 120_000 },
      PY,
      clock,
      seqIds(),
    );
    expect(g).toMatchObject({
      bonificacion: 120_000,
      suggestedAmount: 720_000,
      amount: 720_000,
      amountIsManual: false,
    });

    clock.advance(1000);
    const disabled = setGuardiaBonificacion(g, 0, clock);
    expect(disabled).toMatchObject({
      bonificacion: 0,
      suggestedAmount: 600_000,
      amount: 600_000,
      amountIsManual: false,
    });
    expect(guardiaBonificacion({ bonificacion: undefined })).toBe(0);
  });

  it('preserves bonificación on reschedule and keeps manual amount override intact', () => {
    const clock = fixedClock();
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00', bonificacion: 50_000 },
      PY,
      clock,
      seqIds(),
    );
    const moved = rescheduleGuardia(
      g,
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00' },
      PY,
      clock,
    );
    expect(moved).toMatchObject({
      bonificacion: 50_000,
      suggestedAmount: 650_000,
      amount: 650_000,
      amountIsManual: false,
    });

    const manual = setGuardiaAmount(moved, 1_200_000, clock);
    const clearedBonus = setGuardiaBonificacion(manual, null, clock);
    expect(clearedBonus).toMatchObject({
      bonificacion: 0,
      suggestedAmount: 600_000,
      amount: 1_200_000,
      amountIsManual: true,
    });
  });

  it('rejects negative or non-integer bonificación', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(() =>
      createGuardia(
        IPS,
        { date: '2026-12-01', start: '07:00', end: '19:00', bonificacion: 10.5 },
        PY,
      ),
    ).toThrow();
    expect(() => setGuardiaBonificacion(g, -500)).toThrow();
  });
});

describe('manual holiday override per guardia', () => {
  it('marks a weekday guardia as feriado and survives same-date edits', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-01', start: '07:00', end: '19:00', holidayOverride: 'feriado' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g).toMatchObject({
      tipoDia: 'feriado',
      holidayName: null,
      holidayOverride: 'feriado',
      rate: 80_000,
      amount: 960_000,
    });
    const editedSameDay = rescheduleGuardia(
      g,
      IPS,
      { date: '2026-12-01', start: '19:00', end: '07:00' },
      PY,
    );
    expect(editedSameDay).toMatchObject({
      jornada: 'nocturna',
      tipoDia: 'feriado',
      holidayOverride: 'feriado',
      rate: 90_000,
      amount: 1_080_000,
    });
  });

  it('resets override on date change; the new date is not auto-detected as holiday', () => {
    const g = createGuardia(
      IPS,
      { date: '2026-12-08', start: '07:00', end: '19:00', holidayOverride: 'no_feriado' },
      PY,
      fixedClock(),
      seqIds(),
    );
    expect(g).toMatchObject({
      tipoDia: 'semana',
      holidayName: null,
      holidayOverride: 'no_feriado',
      rate: 50_000,
      amount: 600_000,
    });
    const moved = rescheduleGuardia(
      g,
      IPS,
      { date: '2026-12-25', start: '07:00', end: '19:00' },
      PY,
    );
    expect(moved).toMatchObject({
      tipoDia: 'semana',
      holidayName: null,
      holidayOverride: null,
      rate: 50_000,
      amount: 600_000,
    });
  });
});
