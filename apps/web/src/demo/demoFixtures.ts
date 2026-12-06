import type { Amount, IsoDate, Jornada, Period } from '@sun/core';

export interface DemoInstitution {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly dayRate: Amount;
  readonly nightRate: Amount;
}

export interface DemoShift {
  readonly id: string;
  readonly institutionId: string;
  readonly date: IsoDate;
  readonly jornada: Jornada;
  readonly hours: number;
  readonly amount: Amount;
  readonly holidayName?: string;
}

export const DEMO_MONTHS: readonly Period[] = Object.freeze(['2026-11', '2026-12', '2027-01']);

export const DEMO_INSTITUTIONS: readonly DemoInstitution[] = Object.freeze([
  Object.freeze({
    id: 'demo-sol',
    name: 'Clínica Sol Demo',
    color: '#0F9D8A',
    dayRate: 60_000,
    nightRate: 70_000,
  }),
  Object.freeze({
    id: 'demo-norte',
    name: 'Sanatorio Norte Demo',
    color: '#2F6FED',
    dayRate: 65_000,
    nightRate: 75_000,
  }),
]);

export const DEMO_SHIFTS: readonly DemoShift[] = Object.freeze([
  Object.freeze({
    id: 'demo-s1',
    institutionId: 'demo-sol',
    date: '2026-12-03',
    jornada: 'diurna',
    hours: 12,
    amount: 720_000,
  }),
  Object.freeze({
    id: 'demo-s2',
    institutionId: 'demo-norte',
    date: '2026-12-08',
    jornada: 'nocturna',
    hours: 12,
    amount: 900_000,
    holidayName: 'Virgen de Caacupé',
  }),
  Object.freeze({
    id: 'demo-s3',
    institutionId: 'demo-sol',
    date: '2026-12-10',
    jornada: 'diurna',
    hours: 12,
    amount: 720_000,
  }),
  Object.freeze({
    id: 'demo-s4',
    institutionId: 'demo-norte',
    date: '2026-12-18',
    jornada: 'nocturna',
    hours: 12,
    amount: 900_000,
  }),
]);

export const DEMO_PAINT_DATES: readonly IsoDate[] = Object.freeze([
  '2026-12-14',
  '2026-12-15',
  '2026-12-16',
  '2026-12-17',
  '2026-12-18',
  '2026-12-19',
  '2026-12-20',
]);

export const DEMO_DOUBLE_TAP_DATE: IsoDate = '2026-12-15';
export const DEMO_MOVE_FROM: IsoDate = '2026-12-10';
export const DEMO_MOVE_TO: IsoDate = '2026-12-14';
export const DEMO_CALENDAR_DAYS: readonly IsoDate[] = Object.freeze([
  '2026-12-03',
  '2026-12-08',
  '2026-12-09',
  '2026-12-10',
  '2026-12-15',
  '2026-12-18',
  '2026-12-21',
]);
