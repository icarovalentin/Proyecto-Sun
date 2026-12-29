import {
  checkMonthRateWarning,
  conflictsFor,
  detectRestStreaks,
  periodOf,
  type Amount,
  type Guardia,
  type Institution,
  type IsoDate,
  type RestAlertSeverity,
  type Timestamp,
} from '@sun/core';

/** Read notices leave the history after this long, like the team ones. */
const HISTORY_DAYS = 90;

interface Saved {
  /** The case it warns about. The same case is never told twice. */
  key: string;
  createdAt: Timestamp;
  read: boolean;
  /** The day it opens in the calendar. */
  date: IsoDate;
}

/** Too many shifts without rest between them. */
export interface RestNotice extends Saved {
  kind: 'rest';
  /** Every guardia of the chain with its day and hours. */
  slots: string[];
  count: number;
  totalHours: number;
  startDate: IsoDate;
  endDate: IsoDate;
  severity: RestAlertSeverity;
}

/** A rate far above the usual one of the same place, most likely a typing mistake. */
export interface RateNotice extends Saved {
  kind: 'rate';
  institution: string;
  tipoDia: string;
  rate: Amount;
  baseRate: Amount;
  ratio: number;
}

/**
 * Guardias at the same time. Saving refuses them, but they can still arrive from an older version
 * of the app, a backup or two devices that were offline.
 */
export interface OverlapNotice extends Saved {
  kind: 'overlap';
  count: number;
}

/** What the app tells one person about their own calendar. No team is needed. */
export type PersonalNotice = RestNotice | RateNotice | OverlapNotice;

function restNotices(guardias: readonly Guardia[], now: Timestamp): RestNotice[] {
  const byId = new Map(guardias.map((g) => [g.id, g]));
  return detectRestStreaks(guardias).map((streak) => {
    const slots = streak.guardiaIds
      .map((id) => {
        const g = byId.get(id)!;
        return `${id}@${g.date}T${g.start}-${g.end}`;
      })
      .sort();
    return {
      kind: 'rest',
      key: `rest:${slots.join('|')}`,
      slots,
      createdAt: now,
      read: false,
      date: streak.startDate,
      count: streak.count,
      totalHours: streak.totalHours,
      startDate: streak.startDate,
      endDate: streak.endDate,
      severity: streak.severity,
    };
  });
}

function overlapNotices(guardias: readonly Guardia[], now: Timestamp): OverlapNotice[] {
  const live = guardias
    .filter((g) => !g.deletedAt)
    .sort((a, b) => `${a.date}${a.start}${a.id}`.localeCompare(`${b.date}${b.start}${b.id}`));
  const told = new Set<string>();
  const notices: OverlapNotice[] = [];
  for (const g of live) {
    if (told.has(g.id)) continue;
    const group = [g, ...conflictsFor(g, live).overlaps];
    if (group.length === 1) continue;
    for (const item of group) told.add(item.id);
    notices.push({
      kind: 'overlap',
      key: `overlap:${group
        .map((x) => `${x.id}@${x.date}T${x.start}-${x.end}`)
        .sort()
        .join('|')}`,
      createdAt: now,
      read: false,
      date: g.date,
      count: group.length,
    });
  }
  return notices;
}

function rateNotices(
  guardias: readonly Guardia[],
  institutions: readonly Institution[],
  now: Timestamp,
): RateNotice[] {
  const byKey = new Map<string, RateNotice>();
  for (const inst of institutions) {
    if (inst.deletedAt) continue;
    const own = guardias.filter((g) => !g.deletedAt && g.institutionId === inst.id);
    for (const period of [...new Set(own.map((g) => periodOf(g.date)))].sort().reverse()) {
      const warning = checkMonthRateWarning(inst.rates, own, inst.id, period);
      if (!warning) continue;
      const date = own
        .filter((g) => periodOf(g.date) === period && g.rate === warning.rate)
        .map((g) => g.date)
        .sort()[0]!;
      // The same rate in several months is one case; the last month is the one it opens.
      const key = `rate:${inst.id}:${warning.tipoDia}:${warning.rate}:${warning.baseRate}`;
      if (byKey.has(key)) continue;
      byKey.set(key, {
        kind: 'rate',
        key,
        createdAt: now,
        read: false,
        date,
        institution: inst.name,
        tipoDia: warning.tipoDia,
        rate: warning.rate,
        baseRate: warning.baseRate,
        ratio: warning.maxRatio,
      });
    }
  }
  return [...byKey.values()];
}

/** Whether an earlier notice already told this case, or a longer chain that contains it. */
function alreadyTold(told: readonly PersonalNotice[], notice: PersonalNotice): boolean {
  return told.some(
    (old) =>
      old.key === notice.key ||
      (old.kind === 'rest' &&
        notice.kind === 'rest' &&
        notice.slots.every((slot) => old.slots.includes(slot))),
  );
}

/**
 * Brings the saved notices up to date with the calendar.
 *
 * - A new case is added as unread; one that was told before is not repeated.
 * - An unread notice whose case is gone (the guardia was moved or deleted) leaves.
 * - A read one stays as history.
 * - Only what is still ahead is announced, so opening an old account does not bring old warnings.
 */
export function reconcilePersonalNotices(
  saved: readonly PersonalNotice[],
  calendar: {
    guardias: readonly Guardia[];
    institutions: readonly Institution[];
    today: IsoDate;
    now: Timestamp;
  },
): PersonalNotice[] {
  const { guardias, institutions, today, now } = calendar;
  const current: PersonalNotice[] = [
    ...overlapNotices(guardias, now),
    ...restNotices(guardias, now),
    ...rateNotices(guardias, institutions, now),
  ];
  const currentKeys = new Set(current.map((n) => n.key));
  const oldest = new Date(Date.parse(now) - HISTORY_DAYS * 86_400_000).toISOString();
  const kept = saved.filter(
    (n) => currentKeys.has(n.key) || (n.read && Date.parse(n.createdAt) >= Date.parse(oldest)),
  );
  const added = current.filter((n) => {
    const ahead = n.kind === 'rest' ? n.endDate >= today : periodOf(n.date) >= periodOf(today);
    return ahead && !alreadyTold(kept, n);
  });
  return [...added, ...kept];
}

/** The saved copy, or nothing when it cannot be understood. */
export function parsePersonalNotices(value: unknown): PersonalNotice[] {
  if (typeof value !== 'string') return [];
  try {
    const list: unknown = JSON.parse(value);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (n: Partial<PersonalNotice> | null): n is PersonalNotice =>
        typeof n?.key === 'string' &&
        typeof n.createdAt === 'string' &&
        typeof n.date === 'string' &&
        (n.kind === 'rate' ||
          n.kind === 'overlap' ||
          (n.kind === 'rest' && Array.isArray(n.slots))),
    );
  } catch {
    return [];
  }
}
