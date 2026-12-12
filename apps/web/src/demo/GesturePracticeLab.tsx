import { useRef, useState, type DragEvent, type PointerEvent, type TouchEvent } from 'react';
import type { IsoDate } from '@sun/core';
import type { Translator } from '@sun/i18n';
import {
  detectDoubleTap,
  resolveGestureThresholds,
  shouldCancelLongPress,
  type DoubleTapTracker,
  type GestureThresholds,
} from '../calendar/calendarGestures';
import { capitalize } from '../calendar/calendarModel';
import { SolIcon } from '../components/Overlays';
import { useDatePaintStroke } from '../guardias/useDatePaintStroke';
import {
  DEMO_DOUBLE_TAP_DATE,
  DEMO_MONTHS,
  DEMO_MOVE_FROM,
  DEMO_MOVE_TO,
  DEMO_PAINT_DATES,
} from './demoFixtures';
import {
  applyPracticeBackPop,
  applyPracticeDoubleTap,
  applyPracticeMonthStep,
  applyPracticeMove,
  applyPracticePaintPreset,
  applyPracticePaintToggle,
  applyPracticeSheetState,
  beginPracticePaint,
  clearPracticeDoubleTap,
  clearPracticePaint,
  countCompletedPractices,
  createInitialPracticeState,
  extendPracticePaint,
  PRACTICE_IDS,
  reopenPracticeBackDetail,
  resolveDemoBackSwipe,
  resolveDemoMonthSwipe,
  resolveDemoSheetDrag,
  undoPracticeMove,
  type DemoPracticeState,
  type Point,
} from './demoModel';

export interface GesturePracticeLabProps {
  t: Translator;
  state: DemoPracticeState;
  gestureThresholds?: Partial<GestureThresholds>;
  onChange: (next: DemoPracticeState) => void;
  onAnnounce: (message: string) => void;
}

/**
 * Step 5 of the isolated onboarding demo: 6 independent practice cards.
 * Every gesture runs strictly on local in-memory state and has a button alternative.
 */
export function GesturePracticeLab({
  t,
  state,
  gestureThresholds,
  onChange,
  onAnnounce,
}: GesturePracticeLabProps) {
  const thresholds = resolveGestureThresholds(gestureThresholds);
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const commitState = (next: DemoPracticeState) => {
    latestStateRef.current = next;
    onChange(next);
  };

  // Card 1: Month swipe
  const monthTouchStart = useRef<Point | null>(null);
  const monthPointerStart = useRef<{ id: number; point: Point } | null>(null);
  const currentMonth = DEMO_MONTHS[state.monthIndex] ?? DEMO_MONTHS[1]!;
  const currentMonthLabel = capitalize(
    t.date(`${currentMonth}-01`, { month: 'long', year: 'numeric' }),
  );

  const stepMonth = (direction: -1 | 1) => {
    const next = applyPracticeMonthStep(latestStateRef.current, direction);
    if (next === latestStateRef.current) return;
    commitState(next);
    const period = DEMO_MONTHS[next.monthIndex] ?? currentMonth;
    const label = capitalize(t.date(`${period}-01`, { month: 'long', year: 'numeric' }));
    onAnnounce(t.t('demo.gMonthAnnounce', { month: label }));
  };

  const handleMonthTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = monthTouchStart.current;
    monthTouchStart.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const dir = resolveDemoMonthSwipe(start, { x: touch.clientX, y: touch.clientY });
    if (dir !== 0) stepMonth(dir);
  };

  const handleMonthPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = monthPointerStart.current;
    if (!start || start.id !== event.pointerId) return;
    monthPointerStart.current = null;
    const dir = resolveDemoMonthSwipe(start.point, { x: event.clientX, y: event.clientY });
    if (dir !== 0) stepMonth(dir);
  };

  // Card 2: Long press + drag move
  const [holdingShift, setHoldingShift] = useState(false);
  const [draggingShift, setDraggingShift] = useState(false);
  const moveHoldRef = useRef<{
    pointerId: number;
    start: Point;
    ready: boolean;
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  const clearMoveHold = () => {
    if (moveHoldRef.current?.timer) clearTimeout(moveHoldRef.current.timer);
    moveHoldRef.current = null;
    setHoldingShift(false);
    setDraggingShift(false);
  };

  const completeMove = (targetDate: IsoDate) => {
    const next = applyPracticeMove(latestStateRef.current, targetDate);
    if (next === latestStateRef.current) return;
    commitState(next);
    onAnnounce(t.t('demo.gMoveAnnounce', { day: Number(targetDate.slice(8, 10)) }));
  };

  const handleShiftPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    clearMoveHold();
    const start = { x: event.clientX, y: event.clientY };
    const timer = setTimeout(() => {
      if (moveHoldRef.current?.pointerId !== event.pointerId) return;
      moveHoldRef.current.ready = true;
      setHoldingShift(true);
      setDraggingShift(true);
    }, thresholds.longPressMs);
    moveHoldRef.current = { pointerId: event.pointerId, start, ready: false, timer };
  };

  const handleShiftPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const hold = moveHoldRef.current;
    if (!hold || hold.pointerId !== event.pointerId) return;
    if (
      !hold.ready &&
      shouldCancelLongPress(
        hold.start,
        { x: event.clientX, y: event.clientY },
        thresholds.longPressMoveTolerancePx,
      )
    ) {
      clearMoveHold();
    }
  };

  const handleShiftPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const hold = moveHoldRef.current;
    if (!hold || hold.pointerId !== event.pointerId) return;
    const ready = hold.ready;
    clearMoveHold();
    if (!ready || typeof document === 'undefined') return;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const slot = hit?.closest<HTMLElement>('[data-demo-move-slot]');
    const slotDate = slot?.dataset.demoMoveSlot as IsoDate | undefined;
    if (slotDate) completeMove(slotDate);
  };

  // Card 3: Double-tap free day
  const doubleTapRef = useRef<DoubleTapTracker | null>(null);

  const openDoubleTapPreview = (date: IsoDate = DEMO_DOUBLE_TAP_DATE) => {
    doubleTapRef.current = null;
    commitState(applyPracticeDoubleTap(latestStateRef.current, date));
    onAnnounce(t.t('demo.gDoubleAnnounce', { day: Number(date.slice(8, 10)) }));
  };

  const handleFreeDayTap = (date: IsoDate) => {
    const { triggered, next } = detectDoubleTap(
      doubleTapRef.current,
      date,
      Date.now(),
      undefined,
      thresholds.doubleTapWindowMs,
    );
    doubleTapRef.current = next;
    if (triggered) openDoubleTapPreview(date);
  };

  // Card 4: Paint multiple days (no double-toggle per cell inside a stroke)
  const demoPaint = useDatePaintStroke({
    enabled: true,
    dateAttribute: 'data-demo-paint-date',
    onStartStroke: (startDate, enteredDate) => {
      const started = beginPracticePaint(latestStateRef.current, startDate);
      const extended = extendPracticePaint(started.state, started.stroke, enteredDate);
      commitState(extended.state);
      return extended.stroke;
    },
    onExtendStroke: (stroke, enteredDate) => {
      const res = extendPracticePaint(latestStateRef.current, stroke, enteredDate);
      if (res.changed) commitState(res.state);
      return res.stroke;
    },
    onFinishActiveStroke: () => {
      onAnnounce(t.t('demo.gPaintAnnounce', { count: latestStateRef.current.paintedDates.length }));
    },
  });

  // Card 5: Expand / close mini sheet
  const sheetDragRef = useRef<{ pointerId: number; startY: number } | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);

  const reducedMotion = () =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

  const setSheet = (nextSheetState: 'collapsed' | 'expanded' | 'closed') => {
    commitState(applyPracticeSheetState(latestStateRef.current, nextSheetState));
    const stateLabel =
      nextSheetState === 'expanded'
        ? t.t('demo.gSheetStateExpanded')
        : nextSheetState === 'closed'
          ? t.t('demo.gSheetStateClosed')
          : t.t('demo.gSheetStateCollapsed');
    onAnnounce(t.t('demo.gSheetAnnounce', { state: stateLabel }));
  };

  // Card 6: Back swipe on simulated stack (never touches window.history)
  const backSwipeRef = useRef<{ id: number; start: Point } | null>(null);
  const backTouchRef = useRef<Point | null>(null);

  const triggerPracticeBack = () => {
    const next = applyPracticeBackPop(latestStateRef.current);
    if (next === latestStateRef.current) return;
    commitState(next);
    onAnnounce(t.t('demo.gBackAnnounce'));
  };

  const completedCount = countCompletedPractices(state);
  const moveSlotDates = [DEMO_MOVE_FROM, DEMO_MOVE_TO] as const;

  return (
    <div className="sol-demo-lab">
      <div className="sol-demo-lab-top">
        <span className="sol-demo-lab-progress" data-testid="demo-practice-progress">
          {t.t('demo.labProgress', { done: completedCount, total: PRACTICE_IDS.length })}
        </span>
        <button
          type="button"
          className="sol-demo-chip-btn"
          onClick={() => {
            doubleTapRef.current = null;
            demoPaint.reset();
            commitState(createInitialPracticeState());
          }}
        >
          <SolIcon name="refresh" size={14} sw={2.4} />
          {t.t('demo.labResetAll')}
        </button>
      </div>

      <p className="sol-visually-hidden" data-testid="demo-thresholds-note">
        {t.t('demo.gThresholdsNote', {
          longPressMs: thresholds.longPressMs,
          doubleTapPx: thresholds.doubleTapMaxDistancePx,
        })}
      </p>

      {/* 1. Month swipe */}
      <article className="sol-demo-card" data-testid="practice-card-month">
        <div className="sol-demo-card-head">
          <h3>{t.t('demo.gMonthTitle')}</h3>
          {state.completed.month && (
            <span className="sol-demo-done-badge">{t.t('demo.labDoneBadge')}</span>
          )}
        </div>
        <p className="sol-demo-card-hint">{t.t('demo.gMonthHint')}</p>
        <div
          className="sol-demo-swipe-zone"
          data-testid="demo-month-swipe-zone"
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (touch) monthTouchStart.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={handleMonthTouchEnd}
          onTouchCancel={() => {
            monthTouchStart.current = null;
          }}
          onPointerDown={(e) => {
            monthPointerStart.current = {
              id: e.pointerId,
              point: { x: e.clientX, y: e.clientY },
            };
          }}
          onPointerUp={handleMonthPointerUp}
          onPointerCancel={() => {
            monthPointerStart.current = null;
          }}
        >
          <strong className="sol-demo-zone-title">{currentMonthLabel}</strong>
          <div className="sol-demo-dots-inline" aria-hidden="true">
            {DEMO_MONTHS.map((m, idx) => (
              <span
                key={m}
                className={`sol-demo-dot-mini ${idx === state.monthIndex ? 'is-active' : ''}`}
              />
            ))}
          </div>
        </div>
        <div className="sol-demo-btn-row">
          <button
            type="button"
            className="sol-demo-chip-btn"
            disabled={state.monthIndex === 0}
            onClick={() => stepMonth(-1)}
          >
            {t.t('demo.gMonthBtnPrev')}
          </button>
          <button
            type="button"
            className="sol-demo-chip-btn"
            disabled={state.monthIndex === DEMO_MONTHS.length - 1}
            onClick={() => stepMonth(1)}
          >
            {t.t('demo.gMonthBtnNext')}
          </button>
        </div>
      </article>

      {/* 2. Long-press & drag shift */}
      <article className="sol-demo-card" data-testid="practice-card-move">
        <div className="sol-demo-card-head">
          <h3>{t.t('demo.gMoveTitle')}</h3>
          {state.completed.move && (
            <span className="sol-demo-done-badge">{t.t('demo.labDoneBadge')}</span>
          )}
        </div>
        <p className="sol-demo-card-hint">{t.t('demo.gMoveHint')}</p>
        <div className="sol-demo-move-slots">
          {moveSlotDates.map((slotDate) => {
            const hasShift = state.movedShiftDate === slotDate;
            const dayNum = Number(slotDate.slice(8, 10));
            return (
              <div
                key={slotDate}
                data-demo-move-slot={slotDate}
                className={`sol-demo-move-slot ${hasShift ? 'has-shift' : ''}`}
                onDragOver={(e: DragEvent<HTMLDivElement>) => {
                  if (!hasShift) e.preventDefault();
                }}
                onDrop={(e: DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                  if (!hasShift) completeMove(slotDate);
                }}
              >
                <span className="sol-demo-slot-label">
                  {slotDate === DEMO_MOVE_FROM
                    ? t.t('demo.gMoveFrom', { day: dayNum })
                    : t.t('demo.gMoveTo', { day: dayNum })}
                </span>
                {hasShift && (
                  <div
                    role="group"
                    aria-label="Clínica Sol Demo"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer?.setData('text/plain', 'demo-s3');
                      setDraggingShift(true);
                    }}
                    onDragEnd={clearMoveHold}
                    onPointerDown={handleShiftPointerDown}
                    onPointerMove={handleShiftPointerMove}
                    onPointerUp={handleShiftPointerUp}
                    onPointerCancel={clearMoveHold}
                    className={`sol-demo-shift-pill ${holdingShift || draggingShift ? 'is-holding' : ''}`}
                  >
                    <SolIcon name="drag" size={14} sw={2.4} />
                    <span>Clínica Sol Demo</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="sol-demo-btn-row">
          <button
            type="button"
            className="sol-demo-chip-btn"
            disabled={state.movedShiftDate === DEMO_MOVE_TO}
            aria-disabled={state.movedShiftDate === DEMO_MOVE_TO}
            onClick={() => completeMove(DEMO_MOVE_TO)}
          >
            {t.t('demo.gMoveBtn')}
          </button>
          {state.previousMovedShiftDate && (
            <button
              type="button"
              className="sol-demo-chip-btn"
              onClick={() => {
                commitState(undoPracticeMove(latestStateRef.current));
                onAnnounce(t.t('demo.gMoveUndone'));
              }}
            >
              {t.t('demo.labUndo')}
            </button>
          )}
        </div>
      </article>

      {/* 3. Double-tap free day */}
      <article className="sol-demo-card" data-testid="practice-card-double">
        <div className="sol-demo-card-head">
          <h3>{t.t('demo.gDoubleTitle')}</h3>
          {state.completed.doubleTap && (
            <span className="sol-demo-done-badge">{t.t('demo.labDoneBadge')}</span>
          )}
        </div>
        <p className="sol-demo-card-hint">{t.t('demo.gDoubleHint')}</p>
        <div className="sol-demo-mini-row">
          <span className="sol-demo-mini-day is-busy" aria-hidden="true">
            14
          </span>
          <button
            type="button"
            data-testid="demo-double-tap-cell"
            aria-label={t.date(DEMO_DOUBLE_TAP_DATE)}
            className={`sol-demo-mini-day is-free ${state.doubleTapOpenedDate === DEMO_DOUBLE_TAP_DATE ? 'is-active' : ''}`}
            onClick={() => handleFreeDayTap(DEMO_DOUBLE_TAP_DATE)}
            onDoubleClick={() => openDoubleTapPreview(DEMO_DOUBLE_TAP_DATE)}
          >
            15
          </button>
          <span className="sol-demo-mini-day is-busy" aria-hidden="true">
            16
          </span>
        </div>
        {state.doubleTapOpenedDate && (
          <div className="sol-demo-inline-preview" role="status">
            <span>
              {t.t('demo.gDoublePreview', {
                date: t.date(state.doubleTapOpenedDate, { day: 'numeric', month: 'short' }),
              })}
            </span>
            <button
              type="button"
              className="sol-demo-chip-btn"
              onClick={() => commitState(clearPracticeDoubleTap(latestStateRef.current))}
            >
              {t.t('nav.close')}
            </button>
          </div>
        )}
        <div className="sol-demo-btn-row">
          <button
            type="button"
            className="sol-demo-chip-btn"
            onClick={() => openDoubleTapPreview(DEMO_DOUBLE_TAP_DATE)}
          >
            {t.t('demo.gDoubleBtn')}
          </button>
        </div>
      </article>

      {/* 4. Paint multiple days */}
      <article className="sol-demo-card" data-testid="practice-card-paint">
        <div className="sol-demo-card-head">
          <h3>{t.t('demo.gPaintTitle')}</h3>
          {state.completed.paint && (
            <span className="sol-demo-done-badge">{t.t('demo.labDoneBadge')}</span>
          )}
        </div>
        <p className="sol-demo-card-hint">{t.t('demo.gPaintHint')}</p>
        <div
          className="sol-demo-paint-strip"
          data-testid="demo-paint-strip"
          onPointerMove={demoPaint.moveContainer}
          onPointerUp={demoPaint.endContainer}
          onPointerCancel={demoPaint.endContainer}
        >
          {DEMO_PAINT_DATES.map((date) => {
            const active = state.paintedDates.includes(date);
            return (
              <button
                key={date}
                type="button"
                data-demo-paint-date={date}
                aria-label={t.date(date)}
                aria-pressed={active}
                className={`sol-demo-paint-day ${active ? 'is-selected' : ''}`}
                onPointerDown={(e) => demoPaint.startCell(e, date)}
                onPointerEnter={(e) => demoPaint.enterCell(e, date)}
                onClick={() => {
                  if (demoPaint.shouldSuppressClick()) return;
                  const next = applyPracticePaintToggle(latestStateRef.current, date);
                  commitState(next);
                  onAnnounce(t.t('demo.gPaintAnnounce', { count: next.paintedDates.length }));
                }}
              >
                {Number(date.slice(8, 10))}
              </button>
            );
          })}
        </div>
        <div className="sol-demo-btn-row">
          <span className="sol-demo-meta-chip">
            {t.t('demo.gPaintSelected', { count: state.paintedDates.length })}
          </span>
          <button
            type="button"
            className="sol-demo-chip-btn"
            onClick={() => {
              const next = applyPracticePaintPreset(latestStateRef.current);
              commitState(next);
              onAnnounce(t.t('demo.gPaintAnnounce', { count: next.paintedDates.length }));
            }}
          >
            {t.t('demo.gPaintBtn')}
          </button>
          {state.paintedDates.length > 0 && (
            <button
              type="button"
              className="sol-demo-chip-btn"
              onClick={() => commitState(clearPracticePaint(latestStateRef.current))}
            >
              {t.t('demo.gPaintClear')}
            </button>
          )}
        </div>
      </article>

      {/* 5. Expand / close sheet (pure inline preview, no nested dialog) */}
      <article className="sol-demo-card" data-testid="practice-card-sheet">
        <div className="sol-demo-card-head">
          <h3>{t.t('demo.gSheetTitle')}</h3>
          {state.completed.sheet && (
            <span className="sol-demo-done-badge">{t.t('demo.labDoneBadge')}</span>
          )}
        </div>
        <p className="sol-demo-card-hint">{t.t('demo.gSheetHint')}</p>
        <div className="sol-demo-sheet-stage">
          {state.sheetState === 'closed' ? (
            <p className="sol-demo-sheet-closed-msg">{t.t('demo.gSheetStateClosed')}</p>
          ) : (
            <div
              className={`sol-demo-mini-sheet is-${state.sheetState}`}
              style={
                !reducedMotion() && sheetDragY !== 0
                  ? { transform: `translateY(${sheetDragY}px)` }
                  : undefined
              }
            >
              <div
                className="sol-demo-mini-handle"
                data-testid="demo-sheet-handle"
                onPointerDown={(e) => {
                  sheetDragRef.current = { pointerId: e.pointerId, startY: e.clientY };
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (sheetDragRef.current?.pointerId !== e.pointerId) return;
                  const dy = Math.max(-48, Math.min(64, e.clientY - sheetDragRef.current.startY));
                  setSheetDragY(dy);
                }}
                onPointerUp={(e) => {
                  if (sheetDragRef.current?.pointerId !== e.pointerId) return;
                  const dy = e.clientY - sheetDragRef.current.startY;
                  sheetDragRef.current = null;
                  setSheetDragY(0);
                  const resolved = resolveDemoSheetDrag(dy, state.sheetState);
                  if (resolved !== state.sheetState) setSheet(resolved);
                }}
                onPointerCancel={() => {
                  sheetDragRef.current = null;
                  setSheetDragY(0);
                }}
              >
                <span className="sol-sheet-grip" aria-hidden="true" />
              </div>
              <strong>
                {state.sheetState === 'expanded'
                  ? t.t('demo.gSheetStateExpanded')
                  : t.t('demo.gSheetStateCollapsed')}
              </strong>
            </div>
          )}
        </div>
        <div className="sol-demo-btn-row">
          {state.sheetState === 'closed' ? (
            <button
              type="button"
              className="sol-demo-chip-btn"
              onClick={() => setSheet('collapsed')}
            >
              {t.t('demo.gSheetReopen')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="sol-demo-chip-btn"
                onClick={() => setSheet(state.sheetState === 'expanded' ? 'collapsed' : 'expanded')}
              >
                {state.sheetState === 'expanded'
                  ? t.t('demo.gSheetCollapse')
                  : t.t('demo.gSheetExpand')}
              </button>
              <button
                type="button"
                className="sol-demo-chip-btn"
                onClick={() => setSheet('closed')}
              >
                {t.t('demo.gSheetClose')}
              </button>
            </>
          )}
        </div>
      </article>

      {/* 6. Back gesture (strictly local stack) */}
      <article className="sol-demo-card" data-testid="practice-card-back">
        <div className="sol-demo-card-head">
          <h3>{t.t('demo.gBackTitle')}</h3>
          {state.completed.back && (
            <span className="sol-demo-done-badge">{t.t('demo.labDoneBadge')}</span>
          )}
        </div>
        <p className="sol-demo-card-hint">{t.t('demo.gBackHint')}</p>
        <div
          className="sol-demo-back-surface"
          data-testid="demo-back-surface"
          role="button"
          aria-label={
            state.backStack[state.backStack.length - 1] === 'detail'
              ? t.t('demo.gBackSurfaceBackLabel')
              : t.t('demo.gBackSurfaceReopenLabel')
          }
          tabIndex={0}
          onKeyDown={(e) => {
            const isDetail = state.backStack[state.backStack.length - 1] === 'detail';
            if (
              isDetail &&
              (e.key === 'Enter' ||
                e.key === ' ' ||
                e.key === 'ArrowRight' ||
                e.key === 'Backspace' ||
                (e.altKey && e.key === 'ArrowLeft'))
            ) {
              e.preventDefault();
              triggerPracticeBack();
            } else if (!isDetail && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowLeft')) {
              e.preventDefault();
              commitState(reopenPracticeBackDetail(latestStateRef.current));
            }
          }}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (touch) backTouchRef.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(e) => {
            const start = backTouchRef.current;
            backTouchRef.current = null;
            const touch = e.changedTouches[0];
            if (!start || !touch) return;
            if (resolveDemoBackSwipe(start, { x: touch.clientX, y: touch.clientY })) {
              triggerPracticeBack();
            }
          }}
          onTouchCancel={() => {
            backTouchRef.current = null;
          }}
          onPointerDown={(e) => {
            backSwipeRef.current = { id: e.pointerId, start: { x: e.clientX, y: e.clientY } };
          }}
          onPointerUp={(e) => {
            const swipe = backSwipeRef.current;
            if (!swipe || swipe.id !== e.pointerId) return;
            backSwipeRef.current = null;
            if (resolveDemoBackSwipe(swipe.start, { x: e.clientX, y: e.clientY })) {
              triggerPracticeBack();
            }
          }}
          onPointerCancel={() => {
            backSwipeRef.current = null;
          }}
        >
          <strong>
            {state.backStack[state.backStack.length - 1] === 'detail'
              ? t.t('demo.gBackDetail')
              : t.t('demo.gBackRoot')}
          </strong>
        </div>
        <div className="sol-demo-btn-row">
          {state.backStack[state.backStack.length - 1] === 'detail' ? (
            <button type="button" className="sol-demo-chip-btn" onClick={triggerPracticeBack}>
              <SolIcon name="back" size={14} sw={2.4} />
              {t.t('demo.gBackBtn')}
            </button>
          ) : (
            <button
              type="button"
              className="sol-demo-chip-btn"
              onClick={() => commitState(reopenPracticeBackDetail(latestStateRef.current))}
            >
              {t.t('demo.gBackOpenDetail')}
            </button>
          )}
        </div>
      </article>
    </div>
  );
}
