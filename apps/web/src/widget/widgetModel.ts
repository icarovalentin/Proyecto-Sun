import {
  isHHMM,
  startMinute,
  totalDebt,
  type Batch,
  type Guardia,
  type Institution,
} from '@sun/core';
import type { Translator } from '@sun/i18n';
import { epochMsOfCivilMinute } from '../reminders/clock';
import type { WidgetCalendar } from './widgetCalendar';

/**
 * V11-5 (approved drawing "Widget Android"): what the home-screen widget shows. Everything is
 * formatted here, in the app's own language, so the native widget only places text.
 */
export interface WidgetGuardia {
  /** Epoch ms; the widget drops a guardia once it has ended. */
  endsAt: number;
  /** "vie 19 · 19:00" (big widget). */
  when: string;
  /** "vie 19" and "19:00" (small widget, two lines). */
  day: string;
  time: string;
  inst: string;
  color: string;
  /** "hasta 07:00". */
  until: string;
}

export interface WidgetData {
  labels: { next: string; owed: string; add: string; empty: string; emptySub: string };
  owed: string;
  openLots: string;
  upcoming: WidgetGuardia[];
  /** The month calendar widget (EX-44). */
  calendar?: WidgetCalendar;
}

/** Enough guardias for the widget to stay right for days without the app opening. */
export const WIDGET_UPCOMING_MAX = 8;
const MINUTES_PER_DAY = 1440;

function shortDay(t: Translator, date: string): string {
  return t.date(date, { weekday: 'short', day: 'numeric' }).replace(/[.,]/g, '').toLowerCase();
}

export function buildWidgetData(input: {
  guardias: readonly Guardia[];
  institutions: readonly Institution[];
  batches: readonly Batch[];
  t: Translator;
  nowMinute: number;
}): WidgetData {
  const { t } = input;
  const insts = new Map(input.institutions.map((i) => [i.id, i]));
  const upcoming = input.guardias
    .filter((g) => !g.deletedAt && isHHMM(g.start) && isHHMM(g.end))
    .map((g) => {
      const begins = startMinute(g.date, g.start);
      let ends = startMinute(g.date, g.end);
      if (ends <= begins) ends += MINUTES_PER_DAY;
      return { g, begins, ends };
    })
    .filter((x) => x.ends > input.nowMinute)
    .sort((a, b) => a.begins - b.begins || a.g.id.localeCompare(b.g.id))
    .slice(0, WIDGET_UPCOMING_MAX)
    .map(({ g, ends }): WidgetGuardia => {
      const inst = insts.get(g.institutionId);
      const day = shortDay(t, g.date);
      return {
        endsAt: epochMsOfCivilMinute(ends),
        when: t.t('widget.when', { day, time: g.start }),
        day,
        time: g.start,
        inst: inst?.name ?? t.t('reminders.unknownInst'),
        color: inst?.color ?? '#0F9D8A',
        until: t.t('widget.until', { time: g.end }),
      };
    });
  const open = input.batches.filter((b) => b.status !== 'cobrado');
  // Same figure as "Te deben" in the app, so partial payments (V2-3) count once they exist.
  const owedTotal = totalDebt(input.batches);
  return {
    labels: {
      next: t.t('widget.next'),
      owed: t.t('widget.owed'),
      add: t.t('widget.add'),
      empty: t.t('widget.empty'),
      emptySub: t.t('widget.emptySub'),
    },
    owed: t.money(owedTotal),
    openLots: t.t('widget.openLots', { count: open.length }),
    upcoming,
  };
}
