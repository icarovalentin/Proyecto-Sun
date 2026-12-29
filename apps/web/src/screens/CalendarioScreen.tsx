import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type SetStateAction,
} from 'react';
import {
  canMoveGuardia,
  crossesMidnight,
  isGuardiaLocked,
  periodOf,
  preview,
  sumAmounts,
  TariffBlockedError,
  type Guardia,
  type IsoDate,
  type Period,
} from '@sun/core';
import { GuardiaConflictError, LockedError, UNDO_WINDOW_MS, UndoExpiredError } from '@sun/data';
import {
  buildMonthGrid,
  calendarBandBackground,
  calendarArrowDate,
  calendarWeeks,
  capitalize,
  defaultDateForPeriod,
  findNextGuardia,
  formatHeroDate,
  monthSummary,
  nextPeriod,
  prevPeriod,
} from '../calendar/calendarModel';
import {
  detectDoubleTap,
  isEmptyCalendarCell,
  matchesDoubleTapPoint,
  resolveGestureThresholds,
  shouldCancelLongPress,
  type DoubleTapTracker,
  type GestureThresholds,
} from '../calendar/calendarGestures';
import { IconAlert, IconMoon, IconSun, SunMark } from '../components/Icons';
import {
  DISPLAY,
  Rich,
  SolBtn,
  SolDialog,
  SolEmptyState,
  SolIcon,
  SolSheet,
  sheetDragLabels,
} from '../components/Overlays';
import { beginPaintStroke, extendPaintStroke } from '../guardias/datePaint';
import { useDatePaintStroke } from '../guardias/useDatePaintStroke';
import { toggleDateSelection, weekStripFor } from '../guardias/registroModel';
import { ClockDial, SplitDayCell } from '../components/SolsticioUI';
import {
  CAL_CELL_LIMITS,
  CAL_DESKTOP_CELL_LIMITS,
  useFitCalendarRows,
} from '../calendar/useFitCalendarRows';
import { ValidationException, type GuardiaPair } from '../data/store';
import { useSun } from '../data/SunContext';
import type { AppRoute } from '../routes';
import { abbrevName, shortName } from '../ui/names';
import { useSheetBack } from '../navigation/sheetBack';
import { useDesktop } from '../ui/useDesktop';
import { takeUndoDelete, type UndoDeleteOffer } from '../ui/undo';
import { markConflictSeen, unseenGuardiaConflict, type ConflictNotice } from '../ui/conflictNotice';
import { CalendarioDesktop } from '../calendar/CalendarioDesktop';
import { BulkGuardiasSheet } from '../calendar/BulkGuardiasSheet';
import { useMonthSwipe } from '../calendar/useMonthSwipe';
import { useDayHoldDrag, type DayHalf } from '../calendar/useDayHoldDrag';
import { MonthPicker } from '../calendar/MonthPicker';
import type { CalendarCell } from '../calendar/calendarModel';
import { calendarTeamShifts, withTeamShifts } from '../equipos/calendarTeamShifts';
import { TeamShiftCards } from '../equipos/TeamShiftCards';
import { NoticeBell } from '../equipos/Notices';
import { ClashDialog, ClashPinned } from '../equipos/ClashNotice';
import {
  blockingClashes,
  clashesWith,
  ongoingClashes,
  personalSlots,
  rangeOfTimes,
  teamSlots,
  type BusySlot,
} from '../equipos/clashes';
import { useMyTeamShifts } from '../equipos/useMyTeamShifts';

/** "07:00", "19:00" → "07–19"; minutes stay when they matter ("07:30–19:00"). */
function shortHours(start: string, end: string): string {
  return start.endsWith(':00') && end.endsWith(':00')
    ? `${start.slice(0, 2)}–${end.slice(0, 2)}`
    : `${start}–${end}`;
}

/** The two 12 h halves of a 24 h guardia, both starting on the same day. */
function is24hDay(day: readonly Guardia[]): boolean {
  const [a, b] = day;
  return (
    day.length === 2 &&
    a!.institutionId === b!.institutionId &&
    a!.jornada !== b!.jornada &&
    a!.hours + b!.hours === 24
  );
}

/** While it is on screen, the back button ends the calendar's mode instead of leaving the page. */
function BackEndsMode({ onBack }: { onBack: () => void }) {
  useSheetBack(() => {
    onBack();
    return true;
  });
  return null;
}

const WEEKDAY_DATES = weekStripFor('2026-12-01');
/** How long the ref 52 conflict notice stays on screen. */
const CONFLICT_NOTICE_MS = 10_000;

export interface CalendarioScreenProps {
  isSessionCurrent?: () => boolean;
  onNavigate: (
    route: AppRoute,
    opts?: {
      date?: IsoDate;
      dates?: IsoDate[];
      editId?: string;
      duplicateId?: string;
      guardiaId?: string;
      batchKey?: string;
      blockMode?: 'diurna' | 'nocturna' | '24h';
      returnTo?: AppRoute;
    },
  ) => void;
  initialPeriod?: Period;
  viewPeriod?: Period;
  onPeriodChange?: (period: Period) => void;
  initialSelectedDate?: IsoDate;
  /** A day that a notice asks to open, even with the calendar already on screen. */
  openDay?: IsoDate | null;
  onDayOpened?: () => void;
  institutionFilter?: string | null;
  onInstitutionFilterChange?: (id: string | null) => void;
  gestureThresholds?: Partial<GestureThresholds>;
  undoSession?: {
    moved: { before: Guardia; after: Guardia } | null;
    deleted: UndoDeleteOffer | null;
    setMoved: (value: { before: Guardia; after: Guardia } | null) => void;
    clearMoved: (expected: { before: Guardia; after: Guardia }) => void;
    setDeleted: (value: UndoDeleteOffer | null) => void;
    clearDeleted: (expected: UndoDeleteOffer) => void;
  };
}

/**
 * Solsticio Calendario (Main.dc.html + AEscritorio.dc.html).
 * Full-width split day/night grid, institution filter, next-shift 24h hero card,
 * holidays, "+1 día" badges, paid-batch lock indicator, and drag/move with Undo.
 */
export function CalendarioScreen({
  onNavigate,
  initialPeriod,
  viewPeriod,
  onPeriodChange,
  initialSelectedDate,
  openDay = null,
  onDayOpened,
  institutionFilter,
  onInstitutionFilterChange,
  gestureThresholds,
  undoSession,
  isSessionCurrent,
}: CalendarioScreenProps) {
  const { store, state, auth } = useSun();
  const undoOwner = `${store.db.name}:${auth.user?.id ?? 'guest'}`;
  const { t, today, prefs, institutions, guardias, cobros, batches, ratingContext, conflicts } =
    state;
  const thresholds = resolveGestureThresholds({
    longPressMs: prefs.gestureLongPressMs,
    ...gestureThresholds,
  });
  const gestureHintId = useId();
  const isDesktop = useDesktop();

  const navigationRevision = useRef(0);
  const calendarMounted = useRef(true);
  useEffect(() => {
    calendarMounted.current = true;
    return () => {
      calendarMounted.current = false;
    };
  }, []);
  const [localPeriod, setLocalPeriod] = useState<Period>(() => initialPeriod ?? periodOf(today));
  const period = viewPeriod ?? localPeriod;
  const restoreMonthFocus = useRef(false);
  const latestPeriod = useRef(period);
  latestPeriod.current = period;
  const setPeriod = (next: Period) => {
    navigationRevision.current++;
    (onPeriodChange ?? setLocalPeriod)(next);
  };
  useLayoutEffect(() => {
    if (!restoreMonthFocus.current) return;
    restoreMonthFocus.current = false;
    document.querySelector<HTMLButtonElement>('.sol-cal-month-picker')?.focus();
  }, [period]);
  const choosePeriod = (next: Period) => {
    restoreMonthFocus.current = true;
    setPeriod(next);
  };
  const dayHoldClaimed = useRef<() => boolean>(() => false);
  const monthSwipe = useMonthSwipe(
    (direction) => setPeriod(direction === 1 ? nextPeriod(period) : prevPeriod(period)),
    () => dayHoldClaimed.current(),
  );
  const [selectedDate, setSelectedDateValue] = useState<IsoDate | null>(
    () => initialSelectedDate ?? null,
  );
  const setSelectedDate = (next: SetStateAction<IsoDate | null>) => {
    navigationRevision.current++;
    setSelectedDateValue(next);
  };
  const gridRef = useRef<HTMLDivElement>(null);
  const [keyboardDate, setKeyboardDate] = useState<IsoDate | null>(null);
  const [focusRequest, setFocusRequest] = useState<IsoDate | null>(null);
  const [localInstitutionFilter, setLocalInstitutionFilter] = useState<string | null>(null);
  const filterInstitutionId =
    institutionFilter === undefined ? localInstitutionFilter : institutionFilter;
  const setFilterInstitutionId = onInstitutionFilterChange ?? setLocalInstitutionFilter;
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragTargetDate, setDragTargetDate] = useState<IsoDate | null>(null);
  const [movingGuardiaId, setMovingGuardiaId] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    guardia: Guardia;
    targetDate: IsoDate;
    acceptClash: boolean;
  } | null>(null);
  const [clash, setClash] = useState<{ slots: BusySlot[]; accept?: () => void } | null>(null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [paintMode, setPaintMode] = useState(false);
  const [paintedDates, setPaintedDates] = useState<IsoDate[]>([]);
  const [bulkSheet, setBulkSheet] = useState<'change' | 'delete' | null>(null);
  const [bulkUndo, setBulkUndo] = useState<{
    kind: 'change' | 'delete';
    pairs: GuardiaPair[];
  } | null>(null);
  useEffect(() => {
    if (!bulkUndo) return;
    const id = setTimeout(
      () => setBulkUndo((current) => (current === bulkUndo ? null : current)),
      UNDO_WINDOW_MS,
    );
    return () => clearTimeout(id);
  }, [bulkUndo]);
  const latestPaintedDatesRef = useRef(paintedDates);
  latestPaintedDatesRef.current = paintedDates;
  const lastEmptyTapRef = useRef<DoubleTapTracker | null>(null);
  const emptyCellDownPosRef = useRef<{ date: IsoDate; x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<{
    pointerId: number;
    guardiaId: string;
    start: { x: number; y: number };
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const suppressGuardiaClickRef = useRef<string | null>(null);
  const [lockAlert, setLockAlert] = useState<string | null>(null);
  useEffect(() => {
    if (!openDay) return;
    setFilterInstitutionId(null);
    setPeriod(periodOf(openDay));
    setSelectedDate(openDay);
    setLockAlert(null);
    onDayOpened?.();
    // Once per request; the setters change on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDay]);
  const undoBusyRef = useRef(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const [localUndoState, setLocalUndoState] = useState<{ before: Guardia; after: Guardia } | null>(
    null,
  );
  const [localDeletedUndo, setLocalDeletedUndo] = useState<UndoDeleteOffer | null>(() =>
    undoSession ? null : takeUndoDelete(undoOwner),
  );
  const undoState = undoSession ? undoSession.moved : localUndoState;
  const setUndoState = undoSession ? undoSession.setMoved : setLocalUndoState;
  const deletedUndo = undoSession ? undoSession.deleted : localDeletedUndo;
  const clearMoved =
    undoSession?.clearMoved ??
    ((expected: { before: Guardia; after: Guardia }) =>
      setLocalUndoState((current) => (current === expected ? null : current)));
  const clearDeleted =
    undoSession?.clearDeleted ??
    ((expected: UndoDeleteOffer) =>
      setLocalDeletedUndo((current) => (current === expected ? null : current)));
  const offerDeleted = undoSession?.setDeleted;
  useEffect(() => {
    suppressGuardiaClickRef.current = null;
  }, [selectedDate]);
  useEffect(() => {
    setMovingGuardiaId(null);
    setPendingMove(null);
    setClash(null);
    setPaintMode(false);
    setPaintedDates([]);
    setBulkSheet(null);
    setBulkUndo(null);
    lastEmptyTapRef.current = null;
    emptyCellDownPosRef.current = null;
    suppressGuardiaClickRef.current = null;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current.timer);
      longPressTimerRef.current = null;
    }
  }, [undoOwner]);
  useEffect(
    () => () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current.timer);
    },
    [],
  );
  useEffect(() => {
    if (!offerDeleted) return;
    const offer = takeUndoDelete(undoOwner);
    if (offer) offerDeleted(offer);
  }, [undoOwner, offerDeleted]);
  const [conflictNotice, setConflictNotice] = useState<ConflictNotice | null>(null);
  useEffect(() => {
    const next = unseenGuardiaConflict(conflicts, undoOwner);
    if (!next) return;
    setConflictNotice((current) => (current?.seq === next.seq ? current : next));
  }, [conflicts, undoOwner]);
  // The undo toasts take the same spot; the notice waits for them and only then counts as seen.
  const conflictVisible = Boolean(conflictNotice && !undoState && !deletedUndo && !bulkUndo);
  useEffect(() => {
    if (!conflictNotice || !conflictVisible) return;
    markConflictSeen(undoOwner, conflictNotice.seq);
    const id = setTimeout(
      () => setConflictNotice((current) => (current === conflictNotice ? null : current)),
      CONFLICT_NOTICE_MS,
    );
    return () => clearTimeout(id);
  }, [conflictNotice, conflictVisible, undoOwner]);
  useEffect(() => {
    if (!deletedUndo || undoSession) return;
    const id = setTimeout(
      () => setLocalDeletedUndo((current) => (current === deletedUndo ? null : current)),
      Math.max(0, deletedUndo.expiresAt - Date.now()),
    );
    return () => clearTimeout(id);
  }, [deletedUndo, undoSession]);

  const institutionsById = useMemo(
    () => new Map(institutions.map((i) => [i.id, i])),
    [institutions],
  );

  const myTeamShifts = useMyTeamShifts();
  // An institution filter shows only that institution, so the team guardias step aside.
  const teamShifts = useMemo(
    () => (filterInstitutionId ? [] : calendarTeamShifts(myTeamShifts)),
    [myTeamShifts, filterInstitutionId],
  );
  const ownCells = useMemo(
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

  const cells = useMemo(() => withTeamShifts(ownCells, teamShifts), [ownCells, teamShifts]);

  const preferredEntry = keyboardDate ?? selectedDate;
  const entryDate = cells.some((c) => c.date === preferredEntry && !c.isOutsideMonth)
    ? preferredEntry
    : defaultDateForPeriod(period, today);

  useLayoutEffect(() => {
    if (!focusRequest) return;
    const grid = gridRef.current;
    const target = grid?.querySelector<HTMLButtonElement>(`button[data-date="${focusRequest}"]`);
    (target ?? grid?.querySelector<HTMLButtonElement>('button[tabindex="0"], button'))?.focus();
    setFocusRequest(null);
  }, [focusRequest, period]);

  const handleCellKey = (event: KeyboardEvent<HTMLButtonElement>, c: CalendarCell) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = calendarArrowDate(c.date, event.key);
    if (!next) return;
    event.preventDefault();
    // Days of the neighbouring months are blank cells, so moving onto one changes the month.
    if (!cells.some((cell) => cell.date === next && !cell.isOutsideMonth)) {
      setPeriod(periodOf(next));
    }
    setFocusRequest(next);
  };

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
      WEEKDAY_DATES.map((d) => ({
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

  // "Agregar otra" starts in the half of the day that is still free.
  const freeHalf =
    new Set(selectedDayGuardias.map((g) => g.jornada)).size === 1
      ? selectedDayGuardias[0]!.jornada === 'diurna'
        ? ('nocturna' as const)
        : ('diurna' as const)
      : undefined;
  // One form copies one guardia, or a 24 h day (its two halves at the same place). Any other day
  // is copied guardia by guardia from its detail.
  const duplicable =
    selectedDayGuardias.length === 1 || is24hDay(selectedDayGuardias)
      ? selectedDayGuardias[0]
      : undefined;

  const selectedTeamShifts = teamShifts.filter((s) => s.date === selectedDate);
  const teamShiftCards = selectedTeamShifts.length > 0 && (
    <TeamShiftCards
      t={t}
      shifts={selectedTeamShifts}
      taken={personalSlots(state.guardias, state.institutions)}
      onOpen={() => onNavigate('equipos')}
    />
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

  const busySlots = useMemo(
    () => [...personalSlots(guardias, institutions), ...teamSlots(myTeamShifts)],
    [guardias, institutions, myTeamShifts],
  );
  const clashesNow = useMemo(() => ongoingClashes(busySlots, today), [busySlots, today]);

  /**
   * Whether that time is taken. It opens the warnings, and `retry` runs once both are accepted; the
   * same institution or a team offers no way on.
   */
  const asksAboutClash = (g: Guardia, date: IsoDate, retry: () => void): boolean => {
    const slots = clashesWith([rangeOfTimes(date, g.start, g.end)], busySlots, g.id);
    if (slots.length === 0) return false;
    const blocks = blockingClashes(slots, g.institutionId);
    setClash(blocks.length > 0 ? { slots: blocks } : { slots, accept: retry });
    return true;
  };

  const requestMove = (guardiaId: string, targetDate: IsoDate) => {
    setLockAlert(null);
    const g = guardias.find((item) => item.id === guardiaId);
    if (!g || g.date === targetDate) return;
    if (!canMoveGuardia(g, { date: targetDate }, cobros)) {
      setMovingGuardiaId(null);
      setLockAlert(t.t('cal.lockedHint'));
      return;
    }
    setMovingGuardiaId(null);
    const confirm = (acceptClash: boolean) => {
      setSelectedDate(null);
      setPendingMove({ guardia: g, targetDate, acceptClash });
    };
    if (!asksAboutClash(g, targetDate, () => confirm(true))) confirm(false);
  };

  /** Touch: hold a day, drag its guardia to another day and let go (then confirm as usual). */
  const pickHeldGuardia = (date: IsoDate, half: DayHalf): string | null => {
    if (paintMode || movingGuardiaId || pendingMove) return null;
    const cell = cells.find((candidate) => candidate.date === date);
    if (!cell) return null;
    const byStart = (list: readonly Guardia[]) =>
      [...list].sort((a, b) => a.start.localeCompare(b.start));
    const pressed = byStart(half === 'top' ? cell.diurnas : cell.nocturnas);
    const other = byStart(half === 'top' ? cell.nocturnas : cell.diurnas);
    // The half under the finger decides which jornada is carried; the other half only
    // stands in when the pressed half is empty. A locked guardia is still carried, so
    // letting go explains why it can't move instead of moving a different one.
    const list = pressed.length > 0 ? pressed : other;
    return (list.find((g) => !isGuardiaLocked(g, cobros)) ?? list[0])?.id ?? null;
  };
  const dayHold = useDayHoldDrag({
    gridRef,
    enabled: !paintMode,
    longPressMs: thresholds.longPressMs,
    tolerancePx: thresholds.longPressMoveTolerancePx,
    rebindKey: `${period}:${isDesktop}:${guardias.length === 0 && teamShifts.length === 0}`,
    pickGuardia: pickHeldGuardia,
    onHover: (guardiaId, date) => {
      setDraggingId(guardiaId);
      setDragTargetDate(date);
    },
    onDrop: (guardiaId, date) => requestMove(guardiaId, date),
  });
  dayHoldClaimed.current = dayHold.claimed;

  const confirmPendingMove = async () => {
    const move = pendingMove;
    if (!move || moveBusy) return;
    setMoveBusy(true);
    setLockAlert(null);
    try {
      const result = await store.moveGuardia(move.guardia.id, move.targetDate, move.acceptClash);
      if (isSessionCurrent && !isSessionCurrent()) return;
      setUndoState(result);
      setSelectedDate(null);
      setPeriod(periodOf(move.targetDate));
      setFocusRequest(move.targetDate);
      setPendingMove(null);
    } catch (err) {
      if (err instanceof LockedError) {
        setPendingMove(null);
        setLockAlert(t.t('cal.lockedHint'));
      } else {
        setPendingMove(null);
        setLockAlert(
          err instanceof TariffBlockedError
            ? t.t('reg.tariffBlocked', { dates: t.date(err.date) })
            : err instanceof ValidationException
              ? err.errors.map((key) => t.t(key)).join(' ')
              : t.t('cal.moveFailed'),
        );
      }
    } finally {
      setMoveBusy(false);
    }
  };

  const handleUndo = async (acceptClash = false) => {
    if (!undoState || undoBusyRef.current) return;
    const { before } = undoState;
    if (!acceptClash && asksAboutClash(before, before.date, () => void handleUndo(true))) return;
    undoBusyRef.current = true;
    setUndoBusy(true);
    setLockAlert(null);
    const revisionAtStart = navigationRevision.current;
    const periodAtStart = period;
    try {
      await store.restoreGuardia(undoState.before, undoState.after, undefined, acceptClash);
      if (isSessionCurrent && !isSessionCurrent()) return;
      if (
        calendarMounted.current &&
        navigationRevision.current === revisionAtStart &&
        latestPeriod.current === periodAtStart
      ) {
        setSelectedDate(null);
        setPeriod(periodOf(undoState.before.date));
        setFocusRequest(undoState.before.date);
      }
      clearMoved(undoState);
    } catch (err) {
      if (isSessionCurrent && !isSessionCurrent()) return;
      if (err instanceof LockedError) {
        setLockAlert(t.t('cal.lockedHint'));
      } else if (err instanceof ValidationException) {
        setLockAlert(err.errors.map((key) => t.t(key)).join(' '));
      } else if (err instanceof GuardiaConflictError) {
        clearMoved(undoState);
        setLockAlert(t.t('cal.undoUnavailable'));
      } else {
        setLockAlert(t.t('cal.undoUnavailable'));
      }
    } finally {
      undoBusyRef.current = false;
      setUndoBusy(false);
    }
  };

  const handleUndoDelete = async (acceptClash = false) => {
    if (!deletedUndo || undoBusyRef.current) return;
    const { before } = deletedUndo;
    if (!acceptClash && asksAboutClash(before, before.date, () => void handleUndoDelete(true)))
      return;
    undoBusyRef.current = true;
    setUndoBusy(true);
    setLockAlert(null);
    try {
      await store.restoreGuardia(
        deletedUndo.before,
        deletedUndo.deleted,
        deletedUndo.expiresAt,
        acceptClash,
      );
      if (isSessionCurrent && !isSessionCurrent()) return;
      clearDeleted(deletedUndo);
    } catch (err) {
      if (isSessionCurrent && !isSessionCurrent()) return;
      if (err instanceof GuardiaConflictError || err instanceof UndoExpiredError)
        clearDeleted(deletedUndo);
      setLockAlert(
        err instanceof ValidationException
          ? err.errors.map((key) => t.t(key)).join(' ')
          : t.t(err instanceof LockedError ? 'cal.lockedHint' : 'cal.undoUnavailable'),
      );
    } finally {
      undoBusyRef.current = false;
      setUndoBusy(false);
    }
  };

  const goToToday = () => {
    setPeriod(periodOf(today));
    setSelectedDate(null);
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

  /** Own guardias of the chosen days (the institution filter counts); a team's are never here. */
  const bulkGuardias = useMemo(
    () =>
      paintedDates.length === 0
        ? []
        : guardias
            .filter(
              (g) =>
                !g.deletedAt &&
                paintedDates.includes(g.date) &&
                (!filterInstitutionId || g.institutionId === filterInstitutionId),
            )
            .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)),
    [guardias, paintedDates, filterInstitutionId],
  );
  const bulkOpen = bulkGuardias.filter((g) => !isGuardiaLocked(g, cobros));
  const monthShiftDates = useMemo(
    () => [
      ...new Set(
        guardias
          .filter(
            (g) =>
              !g.deletedAt &&
              periodOf(g.date) === period &&
              (!filterInstitutionId || g.institutionId === filterInstitutionId) &&
              !isGuardiaLocked(g, cobros),
          )
          .map((g) => g.date),
      ),
    ],
    [guardias, cobros, period, filterInstitutionId],
  );

  const runBulk = async (kind: 'change' | 'delete', save: () => Promise<GuardiaPair[]>) => {
    if (undoBusyRef.current) return;
    undoBusyRef.current = true;
    setUndoBusy(true);
    setLockAlert(null);
    try {
      const pairs = await save();
      if (isSessionCurrent && !isSessionCurrent()) return;
      setUndoState(null);
      if (deletedUndo) clearDeleted(deletedUndo);
      setBulkUndo({ kind, pairs });
      // After deleting, the days stay chosen: "Agregar" fills them again.
      if (kind === 'change') {
        setPaintMode(false);
        setPaintedDates([]);
      }
    } catch (err) {
      if (isSessionCurrent && !isSessionCurrent()) return;
      setLockAlert(
        err instanceof ValidationException
          ? err.errors.map((key) => t.t(key)).join(' ')
          : t.t(err instanceof LockedError ? 'cal.lockedHint' : 'bulk.failed'),
      );
    } finally {
      setBulkSheet(null);
      undoBusyRef.current = false;
      setUndoBusy(false);
    }
  };

  const handleBulkUndo = async (acceptClash = false) => {
    if (!bulkUndo || undoBusyRef.current) return;
    const { pairs } = bulkUndo;
    if (!acceptClash) {
      const ids = new Set(pairs.map((p) => p.before.id));
      const others = busySlots.filter((s) => !ids.has(s.id));
      const found = pairs.map(({ before: g }) => ({
        g,
        slots: clashesWith([rangeOfTimes(g.date, g.start, g.end)], others),
      }));
      const blocks = found.flatMap(({ g, slots }) => blockingClashes(slots, g.institutionId));
      const slots = blocks.length > 0 ? blocks : found.flatMap((f) => f.slots);
      if (slots.length > 0) {
        const once = [...new Map(slots.map((s) => [s.id, s])).values()];
        setClash(
          blocks.length > 0
            ? { slots: once }
            : { slots: once, accept: () => void handleBulkUndo(true) },
        );
        return;
      }
    }
    undoBusyRef.current = true;
    setUndoBusy(true);
    setLockAlert(null);
    try {
      // Two of them may already have been at the same time, at different places, before the change.
      await store.undoGuardias(pairs, true);
      if (isSessionCurrent && !isSessionCurrent()) return;
      setBulkUndo(null);
    } catch (err) {
      if (isSessionCurrent && !isSessionCurrent()) return;
      setBulkUndo(null);
      setLockAlert(
        err instanceof ValidationException
          ? err.errors.map((key) => t.t(key)).join(' ')
          : t.t(err instanceof LockedError ? 'cal.lockedHint' : 'cal.undoUnavailable'),
      );
    } finally {
      undoBusyRef.current = false;
      setUndoBusy(false);
    }
  };

  const datePaint = useDatePaintStroke({
    enabled: paintMode,
    onStartStroke: (startDate, enteredDate) => {
      const started = beginPaintStroke(latestPaintedDatesRef.current, startDate);
      const extended = extendPaintStroke(started.selected, started.stroke, enteredDate);
      latestPaintedDatesRef.current = extended.selected;
      setPaintedDates(extended.selected);
      return extended.stroke;
    },
    onExtendStroke: (stroke, enteredDate) => {
      const res = extendPaintStroke(latestPaintedDatesRef.current, stroke, enteredDate);
      if (res.changed) {
        latestPaintedDatesRef.current = res.selected;
        setPaintedDates(res.selected);
      }
      return res.stroke;
    },
    onFinishActiveStroke: () => {
      // Keep React state and the imperative selection snapshot aligned after global pointer end.
      setPaintedDates([...latestPaintedDatesRef.current]);
    },
  });

  const paintGridProps = paintMode
    ? {
        onPointerMove: datePaint.moveContainer,
        onPointerUp: datePaint.endContainer,
        onPointerCancel: datePaint.endContainer,
        style: { touchAction: 'none' } as const,
      }
    : undefined;

  const togglePaintMode = () => {
    setLockAlert(null);
    setMovingGuardiaId(null);
    setSelectedDate(null);
    lastEmptyTapRef.current = null;
    datePaint.reset();
    setPaintMode((on) => {
      if (on) setPaintedDates([]);
      return !on;
    });
  };

  const onCellClick = (c: CalendarCell) => {
    setLockAlert(null);
    if (movingGuardiaId) {
      requestMove(movingGuardiaId, c.date);
      return;
    }
    if (paintMode) {
      if (datePaint.shouldSuppressClick()) return;
      setPaintedDates((prev) => toggleDateSelection(prev, c.date));
      return;
    }
    if (isEmptyCalendarCell(c)) {
      const coords =
        emptyCellDownPosRef.current?.date === c.date
          ? { x: emptyCellDownPosRef.current.x, y: emptyCellDownPosRef.current.y }
          : undefined;
      emptyCellDownPosRef.current = null;
      const { triggered, next } = detectDoubleTap(
        lastEmptyTapRef.current,
        c.date,
        Date.now(),
        coords,
        thresholds.doubleTapWindowMs,
      );
      lastEmptyTapRef.current = next;
      if (triggered) {
        setSelectedDate(null);
        onNavigate('registro', { date: c.date });
        return;
      }
    } else {
      lastEmptyTapRef.current = null;
    }
    setSelectedDate((curr) => (curr === c.date ? null : c.date));
    if (c.isOutsideMonth) setPeriod(periodOf(c.date));
  };

  // The day the carried guardia comes from; it fades while a copy of it follows the finger.
  const dragSourceDate = draggingId
    ? (guardias.find((g) => g.id === draggingId)?.date ?? null)
    : null;
  const dragClasses = (date: IsoDate) =>
    [
      date === dragTargetDate ? 'is-drop-target' : '',
      date === dragSourceDate ? 'is-drag-source' : '',
    ]
      .filter(Boolean)
      .join(' ');

  const cellProps = (c: CalendarCell) => ({
    className: dragClasses(c.date) || undefined,
    'aria-label': [
      t.date(c.date),
      c.holidayName ?? '',
      t.t('pdf.guardiasCount', { count: c.diurnas.length + c.nocturnas.length }),
      c.locked ? t.t('cal.containsPaidShifts') : '',
      movingGuardia && c.date !== movingGuardia.date ? t.t('cal.movePickTargetAria') : '',
      ...c.topInstitutions.map(
        (group) =>
          `${group.name} · ${t.t('jornada.diurna')} · ${t.t('pdf.guardiasCount', { count: group.count })}`,
      ),
      ...c.bottomInstitutions.map(
        (group) =>
          `${group.name} · ${t.t('jornada.nocturna')} · ${t.t('pdf.guardiasCount', { count: group.count })}`,
      ),
    ]
      .filter(Boolean)
      .join(' · '),
    'aria-selected': paintMode ? paintedDates.includes(c.date) : c.date === selectedDate,
    'aria-pressed': paintMode ? paintedDates.includes(c.date) : undefined,
    'aria-current': c.isToday ? ('date' as const) : undefined,
    tabIndex: c.date === entryDate ? 0 : -1,
    onFocus: () => setKeyboardDate(c.date),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => handleCellKey(event, c),
    title: c.holidayName ?? undefined,
    'data-date': c.date,
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (paintMode) {
        datePaint.startCell(e, c.date);
      } else if (!movingGuardiaId && isEmptyCalendarCell(c)) {
        emptyCellDownPosRef.current = { date: c.date, x: e.clientX, y: e.clientY };
      }
    },
    onPointerEnter: (e: PointerEvent<HTMLButtonElement>) => {
      datePaint.enterCell(e, c.date);
    },
    onDoubleClick: () => {
      if (paintMode || movingGuardiaId || !isEmptyCalendarCell(c)) return;
      lastEmptyTapRef.current = null;
      setSelectedDate(null);
      onNavigate('registro', { date: c.date });
    },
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
      if (id) requestMove(id, c.date);
    },
  });

  const daySheetTitle = selectedDate
    ? capitalize(
        t
          .date(selectedDate, { weekday: 'long', day: 'numeric', month: 'short' })
          .replace(/[.,]/g, ''),
      )
    : '';

  const movingGuardia = movingGuardiaId
    ? guardias.find((g) => g.id === movingGuardiaId)
    : undefined;
  const movingInst = movingGuardia ? institutionsById.get(movingGuardia.institutionId) : undefined;

  const pendingMoveInst = pendingMove
    ? institutionsById.get(pendingMove.guardia.institutionId)
    : undefined;
  const pendingMovePreviewAmount = pendingMove
    ? pendingMove.guardia.amountIsManual || !pendingMoveInst
      ? pendingMove.guardia.amount
      : preview(
          pendingMoveInst.rates,
          {
            date: pendingMove.targetDate,
            start: pendingMove.guardia.start,
            end: pendingMove.guardia.end,
            bonificacion: pendingMove.guardia.bonificacion ?? 0,
          },
          ratingContext,
        ).suggestedAmount
    : 0;

  // What the calendar is waiting for: the target day of a move, or the days being painted.
  const modeBar = (movingGuardia || paintMode) && (
    <>
      {movingGuardia && (
        <section
          role="status"
          aria-label={t.t('cal.movePickTargetAria')}
          className="sol-cal-move-banner"
        >
          <div className="sol-cal-move-banner-row">
            <span>
              {t.t('cal.movePickTargetBanner', {
                jornada: t.t(`jornada.${movingGuardia.jornada}`).toLowerCase(),
                inst: shortName(movingInst?.name ?? t.t('inst.deletedName')),
              })}
            </span>
            <button
              type="button"
              className="sol-demo-chip-btn"
              onClick={() => setMovingGuardiaId(null)}
            >
              {t.t('cal.cancel')}
            </button>
          </div>
        </section>
      )}
      {paintMode && (
        <section
          role="region"
          aria-label={t.t('cal.paintModeToggle')}
          aria-live="polite"
          className="sol-cal-paint-bar"
        >
          {/* The bar keeps its height whatever is chosen: the days must not move under the finger. */}
          <div className="sol-cal-paint-bar-head">
            <strong>
              {paintedDates.length === 0 ? (
                t.t('cal.paintModeHint')
              ) : (
                <>
                  <span>{t.t('cal.paintSelectedCount', { count: paintedDates.length })}</span>
                  <span>{` · ${t.t('bulk.shifts', { count: bulkGuardias.length })}`}</span>
                </>
              )}
            </strong>
            {monthShiftDates.some((date) => !paintedDates.includes(date)) ? (
              <button
                type="button"
                className="sol-filter-chip"
                onClick={() =>
                  setPaintedDates([...new Set([...paintedDates, ...monthShiftDates])].sort())
                }
              >
                {t.t('bulk.month')}
              </button>
            ) : (
              <button
                type="button"
                className="sol-filter-chip"
                disabled={paintedDates.length === 0}
                onClick={() => setPaintedDates([])}
              >
                {t.t('reg.clearDates')}
              </button>
            )}
            <button
              type="button"
              className="sol-cal-paint-close"
              aria-label={t.t('cal.paintExit')}
              onClick={togglePaintMode}
            >
              <SolIcon name="close" size={16} sw={2.4} />
            </button>
          </div>
          <div className="sol-cal-paint-bar-actions">
            {(['change', 'delete'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                className="sol-demo-chip-btn is-active"
                disabled={bulkOpen.length === 0}
                onClick={() => setBulkSheet(kind)}
              >
                {t.t(`bulk.${kind}`)}
              </button>
            ))}
            <button
              type="button"
              className="sol-demo-chip-btn is-active"
              disabled={paintedDates.length === 0}
              onClick={() => {
                const picked = [...paintedDates];
                setPaintMode(false);
                setPaintedDates([]);
                onNavigate('registro', { date: picked[0]!, dates: picked });
              }}
            >
              {t.t('cal.paintOpenRegistro')}
            </button>
          </div>
        </section>
      )}
    </>
  );
  /* A refused change (R12) */
  const alertBar = lockAlert && (
    <section role="alert" className="sol-cal-alert">
      <span className="sol-cal-alert-icon" aria-hidden="true">
        <IconAlert size={18} />
      </span>
      <span style={{ flex: 1 }}>{lockAlert}</span>
      <button
        type="button"
        className="sol-cal-alert-close"
        aria-label={t.t('nav.close')}
        onClick={() => setLockAlert(null)}
      >
        <SolIcon name="close" size={16} sw={2.4} />
      </button>
    </section>
  );

  const toastStyle = {
    position: 'fixed',
    left: 14,
    right: 14,
    bottom: 'calc(116px + env(safe-area-inset-bottom, 0px))',
    maxWidth: 480,
    marginInline: 'auto',
    minHeight: 52,
    padding: '8px 8px 8px 16px',
    borderRadius: 20,
    background: 'var(--ink)',
    color: 'var(--bg)',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    boxSizing: 'border-box',
    boxShadow: '0 10px 30px rgba(29, 27, 44, 0.25)',
    zIndex: 70,
  } as const;

  const toastBtnStyle = {
    height: 34,
    padding: '0px 14px',
    borderRadius: 17,
    border: 'none',
    background: 'var(--sol)',
    color: '#1D1B2C',
    font: '800 13px Manrope, sans-serif',
    flexShrink: 0,
  } as const;

  const movedInst = undoState ? institutionsById.get(undoState.after.institutionId) : undefined;

  const handleEmptyDoubleTapAt = (clientX: number, clientY: number, detail: number): boolean => {
    if (!selectedDate || selectedDayGuardias.length > 0) return false;
    if (detail === 0 && clientX === 0 && clientY === 0) return false;
    const matched = matchesDoubleTapPoint(
      lastEmptyTapRef.current,
      Date.now(),
      clientX,
      clientY,
      thresholds.doubleTapWindowMs,
      thresholds.doubleTapMaxDistancePx,
    );
    if (!matched || matched !== selectedDate) return false;
    lastEmptyTapRef.current = null;
    setSelectedDate(null);
    onNavigate('registro', { date: matched });
    return true;
  };

  const extras = (
    <>
      {(paintMode || movingGuardiaId) && (
        <BackEndsMode onBack={paintMode ? togglePaintMode : () => setMovingGuardiaId(null)} />
      )}
      <p id={gestureHintId} className="sol-visually-hidden">
        {t.t('cal.gestureA11yHint', {
          longPressMs: thresholds.longPressMs,
          doubleTapPx: thresholds.doubleTapMaxDistancePx,
        })}
      </p>
      <span className="sol-visually-hidden" role="status" aria-live="polite">
        {movingGuardiaId ? t.t('cal.moveModeAnnounce') : ''}
      </span>
      {selectedDate && (
        <SolSheet
          className="sol-calendar-day-sheet"
          gap={12}
          label={daySheetTitle}
          manageFocus
          compactDrag
          draggableLabels={sheetDragLabels(t)}
          onBackdropClick={(event) =>
            handleEmptyDoubleTapAt(event.clientX, event.clientY, event.detail)
          }
          onSheetClickCapture={(event) =>
            handleEmptyDoubleTapAt(event.clientX, event.clientY, event.detail)
          }
          onClose={() => {
            setFocusRequest(selectedDate);
            setSelectedDate(null);
          }}
        >
          {selectedDayGuardias.length > 0 ? (
            <>
              <div
                className="sol-day-heading"
                style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}
              >
                <div>
                  {selectedHoliday && (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        letterSpacing: 1.2,
                        color: 'var(--sol-ink)',
                      }}
                    >
                      {t.t('cal.holidayEyebrow', { name: selectedHoliday.toUpperCase() })}
                    </span>
                  )}
                  <h2
                    style={{
                      margin: '2px 0 0',
                      ...DISPLAY,
                      fontSize: 28,
                      fontWeight: 800,
                      letterSpacing: -0.8,
                    }}
                  >
                    {daySheetTitle}
                  </h2>
                </div>
                <b
                  style={{
                    ...DISPLAY,
                    fontSize: 15,
                    color: 'var(--muted)',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {t.t('cal.dayCount', { count: selectedDayGuardias.length })}
                </b>
              </div>

              {selectedDayGuardias.map((g) => {
                const inst = institutionsById.get(g.institutionId);
                const locked = isGuardiaLocked(g, cobros);
                const nextDay = crossesMidnight(g.start, g.end);
                const color = inst?.color ?? '#3E3A4D';
                const dayTypeText = t.t(`tipoDia.${g.tipoDia}`).toLowerCase();
                return (
                  <div key={g.id} className="sol-day-guardia-wrap">
                    <button
                      className="sol-day-guardia"
                      type="button"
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
                      onPointerDown={(e) => {
                        if (locked || (e.pointerType === 'mouse' && e.button !== 0)) return;
                        if (longPressTimerRef.current) {
                          clearTimeout(longPressTimerRef.current.timer);
                        }
                        const start = { x: e.clientX, y: e.clientY };
                        const timer = setTimeout(() => {
                          if (longPressTimerRef.current?.pointerId !== e.pointerId) return;
                          longPressTimerRef.current = null;
                          suppressGuardiaClickRef.current = g.id;
                          setSelectedDate(null);
                          setMovingGuardiaId(g.id);
                        }, thresholds.longPressMs);
                        longPressTimerRef.current = {
                          pointerId: e.pointerId,
                          guardiaId: g.id,
                          start,
                          timer,
                        };
                      }}
                      onPointerMove={(e) => {
                        const pending = longPressTimerRef.current;
                        if (!pending || pending.pointerId !== e.pointerId) return;
                        if (
                          shouldCancelLongPress(
                            pending.start,
                            { x: e.clientX, y: e.clientY },
                            thresholds.longPressMoveTolerancePx,
                          )
                        ) {
                          clearTimeout(pending.timer);
                          longPressTimerRef.current = null;
                        }
                      }}
                      onPointerUp={(e) => {
                        const pending = longPressTimerRef.current;
                        if (pending?.pointerId === e.pointerId) {
                          clearTimeout(pending.timer);
                          longPressTimerRef.current = null;
                        }
                      }}
                      onPointerCancel={(e) => {
                        const pending = longPressTimerRef.current;
                        if (pending?.pointerId === e.pointerId) {
                          clearTimeout(pending.timer);
                          longPressTimerRef.current = null;
                        }
                      }}
                      onClick={() => {
                        if (suppressGuardiaClickRef.current === g.id) {
                          suppressGuardiaClickRef.current = null;
                          return;
                        }
                        onNavigate('guardia', { guardiaId: g.id, returnTo: 'calendario' });
                      }}
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        borderRadius: 20,
                        border: 'none',
                        background: 'var(--cell)',
                        color: 'var(--ink)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        textAlign: 'left',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box',
                      }}
                    >
                      <span
                        style={{
                          width: 34,
                          height: 42,
                          borderRadius: 9,
                          overflow: 'hidden',
                          display: 'flex',
                          flexDirection: 'column',
                          border: '1.5px solid var(--line)',
                          boxSizing: 'border-box',
                          flexShrink: 0,
                        }}
                      >
                        <span
                          style={{
                            flex: '1 1 0%',
                            background: g.jornada === 'diurna' ? color : 'transparent',
                          }}
                        />
                        <span style={{ height: 1.5, background: 'var(--cell)' }} />
                        <span
                          style={{
                            flex: '1 1 0%',
                            background: g.jornada === 'nocturna' ? color : 'transparent',
                          }}
                        />
                      </span>
                      <div
                        style={{
                          flex: 1,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                          minWidth: 0,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 14.5,
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                            {inst?.name ?? t.t('inst.deletedName')}
                          </span>
                          {locked && (
                            <span className="sol-pill sol-pill--cobrado">
                              <SolIcon name="lock" size={10} sw={2.6} />
                              {t.t('cal.lockedBadge')}
                            </span>
                          )}
                        </span>
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                          {[
                            t.t(`jornada.${g.jornada}`),
                            shortHours(g.start, g.end),
                            // The end hour already tells a normal night; only odd ones say "+1 día".
                            nextDay && g.jornada !== 'nocturna' ? t.t('guardia.nextDay') : '',
                            dayTypeText,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      <b style={{ ...DISPLAY, fontSize: 15, flexShrink: 0 }}>{t.money(g.amount)}</b>
                      {locked && <SolIcon name="fwd" size={18} sw={2} color="var(--muted)" />}
                    </button>
                    {!locked && (
                      <button
                        type="button"
                        className="sol-day-move-btn"
                        title={t.t('cal.move')}
                        aria-label={`${t.t('cal.move')} ${inst?.name ?? t.t('inst.deletedName')}`}
                        onClick={() => {
                          setSelectedDate(null);
                          setMovingGuardiaId(g.id);
                        }}
                      >
                        <SolIcon name="drag" size={20} sw={2.8} />
                      </button>
                    )}
                  </div>
                );
              })}

              {teamShiftCards}

              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: 'var(--muted)',
                }}
              >
                <SolIcon name="drag" size={16} sw={2.6} />
                {t.t('cal.dragHint')}
              </span>

              <div className="sol-day-actions" style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('registro', { date: selectedDate, blockMode: freeHalf })
                  }
                  style={{
                    flex: 1,
                    height: 48,
                    borderRadius: 18,
                    background: 'var(--ink)',
                    color: 'var(--bg)',
                    border: 'none',
                    font: '800 13.5px Manrope, sans-serif',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                  }}
                >
                  <SolIcon name="plus" size={17} sw={2.2} />
                  {t.t('cal.addAnother')}
                </button>
                {duplicable && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate('registro', {
                        duplicateId: duplicable.id,
                        ...(selectedDayGuardias.length > 1 && { blockMode: '24h' as const }),
                      })
                    }
                    style={{
                      flex: 1,
                      height: 48,
                      borderRadius: 18,
                      background: 'var(--soft)',
                      color: 'var(--ink)',
                      border: 'none',
                      font: '800 13.5px Manrope, sans-serif',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                    }}
                  >
                    <SolIcon name="copy" size={17} sw={2.2} />
                    {t.t(selectedDayGuardias.length > 1 ? 'cal.duplicateDay' : 'cal.duplicate')}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    letterSpacing: 1.2,
                    color: selectedHoliday ? 'var(--sol-ink)' : 'var(--muted)',
                  }}
                >
                  {selectedHoliday
                    ? t.t('cal.holidayEyebrow', { name: selectedHoliday.toUpperCase() })
                    : teamShiftCards
                      ? t.t('nav.equipos').toUpperCase()
                      : t.t('cal.freeDayEyebrow')}
                </span>
                <h2
                  style={{
                    margin: '2px 0 0',
                    ...DISPLAY,
                    fontSize: 28,
                    fontWeight: 800,
                    letterSpacing: -0.8,
                  }}
                >
                  {daySheetTitle}
                </h2>
              </div>

              {teamShiftCards}

              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  fontWeight: 600,
                  lineHeight: 1.45,
                  color: 'var(--ink-2)',
                }}
              >
                {institutions.length === 0 ? t.t('cal.emptyInstitutions') : t.t('cal.freeDayLead')}
              </p>

              <div className="sol-day-actions" style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('registro', { date: selectedDate, blockMode: 'diurna' })
                  }
                  style={{
                    flex: '1 1 0%',
                    height: 62,
                    borderRadius: 20,
                    background: 'transparent',
                    color: 'var(--ink)',
                    border: '2px solid var(--line)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '0px 14px',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                    boxSizing: 'border-box',
                  }}
                >
                  <SolIcon name="sun" size={24} sw={2} color="var(--sol-ink)" />
                  <span style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ fontSize: 15, fontWeight: 800 }}>{t.t('jornada.diurna')}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.7 }}>
                      07:00 → 19:00
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('registro', { date: selectedDate, blockMode: 'nocturna' })
                  }
                  style={{
                    flex: '1 1 0%',
                    height: 62,
                    borderRadius: 20,
                    background: 'transparent',
                    color: 'var(--ink)',
                    border: '2px solid var(--line)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '0px 14px',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                    boxSizing: 'border-box',
                  }}
                >
                  <SolIcon name="moon" size={24} sw={2} color="var(--ink)" />
                  <span style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ fontSize: 15, fontWeight: 800 }}>{t.t('jornada.nocturna')}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.7 }}>
                      19:00 → 07:00
                    </span>
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('registro', { date: selectedDate, blockMode: '24h' })}
                style={{
                  height: 48,
                  borderRadius: 18,
                  border: '1.5px dashed var(--line)',
                  background: 'transparent',
                  color: 'var(--ink)',
                  font: '800 13.5px Manrope, sans-serif',
                }}
              >
                {t.t('cal.block24hLabel')}
              </button>

              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                {t.t('cal.freeDayHint')}
              </span>
            </>
          )}
        </SolSheet>
      )}

      {bulkSheet && (
        <BulkGuardiasSheet
          t={t}
          mode={bulkSheet}
          store={store}
          guardias={bulkGuardias}
          institutions={institutions}
          cobros={cobros}
          busySlots={busySlots}
          hasTeamShifts={teamShifts.some((s) => paintedDates.includes(s.date))}
          saving={undoBusy}
          onClose={() => setBulkSheet(null)}
          onChange={(pairs, change, clashes) => {
            const save = (acceptClash: boolean) =>
              void runBulk('change', () => store.saveGuardiasChange(pairs, change, acceptClash));
            if (clashes.length === 0) save(false);
            else setClash({ slots: clashes, accept: () => save(true) });
          }}
          onDelete={(chosen) => void runBulk('delete', () => store.removeGuardias(chosen))}
        />
      )}

      {bulkUndo && !undoState && !deletedUndo && (
        <div role="status" aria-live="polite" style={toastStyle}>
          <SolIcon name="check" size={18} sw={2.4} color="#7FD8B4" style={{ flexShrink: 0 }} />
          <span style={{ flex: '1 1 0%', fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
            {t.t(bulkUndo.kind === 'change' ? 'bulk.changed' : 'bulk.deleted', {
              count: bulkUndo.pairs.length,
            })}
          </span>
          <button
            type="button"
            style={toastBtnStyle}
            disabled={undoBusy}
            onClick={() => void handleBulkUndo()}
          >
            {t.t('cal.undo')}
          </button>
        </div>
      )}

      {deletedUndo && !undoState && (
        <div role="status" aria-live="polite" style={toastStyle}>
          <SolIcon name="check" size={18} sw={2.4} color="#7FD8B4" style={{ flexShrink: 0 }} />
          <span style={{ flex: '1 1 0%', fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
            {t.t('guardia.deletedToast')}
          </span>
          <button
            type="button"
            style={toastBtnStyle}
            disabled={undoBusy}
            onClick={() => void handleUndoDelete()}
          >
            {t.t('cal.undo')}
          </button>
        </div>
      )}

      {/* Floating Undo Toast after moving a guardia (ref 26) */}
      {undoState && (
        <div role="status" aria-live="polite" style={toastStyle}>
          <SolIcon name="check" size={18} sw={2.4} color="#7FD8B4" style={{ flexShrink: 0 }} />
          <span style={{ flex: '1 1 0%', fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
            <Rich
              text={t.t('cal.movedToastRich', {
                jornada: t.t(`jornada.${undoState.after.jornada}`),
                inst: shortName(movedInst?.name ?? t.t('inst.deletedName')),
                date: t.date(undoState.after.date).replace(/\./g, ''),
                amount: t.money(undoState.after.amount),
              })}
            />
          </span>
          <button
            type="button"
            style={toastBtnStyle}
            disabled={undoBusy}
            onClick={() => void handleUndo()}
          >
            {t.t('cal.undo')}
          </button>
        </div>
      )}

      {/* Conflict between devices: the newest stayed, the other is in the Papelera (ref 52) */}
      {conflictVisible && conflictNotice && (
        <div role="status" aria-live="polite" style={toastStyle}>
          <SolIcon name="refresh" size={18} sw={2.4} color="#7FD8B4" style={{ flexShrink: 0 }} />
          <span style={{ flex: '1 1 0%', fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
            <Rich
              text={t.t('cal.conflictToastRich', {
                jornada: t.t(`jornada.${conflictNotice.lost.jornada}`).toLowerCase(),
                inst: shortName(
                  institutionsById.get(conflictNotice.lost.institutionId)?.name ??
                    conflictNotice.lost.institutionId,
                ),
                date: t.date(conflictNotice.lost.date).replace(/\./g, ''),
              })}
            />
          </span>
          <button
            type="button"
            style={toastBtnStyle}
            onClick={() => {
              setConflictNotice(null);
              onNavigate('papelera', { returnTo: 'calendario' });
            }}
          >
            {t.t('cal.conflictView')}
          </button>
        </div>
      )}

      {clash && (
        <ClashDialog
          t={t}
          slots={clash.slots}
          way="clash.wayTeam"
          onAccept={
            clash.accept &&
            (() => {
              setClash(null);
              clash.accept?.();
            })
          }
          onClose={() => setClash(null)}
        />
      )}

      {pendingMove && (
        <SolDialog
          icon="cal"
          kind="ink"
          manageFocus
          title={t.t('cal.moveConfirmTitle')}
          text={t.t('cal.moveConfirmText', {
            jornada: t.t(`jornada.${pendingMove.guardia.jornada}`).toLowerCase(),
            inst: shortName(pendingMoveInst?.name ?? t.t('inst.deletedName')),
            fromDate: t.date(pendingMove.guardia.date).replace(/\./g, ''),
            toDate: t.date(pendingMove.targetDate).replace(/\./g, ''),
            amount: t.money(pendingMovePreviewAmount),
          })}
          onClose={() => {
            if (!moveBusy) setPendingMove(null);
          }}
          actions={
            <>
              <SolBtn kind="sun" disabled={moveBusy} onClick={() => void confirmPendingMove()}>
                {t.t('cal.confirmMove')}
              </SolBtn>
              <SolBtn kind="ghost" disabled={moveBusy} onClick={() => setPendingMove(null)}>
                {t.t('cal.cancel')}
              </SolBtn>
            </>
          }
        />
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
        label: `${abbrevName(inst?.name ?? t.t('inst.deletedName'))} · ${t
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

  // The whole month fits on the screen with its legend, whatever the screen height.
  // Choosing days needs the month itself, also with no guardias left.
  const showEmptyMonth =
    !paintMode && guardias.length === 0 && teamShifts.length === 0 && period === periodOf(today);
  useFitCalendarRows(
    gridRef,
    isDesktop || !showEmptyMonth,
    `${period}:${isDesktop}:${showEmptyMonth}`,
    isDesktop ? CAL_DESKTOP_CELL_LIMITS : CAL_CELL_LIMITS,
  );

  // The only notice above the month (Icaro, 2026-12-29): it stays until that day passes.
  const pinnedClash = clashesNow.length > 0 && (
    <ClashPinned
      t={t}
      clashes={clashesNow}
      onOpen={({ date }) => {
        setFilterInstitutionId(null);
        setPeriod(periodOf(date));
        setSelectedDate(date);
        setLockAlert(null);
      }}
    />
  );

  if (isDesktop) {
    return (
      <>
        <CalendarioDesktop
          pinned={
            <>
              {pinnedClash}
              {modeBar}
            </>
          }
          t={t}
          monthName={monthName}
          period={period}
          yearLabel={yearLabel}
          summary={summary}
          weekdays={weekdayLabels.map((w) => w.long)}
          cells={cells}
          institutions={institutions}
          filterInstitutionId={filterInstitutionId}
          onFilter={setFilterInstitutionId}
          onToday={goToToday}
          onPrevMonth={() => setPeriod(prevPeriod(period))}
          onNextMonth={() => setPeriod(nextPeriod(period))}
          onSelectPeriod={choosePeriod}
          onCell={onCellClick}
          cellProps={cellProps}
          gridRef={gridRef}
          monthSwipe={paintMode ? {} : monthSwipe}
          paintGridProps={paintGridProps}
          paintedDates={paintedDates}
          paintMode={paintMode}
          gridDescribedBy={gestureHintId}
          paintToggle={
            <button
              type="button"
              aria-pressed={paintMode}
              onClick={togglePaintMode}
              className={`sol-filter-chip ${paintMode ? 'is-active' : ''}`}
            >
              {t.t('cal.paintModeToggle')}
            </button>
          }
          nextShift={nextShift}
          nextEyebrow={nextShift ? nextEyebrow(nextShift.kind, nextShift.guardia.date) : ''}
          onNextShift={() => {
            if (!nextShift) return;
            setPeriod(periodOf(nextShift.guardia.date));
            setSelectedDate(nextShift.guardia.date);
            setLockAlert(null);
          }}
          finance={financeOverview}
          openBatches={openBatches}
          onBatch={(b) => onNavigate('lote', { batchKey: b.key })}
          emptyNext={{
            title: t.t('cal.noUpcoming'),
            sub: t.t('cal.noUpcomingSub'),
            onClick: () => onNavigate('registro', { date: defaultDateForPeriod(period, today) }),
          }}
          noDebts={t.t('cal.noDebts')}
        >
          {alertBar && <div className="sol-cal-dock">{alertBar}</div>}
        </CalendarioDesktop>
        {extras}
      </>
    );
  }

  const titleRow = (
    <div className="sol-cal-title-row">
      <div className="sol-brand-inline">
        <SunMark size={30} label={t.t('app.name')} />
        <span className="sol-brand-wordmark">{t.t('app.name')}</span>
        <span className="sol-brand-bell">
          <NoticeBell />
        </span>
      </div>
      <h1 className="sol-h1 sol-h1-lg">
        <MonthPicker
          month={monthName}
          period={period}
          year={yearLabel}
          t={t}
          onSelect={choosePeriod}
        />
      </h1>
      <span className="sol-cal-year">{yearLabel}</span>
    </div>
  );

  if (showEmptyMonth) {
    const emptyWeek = weekStripFor(today);
    return (
      <div className="sol-cal-layout">
        <section style={{ padding: '14px 20px 0px' }}>
          {titleRow}
          {pinnedClash}
          <p
            style={{
              margin: '8px 0px 0px',
              fontSize: 13.5,
              color: 'var(--muted)',
              fontWeight: 600,
            }}
          >
            {t.t('empty.calSub')}
          </p>
          <button
            type="button"
            aria-pressed={paintMode}
            onClick={togglePaintMode}
            className={`sol-filter-chip ${paintMode ? 'is-active' : ''}`}
            style={{ marginTop: 10 }}
          >
            {t.t('cal.paintModeToggle')}
          </button>
          {modeBar}
        </section>

        <SolEmptyState
          art={
            <div
              ref={gridRef}
              {...(paintMode ? {} : monthSwipe)}
              {...paintGridProps}
              role="group"
              tabIndex={-1}
              data-guest-migration-focus="calendario"
              aria-label={`${monthName} ${yearLabel}`}
              aria-multiselectable={paintMode || undefined}
              aria-describedby={gestureHintId}
              style={{
                ...(paintMode ? {} : monthSwipe.style),
                ...(paintGridProps?.style ?? {}),
                width: 250,
                padding: 14,
                borderRadius: 24,
                background: 'var(--cell)',
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                gap: 3,
                transform: 'rotate(-3deg)',
              }}
            >
              {emptyWeek.map((iso) => {
                const isTodayCell = iso === today;
                const cell = cells.find((candidate) => candidate.date === iso)!;
                if (cell.isOutsideMonth) {
                  // Days of the neighbouring months stay as empty space, as in the full grid.
                  return <span key={iso} aria-hidden="true" style={{ height: 54 }} />;
                }
                const painted = paintMode && paintedDates.includes(iso);
                const dNum = Number.parseInt(iso.slice(8, 10), 10);
                return (
                  <button
                    key={iso}
                    type="button"
                    data-date={iso}
                    aria-label={t.date(iso)}
                    aria-current={isTodayCell ? 'date' : undefined}
                    aria-selected={paintMode ? paintedDates.includes(iso) : undefined}
                    aria-pressed={paintMode ? paintedDates.includes(iso) : undefined}
                    onClick={() => onCellClick(cell)}
                    onPointerDown={(event) => {
                      if (paintMode) datePaint.startCell(event, iso);
                      else if (isEmptyCalendarCell(cell)) {
                        emptyCellDownPosRef.current = {
                          date: iso,
                          x: event.clientX,
                          y: event.clientY,
                        };
                      }
                    }}
                    onPointerEnter={(event) => datePaint.enterCell(event, iso)}
                    onDoubleClick={() => {
                      if (paintMode) return;
                      lastEmptyTapRef.current = null;
                      setSelectedDate(null);
                      onNavigate('registro', { date: iso });
                    }}
                    style={{
                      padding: 0,
                      position: 'relative',
                      height: 54,
                      borderRadius: 10,
                      border: painted
                        ? '2.5px solid var(--ink)'
                        : isTodayCell
                          ? '2px solid var(--ink)'
                          : '1.5px solid var(--line)',
                      boxShadow: painted ? 'inset 0 0 0 2px var(--sol)' : undefined,
                      background: 'var(--cell)',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      boxSizing: 'border-box',
                    }}
                  >
                    <span style={{ flex: 1, background: 'var(--cell)' }} />
                    <span style={{ height: 1.5, background: 'var(--line)' }} />
                    <span style={{ flex: 1, background: 'var(--cell)' }} />
                    <span
                      style={{
                        position: 'absolute',
                        left: 4,
                        top: 4,
                        minWidth: 18,
                        height: 18,
                        padding: '0 4px',
                        borderRadius: 9,
                        background: isTodayCell ? 'var(--ink)' : 'var(--cell)',
                        color: isTodayCell ? 'var(--bg)' : 'var(--ink)',
                        fontSize: 10,
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxSizing: 'border-box',
                      }}
                    >
                      {dNum}
                    </span>
                  </button>
                );
              })}
            </div>
          }
          title={t.t('empty.calTitle')}
          body={t.t('empty.calBody')}
          action={t.t('empty.loadGuardia')}
          onAction={() => onNavigate('registro', { date: defaultDateForPeriod(period, today) })}
        />
        {extras}
      </div>
    );
  }

  return (
    // The top (Sun, month, next guardia) stays pinned. The month, its legend and the filters fill
    // the rest of the screen (useFitCalendarRows), so the page does not scroll. Warnings go to the
    // bell, never here. On a screen too short for the month, it slides under the next guardia.
    <div className="sol-cal-layout" data-cal-layout="">
      <div className="sol-cal-top" data-cal-top="">
        <section className="sol-cal-title-wrap">
          {titleRow}
          <p className="sol-cal-summary">
            {t.t('cal.summaryCounts', { count: summary.count, hours: summary.hours })}{' '}
            <strong className="sol-cal-summary-amount">{t.money(summary.total)}</strong>{' '}
            {t.t('cal.projected')}
          </p>
        </section>

        {/* Next guardia, directly under the month summary */}
        <aside className="sol-cal-rail">
          {/* While days are being picked, the bar takes the next guardia's place: the month below stays
            whole and nothing covers the last week. */}
          {modeBar ||
            (nextShift ? (
              <button
                type="button"
                className="sol-hero-card"
                onClick={() => {
                  setPeriod(periodOf(nextShift.guardia.date));
                  setSelectedDate(nextShift.guardia.date);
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
                onClick={() =>
                  onNavigate('registro', { date: defaultDateForPeriod(period, today) })
                }
              >
                <ClockDial
                  className="sol-hero-dial"
                  mode="diurna"
                  accentColor="#FF7A1A"
                  trackColor="rgba(255, 255, 255, 0.12)"
                  innerBg="var(--hero-bg)"
                >
                  <span className="sol-hero-hours">{t.t('guardia.hours', { hours: 12 })}</span>
                </ClockDial>
                <span className="sol-hero-body">
                  <span className="sol-hero-eyebrow">{t.t('cal.noUpcoming')}</span>
                  <span className="sol-hero-empty-sub">{t.t('cal.noUpcomingSub')}</span>
                </span>
              </button>
            ))}
        </aside>
        {pinnedClash}
      </div>

      {/* Calendar body: 7-col grid, legend and institution pills */}
      <div className="sol-cal-body">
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
            ref={gridRef}
            {...(paintMode ? {} : monthSwipe)}
            {...paintGridProps}
            className="sol-cal-grid"
            role="grid"
            tabIndex={-1}
            data-guest-migration-focus="calendario"
            aria-label={`${monthName} ${yearLabel}`}
            aria-multiselectable={paintMode || undefined}
            aria-describedby={gestureHintId}
            style={paintMode ? { touchAction: 'none' } : undefined}
          >
            {calendarWeeks(cells).map((week) => (
              <div key={week[0]!.date} role="row" className="sol-cal-grid-row">
                {week.map((c) => {
                  // Days of the previous and next month stay as blank squares (EX-16).
                  if (c.isOutsideMonth) {
                    return (
                      <div
                        key={c.date}
                        role="gridcell"
                        aria-hidden="true"
                        className="sol-cal-cell-btn is-blank"
                      />
                    );
                  }
                  const selected = c.date === selectedDate;
                  const painted = paintMode && paintedDates.includes(c.date);
                  return (
                    <button
                      key={c.date}
                      type="button"
                      role="gridcell"
                      {...cellProps(c)}
                      className={[
                        'sol-cal-cell-btn',
                        selected ? 'is-selected' : '',
                        dragClasses(c.date),
                        painted ? 'is-painted' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => onCellClick(c)}
                    >
                      <SplitDayCell
                        size="calendar"
                        showIcons
                        topColor={c.topColor ?? (c.topInstitutions.length ? 'var(--line)' : null)}
                        bottomColor={
                          c.bottomColor ?? (c.bottomInstitutions.length ? 'var(--line)' : null)
                        }
                        topBackground={calendarBandBackground(c.topInstitutions)}
                        bottomBackground={calendarBandBackground(c.bottomInstitutions, 'nocturna')}
                        topOmitted={Math.max(0, c.topInstitutions.length - 2)}
                        bottomOmitted={Math.max(0, c.bottomInstitutions.length - 2)}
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
            ))}
          </div>
        </div>

        <div data-cal-below="">
          {/* Legend (Main.dc.html / AEscritorio.dc.html) */}
          <div className="sol-cal-legend">
            <span className="sol-cal-legend-item">
              <IconSun size={13} strokeWidth={2.4} />
              <span className="sol-legend-mini" aria-hidden="true">
                <span className="sol-legend-mini-fill" />
                <span />
              </span>
              {t.t('cal.legendDay', { times: '07–19' })}
            </span>
            <span className="sol-cal-legend-item">
              <IconMoon size={13} strokeWidth={2.4} />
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

          {/* Mobile compact institution pills & paint toggle (Main.dc.html lines 104-108) */}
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
            <button
              type="button"
              aria-pressed={paintMode}
              className={`sol-filter-chip ${paintMode ? 'is-active' : ''}`}
              onClick={togglePaintMode}
            >
              {t.t('cal.paintModeToggle')}
            </button>
          </div>
        </div>
      </div>

      {alertBar && <div className="sol-cal-dock">{alertBar}</div>}
      {extras}
    </div>
  );
}
