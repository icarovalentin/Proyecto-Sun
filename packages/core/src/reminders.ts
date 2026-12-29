import { fromEpochDay, isHHMM, startMinute } from './time';
import type { HHMM, IsoDate } from './types';

/**
 * V11-1: every guardia is announced 24, 12 and 2 hours before it starts, farthest first.
 * Fixed for everyone (Icaro, 2026-12-29): the app only turns the reminders on or off.
 */
export const REMINDER_LEADS_MINUTES = [1440, 720, 120] as const;
/** Only guardias starting within this many days get a scheduled reminder. */
export const REMINDER_HORIZON_DAYS = 30;
/** Upper bound on scheduled reminders (Android keeps one alarm per reminder). */
export const REMINDER_MAX = 48;

const MINUTES_PER_DAY = 1440;

export interface ReminderGuardia {
  id: string;
  institutionId: string;
  date: IsoDate;
  start: HHMM;
  end: HHMM;
  deletedAt?: string | null;
}

export interface ReminderInstitution {
  id: string;
  name: string;
}

export interface ReminderPlanInput {
  guardias: readonly ReminderGuardia[];
  institutions: readonly ReminderInstitution[];
  /** Now, as an absolute civil minute (same scale as `startMinute`). */
  nowMinute: number;
  horizonDays?: number;
  max?: number;
  /** Include due reminders for shifts that have not started, for native alarm reconciliation. */
  includeDue?: boolean;
}

export interface PlannedReminder {
  /** Stable positive 31-bit id of this guardia and lead (native alarms need an int). */
  id: number;
  guardiaId: string;
  institutionId: string;
  institutionName: string;
  date: IsoDate;
  start: HHMM;
  end: HHMM;
  /** How long before the start it fires, one of REMINDER_LEADS_MINUTES. */
  leadMinutes: number;
  /** Absolute civil minute when the reminder fires. */
  fireMinute: number;
  /** Absolute civil minute when the guardia starts. */
  startMinute: number;
}

export interface ReminderPlan {
  /** Upcoming reminders and, when requested, due reconciliation candidates. */
  scheduled: PlannedReminder[];
  /** The first upcoming reminder, for the preview line in Ajustes. */
  next: PlannedReminder | null;
}

/**
 * FNV-1a over the guardia id and the lead, folded to a positive 31-bit int. The 2 h reminder
 * keeps the plain guardia id, so alarms armed by versions that only had that one still match.
 */
export function reminderIdFor(guardiaId: string, leadMinutes = 120): number {
  const key = leadMinutes === 120 ? guardiaId : `${guardiaId}@${leadMinutes}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) & 0x7fffffff;
}

/**
 * V11-1: the reminders of each upcoming guardia, one per lead. Pure and recomputed from the
 * current guardias, so editing or moving a guardia moves its reminders and deleting it drops
 * them. A reminder whose time has already passed is left out by default: a guardia added
 * 10 hours ahead gets only the 2 h one.
 */
export function planReminders(input: ReminderPlanInput): ReminderPlan {
  const now = input.nowMinute;
  const horizon = now + (input.horizonDays ?? REMINDER_HORIZON_DAYS) * MINUTES_PER_DAY;
  const max = input.max ?? REMINDER_MAX;
  const names = new Map(input.institutions.map((inst) => [inst.id, inst.name]));

  const upcoming: PlannedReminder[] = [];
  // Only Android knows which due entries still have an outstanding alarm. Send all candidates
  // for reconciliation while reserving the planning limit for new, future alarms.
  const due: PlannedReminder[] = [];
  for (const g of input.guardias) {
    if (g.deletedAt) continue;
    if (!isHHMM(g.start) || !isHHMM(g.end)) continue;
    const begins = startMinute(g.date, g.start);
    if (begins <= now || begins > horizon) continue;
    REMINDER_LEADS_MINUTES.forEach((lead, i) => {
      const fire = begins - lead;
      // Once the next reminder is due, a late "in 24 hours" would be wrong: it is dropped.
      const expires = begins - (REMINDER_LEADS_MINUTES[i + 1] ?? 0);
      if (fire <= now && !(input.includeDue && expires > now)) return;
      (fire > now ? upcoming : due).push({
        id: reminderIdFor(g.id, lead),
        guardiaId: g.id,
        institutionId: g.institutionId,
        institutionName: names.get(g.institutionId) ?? '',
        date: g.date,
        start: g.start,
        end: g.end,
        leadMinutes: lead,
        fireMinute: fire,
        startMinute: begins,
      });
    });
  }
  const soonest = (a: PlannedReminder, b: PlannedReminder) =>
    a.fireMinute - b.fireMinute || a.guardiaId.localeCompare(b.guardiaId);
  upcoming.sort(soonest);
  due.sort(soonest);
  return { scheduled: [...due, ...upcoming.slice(0, max)], next: upcoming[0] ?? null };
}

/** The civil date of an absolute minute. */
export function dateOfMinute(minute: number): IsoDate {
  return fromEpochDay(Math.floor(minute / MINUTES_PER_DAY));
}
