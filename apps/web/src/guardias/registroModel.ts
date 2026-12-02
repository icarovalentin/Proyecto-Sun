import {
  addDays,
  conflictsFor,
  crossesMidnight,
  dayOfWeek,
  isHHMM,
  preview,
  rateSource,
  split24,
  toMinutes,
  type Amount,
  type ConflictReport,
  type Guardia,
  type HHMM,
  type Institution,
  type IsoDate,
  type Jornada,
  type Preview,
  type RatingContext,
  type ShiftTimes,
  type TipoDia,
} from '@sun/core';

export type BlockMode = 'diurna' | 'nocturna' | '24h';

export interface RegistroEvaluation {
  validTimes: boolean;
  shifts: ShiftTimes[];
  previews: Preview[];
  totalSuggested: Amount;
  conflicts: ConflictReport<Guardia>;
  inheritsFrom: { jornada: Jornada; tipoDia: TipoDia } | null;
}

export function weekStripFor(date: IsoDate): IsoDate[] {
  const offset = (dayOfWeek(date) + 6) % 7;
  const monday = addDays(date, -offset);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function dialGradient(
  blockMode: BlockMode,
  start: HHMM,
  end: HHMM,
  color: string,
  track: string,
): {
  gradient: string;
  activeAngles: { top: boolean; right: boolean; bottom: boolean; left: boolean };
} {
  if (blockMode === '24h') {
    return {
      gradient: `conic-gradient(${color} 0deg 360deg)`,
      activeAngles: { top: true, right: true, bottom: true, left: true },
    };
  }
  if (!isHHMM(start) || !isHHMM(end)) {
    return {
      gradient: `conic-gradient(${track} 0deg 360deg)`,
      activeAngles: { top: false, right: false, bottom: false, left: false },
    };
  }
  const sDeg = (toMinutes(start) / 1440) * 360;
  const eDeg = (toMinutes(end) / 1440) * 360;
  const wraps = crossesMidnight(start, end);
  const inArc = (deg: number) => (wraps ? deg < eDeg || deg >= sDeg : deg >= sDeg && deg < eDeg);
  const gradient = wraps
    ? `conic-gradient(${color} 0deg ${eDeg}deg, ${track} ${eDeg}deg ${sDeg}deg, ${color} ${sDeg}deg 360deg)`
    : `conic-gradient(${track} 0deg ${sDeg}deg, ${color} ${sDeg}deg ${eDeg}deg, ${track} ${eDeg}deg 360deg)`;

  return {
    gradient,
    activeAngles: {
      top: inArc(0),
      right: inArc(90),
      bottom: inArc(180),
      left: inArc(270),
    },
  };
}

function mergeConflicts(reports: ConflictReport<Guardia>[]): ConflictReport<Guardia> {
  const overlapsMap = new Map<string, Guardia>();
  const sameDayMap = new Map<string, Guardia>();
  for (const r of reports) {
    for (const g of r.overlaps) overlapsMap.set(g.id, g);
    for (const g of r.sameDay) sameDayMap.set(g.id, g);
  }
  for (const id of overlapsMap.keys()) sameDayMap.delete(id);
  const overlaps = [...overlapsMap.values()];
  const sameDay = [...sameDayMap.values()];
  const level = overlaps.length ? 'overlap' : sameDay.length ? 'sameDay' : 'free';
  return { level, overlaps, sameDay };
}

export function evaluateRegistro({
  institution,
  date,
  blockMode,
  start,
  end,
  startWith24,
  ctx,
  existingGuardias,
  editingId,
}: {
  institution: Institution;
  date: IsoDate;
  blockMode: BlockMode;
  start: HHMM;
  end: HHMM;
  startWith24: Jornada;
  ctx: RatingContext;
  existingGuardias: readonly Guardia[];
  editingId?: string;
}): RegistroEvaluation {
  if (blockMode === '24h') {
    const pair = split24(date, institution.times, startWith24);
    const previews = pair.map((s) => preview(institution.rates, s, ctx));
    const totalSuggested = previews.reduce((sum, p) => sum + p.suggestedAmount, 0);
    const reports = pair.map((s) => conflictsFor({ id: editingId, ...s }, existingGuardias));
    return {
      validTimes: true,
      shifts: pair,
      previews,
      totalSuggested,
      conflicts: mergeConflicts(reports),
      inheritsFrom: null,
    };
  }

  if (!isHHMM(start) || !isHHMM(end)) {
    return {
      validTimes: false,
      shifts: [],
      previews: [],
      totalSuggested: 0,
      conflicts: { level: 'free', overlaps: [], sameDay: [] },
      inheritsFrom: null,
    };
  }

  const shift: ShiftTimes = { date, start, end };
  const p = preview(institution.rates, shift, ctx);
  const src = rateSource(institution.rates, p.jornada, p.tipoDia);
  const inheritsFrom = src.jornada !== p.jornada || src.tipoDia !== p.tipoDia ? src : null;

  return {
    validTimes: true,
    shifts: [shift],
    previews: [p],
    totalSuggested: p.suggestedAmount,
    conflicts: conflictsFor({ id: editingId, ...shift }, existingGuardias),
    inheritsFrom,
  };
}
