import { describe, expect, it } from 'vitest';
import { conflictsFor } from '../src';

const night = { id: 'a', date: '2026-12-04', start: '19:00', end: '07:00' };
const day = { id: 'b', date: '2026-12-04', start: '07:00', end: '19:00' };

describe('R7 conflicts never block', () => {
  it('real overlap → overlap', () => {
    const r = conflictsFor({ date: '2026-12-04', start: '18:00', end: '06:00' }, [night, day]);
    expect(r.level).toBe('overlap');
    expect(r.overlaps.map((x) => x.id).sort()).toEqual(['a', 'b']);
  });
  it('overlap across midnight with the next morning', () => {
    const r = conflictsFor({ date: '2026-12-05', start: '06:00', end: '18:00' }, [night]);
    expect(r.level).toBe('overlap');
  });
  it('same day without overlap → sameDay (jornadas seguidas)', () => {
    const r = conflictsFor({ date: '2026-12-04', start: '19:00', end: '07:00' }, [day]);
    expect(r).toMatchObject({ level: 'sameDay', overlaps: [] });
    expect(r.sameDay).toHaveLength(1);
  });
  it('back-to-back night then next day block is free', () => {
    expect(conflictsFor({ date: '2026-12-05', start: '07:00', end: '19:00' }, [night]).level).toBe(
      'free',
    );
  });
  it('ignores itself and deleted guardias', () => {
    expect(conflictsFor(night, [night]).level).toBe('free');
    expect(
      conflictsFor({ date: '2026-12-04', start: '20:00', end: '08:00' }, [
        { ...night, deletedAt: 'x' },
      ]).level,
    ).toBe('free');
  });
});
