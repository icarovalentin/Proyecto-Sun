import { describe, expect, it } from 'vitest';
import {
  createGuardia,
  rescheduleGuardia,
  resetGuardiaAmount,
  setGuardiaAmount,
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
  it('moving to a holiday recomputes type and amount', () => {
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
    expect(moved).toMatchObject({
      id: g.id,
      date: '2026-12-08',
      tipoDia: 'feriado',
      amount: 960_000,
    });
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
      suggestedAmount: 960_000,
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
