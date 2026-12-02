import { useEffect, useMemo, useState, type DragEvent } from 'react';
import {
  crossesMidnight,
  isGuardiaLocked,
  periodOf,
  sumAmounts,
  type Batch,
  type Guardia,
  type IsoDate,
  type Period,
} from '@sun/core';
import { LockedError } from '@sun/data';
import {
  buildMonthGrid,
  capitalize,
  findNextGuardia,
  formatHeroDate,
  monthSummary,
  nextPeriod,
  prevPeriod,
} from '../calendar/calendarModel';
import {
  IconAlert,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconLock,
  IconMoon,
  IconPlus,
  IconSun,
  SunMark,
} from '../components/Icons';
import { ClockDial, SplitDayCell } from '../components/SolsticioUI';
import { useSun } from '../data/SunContext';
import type { AppRoute } from '../routes';
import { abbrevName, shortName } from '../ui/names';
import { useDesktop } from '../ui/useDesktop';
import { takeUndoDelete } from '../ui/undo';
import { CalendarioDesktop } from '../calendar/CalendarioDesktop';
import type { CalendarCell } from '../calendar/calendarModel';

const MONDAY_WEEK: readonly IsoDate[] = [
  '2026-11-30',
  '2026-12-01',
  '2026-12-02',
  '2026-12-03',
  '2026-12-04',
  '2026-12-05',
  '2026-12-06',
];

export interface CalendarioScreenProps {
  onNavigate: (
    route: AppRoute,
    opts?: { date?: IsoDate; editId?: string; duplicateId?: string; batchKey?: string },
  ) => void;
  initialPeriod?: Period;
  initialSelectedDate?: IsoDate;
}

/**
 * Solsticio Calendario (Main.dc.html + AEscritorio.dc.html).
 * Full-width split day/night grid, institution filter, next-shift 24h hero card,
 * holidays, "+1 día" badges, paid-batch lock indicator, and drag/move with Undo.
 */
export function CalendarioScreen({
  onNavigate,
  initialPeriod,
  initialSelectedDate,
}: CalendarioScreenProps) {
  const { store, state } = useSun();
  const { t, today, institutions, guardias, cobros, batches, ratingContext } = state;
  const isDesktop = useDesktop();

  const [period, setPeriod] = useState<Period>(() => initialPeriod ?? periodOf(today));
  const [selectedDate, setSelectedDate] = useState<IsoDate | null>(
    () => initialSelectedDate ?? null,
  );
  const [filterInstitutionId, setFilterInstitutionId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragTargetDate, setDragTargetDate] = useState<IsoDate | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveTargetDate, setMoveTargetDate] = useState<IsoDate>(today);
  const [lockAlert, setLockAlert] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<{ before: Guardia; after: Guardia } | null>(null);
  const [deletedUndo, setDeletedUndo] = useState<Guardia | null>(() => takeUndoDelete());
  useEffect(() => {
    if (!deletedUndo) return;
    const id = setTimeout(() => setDeletedUndo(null), 6000);
    return () => clearTimeout(id);
  }, [deletedUndo]);

  const institutionsById = useMemo(
    () => new Map(institutions.map((i) => [i.id, i])),
    [institutions],
  );

  const cells = useMemo(
    () =>
      buildMonthGrid({
        period,
        guardias,
        institutionsById,
        cobros,
        today,
        holidays: ratingContext.holidays,
        filterInstitutionId,
      }),
    [
      period,
      guardias,
      institutionsById,
      cobros,
      today,
      ratingContext.holidays,
      filterInstitutionId,
    ],
  );

  const summary = useMemo(
    () => monthSummary(period, guardias, filterInstitutionId),
    [period, guardias, filterInstitutionId],
  );

  const nextShift = useMemo(
    () => findNextGuardia(guardias, institutionsById, today),
    [guardias, institutionsById, today],
  );

  const monthName = capitalize(t.date(`${period}-01`, { month: 'long' }));
  const yearLabel = period.slice(0, 4);

  const weekdayLabels = useMemo(
    () =>
      MONDAY_WEEK.map((d) => ({
        short: t.date(d, { weekday: 'short' }).replace('.', '').slice(0, 2).toUpperCase(),
        long: t.date(d, { weekday: 'long' }).toUpperCase(),
      })),
    [t],
  );

  const selectedCell = useMemo(
    () => (selectedDate ? cells.find((c) => c.date === selectedDate) : undefined),
    [cells, selectedDate],
  );

  const selectedDayGuardias = useMemo(
    () =>
      selectedDate
        ? guardias.filter(
            (g) =>
              !g.deletedAt &&
              g.date === selectedDate &&
              (!filterInstitutionId || g.institutionId === filterInstitutionId),
          )
        : [],
    [guardias, selectedDate, filterInstitutionId],
  );

  const selectedHoliday = selectedDate
    ? (selectedCell?.holidayName ?? ratingContext.holidays(selectedDate))
    : null;

  // Desktop right rail summary (AEscritorio.dc.html): previous month or latest active period with batches
  const financeOverview = useMemo(() => {
    const prev = prevPeriod(period);
    const targetPeriod = batches.some((b) => b.period === prev)
      ? prev
      : batches.some((b) => b.period === period)
        ? period
        : (batches[0]?.period ?? prev);
    const inPeriod = batches.filter((b) => b.period === targetPeriod);
    const total = sumAmounts(inPeriod.map((b) => b.total));
    const collected = sumAmounts(
      inPeriod.filter((b) => b.status === 'cobrado').map((b) => b.received ?? b.total),
    );
    const pending = Math.max(0, total - collected);
    const pct = total > 0 ? Math.round((collected / total) * 100) : 0;
    const openBatches = batches.filter((b) => b.status !== 'cobrado').slice(0, 3);
    return {
      periodLabel: t.date(`${targetPeriod}-01`, { month: 'long' }).toUpperCase(),
      total,
      collected,
      pending,
      pct,
      openBatches,
    };
  }, [batches, period, t]);

  const handleMove = async (guardiaId: string, targetDate: IsoDate) => {
    setLockAlert(null);
    const g = guardias.find((item) => item.id === guardiaId);
    if (!g || g.date === targetDate) return;
    try {
      const result = await store.moveGuardia(guardiaId, targetDate);
      setUndoState(result);
      setSelectedDate(targetDate);
      setPeriod(periodOf(targetDate));
      setMovingId(null);
    } catch (err) {
      if (err instanceof LockedError) {
        setLockAlert(t.t('cal.lockedHint'));
      } else {
        throw err;
      }
    }
  };

  const handleUndo = async () => {
    if (!undoState) return;
    setLockAlert(null);
    try {
      await store.restoreGuardia(undoState.before);
      setSelectedDate(undoState.before.date);
      setPeriod(periodOf(undoState.before.date));
      setUndoState(null);
    } catch (err) {
      if (err instanceof LockedError) {
        setLockAlert(t.t('cal.lockedHint'));
      } else {
        throw err;
      }
    }
  };

  const goToToday = () => {
    setPeriod(periodOf(today));
    setSelectedDate(null);
    setMovingId(null);
    setLockAlert(null);
  };

  const nextEyebrow = (kind: 'today' | 'tomorrow' | 'upcoming', date: IsoDate) => {
    const prefix =
      kind === 'today'
        ? t.t('cal.nextToday')
        : kind === 'tomorrow'
          ? t.t('cal.nextTomorrow')
          : t.t('cal.nextUpcoming');
    return `${prefix} · ${formatHeroDate(date, t.locale)}`;
  };

  const openBatchMeta = (b: Batch) => {
    if (b.status === 'atrasado') return t.t('batch.atrasado', { days: b.daysOverdue });
    return t.t('cal.dueOn', { date: t.date(b.dueDate, { day: 'numeric', month: 'short' }) });
  };

  const onCellClick = (c: CalendarCell) => {
    setMovingId(null);
    setLockAlert(null);
    setSelectedDate((curr) => (curr === c.date ? null : c.date));
    if (c.isOutsideMonth) setPeriod(periodOf(c.date));
  };

  const cellProps = (c: CalendarCell) => ({
    'aria-label': [
      t.date(c.date),
      c.holidayName ?? '',
      c.diurnas.length ? `${c.diurnas.length} ${t.t('jornada.diurna')}` : '',
      c.nocturnas.length ? `${c.nocturnas.length} ${t.t('jornada.nocturna')}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    'aria-selected': c.date === selectedDate,
    title: c.holidayName ?? undefined,
    'data-date': c.date,
    onDragOver: (e: DragEvent) => {
      if (!draggingId) return;
      e.preventDefault();
      if (dragTargetDate !== c.date) setDragTargetDate(c.date);
    },
    onDragLeave: () => {
      if (dragTargetDate === c.date) setDragTargetDate(null);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain') || draggingId;
      setDraggingId(null);
      setDragTargetDate(null);
      if (id) void handleMove(id, c.date);
    },
  });

  const dayExtras = (
    <>
      {/* Lock violation alert (R12) */}
      {lockAlert && (
        <section role="alert" className="sol-cal-alert">
          <span className="sol-cal-alert-icon" aria-hidden="true">
            <IconAlert size={18} />
          </span>
          <span>{lockAlert}</span>
        </section>
      )}

      {/* Selected day detail drawer & drag/move controls (opens cleanly on day tap) */}
      {selectedDate && (
        <section key={selectedDate} className="sol-cal-day-card" aria-label={t.date(selectedDate)}>
          <div className="sol-cal-day-head">
            <div>
              <h2 className="sol-cal-day-title">{capitalize(t.date(selectedDate))}</h2>
              {selectedHoliday && <span className="sol-cal-holiday-pill">{selectedHoliday}</span>}
            </div>
            <div className="sol-cal-day-head-actions">
              <button
                type="button"
                className="sol-cal-day-add"
                onClick={() => onNavigate('registro', { date: selectedDate })}
              >
                <IconPlus size={14} strokeWidth={2.8} />
                <span>{t.t('cal.addThisDay')}</span>
              </button>
              <button
                type="button"
                className="sol-cal-day-close"
                aria-label={t.t('nav.close')}
                onClick={() => {
                  setSelectedDate(null);
                  setMovingId(null);
                }}
              >
                <IconClose size={16} strokeWidth={2.4} />
              </button>
            </div>
          </div>

          {selectedDayGuardias.length === 0 ? (
            <p className="sol-muted" style={{ marginTop: 4 }}>
              {institutions.length === 0 ? t.t('cal.emptyInstitutions') : t.t('cal.dayEmpty')}
            </p>
          ) : (
            <div className="sol-cal-day-list">
              {selectedDayGuardias.map((g) => {
                const inst = institutionsById.get(g.institutionId);
                const locked = isGuardiaLocked(g, cobros);
                const nextDay = crossesMidnight(g.start, g.end);
                const isMoving = movingId === g.id;
                const color = inst?.color ?? '#3E3A4D';

                return (
                  <article
                    key={g.id}
                    draggable={!locked}
                    onDragStart={(e) => {
                      if (locked) return;
                      e.dataTransfer.setData('text/plain', g.id);
                      setDraggingId(g.id);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setDragTargetDate(null);
                    }}
                    className={`sol-guardia-chip ${locked ? 'is-locked' : ''}`}
                  >
                    <SplitDayCell
                      size="sm"
                      topColor={g.jornada === 'diurna' ? color : null}
                      bottomColor={g.jornada === 'nocturna' ? color : null}
                      locked={locked}
                    />
                    <div className="sol-guardia-chip-body">
                      <div className="sol-guardia-chip-top">
                        <strong>{inst?.name ?? g.institutionId}</strong>
                        {locked && (
                          <span className="sol-pill sol-pill--cobrado">
                            <IconLock size={10} />
                            {t.t('cal.lockedBadge')}
                          </span>
                        )}
                      </div>
                      <span className="sol-guardia-chip-meta">
                        {g.jornada === 'diurna' ? <IconSun size={12} /> : <IconMoon size={11} />}
                        <span>
                          {t.t(`jornada.${g.jornada}`)} {g.start} → {g.end}
                        </span>
                        {nextDay && <span className="sol-tag">{t.t('guardia.nextDay')}</span>}
                        <span>· {g.holidayName ?? t.t(`tipoDia.${g.tipoDia}`)}</span>
                      </span>
                      {g.note && <span className="sol-guardia-chip-note">{g.note}</span>}
                    </div>
                    <div className="sol-guardia-chip-end">
                      <strong className="sol-guardia-chip-amount">{t.money(g.amount)}</strong>
                      <div className="sol-chip-actions">
                        <button
                          type="button"
                          className="sol-mini-btn"
                          onClick={() => onNavigate('registro', { duplicateId: g.id, date: today })}
                        >
                          {t.t('cal.duplicate')}
                        </button>
                        {!locked && !isMoving && (
                          <>
                            <button
                              type="button"
                              className="sol-mini-btn"
                              onClick={() => onNavigate('registro', { editId: g.id })}
                            >
                              {t.t('cal.edit')}
                            </button>
                            <button
                              type="button"
                              className="sol-mini-btn"
                              onClick={() => {
                                setMovingId(g.id);
                                setMoveTargetDate(g.date);
                                setLockAlert(null);
                              }}
                            >
                              {t.t('cal.move')}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isMoving && !locked && (
                      <form
                        className="sol-move-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleMove(g.id, moveTargetDate);
                        }}
                      >
                        <label className="sol-move-label">
                          <span>{t.t('cal.moveTo')}</span>
                          <input
                            type="date"
                            value={moveTargetDate}
                            onChange={(e) => setMoveTargetDate(e.target.value)}
                            required
                          />
                        </label>
                        <div className="sol-move-actions">
                          <button type="submit" className="sol-mini-btn sol-mini-btn--primary">
                            {t.t('cal.confirmMove')}
                          </button>
                          <button
                            type="button"
                            className="sol-mini-btn"
                            onClick={() => setMovingId(null)}
                          >
                            {t.t('cal.cancel')}
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </>
  );

  const extras = (
    <>
      {deletedUndo && !undoState && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>{t.t('guardia.deletedToast')}</span>
          <button
            type="button"
            className="sol-undo-btn"
            onClick={() => {
              const g = deletedUndo;
              setDeletedUndo(null);
              void store.restoreGuardia(g);
            }}
          >
            {t.t('cal.undo')}
          </button>
        </div>
      )}
      {/* Floating Undo Toast after moving a guardia (F1-2) */}
      {undoState && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>
            {t.t('cal.movedToast', {
              date: t.date(undoState.after.date),
              amount: t.money(undoState.after.amount),
            })}
          </span>
          <button type="button" className="sol-undo-btn" onClick={() => void handleUndo()}>
            {t.t('cal.undo')}
          </button>
        </div>
      )}
    </>
  );

  const currentPeriod = periodOf(today);
  const openBatches = batches
    .filter((b) => b.status !== 'cobrado' && b.period < currentPeriod)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 3)
    .map((b) => {
      const inst = institutionsById.get(b.institutionId);
      return {
        batch: b,
        color: inst?.color ?? '#3E3A4D',
        label: `${abbrevName(inst?.name ?? b.institutionId)} · ${t
          .date(`${b.period}-01`, { month: 'short' })
          .replace('.', '')}`,
        overdue: b.status === 'atrasado',
        meta:
          b.status === 'atrasado'
            ? t.t('cal.overdueAgo', { days: b.daysOverdue })
            : t.t('cal.dueOn', {
                date: t.date(b.dueDate, { day: 'numeric', month: 'short' }).replace('.', ''),
              }),
      };
    });

  if (isDesktop) {
    return (
      <>
        <CalendarioDesktop
          t={t}
          monthName={monthName}
          yearLabel={yearLabel}
          summary={summary}
          weekdays={weekdayLabels.map((w) => w.long)}
          cells={cells}
          institutions={institutions}
          filterInstitutionId={filterInstitutionId}
          onFilter={setFilterInstitutionId}
          onToday={goToToday}
          onPrev={() => setPeriod((p) => prevPeriod(p))}
          onNext={() => setPeriod((p) => nextPeriod(p))}
          onCell={onCellClick}
          cellProps={cellProps}
          nextShift={nextShift}
          nextEyebrow={nextShift ? nextEyebrow(nextShift.kind, nextShift.guardia.date) : ''}
          onNextShift={() => {
            if (!nextShift) return;
            setPeriod(periodOf(nextShift.guardia.date));
            setSelectedDate(nextShift.guardia.date);
            setMovingId(null);
            setLockAlert(null);
          }}
          finance={financeOverview}
          openBatches={openBatches}
          onBatch={(b) => onNavigate('lote', { batchKey: b.key })}
          emptyNext={{
            title: t.t('cal.noUpcoming'),
            sub: t.t('cal.noUpcomingSub'),
            onClick: () => onNavigate('registro', { date: today }),
          }}
          noDebts={t.t('cal.noDebts')}
        >
          {dayExtras}
        </CalendarioDesktop>
        {extras}
      </>
    );
  }

  return (
    <div className="sol-cal-layout">
      {/* Mobile-only top brand bar (Main.dc.html) */}
      <header className="sol-cal-mobile-top">
        <div className="sol-brand-inline">
          <SunMark size={30} label={t.t('app.name')} />
          <span className="sol-brand-wordmark">{t.t('app.name')}</span>
        </div>
        <button type="button" className="sol-hoy-btn" onClick={goToToday}>
          {t.t('cal.hoy')}
        </button>
      </header>

      {/* Title row (row 1 col 1 on desktop; right below Sun/Hoy header on mobile) */}
      <section className="sol-cal-title-wrap">
        <div className="sol-cal-title-row">
          <h1 className="sol-h1 sol-h1-lg">
            {monthName} <span className="sol-cal-year">{yearLabel}</span>
          </h1>
          <div className="sol-cal-nav-btns">
            <button type="button" className="sol-hoy-btn sol-hoy-btn--desktop" onClick={goToToday}>
              {t.t('cal.hoy')}
            </button>
            <button
              type="button"
              className="sol-arrow-btn"
              aria-label={t.t('cal.prevMonth')}
              onClick={() => setPeriod((p) => prevPeriod(p))}
            >
              <IconChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="sol-arrow-btn"
              aria-label={t.t('cal.nextMonth')}
              onClick={() => setPeriod((p) => nextPeriod(p))}
            >
              <IconChevronRight size={18} />
            </button>
          </div>
        </div>
        <p className="sol-cal-summary">
          {t.t('cal.summaryCounts', { count: summary.count, hours: summary.hours })}{' '}
          <strong className="sol-cal-summary-amount">{t.money(summary.total)}</strong>{' '}
          {t.t('cal.projected')}
        </p>
      </section>

      {/* Hero Next Guardia + Desktop Right Rail (directly under month summary on mobile; right col on desktop) */}
      <aside className="sol-cal-rail">
        {nextShift ? (
          <button
            type="button"
            className="sol-hero-card"
            onClick={() => {
              setPeriod(periodOf(nextShift.guardia.date));
              setSelectedDate(nextShift.guardia.date);
              setMovingId(null);
              setLockAlert(null);
            }}
          >
            <ClockDial
              className="sol-hero-dial"
              mode={nextShift.guardia.jornada}
              accentColor={nextShift.institution?.color ?? '#FF7A1A'}
              trackColor="rgba(255, 255, 255, 0.12)"
              innerBg="var(--hero-bg)"
            >
              <span className="sol-hero-hours">
                {t.t('guardia.hours', { hours: nextShift.guardia.hours })}
              </span>
            </ClockDial>
            <span className="sol-hero-body">
              <span className="sol-hero-eyebrow">
                {nextEyebrow(nextShift.kind, nextShift.guardia.date)}
              </span>
              <span className="sol-hero-title">
                <span className="sol-hero-title-icon" aria-hidden="true">
                  {nextShift.guardia.jornada === 'diurna' ? (
                    <IconSun size={16} strokeWidth={2.2} />
                  ) : (
                    <IconMoon size={16} strokeWidth={2.2} />
                  )}
                </span>
                <span>
                  {`${t.t(`jornada.${nextShift.guardia.jornada}`)} ${nextShift.guardia.start.slice(0, 2)} → ${nextShift.guardia.end.slice(0, 2)}`}
                </span>
              </span>
              <span className="sol-hero-bottom">
                <span className="sol-hero-inst">
                  <span
                    className="sol-inst-dot"
                    style={{ background: nextShift.institution?.color ?? '#FF7A1A' }}
                  />
                  {nextShift.institution?.name ?? ''}
                </span>
                <strong className="sol-hero-amount">{t.money(nextShift.guardia.amount)}</strong>
              </span>
            </span>
          </button>
        ) : (
          <button
            type="button"
            className="sol-hero-card sol-hero-card--empty"
            onClick={() => onNavigate('registro', { date: today })}
          >
            <ClockDial
              className="sol-hero-dial"
              mode="diurna"
              accentColor="#FF7A1A"
              trackColor="rgba(255, 255, 255, 0.12)"
              innerBg="var(--hero-bg)"
            >
              <span className="sol-hero-hours">12 h</span>
            </ClockDial>
            <span className="sol-hero-body">
              <span className="sol-hero-eyebrow">{t.t('cal.noUpcoming')}</span>
              <span className="sol-hero-empty-sub">{t.t('cal.noUpcomingSub')}</span>
            </span>
          </button>
        )}

        {/* Desktop-only finance donut + pending batches cards (AEscritorio.dc.html) */}
        <section className="sol-rail-card sol-desktop-only">
          <ClockDial
            mode="full24"
            customGradient={
              financeOverview.total > 0
                ? `conic-gradient(#12805C 0deg ${Math.round(financeOverview.pct * 3.6)}deg, #FF7A1A ${Math.round(financeOverview.pct * 3.6)}deg 360deg)`
                : 'conic-gradient(var(--track) 0deg 360deg)'
            }
            size={92}
            inset={13}
            innerBg="var(--card)"
          >
            <span className="sol-rail-pct">{financeOverview.pct}%</span>
          </ClockDial>
          <div className="sol-rail-donut-meta">
            <span className="sol-eyebrow">{financeOverview.periodLabel}</span>
            <strong className="sol-rail-total">{t.money(financeOverview.total)}</strong>
            <div className="sol-rail-row">
              <span>
                <span className="sol-inst-dot" style={{ background: '#12805C' }} />
                {t.t('cal.cobrado')}
              </span>
              <span>{t.money(financeOverview.collected)}</span>
            </div>
            <div className="sol-rail-row">
              <span>
                <span className="sol-inst-dot" style={{ background: '#FF7A1A' }} />
                {t.t('cal.pendiente')}
              </span>
              <span>{t.money(financeOverview.pending)}</span>
            </div>
          </div>
        </section>

        <section className="sol-rail-batches sol-desktop-only">
          <h2 className="sol-rail-batches-title">{t.t('cal.porCobrar')}</h2>
          {financeOverview.openBatches.length === 0 ? (
            <p className="sol-muted" style={{ margin: '4px 4px 0' }}>
              {t.t('cal.noDebts')}
            </p>
          ) : (
            financeOverview.openBatches.map((b) => {
              const inst = institutionsById.get(b.institutionId);
              return (
                <button
                  key={b.key}
                  type="button"
                  className="sol-rail-batch-row"
                  onClick={() => onNavigate('lote', { batchKey: b.key })}
                >
                  <span
                    className="sol-inst-dot"
                    style={{ background: inst?.color ?? '#3E3A4D', width: 10, height: 10 }}
                  />
                  <span className="sol-rail-batch-text">
                    <strong>
                      {inst?.name ?? b.institutionId} · {b.period}
                    </strong>
                    <span className={b.status === 'atrasado' ? 'is-overdue' : ''}>
                      {openBatchMeta(b)}
                    </span>
                  </span>
                  <strong className="sol-rail-batch-amount">{t.money(b.total)}</strong>
                </button>
              );
            })
          )}
        </section>
      </aside>

      {/* Calendar body: legend, 7-col grid, mobile institution pills, and optional day drawer */}
      <div className="sol-cal-body">
        {/* Legend (Main.dc.html / AEscritorio.dc.html) */}
        <div className="sol-cal-legend">
          <span className="sol-cal-legend-item">
            <span className="sol-legend-mini" aria-hidden="true">
              <span className="sol-legend-mini-fill" />
              <span />
            </span>
            {t.t('cal.legendDay', { times: '07–19' })}
          </span>
          <span className="sol-cal-legend-item">
            <span className="sol-legend-mini" aria-hidden="true">
              <span />
              <span className="sol-legend-mini-fill" />
            </span>
            {t.t('cal.legendNight', { times: '19–07' })}
          </span>
          {institutions.map((inst) => {
            const active = filterInstitutionId === inst.id;
            const dimmed = filterInstitutionId !== null && !active;
            return (
              <button
                key={inst.id}
                type="button"
                aria-pressed={active}
                className={`sol-legend-inst-btn ${active ? 'is-active' : ''} ${dimmed ? 'is-dimmed' : ''}`}
                onClick={() => setFilterInstitutionId(active ? null : inst.id)}
              >
                <span className="sol-inst-dot" style={{ background: inst.color }} />
                <span>{inst.name}</span>
              </button>
            );
          })}
          <span className="sol-cal-legend-item" style={{ gap: 5 }}>
            <span className="sol-legend-holiday-num">8</span>
            {t.t('cal.legendHoliday')}
          </span>
        </div>

        {/* Full-width 7-column split-cell grid */}
        <div className="sol-cal-grid-wrap">
          <div className="sol-cal-weekdays" aria-hidden="true">
            {weekdayLabels.map((w, idx) => (
              <span key={idx}>
                <span className="sol-wd-short">{w.short}</span>
                <span className="sol-wd-long">{w.long}</span>
              </span>
            ))}
          </div>

          <div
            key={period}
            className="sol-cal-grid"
            role="grid"
            aria-label={`${monthName} ${yearLabel}`}
          >
            {cells.map((c) => {
              const selected = c.date === selectedDate;
              const dropTarget = c.date === dragTargetDate;
              const labelParts = [
                t.date(c.date),
                c.holidayName ?? '',
                c.diurnas.length ? `${c.diurnas.length} ${t.t('jornada.diurna')}` : '',
                c.nocturnas.length ? `${c.nocturnas.length} ${t.t('jornada.nocturna')}` : '',
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <button
                  key={c.date}
                  type="button"
                  role="gridcell"
                  aria-label={labelParts}
                  aria-selected={selected}
                  title={c.holidayName ?? undefined}
                  data-date={c.date}
                  className={[
                    'sol-cal-cell-btn',
                    selected ? 'is-selected' : '',
                    dropTarget ? 'is-drop-target' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    setMovingId(null);
                    setLockAlert(null);
                    setSelectedDate((curr) => (curr === c.date ? null : c.date));
                    if (c.isOutsideMonth) setPeriod(periodOf(c.date));
                  }}
                  onDragOver={(e) => {
                    if (!draggingId) return;
                    e.preventDefault();
                    if (dragTargetDate !== c.date) setDragTargetDate(c.date);
                  }}
                  onDragLeave={() => {
                    if (dragTargetDate === c.date) setDragTargetDate(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData('text/plain') || draggingId;
                    setDraggingId(null);
                    setDragTargetDate(null);
                    if (id) void handleMove(id, c.date);
                  }}
                >
                  <SplitDayCell
                    size="calendar"
                    showIcons
                    topColor={c.topColor}
                    bottomColor={c.bottomColor}
                    topLabel={c.topLabel}
                    bottomLabel={c.bottomLabel}
                    dayNumber={c.dayNumber}
                    isToday={c.isToday}
                    isHoliday={!c.isOutsideMonth && Boolean(c.holidayName)}
                    isOutsideMonth={c.isOutsideMonth}
                    locked={c.locked}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile compact institution pills (Main.dc.html lines 104-108) */}
        {institutions.length > 0 && (
          <div role="group" aria-label={t.t('cal.filterLabel')} className="sol-cal-filters">
            {institutions.map((inst) => {
              const active = filterInstitutionId === inst.id;
              const dimmed = filterInstitutionId !== null && !active;
              return (
                <button
                  key={inst.id}
                  type="button"
                  aria-pressed={active}
                  className={`sol-filter-chip ${active ? 'is-active' : ''} ${dimmed ? 'is-dimmed' : ''}`}
                  onClick={() => setFilterInstitutionId(active ? null : inst.id)}
                >
                  <span className="sol-inst-dot" style={{ background: inst.color }} />
                  {shortName(inst.name)}
                </button>
              );
            })}
          </div>
        )}

        {dayExtras}
      </div>

      {extras}
    </div>
  );
}
