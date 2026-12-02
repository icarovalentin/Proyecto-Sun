import {
  addDays,
  dayOfWeek,
  makeDate,
  type Amount,
  type Batch,
  type BatchStatus,
  type Guardia,
  type Institution,
  type IsoDate,
  type Jornada,
  type Period,
  type TipoDia,
} from '@sun/core';
import type { DevicePrefs, InstitutionReportInfo } from '../data/store';
import { EMPTY_REPORT_INFO } from '../data/store';

/** Everything the monthly PDF (docs/visual-reference/html/44-pdf-informe-institucion.html) prints. */
export interface InformeData {
  period: Period;
  institution: Institution;
  info: InstitutionReportInfo;
  person: {
    name: string;
    profession: string;
    city: string;
    regProf: string;
    ci: string;
    phone: string;
    email: string;
  };
  guardias: Guardia[];
  total: Amount;
  suggested: Amount;
  hours: number;
  status: BatchStatus;
  dueDate: IsoDate;
  daysUntilDue: number;
  paidOn: IsoDate | null;
  received: Amount;
  diurnas: { count: number; amount: Amount; hours: number };
  nocturnas: { count: number; amount: Amount; hours: number };
  weeks: { from: number; to: number; diurna: Amount; nocturna: Amount }[];
  rateGroups: {
    jornada: Jornada;
    tipoDia: TipoDia;
    rate: Amount;
    count: number;
    hours: number;
    subtotal: Amount;
  }[];
  months: { period: Period; total: Amount; status: BatchStatus | null }[];
  previous: { period: Period; total: Amount } | null;
  yearCollected: Amount;
  /** Days of the month, `null` = padding before the 1st (week starts Monday). */
  calendar: ({ day: number; diurna: boolean; nocturna: boolean } | null)[];
  notes: { date: IsoDate; note: string }[];
}

export function shiftPeriod(period: Period, delta: number): Period {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

function daysInMonth(period: Period): number {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export interface InformeInput {
  period: Period;
  institution: Institution;
  guardias: readonly Guardia[];
  batches: readonly Batch[];
  prefs: DevicePrefs;
  displayName: string | null;
  today: IsoDate;
}

export function buildInforme({
  period,
  institution,
  guardias: all,
  batches,
  prefs,
  displayName,
}: InformeInput): InformeData {
  const guardias = all
    .filter((g) => g.institutionId === institution.id && g.date.startsWith(period))
    .sort((a, b) =>
      a.date === b.date ? a.start.localeCompare(b.start) : a.date.localeCompare(b.date),
    );
  const batch = batches.find((b) => b.institutionId === institution.id && b.period === period);

  const sum = (list: readonly Guardia[]) => list.reduce((acc, g) => acc + g.amount, 0);
  const total = sum(guardias);
  const hours = guardias.reduce((acc, g) => acc + g.hours, 0);
  const d = guardias.filter((g) => g.jornada === 'diurna');
  const n = guardias.filter((g) => g.jornada === 'nocturna');

  // Weeks Monday → Sunday clipped to the month.
  const last = daysInMonth(period);
  const [y, m] = period.split('-').map(Number) as [number, number];
  const weeks: InformeData['weeks'] = [];
  let from = 1;
  while (from <= last) {
    const dow = dayOfWeek(makeDate(y, m, from)); // 0 = domingo
    const toSunday = dow === 0 ? 0 : 7 - dow;
    const to = Math.min(last, from + toSunday);
    const inWeek = guardias.filter((g) => {
      const day = Number(g.date.slice(8, 10));
      return day >= from && day <= to;
    });
    weeks.push({
      from,
      to,
      diurna: sum(inWeek.filter((g) => g.jornada === 'diurna')),
      nocturna: sum(inWeek.filter((g) => g.jornada === 'nocturna')),
    });
    from = to + 1;
  }

  const groups = new Map<string, InformeData['rateGroups'][number]>();
  for (const g of guardias) {
    const key = `${g.jornada}|${g.tipoDia}|${g.rate}`;
    const cur = groups.get(key) ?? {
      jornada: g.jornada,
      tipoDia: g.tipoDia,
      rate: g.rate,
      count: 0,
      hours: 0,
      subtotal: 0,
    };
    cur.count += 1;
    cur.hours += g.hours;
    cur.subtotal += g.amount;
    groups.set(key, cur);
  }
  const jOrder: Record<Jornada, number> = { diurna: 0, nocturna: 1 };
  const tOrder: Record<TipoDia, number> = { semana: 0, finde: 1, feriado: 2 };
  const rateGroups = [...groups.values()].sort(
    (a, b) => jOrder[a.jornada] - jOrder[b.jornada] || tOrder[a.tipoDia] - tOrder[b.tipoDia],
  );

  const months: InformeData['months'] = [];
  for (let i = 5; i >= 0; i--) {
    const p = shiftPeriod(period, -i);
    const b = batches.find((x) => x.institutionId === institution.id && x.period === p);
    months.push({ period: p, total: b?.total ?? 0, status: b?.status ?? null });
  }
  const prevPeriod = shiftPeriod(period, -1);
  const prevBatch = batches.find(
    (x) => x.institutionId === institution.id && x.period === prevPeriod,
  );
  const year = period.slice(0, 4);
  const yearCollected = batches
    .filter(
      (b) =>
        b.institutionId === institution.id && b.period.startsWith(year) && b.status === 'cobrado',
    )
    .reduce((acc, b) => acc + (b.received ?? b.total), 0);

  const firstDow = dayOfWeek(makeDate(y, m, 1));
  const pad = (firstDow + 6) % 7;
  const calendar: InformeData['calendar'] = Array.from({ length: pad }, () => null);
  for (let day = 1; day <= last; day++) {
    const date = makeDate(y, m, day);
    calendar.push({
      day,
      diurna: guardias.some((g) => g.date === date && g.jornada === 'diurna'),
      nocturna: guardias.some((g) => g.date === date && g.jornada === 'nocturna'),
    });
  }
  while (calendar.length % 7) calendar.push(null);

  const dueDate =
    batch?.dueDate ?? addDays(makeDate(y, m, last), Math.min(28, institution.diaPago));

  return {
    period,
    institution,
    info: { ...EMPTY_REPORT_INFO, ...(prefs.institutionInfo[institution.id] ?? {}) },
    person: {
      name: displayName ?? '',
      profession: prefs.profession,
      city: prefs.city,
      regProf: prefs.regProf,
      ci: prefs.ci,
      phone: prefs.phone,
      email: prefs.email,
    },
    guardias,
    total,
    suggested: guardias.reduce((acc, g) => acc + g.suggestedAmount, 0),
    hours,
    status: batch?.status ?? 'pendiente',
    dueDate,
    daysUntilDue: batch?.daysUntilDue ?? 0,
    paidOn: batch?.cobro?.paidOn ?? null,
    received: batch?.status === 'cobrado' ? (batch.received ?? batch.total) : 0,
    diurnas: { count: d.length, amount: sum(d), hours: d.reduce((a, g) => a + g.hours, 0) },
    nocturnas: { count: n.length, amount: sum(n), hours: n.reduce((a, g) => a + g.hours, 0) },
    weeks,
    rateGroups,
    months,
    previous: prevBatch ? { period: prevPeriod, total: prevBatch.total } : null,
    yearCollected,
    calendar,
    notes: guardias
      .filter((g) => g.note.trim())
      .map((g) => ({ date: g.date, note: g.note.trim() })),
  };
}

/** Percent change vs. previous month, one decimal; null when there is no base. */
export function changePct(current: Amount, previous: Amount | null | undefined): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function informeFileName(institutionName: string, period: Period): string {
  const slug = institutionName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `sun-informe-${slug || 'institucion'}-${period}.pdf`;
}
