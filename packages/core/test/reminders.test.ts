import { describe, expect, it } from 'vitest';
import { inQuietHours, planReminders, reminderIdFor, startMinute } from '../src';

const inst = [{ id: 'ips', name: 'IPS Ingavi' }];
const g = (id: string, date: string, start: string, end = '07:00') => ({
  id,
  institutionId: 'ips',
  date,
  start,
  end,
  deletedAt: null,
});
const now = startMinute('2026-12-18', '10:00');

describe('V11-1 reminders 2 h before', () => {
  it('schedules start minus 120 minutes, soonest first', () => {
    const plan = planReminders({
      guardias: [g('b', '2026-12-20', '07:00', '19:00'), g('a', '2026-12-18', '19:00')],
      institutions: inst,
      nowMinute: now,
    });
    expect(plan.scheduled.map((r) => r.guardiaId)).toEqual(['a', 'b']);
    expect(plan.scheduled[0]).toMatchObject({
      fireMinute: startMinute('2026-12-18', '17:00'),
      institutionName: 'IPS Ingavi',
      quiet: false,
    });
    expect(plan.next?.guardiaId).toBe('a');
  });

  it('moving a guardia moves its reminder and keeps its id', () => {
    const before = planReminders({
      guardias: [g('a', '2026-12-18', '19:00')],
      institutions: inst,
      nowMinute: now,
    });
    const after = planReminders({
      guardias: [g('a', '2026-12-19', '13:00')],
      institutions: inst,
      nowMinute: now,
    });
    expect(after.scheduled[0]?.fireMinute).toBe(startMinute('2026-12-19', '11:00'));
    expect(after.scheduled[0]?.id).toBe(before.scheduled[0]?.id);
  });

  it('skips past, too-close, deleted and far-away guardias', () => {
    const plan = planReminders({
      guardias: [
        g('past', '2026-12-17', '19:00'),
        g('close', '2026-12-18', '11:30'),
        { ...g('gone', '2026-12-19', '07:00'), deletedAt: '2026-12-18T00:00:00.000Z' },
        g('far', '2027-02-01', '07:00'),
      ],
      institutions: inst,
      nowMinute: now,
    });
    expect(plan.scheduled).toEqual([]);
    expect(plan.next).toBeNull();
  });

  it('a reminder at midnight crosses to the previous day', () => {
    const plan = planReminders({
      guardias: [g('n', '2026-12-19', '01:00')],
      institutions: inst,
      nowMinute: now,
    });
    expect(plan.scheduled[0]?.fireMinute).toBe(startMinute('2026-12-18', '23:00'));
  });

  it('quiet hours keep the reminder out of the schedule but in the preview', () => {
    const plan = planReminders({
      guardias: [g('n', '2026-12-19', '01:00'), g('d', '2026-12-19', '13:00', '19:00')],
      institutions: inst,
      nowMinute: now,
      quiet: { start: '22:00', end: '07:00' },
    });
    expect(plan.next).toMatchObject({ guardiaId: 'n', quiet: true });
    expect(plan.scheduled.map((r) => r.guardiaId)).toEqual(['d']);
  });

  it('caps the number of scheduled reminders', () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      g(`g${i}`, '2026-12-20', `0${i}:00`.slice(-5)),
    );
    expect(
      planReminders({ guardias: many, institutions: inst, nowMinute: now, max: 3 }).scheduled,
    ).toHaveLength(3);
  });

  it('ids are stable positive ints', () => {
    const id = reminderIdFor('11111111-1111-4111-8111-111111111111');
    expect(id).toBe(reminderIdFor('11111111-1111-4111-8111-111111111111'));
    expect(Number.isInteger(id) && id >= 0 && id <= 0x7fffffff).toBe(true);
  });

  it('quiet range wraps midnight and an empty range is off', () => {
    expect(inQuietHours(23 * 60, { start: '22:00', end: '07:00' })).toBe(true);
    expect(inQuietHours(8 * 60, { start: '22:00', end: '07:00' })).toBe(false);
    expect(inQuietHours(13 * 60, { start: '12:00', end: '14:00' })).toBe(true);
    expect(inQuietHours(13 * 60, { start: '12:00', end: '12:00' })).toBe(false);
  });
});
