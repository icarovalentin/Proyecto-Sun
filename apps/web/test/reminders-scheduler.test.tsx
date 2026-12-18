import { describe, expect, it } from 'vitest';
import { planReminders, startMinute } from '@sun/core';
import { createTranslator } from '@sun/i18n';
import { buildScheduledReminders, quietHoursOf } from '../src/reminders/RemindersSettings';
import { civilMinuteNow, epochMsOfCivilMinute } from '../src/reminders/clock';

const t = createTranslator('PY', 'es-PY');
const inst = [{ id: 'ips', name: 'IPS Ingavi' }];
const g = (date: string, start: string, end = '07:00') => ({
  id: 'a',
  institutionId: 'ips',
  date,
  start,
  end,
  deletedAt: null,
});
const now = startMinute('2026-12-18', '10:00');

describe('V11-1 scheduler', () => {
  it('builds the notification for 2 h before, in es-PY', () => {
    const plan = planReminders({
      guardias: [g('2026-12-18', '19:00')],
      institutions: inst,
      nowMinute: now,
    });
    const [r] = buildScheduledReminders(plan.scheduled, t);
    expect(r?.title).toBe('Guardia en 2 horas');
    expect(r?.body).toBe('IPS Ingavi · 19:00 → 07:00');
    expect(r?.at).toBe(new Date(2026, 11, 18, 17, 0).getTime());
  });

  it('moving a guardia changes what gets scheduled, with the same id', () => {
    const before = buildScheduledReminders(
      planReminders({ guardias: [g('2026-12-18', '19:00')], institutions: inst, nowMinute: now })
        .scheduled,
      t,
    );
    const after = buildScheduledReminders(
      planReminders({ guardias: [g('2026-12-19', '13:00')], institutions: inst, nowMinute: now })
        .scheduled,
      t,
    );
    expect(after[0]?.id).toBe(before[0]?.id);
    expect(after[0]?.at).toBe(new Date(2026, 11, 19, 11, 0).getTime());
    expect(after[0]?.at).not.toBe(before[0]?.at);
  });

  it('quiet hours are off unless enabled with valid times', () => {
    expect(quietHoursOf(false, '22:00', '07:00')).toBeNull();
    expect(quietHoursOf(true, '22:00', '07:00')).toEqual({ start: '22:00', end: '07:00' });
    expect(quietHoursOf(true, '25:00', '07:00')).toBeNull();
  });

  it('civil minutes round-trip through the device clock', () => {
    const d = new Date(2026, 11, 18, 17, 30);
    expect(epochMsOfCivilMinute(civilMinuteNow(d))).toBe(d.getTime());
  });
});
