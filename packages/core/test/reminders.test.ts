import { describe, expect, it } from 'vitest';
import { planReminders, reminderIdFor, startMinute } from '../src';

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

const HOUR = 60;

describe('V11-1 reminders 24, 12 and 2 h before', () => {
  it('announces each guardia three times, soonest first, each with its own id', () => {
    const plan = planReminders({
      guardias: [g('a', '2026-12-20', '19:00')],
      institutions: inst,
      nowMinute: now,
    });
    expect(plan.scheduled.map((r) => [r.leadMinutes / HOUR, r.fireMinute])).toEqual([
      [24, startMinute('2026-12-19', '19:00')],
      [12, startMinute('2026-12-20', '07:00')],
      [2, startMinute('2026-12-20', '17:00')],
    ]);
    expect(new Set(plan.scheduled.map((r) => r.id)).size).toBe(3);
    expect(plan.scheduled[0]).toMatchObject({ guardiaId: 'a', institutionName: 'IPS Ingavi' });
    expect(plan.next).toBe(plan.scheduled[0]);
  });

  it('leaves out the reminders whose time already passed', () => {
    // 9 h ahead: only the 2 h one. Exactly 24 h ahead: the 24 h one is already due.
    const plan = planReminders({
      guardias: [g('soon', '2026-12-18', '19:00'), g('day', '2026-12-19', '10:00')],
      institutions: inst,
      nowMinute: now,
    });
    expect(plan.scheduled.map((r) => [r.guardiaId, r.leadMinutes / HOUR])).toEqual([
      ['soon', 2],
      ['day', 12],
      ['day', 2],
    ]);
  });

  it('keeps a due reminder for Android only until the next one is due', () => {
    const due = (hoursAhead: number) =>
      planReminders({
        guardias: [g('a', '2026-12-20', '19:00')],
        institutions: inst,
        nowMinute: startMinute('2026-12-20', '19:00') - hoursAhead * HOUR,
        includeDue: true,
      }).scheduled.map((r) => r.leadMinutes / HOUR);
    expect(due(23)).toEqual([24, 12, 2]);
    expect(due(12)).toEqual([12, 2]);
    expect(due(1)).toEqual([2]);
    expect(due(0)).toEqual([]);
  });

  it('moving a guardia moves its reminders and keeps their ids', () => {
    const plan = (date: string) =>
      planReminders({ guardias: [g('a', date, '13:00')], institutions: inst, nowMinute: now })
        .scheduled;
    const before = plan('2026-12-21');
    const after = plan('2026-12-22');
    expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id));
    expect(after.map((r) => r.fireMinute)).toEqual(before.map((r) => r.fireMinute + 24 * HOUR));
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
    // The id that versions with only the 2 h reminder used.
    expect(reminderIdFor('a', 120)).toBe(reminderIdFor('a'));
    expect(reminderIdFor('a', 720)).not.toBe(reminderIdFor('a'));
    expect(Number.isInteger(id) && id >= 0 && id <= 0x7fffffff).toBe(true);
  });
});
