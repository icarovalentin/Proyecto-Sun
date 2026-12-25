import {
  periodOf,
  type Amount,
  type Batch,
  type BatchStatus,
  type CsvExportRange,
  type Guardia,
  type Institution,
  type Period,
} from '@sun/core';
import type { Translator } from '@sun/i18n';
import type { TeamMember, TeamProfession, TeamShift } from '../equipos/equiposClient';
import { asuncionDateOf, asuncionTimeOf, memberColor, memberLabel } from '../equipos/equiposModel';
import { monthReport, roleOfShift, shiftHours, turnOfShift } from '../equipos/teamPlanning';

/** One cell: a text, or an amount (null when it is private to the reader). */
export interface ReportCell {
  text?: string;
  amount?: Amount | null;
  sub?: string;
  subAmount?: Amount;
}

export interface ReportColumn {
  label: string;
  /** CSS pixels; the column without it takes what is left. */
  width?: number;
  right?: boolean;
}

/** A list report: totals on top, a bar per group and then the detail of each group. */
export interface ReportData {
  filename: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  person: string;
  accent: string;
  totalLabel: string;
  total: Amount | null;
  kpis: { label: string; value: string }[];
  barsTitle: string;
  summaryTitle: string;
  summary: { name: string; count: string; hours: number; total: Amount | null }[];
  columns: ReportColumn[];
  groups: {
    id: string;
    name: string;
    color: string;
    bar: number;
    hours: number;
    count: string;
    total: Amount | null;
    rows: { id: string; cells: ReportCell[] }[];
  }[];
}

const plus = (a: Amount | null, b: Amount | null) => (a === null || b === null ? null : a + b);
const sum = (list: readonly number[]) => list.reduce((acc, n) => acc + n, 0);

export function hoursText(t: Translator, hours: number): string {
  return t.t('equipos.hoursShort', {
    hours: String(Math.round(hours * 100) / 100).replace('.', ','),
  });
}

/** "Diciembre 2026" */
function monthTitle(t: Translator, period: Period): string {
  const text = t.date(`${period}-01`, { month: 'long', year: 'numeric' }).replace(' de ', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function dayText(t: Translator, date: string): string {
  const weekday = t.date(date, { weekday: 'short' }).replace('.', '');
  return `${date.slice(8, 10)}/${date.slice(5, 7)} ${weekday}`;
}

function fullDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

function statusText(t: Translator, status: BatchStatus): string {
  if (status === 'cobrado') return t.t('fin.statusCobrado');
  return t.t(status === 'atrasado' ? 'fin.statusVencido' : 'fin.statusPendiente');
}

/** Guardias or cobros of a month, a year or everything: the same rows as the spreadsheet. */
export function buildPersonalReport({
  t,
  dataset,
  range,
  period,
  institutionId,
  guardias,
  batches,
  institutions,
  person,
}: {
  t: Translator;
  dataset: 'guardias' | 'cobros';
  range: CsvExportRange;
  period: Period;
  institutionId: string | null;
  guardias: readonly Guardia[];
  batches: readonly Batch[];
  institutions: readonly Pick<Institution, 'id' | 'name' | 'color'>[];
  person: { name: string; details: string[] };
}): ReportData {
  const scope = range === 'all' ? '' : range === 'year' ? period.slice(0, 4) : period;
  const wanted = (id: string, date: string) =>
    (!institutionId || id === institutionId) && date.startsWith(scope);
  const lotes = batches
    .filter((b) => wanted(b.institutionId, b.period))
    .sort((a, b) => a.period.localeCompare(b.period));
  const list = guardias
    .filter((g) => !g.deletedAt && wanted(g.institutionId, g.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const statusOf = new Map(batches.map((b) => [`${b.institutionId}|${b.period}`, b.status]));
  const guardiasCount = (count: number) => t.t('pdf.guardiasCount', { count });
  const byCobros = dataset === 'cobros';
  const total = sum(byCobros ? lotes.map((b) => b.total) : list.map((g) => g.amount));
  const hours = sum((byCobros ? lotes : list).map((x) => x.hours));
  const count = byCobros ? sum(lotes.map((b) => b.count)) : list.length;

  const groups = [...new Set((byCobros ? lotes : list).map((x) => x.institutionId))]
    .map((id): ReportData['groups'][number] => {
      const institution = institutions.find((i) => i.id === id);
      const mine = list.filter((g) => g.institutionId === id);
      const myLotes = lotes.filter((b) => b.institutionId === id);
      const amount = sum(byCobros ? myLotes.map((b) => b.total) : mine.map((g) => g.amount));
      return {
        id,
        name: institution?.name ?? t.t('inst.deletedName'),
        color: institution?.color ?? '#A9A3B5',
        bar: amount,
        hours: sum((byCobros ? myLotes : mine).map((x) => x.hours)),
        count: guardiasCount(byCobros ? sum(myLotes.map((b) => b.count)) : mine.length),
        total: amount,
        rows: byCobros
          ? myLotes.map((b) => ({
              id: b.key,
              cells: [
                { text: monthTitle(t, b.period) },
                { text: String(b.count) },
                { text: hoursText(t, b.hours) },
                { text: fullDate(b.dueDate) },
                {
                  text: statusText(t, b.status),
                  sub: b.status === 'cobrado' && b.cobro ? fullDate(b.cobro.paidOn) : undefined,
                },
                { amount: b.total },
              ],
            }))
          : mine.map((g) => {
              const status = statusOf.get(`${id}|${periodOf(g.date)}`);
              const tipo = t.t(`tipoDia.${g.tipoDia}` as never);
              return {
                id: g.id,
                cells: [
                  {
                    text: dayText(t, g.date),
                    sub: range === 'month' ? undefined : g.date.slice(0, 4),
                  },
                  { text: t.t(`jornada.${g.jornada}` as never) },
                  { text: `${g.start}–${g.end}` },
                  {
                    text: g.holidayName ? `${tipo} · ${g.holidayName}` : tipo,
                    sub: g.note.trim() || undefined,
                  },
                  { text: hoursText(t, g.hours) },
                  { text: status ? statusText(t, status) : '' },
                  { amount: g.amount },
                ],
              };
            }),
      };
    })
    .sort((a, b) => b.bar - a.bar);

  const collected = sum(
    lotes.map((b) => (b.status === 'cobrado' ? (b.received ?? b.total) : b.paidSoFar)),
  );
  const open = sum(lotes.map((b) => (b.status === 'cobrado' ? 0 : b.total - b.paidSoFar)));
  const summary: ReportData['summary'] = byCobros
    ? (['cobrado', 'pendiente', 'atrasado'] as const).flatMap((status) => {
        const some = lotes.filter((b) => b.status === status);
        if (some.length === 0) return [];
        return [
          {
            name: statusText(t, status),
            count: guardiasCount(sum(some.map((b) => b.count))),
            hours: sum(some.map((b) => b.hours)),
            total: sum(some.map((b) => b.total)),
          },
        ];
      })
    : range === 'month'
      ? (['diurna', 'nocturna'] as const).flatMap((jornada) => {
          const some = list.filter((g) => g.jornada === jornada);
          if (some.length === 0) return [];
          return [
            {
              name: t.t(jornada === 'diurna' ? 'pdf.diurnas' : 'pdf.nocturnas'),
              count: guardiasCount(some.length),
              hours: sum(some.map((g) => g.hours)),
              total: sum(some.map((g) => g.amount)),
            },
          ];
        })
      : [...new Set(list.map((g) => periodOf(g.date)))].map((month) => {
          const some = list.filter((g) => periodOf(g.date) === month);
          return {
            name: monthTitle(t, month),
            count: guardiasCount(some.length),
            hours: sum(some.map((g) => g.hours)),
            total: sum(some.map((g) => g.amount)),
          };
        });

  const only = institutionId ? groups[0]?.name : undefined;
  return {
    filename: `sun-${dataset}-${scope || 'todo'}.pdf`,
    eyebrow: t.t(byCobros ? 'report.cobros' : 'report.guardias'),
    title:
      range === 'month'
        ? monthTitle(t, period)
        : range === 'year'
          ? t.t('exportCsv.year', { year: scope })
          : t.t('report.all'),
    subtitle: [person.name, only].filter(Boolean).join(' · '),
    person: person.details.filter(Boolean).join(' · '),
    accent: '#FF7A1A',
    totalLabel: t.t('report.total'),
    total,
    kpis: byCobros
      ? [
          { label: t.t('pdf.kGuardias'), value: String(count) },
          { label: t.t('report.collected'), value: t.money(collected) },
          { label: t.t('report.open'), value: t.money(open) },
        ]
      : [
          { label: t.t('pdf.kGuardias'), value: String(count) },
          { label: t.t('pdf.kHours'), value: hoursText(t, hours) },
          { label: t.t('report.institutions'), value: String(groups.length) },
        ],
    barsTitle: t.t('report.byInstitution'),
    summaryTitle: t.t(
      byCobros ? 'report.byStatus' : range === 'month' ? 'report.byJornada' : 'report.byMonth',
    ),
    summary,
    columns: byCobros
      ? [
          { label: t.t('report.colMonth') },
          { label: t.t('pdf.kGuardias'), width: 80, right: true },
          { label: t.t('pdf.colHours'), width: 70, right: true },
          { label: t.t('report.colDue'), width: 100, right: true },
          { label: t.t('report.colStatus'), width: 100, right: true },
          { label: t.t('pdf.colAmount'), width: 110, right: true },
        ]
      : [
          { label: t.t('pdf.colDate'), width: 76 },
          { label: t.t('pdf.colJornada'), width: 74 },
          { label: t.t('pdf.colHorario'), width: 90 },
          { label: t.t('pdf.colTipo') },
          { label: t.t('pdf.colHours'), width: 56, right: true },
          { label: t.t('report.colStatus'), width: 80, right: true },
          { label: t.t('pdf.colAmount'), width: 100, right: true },
        ],
    groups,
  };
}

/** The month of a team: who worked, when, how long and for how much. */
export function buildTeamReport({
  t,
  period,
  team,
  shifts,
  members,
  roles,
}: {
  t: Translator;
  period: Period;
  team: { name: string; color: string };
  shifts: readonly TeamShift[];
  members: readonly TeamMember[];
  roles: readonly TeamProfession[];
}): ReportData {
  const people = monthReport(shifts, period);
  const all = people.flatMap((p) => p.shifts);
  const roleName = (s: TeamShift) => roleOfShift(s, roles)?.name ?? s.role;
  const guardiasCount = (count: number) => t.t('pdf.guardiasCount', { count });
  const totalOf = (list: readonly TeamShift[]) =>
    list.reduce<Amount | null>((acc, s) => plus(acc, s.amount), 0);
  const teamSlug = slug(team.name);
  return {
    filename: `sun-equipo-${teamSlug ? `${teamSlug}-` : ''}${period}.pdf`,
    eyebrow: t.t('report.team'),
    title: monthTitle(t, period),
    subtitle: team.name,
    person: '',
    accent: team.color,
    totalLabel: t.t('report.total'),
    total: totalOf(all),
    kpis: [
      { label: t.t('report.people'), value: String(people.length) },
      { label: t.t('pdf.kGuardias'), value: String(all.length) },
      { label: t.t('pdf.kHours'), value: hoursText(t, sum(people.map((p) => p.hours))) },
    ],
    barsTitle: t.t('report.byPerson'),
    summaryTitle: t.t('report.byRole'),
    summary: [...new Set(all.map(roleName))].map((name) => {
      const some = all.filter((s) => roleName(s) === name);
      return {
        name,
        count: guardiasCount(some.length),
        hours: sum(some.map(shiftHours)),
        total: totalOf(some),
      };
    }),
    columns: [
      { label: t.t('pdf.colDate'), width: 80 },
      { label: t.t('pdf.colJornada'), width: 80 },
      { label: t.t('pdf.colHorario'), width: 92 },
      { label: t.t('equipos.csvRole').toUpperCase() },
      { label: t.t('pdf.colHours'), width: 56, right: true },
      { label: t.t('pdf.colAmount'), width: 110, right: true },
    ],
    groups: people.map((p) => ({
      id: p.memberId,
      // The person's name, not "Vos": the report is read by somebody else.
      name: memberLabel(p.memberId, members, null, t),
      color: memberColor(p.memberId, members),
      bar: p.hours,
      hours: p.hours,
      count: guardiasCount(p.shifts.length),
      total: p.total,
      rows: p.shifts.map((s) => ({
        id: s.id,
        cells: [
          { text: dayText(t, asuncionDateOf(s.startsAt)) },
          { text: t.t(turnOfShift(s) === 'day' ? 'jornada.diurna' : 'jornada.nocturna') },
          { text: `${asuncionTimeOf(s.startsAt)}–${asuncionTimeOf(s.endsAt)}` },
          s.bonus
            ? { text: roleName(s), sub: `${t.t('report.bonus')} + `, subAmount: s.bonus }
            : { text: roleName(s) },
          { text: hoursText(t, shiftHours(s)) },
          { amount: s.amount },
        ],
      })),
    })),
  };
}
