import { describe, expect, it } from 'vitest';
import { detectRestStreaks, type RestShift } from '../src';

const shift = (id: string, date: string, start: string, end: string, hours = 12): RestShift => ({
  id,
  date,
  start,
  end,
  hours,
  deletedAt: null,
});

describe('rest streaks', () => {
  it('does not alert before three connected guardias', () => {
    expect(
      detectRestStreaks([
        shift('a', '2027-01-10', '07:00', '19:00'),
        shift('b', '2027-01-10', '19:00', '07:00'),
      ]),
    ).toEqual([]);
  });

  it('reports three guardias with no 12-hour rest as a warning', () => {
    const [alert] = detectRestStreaks([
      shift('a', '2027-01-10', '07:00', '19:00'),
      shift('b', '2027-01-10', '19:00', '07:00'),
      shift('c', '2027-01-11', '07:00', '19:00'),
    ]);
    expect(alert).toMatchObject({
      count: 3,
      totalHours: 36,
      minRestHours: 0,
      startDate: '2027-01-10',
      endDate: '2027-01-11',
      dates: ['2027-01-10', '2027-01-11'],
      severity: 'warning',
      guardiaIds: ['a', 'b', 'c'],
    });
  });

  it('marks four or more connected guardias as high severity and separates a 12h rest', () => {
    const alerts = detectRestStreaks(
      [
        shift('a', '2027-01-10', '07:00', '19:00'),
        shift('b', '2027-01-10', '19:00', '07:00'),
        shift('c', '2027-01-11', '07:00', '19:00'),
        shift('d', '2027-01-11', '19:00', '07:00'),
        shift('e', '2027-01-13', '07:00', '19:00'),
        shift('deleted', '2027-01-11', '19:00', '07:00', 12),
      ],
      { excludeIds: ['deleted'] },
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      count: 4,
      severity: 'high',
      guardiaIds: ['a', 'b', 'c', 'd'],
    });
  });

  it('treats a 24h pair plus the next 12h shift as three guardias', () => {
    const alerts = detectRestStreaks([
      shift('day', '2027-01-10', '07:00', '19:00'),
      shift('night', '2027-01-10', '19:00', '07:00'),
      shift('next', '2027-01-11', '07:00', '19:00'),
    ]);
    expect(alerts[0]?.count).toBe(3);
    expect(alerts[0]?.dates).toEqual(['2027-01-10', '2027-01-11']);
  });

  it('uses civil dates and deterministic sorting for multiple chains', () => {
    const alerts = detectRestStreaks([
      shift('z3', '2028-02-29', '19:00', '07:00'),
      shift('z2', '2028-02-29', '07:00', '19:00'),
      shift('z1', '2028-02-28', '19:00', '07:00'),
      shift('a3', '2027-12-31', '19:00', '07:00'),
      shift('a1', '2027-12-31', '07:00', '19:00'),
      shift('a2', '2027-12-31', '19:00', '07:00'),
    ]);
    expect(alerts.map((item) => item.startDate)).toEqual(['2027-12-31', '2028-02-28']);
    expect(alerts[1]?.dates).toEqual(['2028-02-28', '2028-02-29']);
  });
});
