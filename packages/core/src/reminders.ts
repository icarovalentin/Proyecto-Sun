import { fromEpochDay, isHHMM, startMinute, toMinutes } from './time';
import type { HHMM, IsoDate } from './types';

/** V11-1: the reminder fires this many minutes before the guardia starts. */
export const REMINDER_LEAD_MINUTES = 120;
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

export interface QuietHours {
  start: HHMM;
  end: HHMM;
}

export interface ReminderPlanInput {
  guardias: readonly ReminderGuardia[];
  institutions: readonly ReminderInstitution[];
  /** Now, as an absolute civil minute (same scale as `startMinute`). */
  nowMinute: number;
  /** Optional quiet range; reminders whose fire time falls inside it are not scheduled. */
  quiet?: QuietHours | null;
  leadMinutes?: number;
  horizonDays?: number;
  max?: number;
  /** Include due reminders for shifts that have not started, for native alarm reconciliation. */
  includeDue?: boolean;
}

export interface PlannedReminder {
  /** Stable positive 31-bit id derived from the guardia id (native alarms need an int). */
  id: number;
  guardiaId: string;
  institutionId: string;
  institutionName: string;
  date: IsoDate;
  start: HHMM;
  end: HHMM;
  /** Absolute civil minute when the reminder fires. */
  fireMinute: number;
  /** Absolute civil minute when the guardia starts. */
  startMinute: number;
  /** True when the fire time falls inside the quiet hours (it will not sound). */
  quiet: boolean;
}

export interface ReminderPlan {
  /** Upcoming reminders and, when requested, due reconciliation candidates. Quiet ones excluded. */
  scheduled: PlannedReminder[];
  /** The first upcoming reminder, quiet or not, for the preview line in Ajustes. */
  next: PlannedReminder | null;
}

/** FNV-1a over the id, folded to a positive 31-bit int. */
export function reminderIdFor(guardiaId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < guardiaId.length; i++) {
    hash ^= guardiaId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) & 0x7fffffff;
}

/** Whether a time of day (minutes 0–1439) is inside [start, end), wrapping midnight. */
export function inQuietHours(minuteOfDay: number, quiet: QuietHours | null | undefined): boolean {
  if (!quiet || !isHHMM(quiet.start) || !isHHMM(quiet.end)) return false;
  const from = toMinutes(quiet.start);
  const to = toMinutes(quiet.end);
  if (from === to) return false;
  return from < to
    ? minuteOfDay >= from && minuteOfDay < to
    : minuteOfDay >= from || minuteOfDay < to;
}

/**
 * V11-1: one reminder `leadMinutes` before each upcoming guardia. Pure and
 * recomputed from the current guardias, so editing or moving a guardia moves
 * its reminder and deleting it drops it. A guardia whose reminder time has
 * already passed gets none by default.
 */
export function planReminders(input: ReminderPlanInput): ReminderPlan {
  const lead = input.leadMinutes ?? REMINDER_LEAD_MINUTES;
  const horizon = input.nowMinute + (input.horizonDays ?? REMINDER_HORIZON_DAYS) * MINUTES_PER_DAY;
  const max = input.max ?? REMINDER_MAX;
  const names = new Map(input.institutions.map((inst) => [inst.id, inst.name]));

  const all: PlannedReminder[] = [];
  for (const g of input.guardias) {
    if (g.deletedAt) continue;
    if (!isHHMM(g.start) || !isHHMM(g.end)) continue;
    const begins = startMinute(g.date, g.start);
    const fire = begins - lead;
    if (begins > horizon) continue;
    if (fire <= input.nowMinute && !(input.includeDue && begins > input.nowMinute)) continue;
    all.push({
      id: reminderIdFor(g.id),
      guardiaId: g.id,
      institutionId: g.institutionId,
      institutionName: names.get(g.institutionId) ?? '',
      date: g.date,
      start: g.start,
      end: g.end,
      fireMinute: fire,
      startMinute: begins,
      quiet: inQuietHours(
        ((fire % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY,
        input.quiet,
      ),
    });
  }
  all.sort((a, b) => a.fireMinute - b.fireMinute || a.guardiaId.localeCompare(b.guardiaId));
  const upcoming = all.filter((r) => r.fireMinute > input.nowMinute);
  // Only Android knows which due entries still have an outstanding alarm. Send all candidates
  // for reconciliation while reserving the planning limit for new, future alarms.
  const due = input.includeDue
    ? all.filter((r) => !r.quiet && r.fireMinute <= input.nowMinute)
    : [];
  return {
    scheduled: [...due, ...upcoming.filter((r) => !r.quiet).slice(0, max)],
    next: upcoming[0] ?? null,
  };
}

/** The civil date of an absolute minute. */
export function dateOfMinute(minute: number): IsoDate {
  return fromEpochDay(Math.floor(minute / MINUTES_PER_DAY));
}
