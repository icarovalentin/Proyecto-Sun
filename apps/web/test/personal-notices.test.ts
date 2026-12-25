import { describe, expect, it } from 'vitest';
import type { Guardia, Institution } from '@sun/core';
import { reconcilePersonalNotices, type PersonalNotice } from '../src/notices/personalNotices';

const guardia = (id: string, date: string, extra: Partial<Guardia> = {}): Guardia =>
  ({
    id,
    institutionId: 'i1',
    date,
    start: '07:00',
    end: '22:00',
    hours: 15,
    tipoDia: 'semana',
    rate: 100,
    deletedAt: null,
    ...extra,
  }) as Guardia;
const inst = {
  id: 'i1',
  name: 'Ficticia',
  deletedAt: null,
  rates: { diurna: { semana: 100, finde: null, feriado: null } },
} as unknown as Institution;

const run = (
  saved: readonly PersonalNotice[],
  guardias: Guardia[],
  now = '2026-12-10T12:00:00.000Z',
) =>
  reconcilePersonalNotices(saved, {
    guardias,
    institutions: [inst],
    today: now.slice(0, 10) as Guardia['date'],
    now,
  });
const read = (list: PersonalNotice[]) => list.map((n) => ({ ...n, read: true }));
const three = [guardia('a', '2026-12-14'), guardia('b', '2026-12-15'), guardia('c', '2026-12-16')];

describe('personal notices', () => {
  it('tells a run without rest once, and keeps it as history after it was read', () => {
    const first = run([], three);
    expect(first).toMatchObject([{ kind: 'rest', count: 3, read: false, date: '2026-12-14' }]);
    expect(run(first, three)).toEqual(first);
    const seen = read(first);
    expect(run(seen, three)).toEqual(seen);
    // Undoing part of it is not news either.
    expect(run(seen, three.slice(1))).toEqual(seen);
  });

  it('tells again when the run grows or its days change', () => {
    const seen = read(run([], three));
    const longer = run(seen, [...three, guardia('d', '2026-12-17')]);
    expect(longer.map((n) => n.read)).toEqual([false, true]);
    const moved = run(
      seen,
      three.map((g) => ({ ...g, date: g.date.replace('-12-1', '-12-2') as Guardia['date'] })),
    );
    expect(moved.map((n) => n.read)).toEqual([false, true]);
  });

  it('drops an unread notice whose case is gone, and replaces it when the run changes', () => {
    const first = run([], three);
    expect(run(first, three.slice(0, 2))).toEqual([]);
    expect(run(first, [...three, guardia('d', '2026-12-17')])).toMatchObject([{ count: 4 }]);
  });

  it('does not announce runs that already passed, and forgets old history', () => {
    expect(run([], three, '2026-12-20T12:00:00.000Z')).toEqual([]);
    // One not read yet stays until it is read.
    const first = run([], three);
    expect(run(first, three, '2026-12-20T12:00:00.000Z')).toEqual(first);
    expect(run(read(first), [], '2027-04-20T12:00:00.000Z')).toEqual([]);
  });

  it('tells an unusual rate once per place, not once per month', () => {
    const high = { rate: 900, tipoDia: 'feriado' as const };
    const guardias = [guardia('a', '2026-12-25', high), guardia('b', '2027-01-01', high)];
    const list = run([], guardias);
    expect(list).toMatchObject([{ kind: 'rate', institution: 'Ficticia', rate: 900, ratio: 9 }]);
    expect(run(read(list), guardias)).toHaveLength(1);
  });
});
