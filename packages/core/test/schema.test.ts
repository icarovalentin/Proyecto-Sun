import { describe, expect, it } from 'vitest';
import {
  sameRecord,
  createRecord,
  isUuid,
  latestTimestamp,
  nextTimestamp,
  restore,
  softDelete,
  mergeById,
  randomIds,
  resolveLww,
  touch,
  validateCobro,
  validateGuardia,
  validateInstitution,
} from '../src';
import { IPS, fixedClock } from './fixtures';

describe('sync metadata', () => {
  it('records get a device UUID and timestamps', () => {
    const r = createRecord({ name: 'x' }, fixedClock());
    expect(isUuid(r.id)).toBe(true);
    expect(r).toMatchObject({
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:00:00.000Z',
      deletedAt: null,
    });
    expect(randomIds.newId()).not.toBe(randomIds.newId());
  });
});

describe('last write wins', () => {
  const clock = fixedClock();
  const base = createRecord({ name: 'A' }, clock);
  clock.advance(1000);
  const local = touch(base, { name: 'local' }, clock);
  clock.advance(1000);
  const remote = touch(base, { name: 'remote' }, clock);

  it('newer updatedAt wins and the loser is kept for the trash', () => {
    const r = resolveLww(local, remote);
    expect(r.winner).toBe('remote');
    expect(r.value.name).toBe('remote');
    expect(r.discarded?.name).toBe('local');
  });
  it('tie → remote wins', () => {
    expect(resolveLww({ ...local, name: 'x' }, { ...local, name: 'y' }).value.name).toBe('y');
  });
  it('mergeById adds new remote rows and reports lost local edits', () => {
    const other = createRecord({ name: 'new' }, clock);
    const { merged, lostLocal } = mergeById([local], [remote, other]);
    expect(merged.map((m) => m.name).sort()).toEqual(['new', 'remote']);
    expect(lostLocal.map((m) => m.name)).toEqual(['local']);
  });
});

describe('validation returns message keys', () => {
  it('institution', () => {
    expect(validateInstitution(IPS)).toEqual([]);
    const bad = {
      ...IPS,
      name: ' ',
      diaPago: 31,
      rates: { ...IPS.rates, diurna: { semana: 0, finde: null, feriado: null } },
    };
    expect(validateInstitution(bad)).toEqual([
      'error.institution.nameRequired',
      'error.institution.baseRateRequired',
      'error.institution.diaPagoRange',
    ]);
  });
  it('guardia and cobro', () => {
    expect(
      validateGuardia({
        institutionId: 'x',
        date: '2026-02-30',
        start: '7:00',
        end: '19:00',
        amount: 1.5,
        bonificacion: -1,
      }),
    ).toEqual([
      'error.guardia.dateInvalid',
      'error.guardia.timesInvalid',
      'error.guardia.amountInvalid',
      'error.guardia.bonificacionInvalid',
    ]);
    expect(
      validateGuardia({
        institutionId: 'x',
        date: '2026-12-01',
        start: '07:00',
        end: '19:00',
        amount: 600_000,
        bonificacion: 12.5,
      }),
    ).toEqual(['error.guardia.bonificacionInvalid']);
    expect(
      validateGuardia({
        institutionId: 'x',
        date: '2026-12-01',
        start: '07:00',
        end: '19:00',
        amount: 600_000,
        holidayOverride: 'invalid' as never,
      }),
    ).toEqual(['error.guardia.holidayOverrideInvalid']);
    expect(
      validateCobro({
        institutionId: 'x',
        period: '2026-13',
        paidOn: '2026-12-01',
        amountReceived: null,
      }),
    ).toEqual(['error.cobro.periodInvalid']);
  });
});

describe('sameRecord', () => {
  it('ignores key order and compares nested data', () => {
    expect(sameRecord({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
    expect(sameRecord({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameRecord({ a: null }, { a: undefined })).toBe(false);
  });
});

describe('changes stamp after the version they change', () => {
  const stored = {
    id: 'x',
    createdAt: '2026-12-22T14:01:00.002Z',
    updatedAt: '2026-12-22T14:01:00.002Z',
    deletedAt: null,
  };
  const behind = fixedClock('2026-12-22T14:00:15.000Z');
  it('a removal with this clock behind still comes after the stored version', () => {
    const d = softDelete(stored, behind);
    expect(d.updatedAt).toBe('2026-12-22T14:01:00.003Z');
    expect(d.deletedAt).toBe(d.updatedAt);
  });
  it('an edit and a restore do too', () => {
    expect(touch(stored, {}, behind).updatedAt).toBe('2026-12-22T14:01:00.003Z');
    const removed = softDelete(stored, behind);
    expect(restore(removed, behind).updatedAt).toBe('2026-12-22T14:01:00.004Z');
  });
  it('with the clock ahead the stamp is simply now', () => {
    const ahead = fixedClock('2026-12-22T15:00:00.000Z');
    expect(softDelete(stored, ahead).updatedAt).toBe('2026-12-22T15:00:00.000Z');
    expect(nextTimestamp(ahead, stored.updatedAt, null, undefined, 'not-a-date')).toBe(
      '2026-12-22T15:00:00.000Z',
    );
  });
  it('nextTimestamp passes every stamp given; latestTimestamp picks the latest', () => {
    expect(nextTimestamp(behind, '2026-12-22T14:00:20.000Z', '2026-12-22T14:00:30.000Z')).toBe(
      '2026-12-22T14:00:30.001Z',
    );
    expect(latestTimestamp('2026-12-22T14:00:20.000Z', undefined, '2026-12-22T14:00:30.000Z')).toBe(
      '2026-12-22T14:00:30.000Z',
    );
  });
});
