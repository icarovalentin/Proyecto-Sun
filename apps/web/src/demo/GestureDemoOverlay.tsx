import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { sumAmounts, type IsoDate, type Jornada } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { capitalize } from '../calendar/calendarModel';
import { SolBtn, SolIcon } from '../components/Overlays';
import { IconMoon, IconSun, SunMark } from '../components/Icons';
import { SplitDayCell } from '../components/SolsticioUI';
import {
  DEMO_CALENDAR_DAYS,
  DEMO_INSTITUTIONS,
  DEMO_MONTHS,
  DEMO_SHIFTS,
} from './demoFixtures';
import {
  countCompletedPractices,
  createInitialPracticeState,
  DEMO_STEPS,
  PRACTICE_IDS,
  resolveDemoMonthSwipe,
  stepDemoMonth,
  type DemoPracticeState,
} from './demoModel';
import { GesturePracticeLab } from './GesturePracticeLab';

export interface GestureDemoOverlayProps {
  t: Translator;
  onClose: () => void;
  onComplete: () => void;
  mode?: 'onboarding' | 'replay';
  initialStep?: number;
}

let demoScrollLocks = 0;
let demoPreviousOverflow = '';

function focusableInside(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]',
    ),
  ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
}

/**
 * Isolated 6-step onboarding & gesture practice overlay.
 * Receives ONLY translator + callbacks and never touches SunStore, auth, sync, or router history.
 */
export function GestureDemoOverlay({
  t,
  onClose,
  onComplete,
  initialStep = 0,
}: GestureDemoOverlayProps) {
  const clampedInitial = Math.max(0, Math.min(DEMO_STEPS.length - 1, initialStep));
  const [stepIndex, setStepIndex] = useState(clampedInitial);
  const [calendarMonthIdx, setCalendarMonthIdx] = useState(1);
  const [selectedDemoDate, setSelectedDemoDate] = useState<IsoDate>(DEMO_CALENDAR_DAYS[1]!);
  const [regInstId, setRegInstId] = useState<string>(DEMO_INSTITUTIONS[0]!.id);
  const [regJornada, setRegJornada] = useState<Jornada>('diurna');
  const [summaryFilterId, setSummaryFilterId] = useState<string | null>(null);
  const [practiceState, setPracticeState] = useState<DemoPracticeState>(() =>
    createInitialPracticeState(),
  );
  const [announcement, setAnnouncement] = useState('');

  const dialogRef = useRef<HTMLElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const hasMountedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const calSwipeTouchStart = useRef<{ x: number; y: number } | null>(null);
  const calSwipePointerStart = useRef<{ id: number; x: number; y: number } | null>(null);

  const headingId = useId();
  const stepId = DEMO_STEPS[stepIndex] ?? 'welcome';

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof document === 'undefined') return;
    const previous = document.activeElement;
    dialog.focus({ preventScroll: true });

    const containFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) {
        dialog.focus({ preventScroll: true });
      }
    };
    document.addEventListener('focusin', containFocus);

    if (demoScrollLocks === 0) demoPreviousOverflow = document.body.style.overflow;
    demoScrollLocks += 1;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('focusin', containFocus);
      demoScrollLocks = Math.max(0, demoScrollLocks - 1);
      if (demoScrollLocks === 0) document.body.style.overflow = demoPreviousOverflow;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    setAnnouncement(t.t('demo.step', { n: stepIndex + 1 }));
    if (hasMountedRef.current) {
      stepHeadingRef.current?.focus({ preventScroll: true });
    } else {
      hasMountedRef.current = true;
    }
  }, [stepIndex, t]);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const dialog = event.currentTarget;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = focusableInside(dialog);
    const first = controls[0];
    const last = controls.at(-1);
    const active = document.activeElement;
    if (!first || active === dialog || active === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };

  const instMap = useMemo(
    () => new Map(DEMO_INSTITUTIONS.map((inst) => [inst.id, inst])),
    [],
  );

  const stepMonth = (direction: -1 | 1) => {
    setCalendarMonthIdx((prev) => stepDemoMonth(prev, direction).monthIndex);
  };

  const activeRegInst = instMap.get(regInstId) ?? DEMO_INSTITUTIONS[0]!;
  const regEstimate = 12 * (regJornada === 'diurna' ? activeRegInst.dayRate : activeRegInst.nightRate);

  const filteredSummaryShifts = useMemo(
    () =>
      summaryFilterId
        ? DEMO_SHIFTS.filter((s) => s.institutionId === summaryFilterId)
        : DEMO_SHIFTS,
    [summaryFilterId],
  );
  const summaryHours = filteredSummaryShifts.reduce((sum, s) => sum + s.hours, 0);
  const summaryTotal = sumAmounts(filteredSummaryShifts.map((s) => s.amount));

  const calendarPeriod = DEMO_MONTHS[calendarMonthIdx] ?? DEMO_MONTHS[1]!;
  const calendarMonthLabel = capitalize(
    t.date(`${calendarPeriod}-01`, { month: 'long', year: 'numeric' }),
  );
  const selectedDemoShifts = DEMO_SHIFTS.filter(
    (s) => calendarMonthIdx === 1 && s.date === selectedDemoDate,
  );

  const dialog = (
    <>
      <div
        aria-hidden="true"
        className="sol-demo-backdrop"
        onClick={() => onCloseRef.current()}
      />
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="sol-demo-dialog"
        data-testid="gesture-demo-overlay"
      >
        <header className="sol-demo-header">
          <div className="sol-demo-header-top">
            <span className="sol-demo-badge">{t.t('demo.badge')}</span>
            <span className="sol-demo-step-label">{t.t('demo.step', { n: stepIndex + 1 })}</span>
            <button
              type="button"
              className="sol-demo-close-btn"
              aria-label={t.t('demo.close')}
              onClick={() => onCloseRef.current()}
            >
              <SolIcon name="close" size={18} sw={2.4} />
            </button>
          </div>
          <div className="sol-demo-progress" aria-hidden="true">
            {DEMO_STEPS.map((id, idx) => (
              <span
                key={id}
                className={`sol-demo-progress-seg ${idx <= stepIndex ? 'is-active' : ''}`}
              />
            ))}
          </div>
        </header>

        <div className="sol-demo-body">
          {stepId === 'welcome' && (
            <div className="sol-demo-stage" data-testid="demo-step-welcome">
              <div className="sol-demo-hero-mark">
                <SunMark size={44} label={t.t('app.name')} />
              </div>
              <h2 id={headingId} ref={stepHeadingRef} tabIndex={-1} className="sol-demo-title">
                {t.t('demo.welcomeTitle')}
              </h2>
              <p className="sol-demo-lead">{t.t('demo.welcomeBody')}</p>
              <div className="sol-demo-note">
                <SolIcon name="info" size={16} sw={2.2} />
                <span>{t.t('demo.noRealData')}</span>
              </div>
            </div>
          )}

          {stepId === 'calendar' && (
            <div className="sol-demo-stage" data-testid="demo-step-calendar">
              <h2 id={headingId} ref={stepHeadingRef} tabIndex={-1} className="sol-demo-title">
                {t.t('demo.calTitle')}
              </h2>
              <p className="sol-demo-lead">{t.t('demo.calBody')}</p>
              <div
                className="sol-demo-sample-box"
                onTouchStart={(e: TouchEvent<HTMLDivElement>) => {
                  const touch = e.touches[0];
                  if (touch) calSwipeTouchStart.current = { x: touch.clientX, y: touch.clientY };
                }}
                onTouchEnd={(e: TouchEvent<HTMLDivElement>) => {
                  const start = calSwipeTouchStart.current;
                  calSwipeTouchStart.current = null;
                  const touch = e.changedTouches[0];
                  if (!start || !touch) return;
                  const dir = resolveDemoMonthSwipe(start, { x: touch.clientX, y: touch.clientY });
                  if (dir !== 0) stepMonth(dir);
                }}
                onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
                  calSwipePointerStart.current = {
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                  };
                }}
                onPointerUp={(e: PointerEvent<HTMLDivElement>) => {
                  const start = calSwipePointerStart.current;
                  if (!start || start.id !== e.pointerId) return;
                  calSwipePointerStart.current = null;
                  const dir = resolveDemoMonthSwipe(
                    { x: start.x, y: start.y },
                    { x: e.clientX, y: e.clientY },
                  );
                  if (dir !== 0) stepMonth(dir);
                }}
              >
                <div className="sol-demo-sample-bar">
                  <button
                    type="button"
                    className="sol-demo-chip-btn"
                    disabled={calendarMonthIdx === 0}
                    onClick={() => stepMonth(-1)}
                  >
                    {t.t('demo.calPrevMonth')}
                  </button>
                  <strong>{calendarMonthLabel}</strong>
                  <button
                    type="button"
                    className="sol-demo-chip-btn"
                    disabled={calendarMonthIdx === DEMO_MONTHS.length - 1}
                    onClick={() => stepMonth(1)}
                  >
                    {t.t('demo.calNextMonth')}
                  </button>
                </div>

                <div className="sol-demo-cal-row" role="group" aria-label={calendarMonthLabel}>
                  {DEMO_CALENDAR_DAYS.map((date) => {
                    const dayShifts =
                      calendarMonthIdx === 1 ? DEMO_SHIFTS.filter((s) => s.date === date) : [];
                    const dayShift = dayShifts.find((s) => s.jornada === 'diurna');
                    const nightShift = dayShifts.find((s) => s.jornada === 'nocturna');
                    const topColor = dayShift
                      ? (instMap.get(dayShift.institutionId)?.color ?? null)
                      : null;
                    const bottomColor = nightShift
                      ? (instMap.get(nightShift.institutionId)?.color ?? null)
                      : null;
                    const selected = selectedDemoDate === date;
                    return (
                      <button
                        key={date}
                        type="button"
                        aria-pressed={selected}
                        aria-label={t.date(date)}
                        className={`sol-demo-cal-day ${selected ? 'is-selected' : ''}`}
                        onClick={() => setSelectedDemoDate(date)}
                      >
                        <SplitDayCell
                          size="md"
                          topColor={topColor}
                          bottomColor={bottomColor}
                          dayNumber={Number(date.slice(8, 10))}
                          isHoliday={calendarMonthIdx === 1 && date === '2026-12-08'}
                        />
                      </button>
                    );
                  })}
                </div>

                <div className="sol-demo-inline-preview" role="status">
                  {selectedDemoShifts.length > 0
                    ? t.t('demo.calSelectedInfo', {
                        date: t.date(selectedDemoDate, { day: 'numeric', month: 'short' }),
                        count: selectedDemoShifts.length,
                      })
                    : t.t('demo.calEmptyDay', {
                        date: t.date(selectedDemoDate, { day: 'numeric', month: 'short' }),
                      })}
                </div>
              </div>
            </div>
          )}

          {stepId === 'register' && (
            <div className="sol-demo-stage" data-testid="demo-step-register">
              <h2 id={headingId} ref={stepHeadingRef} tabIndex={-1} className="sol-demo-title">
                {t.t('demo.regTitle')}
              </h2>
              <p className="sol-demo-lead">{t.t('demo.regBody')}</p>
              <div className="sol-demo-sample-box">
                <div className="sol-demo-field-group">
                  <span className="sol-eyebrow">{t.t('demo.regInstLabel')}</span>
                  <div className="sol-demo-btn-row">
                    {DEMO_INSTITUTIONS.map((inst) => (
                      <button
                        key={inst.id}
                        type="button"
                        aria-pressed={regInstId === inst.id}
                        className={`sol-demo-chip-btn ${regInstId === inst.id ? 'is-active' : ''}`}
                        onClick={() => setRegInstId(inst.id)}
                      >
                        <span className="sol-inst-dot" style={{ background: inst.color }} />
                        {inst.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sol-demo-field-group">
                  <span className="sol-eyebrow">{t.t('demo.regDateLabel')}</span>
                  <strong className="sol-demo-value-line">
                    {t.date('2026-12-10', { weekday: 'long', day: 'numeric', month: 'long' })}
                  </strong>
                </div>

                <div className="sol-demo-field-group">
                  <span className="sol-eyebrow">{t.t('demo.regJornadaLabel')}</span>
                  <div className="sol-demo-btn-row">
                    <button
                      type="button"
                      aria-pressed={regJornada === 'diurna'}
                      className={`sol-demo-chip-btn ${regJornada === 'diurna' ? 'is-active' : ''}`}
                      onClick={() => setRegJornada('diurna')}
                    >
                      <IconSun size={14} strokeWidth={2.2} />
                      {t.t('jornada.diurna')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={regJornada === 'nocturna'}
                      className={`sol-demo-chip-btn ${regJornada === 'nocturna' ? 'is-active' : ''}`}
                      onClick={() => setRegJornada('nocturna')}
                    >
                      <IconMoon size={14} strokeWidth={2.2} />
                      {t.t('jornada.nocturna')}
                    </button>
                  </div>
                </div>

                <div className="sol-demo-estimate-box">
                  <span className="sol-eyebrow">{t.t('demo.regEstimateLabel')}</span>
                  <strong className="sol-demo-estimate-num">{t.money(regEstimate)}</strong>
                </div>

                <div className="sol-demo-note">
                  <SolIcon name="info" size={16} sw={2.2} />
                  <span>{t.t('demo.regNoSaveNote')}</span>
                </div>
              </div>
            </div>
          )}

          {stepId === 'summary' && (
            <div className="sol-demo-stage" data-testid="demo-step-summary">
              <h2 id={headingId} ref={stepHeadingRef} tabIndex={-1} className="sol-demo-title">
                {t.t('demo.sumTitle')}
              </h2>
              <p className="sol-demo-lead">{t.t('demo.sumBody')}</p>
              <div className="sol-demo-sample-box">
                <div className="sol-demo-btn-row">
                  <button
                    type="button"
                    aria-pressed={summaryFilterId === null}
                    className={`sol-demo-chip-btn ${summaryFilterId === null ? 'is-active' : ''}`}
                    onClick={() => setSummaryFilterId(null)}
                  >
                    {t.t('demo.sumFilterAll')}
                  </button>
                  {DEMO_INSTITUTIONS.map((inst) => (
                    <button
                      key={inst.id}
                      type="button"
                      aria-pressed={summaryFilterId === inst.id}
                      className={`sol-demo-chip-btn ${summaryFilterId === inst.id ? 'is-active' : ''}`}
                      onClick={() => setSummaryFilterId(inst.id)}
                    >
                      <span className="sol-inst-dot" style={{ background: inst.color }} />
                      {inst.name}
                    </button>
                  ))}
                </div>

                <div className="sol-demo-kpi-grid">
                  <div className="sol-demo-kpi-card">
                    <span>{t.t('demo.sumShifts')}</span>
                    <strong>{filteredSummaryShifts.length}</strong>
                  </div>
                  <div className="sol-demo-kpi-card">
                    <span>{t.t('demo.sumHours')}</span>
                    <strong>{summaryHours} h</strong>
                  </div>
                </div>

                <div className="sol-demo-estimate-box">
                  <span className="sol-eyebrow">{t.t('demo.regEstimateLabel')}</span>
                  <strong className="sol-demo-estimate-num">{t.money(summaryTotal)}</strong>
                </div>

                <div className="sol-demo-note">
                  <SolIcon name="info" size={16} sw={2.2} />
                  <span>
                    {t.t('demo.sumEstimateNote')} {t.t('demo.sumNoChargeNote')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {stepId === 'practice' && (
            <div className="sol-demo-stage" data-testid="demo-step-practice">
              <h2 id={headingId} ref={stepHeadingRef} tabIndex={-1} className="sol-demo-title">
                {t.t('demo.labTitle')}
              </h2>
              <p className="sol-demo-lead">{t.t('demo.labBody')}</p>
              <GesturePracticeLab
                t={t}
                state={practiceState}
                onChange={setPracticeState}
                onAnnounce={setAnnouncement}
              />
            </div>
          )}

          {stepId === 'ready' && (
            <div className="sol-demo-stage" data-testid="demo-step-ready">
              <div className="sol-demo-hero-mark">
                <SunMark size={44} label={t.t('app.name')} />
              </div>
              <h2 id={headingId} ref={stepHeadingRef} tabIndex={-1} className="sol-demo-title">
                {t.t('demo.readyTitle')}
              </h2>
              <p className="sol-demo-lead">{t.t('demo.readyBody')}</p>
              <div className="sol-demo-note">
                <SolIcon name="check" size={16} sw={2.4} />
                <span>
                  {t.t('demo.labProgress', {
                    done: countCompletedPractices(practiceState),
                    total: PRACTICE_IDS.length,
                  })}
                </span>
              </div>
            </div>
          )}
        </div>

        <footer className="sol-demo-footer">
          {stepIndex > 0 && (
            <SolBtn
              kind="ghost"
              h={46}
              onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              style={{ flex: '1 1 110px' }}
            >
              {t.t('demo.back')}
            </SolBtn>
          )}
          {stepIndex < DEMO_STEPS.length - 1 ? (
            <>
              <SolBtn
                kind="soft"
                h={46}
                onClick={() => onCloseRef.current()}
                style={{ flex: '1 1 120px' }}
              >
                {stepIndex === 0 || stepIndex === 2 ? t.t('demo.skip') : t.t('demo.later')}
              </SolBtn>
              <SolBtn
                kind="sun"
                h={46}
                icon="arrow"
                onClick={() => setStepIndex((prev) => Math.min(DEMO_STEPS.length - 1, prev + 1))}
                style={{ flex: '1.4 1 150px' }}
              >
                {stepIndex === 0
                  ? t.t('demo.start')
                  : stepIndex === 2
                    ? t.t('demo.understood')
                    : t.t('demo.next')}
              </SolBtn>
            </>
          ) : (
            <>
              <SolBtn
                kind="ghost"
                h={46}
                onClick={() => {
                  setPracticeState(createInitialPracticeState());
                  setStepIndex(4);
                }}
                style={{ flex: '1 1 130px' }}
              >
                {t.t('demo.restart')}
              </SolBtn>
              <SolBtn
                kind="ink"
                h={46}
                icon="check"
                onClick={onComplete}
                style={{ flex: '1.4 1 160px' }}
              >
                {t.t('demo.finish')}
              </SolBtn>
            </>
          )}
        </footer>

        <span className="sol-screen-swipe-live" role="status" aria-live="polite">
          {announcement}
        </span>
      </section>
    </>
  );

  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
}
