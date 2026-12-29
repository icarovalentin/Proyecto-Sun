import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { addDays, isHHMM, isIsoDate, periodOf, type IsoDate, type Period } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { ClashBanner } from './ClashNotice';
import { clashesWith, rangeOfShift, rangeOfTimes, type BusySlot } from './clashes';
import {
  Rich,
  SolBanner,
  SolBtn,
  SolDialog,
  SolIcon,
  SolLabel,
  SolSheet,
  sheetDragLabels,
} from '../components/Overlays';
import {
  calendarArrowDate,
  calendarWeeks,
  capitalize,
  prevPeriod,
  nextPeriod,
} from '../calendar/calendarModel';
import { useMonthSwipe } from '../calendar/useMonthSwipe';
import { useDirtyForm } from '../pwa/swUpdate';
import { weekStripFor } from '../guardias/registroModel';
import { DISPLAY, eyebrow } from '../ui/sol';
import {
  asuncionDateOf,
  asuncionTimeOf,
  isTeamAmount,
  lastShiftOf,
  MAX_TEAM_AMOUNT,
  memberColor,
  memberLabel,
  planQuote,
  pendingSwapsForMonth,
  shiftsForMonth,
  shiftRangeIso,
  type InviteExpiryDays,
  type TeamCalendarCell,
} from './equiposModel';
import {
  buildInviteUrl,
  extractInviteToken,
  type TeamApplication,
  type TeamClosing,
  type TeamInvite,
  type TeamMember,
  type TeamPaymentOrder,
  type TeamPlan,
  type TeamPlanOffer,
  type TeamPlanOrder,
  type TeamProfession,
  type TeamShift,
  type TeamShiftDraft,
  type TeamSwap,
  type TeamTurn,
} from './equiposClient';
import { MemberRays, SwapPair, TeamAvatar } from './TeamAvatar';
import { CoverageLegend, coverStyle, SwipeArea, TeamDayCell } from './TeamCoverage';
import { DayCoverage } from './TeamBoard';
import { eqCard, eqControlBtn, eqField, hint, MoneyField, Segmented } from './TeamControls';
import {
  activeRoles,
  coverageOf,
  fullTurnFor,
  freePlaces,
  payFor,
  roleMarks,
  roleOfShift,
  TURN_HOURS,
  turnFill,
  turnOfShift,
  turnsOfShift,
  type TeamRules,
} from './teamPlanning';
import { TeamSun } from './TeamSun';
import { teamSunMembers } from './TeamStage';

const WEEKDAY_DATES = weekStripFor('2026-12-01');

export function MonthNavBar({
  t,
  period,
  isClosed,
  onChange,
}: {
  t: Translator;
  period: Period;
  isClosed: boolean;
  onChange: (p: Period) => void;
}) {
  const monthName = capitalize(t.date(`${period}-01`, { month: 'long' }));
  const yearLabel = period.slice(0, 4);
  return (
    <div
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
        <button
          type="button"
          aria-label={t.t('cal.prevMonth')}
          onClick={() => onChange(prevPeriod(period))}
          style={{
            ...eqControlBtn,
            width: 44,
            height: 44,
            borderRadius: '50%',
            border: 'none',
            background: 'var(--soft)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <SolIcon name="back" size={18} sw={2.2} />
        </button>
        <strong style={{ fontFamily: DISPLAY, fontSize: 17, fontWeight: 800 }}>
          {`${monthName} ${yearLabel}`}
        </strong>
        <button
          type="button"
          aria-label={t.t('cal.nextMonth')}
          onClick={() => onChange(nextPeriod(period))}
          style={{
            ...eqControlBtn,
            width: 44,
            height: 44,
            borderRadius: '50%',
            border: 'none',
            background: 'var(--soft)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <SolIcon name="fwd" size={18} sw={2.2} />
        </button>
      </div>
      <span className={`sol-pill ${isClosed ? 'sol-pill--cobrado' : 'sol-pill--pendiente'}`}>
        {isClosed && <SolIcon name="lock" size={11} sw={2.5} />}
        {t.t(isClosed ? 'equipos.monthClosedPill' : 'equipos.monthOpenPill')}
      </span>
    </div>
  );
}

/** Two taps on the same day this close together open it. */
const DOUBLE_TAP_MS = 400;

const calendarRow: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
  gap: 'inherit',
};

export function TeamCalendarPanel({
  t,
  color,
  covered,
  notice,
  period,
  selectedDate,
  cells,
  rules,
  applications,
  today,
  swaps,
  members,
  closings,
  myMember,
  isAdmin,
  busy,
  onSelectDate,
  onChangePeriod,
  onOpenAssign,
  onKeepExtra,
  onOpenSwap,
  onCancelShift,
  onEditShift,
  onEditDay,
  taken,
  onApply,
  onWithdraw,
  onOpenRequests,
}: {
  t: Translator;
  color: string;
  /** Another sheet is open: the day waits behind it and comes back afterwards. */
  covered: boolean;
  /** What the last action answered, for the open day: it hides the page's own notice. */
  notice: ReactNode;
  period: Period;
  selectedDate: IsoDate;
  cells: TeamCalendarCell[];
  rules: TeamRules;
  applications: readonly TeamApplication[];
  today: IsoDate;
  swaps: readonly TeamSwap[];
  members: readonly TeamMember[];
  closings: readonly TeamClosing[];
  myMember: TeamMember | null;
  isAdmin: boolean;
  busy: boolean;
  onSelectDate: (d: IsoDate) => void;
  onChangePeriod: (p: Period) => void;
  onOpenAssign: (d: IsoDate, turn?: TeamTurn, roleId?: string, extra?: boolean) => void;
  onKeepExtra: (shifts: TeamShift[]) => void;
  onOpenSwap: (s: TeamShift) => void;
  onCancelShift: (s: TeamShift) => void;
  onEditShift: (s: TeamShift) => void;
  onEditDay: (d: IsoDate) => void;
  taken: readonly BusySlot[];
  onApply: (d: IsoDate, turn: TeamTurn, roleId: string) => void;
  onWithdraw: (applicationId: string) => void;
  onOpenRequests: () => void;
}) {
  const [cancelCandidate, setCancelCandidate] = useState<TeamShift | null>(null);
  const [dayOpen, setDayOpen] = useState(false);
  const lastTap = useRef<{ date: IsoDate; at: number } | null>(null);
  const activeDayRef = useRef<HTMLButtonElement>(null);
  const shouldFocusDay = useRef(false);
  const activeDate = periodOf(selectedDate) === period ? selectedDate : `${period}-01`;

  useLayoutEffect(() => {
    if (shouldFocusDay.current) {
      shouldFocusDay.current = false;
      activeDayRef.current?.focus();
    }
  }, [activeDate]);

  const chooseDate = (date: IsoDate) => {
    onSelectDate(date);
    if (periodOf(date) !== period) {
      shouldFocusDay.current = true;
      onChangePeriod(periodOf(date));
    }
  };

  const showMonth = (next: Period) => {
    onSelectDate(`${next}-01`);
    onChangePeriod(next);
  };
  const monthSwipe = useMonthSwipe((direction) =>
    showMonth(direction > 0 ? nextPeriod(period) : prevPeriod(period)),
  );
  const showDay = (direction: -1 | 1) => {
    const date = addDays(selectedDate, direction);
    onSelectDate(date);
    if (periodOf(date) !== period) onChangePeriod(periodOf(date));
  };
  const tapDate = (date: IsoDate) => {
    const last = lastTap.current;
    const now = Date.now();
    const again = last?.date === date && now - last.at < DOUBLE_TAP_MS;
    lastTap.current = again ? null : { date, at: now };
    chooseDate(date);
    if (again) setDayOpen(true);
  };

  const isClosed = closings.some((c) => c.month === period);
  const marks = roleMarks(rules.roles);
  const byDate = new Map(cells.map((c) => [c.date, coverageOf(rules, c.date)]));
  const myTurns = rules.shifts
    .filter((s) => s.memberId === myMember?.id)
    .flatMap((s) => turnsOfShift(s));
  const special = rules.days.find((d) => d.date === selectedDate);
  const holiday = rules.holidays(selectedDate);
  // Free places I can do something about: all of them for the admin, my profession's for the rest.
  const freeOn = (date: IsoDate) =>
    date < today || closings.some((c) => c.month === periodOf(date))
      ? 0
      : freePlaces(byDate.get(date) ?? [], isAdmin ? null : myMember?.roleId);
  const selectedDayLabel = capitalize(
    t.date(selectedDate, { weekday: 'long', day: 'numeric', month: 'short' }).replace(/\./g, ''),
  );
  const currentUserId = myMember?.userId ?? null;
  const dayLabel = (cell: TeamCalendarCell) => {
    const count = cell.diurnas.length + cell.nocturnas.length;
    const day = t.date(cell.date, { weekday: 'long', day: 'numeric', month: 'long' });
    const free = freeOn(cell.date);
    return [
      day,
      rules.days.find((d) => d.date === cell.date)?.label,
      count > 0 && t.t('equipos.dayCount', { count }),
      ...(byDate.get(cell.date) ?? [])
        .filter((c) => turnFill(c).state === 'complete')
        .map((c) =>
          t.t('equipos.turnComplete', {
            turn: t.t(c.turn === 'day' ? 'jornada.diurna' : 'jornada.nocturna'),
          }),
        ),
      free > 0 && t.t('equipos.freePlaces', { count: free }),
    ]
      .filter(Boolean)
      .join(', ');
  };

  // The same day under the calendar and, after two taps, in its own sheet.
  const dayContent = (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={eyebrow}>{t.t('equipos.dayShiftsTitle').toUpperCase()}</span>
          <strong style={{ fontFamily: DISPLAY, fontSize: 19, fontWeight: 800 }}>
            {selectedDayLabel}
          </strong>
          {(special?.label || holiday || (special && special.bonus > 0)) && (
            <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--sol-ink)' }}>
              {[
                special?.label ?? holiday,
                special &&
                  special.bonus > 0 &&
                  t.t('equipos.dayBonus', { amount: t.money(special.bonus) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>
        {isAdmin && !isClosed && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const open = coverageOf(rules, selectedDate).find((c) => c.free > 0);
              const place = open?.roles.find((r) => r.free > 0);
              onOpenAssign(selectedDate, open?.turn, place?.role.id);
            }}
            style={{
              ...eqControlBtn,
              height: 40,
              padding: '0px 14px',
              borderRadius: 16,
              border: 'none',
              background: 'var(--ink)',
              color: 'var(--bg)',
              font: '800 13px Manrope, sans-serif',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <SolIcon name="plus" size={16} sw={2.4} />
            {t.t('equipos.assignShift')}
          </button>
        )}
      </div>

      <DayCoverage
        t={t}
        date={selectedDate}
        rules={rules}
        members={members}
        applications={applications}
        swaps={swaps}
        myMember={myMember}
        isAdmin={isAdmin}
        canAct={!closings.some((c) => c.month === periodOf(selectedDate))}
        busy={busy}
        today={today}
        taken={taken}
        onAssign={(turn, roleId, extra) => onOpenAssign(selectedDate, turn, roleId, extra)}
        onKeepExtra={onKeepExtra}
        onEdit={onEditShift}
        onRemove={setCancelCandidate}
        onSwap={onOpenSwap}
        onApply={(turn, roleId) => onApply(selectedDate, turn, roleId)}
        onWithdraw={onWithdraw}
        onOpenRequests={onOpenRequests}
      />
      {isAdmin && !isClosed && rules.roles.some((r) => !r.archived) && (
        <SolBtn kind="ghost" h={46} disabled={busy} onClick={() => onEditDay(selectedDate)}>
          {t.t('equipos.changeDay')}
        </SolBtn>
      )}
    </>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <MonthNavBar t={t} period={period} isClosed={isClosed} onChange={showMonth} />

      <div
        role="grid"
        {...monthSwipe}
        aria-label={t.date(period + '-01', { month: 'long', year: 'numeric' })}
        className="sol-cover-grid"
        style={{ ...monthSwipe.style, ...coverStyle(color) }}
      >
        <div role="row" style={calendarRow}>
          {WEEKDAY_DATES.map((d) => (
            <span
              key={d}
              role="columnheader"
              aria-label={t.date(d, { weekday: 'long' })}
              style={{
                textAlign: 'center',
                fontSize: 10,
                fontWeight: 800,
                letterSpacing: 0.8,
                color: 'var(--muted)',
                paddingBottom: 2,
              }}
            >
              {t.date(d, { weekday: 'short' }).replace('.', '').slice(0, 2).toUpperCase()}
            </span>
          ))}
        </div>
        {calendarWeeks(cells).map((week) => (
          <div role="row" key={week[0]?.date} style={calendarRow}>
            {week.map((c) => {
              const selected = c.date === activeDate;
              const marked = rules.days.some((d) => d.date === c.date);
              return (
                <div key={c.date} role="gridcell" aria-selected={selected} style={{ minWidth: 0 }}>
                  <button
                    ref={selected ? activeDayRef : undefined}
                    type="button"
                    tabIndex={selected ? 0 : -1}
                    aria-current={c.isToday ? 'date' : undefined}
                    aria-label={dayLabel(c)}
                    onClick={() => tapDate(c.date)}
                    onKeyDown={(event) => {
                      const date = calendarArrowDate(c.date, event.key);
                      if (date === null) return;
                      event.preventDefault();
                      if (date === activeDate) return;
                      shouldFocusDay.current = true;
                      chooseDate(date);
                    }}
                    style={{
                      width: '100%',
                      ...eqControlBtn,
                      display: 'block',
                      padding: 0,
                      border: 'none',
                      borderRadius: 13,
                      background: 'transparent',
                      // Today already has its black circle; a ring there reads as a second choice.
                      boxShadow: selected && !c.isToday ? '0 0 0 2px var(--ink)' : undefined,
                    }}
                  >
                    <TeamDayCell
                      dayNumber={c.dayNumber}
                      coverage={byDate.get(c.date) ?? []}
                      marks={marks}
                      mine={new Set(myTurns.filter((o) => o.date === c.date).map((o) => o.turn))}
                      isToday={c.isToday}
                      isOutsideMonth={c.isOutsideMonth}
                      isHoliday={marked || rules.holidays(c.date) !== null}
                      isPast={c.date < today}
                      locked={c.locked}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div style={coverStyle(color)}>
        <CoverageLegend t={t} roles={rules.roles} showMine={myTurns.length > 0} />
        <p style={{ ...hint, marginTop: 8 }}>
          {t.t(isAdmin ? 'equipos.gestureHintAdmin' : 'equipos.gestureHint')}
        </p>
      </div>

      <SwipeArea onSwipe={showDay}>
        <section style={eqCard}>{dayContent}</section>
      </SwipeArea>

      {dayOpen && !covered && !cancelCandidate && (
        <SolSheet
          draggableLabels={sheetDragLabels(t)}
          compactDrag
          manageFocus
          onClose={busy ? undefined : () => setDayOpen(false)}
          label={selectedDayLabel}
        >
          <SwipeArea
            onSwipe={showDay}
            style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: '45dvh' }}
          >
            {notice}
            {dayContent}
          </SwipeArea>
        </SolSheet>
      )}

      {cancelCandidate && (
        <SolDialog
          manageFocus
          icon="trash"
          kind="bad"
          onClose={() => setCancelCandidate(null)}
          title={t.t('equipos.cancelShiftTitle')}
          text={
            <Rich
              text={t.t('equipos.cancelShiftText', {
                member: memberLabel(cancelCandidate.memberId, members, currentUserId, t),
                date: t.date(asuncionDateOf(cancelCandidate.startsAt)).replace(/[.,]/g, ''),
              })}
            />
          }
          actions={
            <>
              <SolBtn
                kind="bad"
                h={50}
                onClick={() => {
                  const chosen = cancelCandidate;
                  setCancelCandidate(null);
                  onCancelShift(chosen);
                }}
              >
                {t.t('equipos.cancelShift')}
              </SolBtn>
              <SolBtn kind="ghost" h={48} onClick={() => setCancelCandidate(null)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </div>
  );
}

/** Two guardias trading places around a small sun: the empty swaps state. */
function SwapsEmptyArt() {
  return (
    <svg
      aria-hidden="true"
      width="120"
      height="76"
      viewBox="0 0 120 76"
      style={{ display: 'block' }}
    >
      <circle cx="60" cy="38" r="11" fill="var(--sol)" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = ((i / 8) * 360 - 90) * (Math.PI / 180);
        return (
          <line
            key={i}
            x1={60 + 16 * Math.cos(a)}
            y1={38 + 16 * Math.sin(a)}
            x2={60 + 21 * Math.cos(a)}
            y2={38 + 21 * Math.sin(a)}
            stroke="var(--sol)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        );
      })}
      <path
        d="M22 30 Q60 -6 98 30"
        fill="none"
        stroke="var(--muted)"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeDasharray="3 5"
        strokeLinecap="round"
      />
      <path
        d="M98 46 Q60 82 22 46"
        fill="none"
        stroke="var(--muted)"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeDasharray="3 5"
        strokeLinecap="round"
      />
      <circle cx="16" cy="38" r="11" fill="#0F9D8A" />
      <circle cx="104" cy="38" r="11" fill="#2F6FED" />
    </svg>
  );
}

export function SwapsPanel({
  t,
  swaps,
  shifts,
  members,
  closings,
  myMember,
  isAdmin = false,
  busy,
  taken = [],
  onResolve,
  onCancel,
}: {
  t: Translator;
  swaps: readonly TeamSwap[];
  shifts: readonly TeamShift[];
  members: readonly TeamMember[];
  closings: readonly TeamClosing[];
  myMember: TeamMember | null;
  isAdmin?: boolean;
  busy: boolean;
  /** My own guardias outside this team. */
  taken?: readonly BusySlot[];
  onResolve: (swapId: string, accept: boolean) => void;
  /** Withdraws a request nobody answered: the server allows it to whoever asked and to the admin. */
  onCancel?: (swapId: string) => void;
}) {
  const shiftMap = new Map(shifts.map((s) => [s.id, s]));
  const closedMonths = new Set(closings.map((c) => c.month));
  const currentUserId = myMember?.userId ?? null;

  const incoming = swaps.filter(
    (sw) => sw.status === 'pending' && myMember && sw.targetMemberId === myMember.id,
  );
  const rest = swaps.filter((sw) => !incoming.includes(sw));
  // What still needs an answer goes first; the rest is the history.
  const others = [
    ...rest.filter((sw) => sw.status === 'pending'),
    ...rest.filter((sw) => sw.status !== 'pending').reverse(),
  ];

  if (swaps.length === 0) {
    return (
      <section style={{ ...eqCard, alignItems: 'center', textAlign: 'center', padding: 22 }}>
        <SwapsEmptyArt />
        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: 'var(--muted)' }}>
          {t.t('equipos.swapsEmpty')}
        </p>
      </section>
    );
  }

  const renderCard = (sw: TeamSwap, actionable: boolean) => {
    const sh = shiftMap.get(sw.shiftId);
    const shiftDate = sh ? asuncionDateOf(sh.startsAt) : '';
    const isClosed = shiftDate ? closedMonths.has(shiftDate.slice(0, 7)) : false;
    const fromName = memberLabel(sw.fromMemberId, members, currentUserId, t);
    const toName = memberLabel(sw.targetMemberId, members, currentUserId, t);
    const pillClass =
      sw.status === 'accepted'
        ? 'sol-pill--cobrado'
        : sw.status === 'pending'
          ? 'sol-pill--pendiente'
          : sw.status === 'cancelled'
            ? 'sol-pill--neutro'
            : 'sol-pill--atrasado';
    const canCancel =
      onCancel !== undefined &&
      sw.status === 'pending' &&
      !actionable &&
      (isAdmin || sw.fromMemberId === myMember?.id);
    return (
      <div
        key={sw.id}
        style={{
          padding: 14,
          borderRadius: 18,
          background: 'var(--soft)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <SwapPair
              fromId={sw.fromMemberId}
              toId={sw.targetMemberId}
              members={members}
              currentUserId={currentUserId}
              t={t}
            />
            <strong style={{ fontSize: 14, fontWeight: 800, overflowWrap: 'anywhere' }}>
              {t.t('equipos.swapLine', { from: fromName, target: toName })}
            </strong>
          </div>
          <span className={`sol-pill ${pillClass}`}>{t.t(`equipos.swapStatus.${sw.status}`)}</span>
        </div>
        {sh && (
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
            {`${t.date(shiftDate).replace(/[.,]/g, '')} · ${asuncionTimeOf(sh.startsAt)} → ${asuncionTimeOf(sh.endsAt)} · ${sh.role}`}
          </span>
        )}
        {actionable && sh && (
          <ClashBanner
            t={t}
            slots={clashesWith([rangeOfShift(sh)], taken)}
            way="clash.wayPersonal"
          />
        )}
        {actionable && !isClosed && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onResolve(sw.id, true)}
              style={{
                ...eqControlBtn,
                flex: 1,
                minWidth: 120,
                height: 42,
                borderRadius: 14,
                border: 'none',
                background: 'var(--ink)',
                color: 'var(--bg)',
                font: '800 13px Manrope, sans-serif',
              }}
            >
              {t.t('equipos.swapAccept')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onResolve(sw.id, false)}
              style={{
                ...eqControlBtn,
                flex: 1,
                minWidth: 100,
                height: 42,
                borderRadius: 14,
                border: '1.5px solid var(--bad)',
                background: 'transparent',
                color: 'var(--bad-ink)',
                font: '800 13px Manrope, sans-serif',
              }}
            >
              {t.t('equipos.swapReject')}
            </button>
          </div>
        )}
        {canCancel && (
          <SolBtn kind="ghost" h={44} disabled={busy} onClick={() => onCancel(sw.id)}>
            {t.t('equipos.swapCancel')}
          </SolBtn>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {incoming.length > 0 && (
        <section style={eqCard}>
          <span style={eyebrow}>{t.t('equipos.swapsIncoming')}</span>
          {incoming.map((sw) => renderCard(sw, true))}
        </section>
      )}
      {others.length > 0 && (
        <section style={eqCard}>
          <span style={eyebrow}>{t.t('equipos.swapsOutgoing')}</span>
          {others.map((sw) => renderCard(sw, false))}
        </section>
      )}
    </div>
  );
}

export function InviteRecoveryLink({
  t,
  token,
  unavailable = false,
}: {
  t: Translator;
  token: string;
  unavailable?: boolean;
}) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [showLink, setShowLink] = useState(false);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(buildInviteUrl(token));
      setCopyStatus('copied');
      setShowLink(false);
    } catch {
      setCopyStatus('failed');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--ink-2)' }}>
        {!unavailable && `${t.t('equipos.inviteRecoverHint')} `}
        {t.t('equipos.invitePrivateHint')}
      </p>
      <SolBtn kind="ghost" h={44} onClick={() => void copyLink()}>
        {t.t('equipos.inviteCopy')}
      </SolBtn>
      <div role="status">
        {copyStatus === 'copied' && t.t('equipos.inviteCopied')}
        {copyStatus === 'failed' && t.t('equipos.inviteClipboardUnavailable')}
      </div>
      {copyStatus === 'failed' && (
        <SolBtn kind="ghost" h={44} onClick={() => setShowLink((current) => !current)}>
          {t.t(showLink ? 'equipos.inviteHideLink' : 'equipos.inviteShowLink')}
        </SolBtn>
      )}
      {copyStatus === 'failed' && showLink && (
        <input
          type="text"
          readOnly
          autoComplete="off"
          spellCheck={false}
          aria-label={t.t('equipos.joinInviteLabel')}
          value={buildInviteUrl(token)}
          style={eqField}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </div>
  );
}

export function TeamManagementPanel({
  t,
  members,
  invites,
  myMember,
  isAdmin,
  busy,
  expiryDays,
  onExpiryDaysChange,
  lastCreatedInvite,
  onDismissInvite,
  onCreateInvite,
  onRevokeInvite,
  onTransferAdmin,
  teamName,
  onRemoveMember,
  onLeaveTeam,
  onArchiveTeam,
  shifts = [],
  period,
  roles = [],
  onSetRole,
  show = 'all',
}: {
  t: Translator;
  members: readonly TeamMember[];
  invites: readonly TeamInvite[];
  myMember: TeamMember | null;
  isAdmin: boolean;
  busy: boolean;
  expiryDays: InviteExpiryDays;
  onExpiryDaysChange: (days: InviteExpiryDays) => void;
  lastCreatedInvite: { inviteId: string; token: string; expiresAt: string } | null;
  onDismissInvite: () => void;
  onCreateInvite: (days: InviteExpiryDays) => void;
  onRevokeInvite: (inviteId: string) => void;
  onTransferAdmin: (member: TeamMember) => void;
  teamName: string;
  onRemoveMember: (member: TeamMember) => void;
  onLeaveTeam: () => void;
  onArchiveTeam: () => void;
  /** The team's guardias and the month shown, for each member's small sun. */
  shifts?: readonly TeamShift[];
  period?: Period;
  roles?: readonly TeamProfession[];
  onSetRole?: (member: TeamMember, roleId: string | null) => void;
  /** The admin's menu splits this panel in two pages. */
  show?: 'all' | 'people' | 'exit';
}) {
  const monthCounts = new Map<string, number>();
  if (period) {
    for (const sh of shiftsForMonth(shifts, period)) {
      monthCounts.set(sh.memberId, (monthCounts.get(sh.memberId) ?? 0) + 1);
    }
  }
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [transferCandidate, setTransferCandidate] = useState<TeamMember | null>(null);
  const [removeCandidate, setRemoveCandidate] = useState<TeamMember | null>(null);
  const [confirmExit, setConfirmExit] = useState<'leave' | 'archive' | null>(null);
  const listedMembers = members.filter((m) => !m.removedAt);
  const othersLinked = members.some(
    (m) => !m.removedAt && m.userId !== null && m.id !== myMember?.id,
  );
  const createInviteControl = useRef<HTMLDivElement>(null);
  const expiryControls = useRef<HTMLDivElement>(null);
  const currentUserId = myMember?.userId ?? null;

  const inviteUrl = lastCreatedInvite ? buildInviteUrl(lastCreatedInvite.token) : null;

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {show !== 'exit' && (
        <section style={eqCard}>
          <span style={eyebrow}>
            {t.t('equipos.membersHeading', { count: listedMembers.length })}
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {listedMembers.map((m) => {
              const label = memberLabel(m.id, members, currentUserId, t);
              const canTransfer = isAdmin && m.userId !== null && m.id !== myMember?.id;
              const canRemove = canTransfer && m.role !== 'admin';
              return (
                <div
                  key={m.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 16,
                    background: 'var(--soft)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      minWidth: 0,
                      flexWrap: 'wrap',
                    }}
                  >
                    <TeamAvatar
                      memberId={m.id}
                      members={members}
                      currentUserId={currentUserId}
                      t={t}
                      size={34}
                      style={{
                        boxShadow: `0 0 0 3px var(--soft), 0 0 0 4.5px ${memberColor(m.id, members)}`,
                      }}
                    />
                    <strong style={{ fontSize: 14, fontWeight: 800, overflowWrap: 'anywhere' }}>
                      {label}
                    </strong>
                    <span
                      className={`sol-pill ${
                        m.role === 'admin' ? 'sol-pill--pendiente' : 'sol-pill--cobrado'
                      }`}
                    >
                      {t.t(m.role === 'admin' ? 'equipos.roleAdmin' : 'equipos.roleMember')}
                    </span>
                    {period && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 12,
                          fontWeight: 800,
                          color: 'var(--muted)',
                        }}
                      >
                        <MemberRays
                          count={monthCounts.get(m.id) ?? 0}
                          color={memberColor(m.id, members)}
                          size={24}
                        />
                        {t.t('equipos.memberMonthCount', { count: monthCounts.get(m.id) ?? 0 })}
                      </span>
                    )}
                  </div>
                  {isAdmin && onSetRole && m.userId !== null && activeRoles(roles).length > 0 ? (
                    <select
                      aria-label={t.t('equipos.roleOf', { member: label })}
                      disabled={busy}
                      value={m.roleId ?? ''}
                      onChange={(e) => onSetRole(m, e.target.value || null)}
                      style={{ ...eqField, height: 44, fontSize: 16, flex: '1 1 100%' }}
                    >
                      <option value="">{t.t('equipos.noRole')}</option>
                      {activeRoles(roles).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    m.roleId && (
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
                        {roles.find((r) => r.id === m.roleId)?.name}
                      </span>
                    )
                  )}
                  {canTransfer && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setTransferCandidate(m)}
                      style={{
                        ...eqControlBtn,
                        height: 36,
                        padding: '0px 12px',
                        borderRadius: 12,
                        border: '1.5px solid var(--line)',
                        background: 'var(--cell)',
                        color: 'var(--ink)',
                        font: '800 12px Manrope, sans-serif',
                      }}
                    >
                      {t.t('equipos.transferAdmin')}
                    </button>
                  )}
                  {canRemove && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRemoveCandidate(m)}
                      style={{
                        ...eqControlBtn,
                        height: 36,
                        padding: '0px 12px',
                        borderRadius: 12,
                        border: '1.5px solid var(--bad)',
                        background: 'transparent',
                        color: 'var(--bad-ink)',
                        font: '800 12px Manrope, sans-serif',
                      }}
                    >
                      {t.t('equipos.removeMember')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {isAdmin && show !== 'exit' && (
        <section style={eqCard}>
          <span style={eyebrow}>{t.t('equipos.invitesHeading')}</span>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <SolLabel>{t.t('equipos.inviteExpiryLabel')}</SolLabel>
            <div
              ref={expiryControls}
              role="radiogroup"
              aria-label={t.t('equipos.inviteExpiryLabel')}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                padding: 4,
                gap: 4,
                borderRadius: 18,
                background: 'var(--soft)',
              }}
            >
              {([1, 7, 30] as const).map((days) => {
                const on = expiryDays === days;
                return (
                  <button
                    key={days}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => onExpiryDaysChange(days)}
                    style={{
                      ...eqControlBtn,
                      height: 38,
                      borderRadius: 14,
                      border: 'none',
                      background: on ? 'var(--ink)' : 'transparent',
                      color: on ? 'var(--bg)' : 'var(--ink)',
                      font: '800 12.5px Manrope, sans-serif',
                    }}
                  >
                    {days === 1 ? t.t('equipos.inviteDayOne') : t.t('equipos.inviteDays', { days })}
                  </button>
                );
              })}
            </div>
          </div>

          <div ref={createInviteControl}>
            <SolBtn
              kind="sun"
              h={48}
              icon="plus"
              disabled={busy}
              onClick={() => {
                setCopyStatus('idle');
                onCreateInvite(expiryDays);
              }}
            >
              {t.t('equipos.inviteCreate')}
            </SolBtn>
          </div>

          {inviteUrl && (
            <div
              style={{
                padding: 12,
                borderRadius: 16,
                background: 'var(--amb-bg)',
                color: 'var(--amb-ink)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.4 }}>
                {t.t('equipos.inviteCreatedOnce')}
              </span>
              <input
                type="text"
                readOnly
                aria-label={t.t('equipos.inviteCopy')}
                value={inviteUrl}
                style={{ ...eqField, height: 44, fontSize: 13 }}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                style={{
                  ...eqControlBtn,
                  height: 40,
                  borderRadius: 14,
                  border: 'none',
                  background: 'var(--ink)',
                  color: 'var(--bg)',
                  font: '800 13px Manrope, sans-serif',
                }}
              >
                {copyStatus === 'copied' ? t.t('equipos.inviteCopied') : t.t('equipos.inviteCopy')}
              </button>
              <SolBtn
                kind="ghost"
                h={44}
                onClick={() => {
                  setCopyStatus('idle');
                  const createButton = createInviteControl.current?.querySelector('button');
                  const selectedExpiry = expiryControls.current?.querySelector<HTMLButtonElement>(
                    '[role="radio"][aria-checked="true"]',
                  );
                  (createButton && !createButton.disabled ? createButton : selectedExpiry)?.focus();
                  onDismissInvite();
                }}
              >
                {t.t('equipos.inviteSaved')}
              </SolBtn>
              {copyStatus === 'failed' && (
                <span style={{ fontSize: 12, fontWeight: 700 }}>
                  {t.t('equipos.inviteCopyFailed')}
                </span>
              )}
            </div>
          )}

          {invites.length === 0 ? (
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('equipos.invitesEmpty')}
            </span>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {invites.map((inv) => (
                <div
                  key={inv.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 16,
                    background: 'var(--soft)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                    {t.t('equipos.inviteExpiresOn', {
                      date: t.date(asuncionDateOf(inv.expiresAt)).replace(/[.,]/g, ''),
                    })}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRevokeInvite(inv.id)}
                    style={{
                      ...eqControlBtn,
                      height: 36,
                      padding: '0px 12px',
                      borderRadius: 12,
                      border: '1.5px solid var(--bad)',
                      background: 'transparent',
                      color: 'var(--bad-ink)',
                      font: '800 12px Manrope, sans-serif',
                    }}
                  >
                    {t.t('equipos.inviteRevoke')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {show !== 'people' && (
        <section style={eqCard}>
          <span style={eyebrow}>{t.t('equipos.exitHeading')}</span>
          {isAdmin && othersLinked ? (
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)', lineHeight: 1.4 }}>
              {t.t('equipos.err.adminMustTransfer')}
            </span>
          ) : (
            <SolBtn kind="ghost" h={48} disabled={busy} onClick={() => setConfirmExit('leave')}>
              {t.t('equipos.leaveTeam')}
            </SolBtn>
          )}
          {isAdmin && (
            <SolBtn kind="badsoft" h={48} disabled={busy} onClick={() => setConfirmExit('archive')}>
              {t.t('equipos.archiveTeam')}
            </SolBtn>
          )}
        </section>
      )}

      {removeCandidate && (
        <SolDialog
          manageFocus
          icon="user"
          kind="bad"
          onClose={() => setRemoveCandidate(null)}
          title={t.t('equipos.removeTitle')}
          text={
            <Rich
              text={t.t('equipos.removeText', {
                member: memberLabel(removeCandidate.id, members, currentUserId, t),
              })}
            />
          }
          actions={
            <>
              <SolBtn
                kind="bad"
                h={50}
                onClick={() => {
                  const chosen = removeCandidate;
                  setRemoveCandidate(null);
                  onRemoveMember(chosen);
                }}
              >
                {t.t('equipos.removeConfirm')}
              </SolBtn>
              <SolBtn kind="ghost" h={48} onClick={() => setRemoveCandidate(null)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}

      {confirmExit && (
        <SolDialog
          manageFocus
          icon={confirmExit === 'archive' ? 'trash' : 'user'}
          kind="bad"
          onClose={() => setConfirmExit(null)}
          title={t.t(confirmExit === 'archive' ? 'equipos.archiveTitle' : 'equipos.leaveTitle', {
            team: teamName,
          })}
          text={t.t(
            confirmExit === 'archive'
              ? 'equipos.archiveText'
              : isAdmin
                ? 'equipos.leaveTextLastAdmin'
                : 'equipos.leaveText',
          )}
          actions={
            <>
              <SolBtn
                kind="bad"
                h={50}
                onClick={() => {
                  const chosen = confirmExit;
                  setConfirmExit(null);
                  if (chosen === 'archive') onArchiveTeam();
                  else onLeaveTeam();
                }}
              >
                {t.t(confirmExit === 'archive' ? 'equipos.archiveConfirm' : 'equipos.leaveTeam')}
              </SolBtn>
              <SolBtn kind="ghost" h={48} onClick={() => setConfirmExit(null)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}

      {transferCandidate && (
        <SolDialog
          manageFocus
          icon="user"
          kind="amb"
          onClose={() => setTransferCandidate(null)}
          title={t.t('equipos.transferTitle')}
          text={
            <Rich
              text={t.t('equipos.transferText', {
                member: memberLabel(transferCandidate.id, members, currentUserId, t),
              })}
            />
          }
          actions={
            <>
              <SolBtn
                kind="ink"
                h={50}
                onClick={() => {
                  const chosen = transferCandidate;
                  setTransferCandidate(null);
                  onTransferAdmin(chosen);
                }}
              >
                {t.t('equipos.transferConfirm')}
              </SolBtn>
              <SolBtn kind="ghost" h={48} onClick={() => setTransferCandidate(null)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </div>
  );
}

export function monthTitle(t: Translator, period: Period): string {
  return t.date(`${period}-01`, { month: 'long', year: 'numeric' });
}

export function ClosingOrdersPanel({
  t,
  period,
  today,
  shifts,
  swaps,
  closings,
  paymentOrders,
  members,
  myMember,
  isAdmin,
  busy,
  onChangePeriod,
  onCloseMonth,
  children,
}: {
  t: Translator;
  period: Period;
  today?: IsoDate;
  shifts: readonly TeamShift[];
  swaps: readonly TeamSwap[];
  closings: readonly TeamClosing[];
  paymentOrders: readonly TeamPaymentOrder[];
  members: readonly TeamMember[];
  myMember: TeamMember | null;
  isAdmin: boolean;
  busy: boolean;
  onChangePeriod: (p: Period) => void;
  onCloseMonth: (month: Period) => void;
  /** Who worked in the month, between the totals and the internal orders. */
  children?: ReactNode;
}) {
  const [confirmClose, setConfirmClose] = useState(false);
  const currentUserId = myMember?.userId ?? null;
  const monthClosed = closings.some((c) => c.month === period);
  const monthShifts = shiftsForMonth(shifts, period);
  const pendingSwaps = pendingSwapsForMonth(swaps, shifts, period);
  const visibleShifts = isAdmin
    ? monthShifts
    : monthShifts.filter((s) => s.memberId === myMember?.id);
  const amounts = visibleShifts.map((s) => s.amount);
  const total = amounts.every(isTeamAmount)
    ? amounts.reduce((sum, amount) => sum + amount, 0)
    : null;
  const monthLabel = monthTitle(t, period);
  // Closing cannot be undone, so a month that is still running asks with that said.
  const monthRunning = today !== undefined && period >= periodOf(today);
  const closingById = new Map(closings.map((c) => [c.id, c]));

  return (
    <SwipeArea
      onSwipe={(direction) =>
        onChangePeriod(direction > 0 ? nextPeriod(period) : prevPeriod(period))
      }
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <MonthNavBar t={t} period={period} isClosed={monthClosed} onChange={onChangePeriod} />

      <section style={eqCard}>
        <div
          aria-hidden="true"
          style={{ display: 'flex', justifyContent: 'center', color: 'var(--ink)' }}
        >
          <TeamSun
            members={teamSunMembers({ members, shifts, period, currentUserId, t, nowMs: 0 })}
            center={
              monthClosed
                ? { kind: 'lock' }
                : {
                    kind: 'count',
                    value: monthShifts.length,
                    label: t.t('equipos.sunGuardias'),
                  }
            }
            size={190}
            coreFill="var(--cell)"
            spin={false}
          />
        </div>
        <span style={eyebrow}>
          {t.t('equipos.closingHeading', { month: monthLabel.toUpperCase() })}
        </span>
        <strong style={{ fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 }}>
          {t.t(isAdmin ? 'equipos.closingStats' : 'equipos.closingOwnStats', {
            shifts: visibleShifts.length,
            amount: isTeamAmount(total) ? t.money(total) : t.t('equipos.amountUnavailable'),
          })}
        </strong>

        {!isAdmin && <span>{t.t('equipos.closingTeamCount', { shifts: monthShifts.length })}</span>}

        {pendingSwaps.length > 0 && !monthClosed && (
          <SolBanner kind="amb" icon="alert" margin="0px">
            {t.t('equipos.closingPendingWarn', { count: pendingSwaps.length })}
          </SolBanner>
        )}

        {isAdmin && !monthClosed && (
          <SolBtn
            kind="ink"
            h={50}
            icon="lock"
            disabled={busy || pendingSwaps.length > 0 || monthShifts.length === 0}
            onClick={() => setConfirmClose(true)}
          >
            {t.t('equipos.closeMonthBtn')}
          </SolBtn>
        )}
      </section>

      {children}

      <section style={eqCard}>
        <span style={eyebrow}>{t.t('equipos.ordersHeading')}</span>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
          {t.t('equipos.ordersNote')}
        </span>
        {paymentOrders.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('equipos.ordersEmpty')}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {paymentOrders.map((o) => {
              const closing = closingById.get(o.closingId);
              return (
                <div
                  key={o.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 16,
                    background: 'var(--soft)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <TeamAvatar
                      memberId={o.memberId}
                      members={members}
                      currentUserId={currentUserId}
                      t={t}
                      size={34}
                      style={{
                        boxShadow: `0 0 0 3px var(--soft), 0 0 0 4.5px ${memberColor(o.memberId, members)}`,
                      }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <strong style={{ fontSize: 14, fontWeight: 800 }}>
                        {memberLabel(o.memberId, members, currentUserId, t)}
                      </strong>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                        {t.t('equipos.orderMeta', {
                          month: closing ? monthTitle(t, closing.month) : '',
                        })}
                      </span>
                    </div>
                  </div>
                  <strong style={{ fontFamily: DISPLAY, fontSize: 16, fontWeight: 800 }}>
                    {isTeamAmount(o.amount) ? t.money(o.amount) : t.t('equipos.amountUnavailable')}
                  </strong>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {confirmClose && (
        <SolDialog
          manageFocus
          icon="lock"
          kind="amb"
          onClose={() => setConfirmClose(false)}
          title={t.t('equipos.closeMonthTitle', { month: monthLabel })}
          text={
            <>
              {t.t('equipos.closeMonthText', { month: monthLabel })}
              {monthRunning && (
                <>
                  <br />
                  <b>{t.t('equipos.closeMonthRunning')}</b>
                </>
              )}
            </>
          }
          actions={
            <>
              <SolBtn
                kind="ink"
                h={50}
                onClick={() => {
                  setConfirmClose(false);
                  onCloseMonth(period);
                }}
              >
                {t.t('equipos.closeMonthConfirm')}
              </SolBtn>
              <SolBtn kind="ghost" h={48} onClick={() => setConfirmClose(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </SwipeArea>
  );
}

/** What the plan costs and how many people it covers. Only whoever runs the team sees it. */
export function TeamPlanSheet({
  t,
  plan,
  offer,
  busy,
  error,
  note,
  order,
  nowMs = Date.now(),
  onTransfer,
  onClose,
}: {
  t: Translator;
  plan: TeamPlan | undefined;
  offer: TeamPlanOffer;
  busy: boolean;
  error: string | null;
  /** Shown instead of the button where the plan cannot be paid from (the Android app). */
  note?: string;
  /** The payment already asked for, waiting to be confirmed. */
  order?: TeamPlanOrder | null;
  nowMs?: number;
  onTransfer?: (seats: number) => void;
  onClose: () => void;
}) {
  const min = Math.max(1, plan?.seatsUsed ?? 0);
  const [seats, setSeats] = useState(Math.max(min, order?.seats ?? (plan?.seats || 5)));
  const quote = planQuote(offer, plan, seats, nowMs);
  const pending = order && order.seats === seats ? order : null;
  const step = (delta: number, label: string, sign: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={busy || seats + delta < min || seats + delta > 1000}
      onClick={() => setSeats((n) => n + delta)}
      style={{
        ...eqControlBtn,
        width: 44,
        height: 44,
        borderRadius: '50%',
        border: 'none',
        background: 'var(--soft)',
        color: 'var(--ink)',
        font: '800 20px Manrope, sans-serif',
      }}
    >
      {sign}
    </button>
  );
  const line = (label: string, amount: number) => (
    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
      <span>{label}</span>
      <b style={{ color: 'var(--ink)', whiteSpace: 'nowrap' }}>{t.money(amount)}</b>
    </span>
  );
  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      onClose={busy ? undefined : onClose}
      label={t.t('equipos.planTitle')}
    >
      <h2 style={{ margin: '4px 0 0', fontFamily: DISPLAY, fontSize: 24, fontWeight: 800 }}>
        {t.t('equipos.planTitle')}
      </h2>
      <p
        style={{
          margin: 0,
          fontSize: 14,
          fontWeight: 600,
          lineHeight: 1.45,
          color: 'var(--ink-2)',
        }}
      >
        {t.t('equipos.planBody')}
      </p>
      <div
        role="group"
        aria-label={t.t('equipos.planSeats')}
        style={{ display: 'flex', alignItems: 'center', gap: 12 }}
      >
        <span style={{ flex: 1 }}>
          <SolLabel>{t.t('equipos.planSeats')}</SolLabel>
        </span>
        {step(-1, t.t('equipos.planSeatLess'), '−')}
        <output
          aria-live="polite"
          style={{
            minWidth: 34,
            textAlign: 'center',
            fontFamily: DISPLAY,
            fontSize: 24,
            fontWeight: 800,
          }}
        >
          {seats}
        </output>
        {step(1, t.t('equipos.planSeatMore'), '+')}
      </div>
      <div
        style={{
          padding: 16,
          borderRadius: 20,
          background: 'var(--cell)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          fontSize: 13.5,
          fontWeight: 600,
          color: 'var(--muted)',
        }}
      >
        {quote.base > 0 && line(t.t('equipos.planBase', { months: quote.months }), quote.base)}
        {line(
          t.t('equipos.planPeople', {
            count: quote.people,
            amount: t.money(offer.perSeatMonth),
            months: quote.months,
          }),
          quote.total - quote.base,
        )}
        <span
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: 12,
            color: 'var(--ink)',
            fontWeight: 800,
          }}
        >
          <span>{t.t('equipos.planTotal')}</span>
          <span style={{ fontFamily: DISPLAY, fontSize: 26 }}>
            {t.money(pending?.amount ?? quote.total)}
          </span>
        </span>
      </div>
      {error && (
        <SolBanner kind="bad" icon="alert" margin="0px">
          {error}
        </SolBanner>
      )}
      {pending && onTransfer && offer.transferInfo ? (
        <section
          role="status"
          style={{
            padding: 16,
            borderRadius: 20,
            border: '1.5px solid var(--sol)',
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            fontSize: 13.5,
            fontWeight: 600,
            lineHeight: 1.5,
          }}
        >
          <SolLabel>{t.t('equipos.planTransferTitle')}</SolLabel>
          <span style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere', userSelect: 'text' }}>
            {offer.transferInfo}
          </span>
          <span>
            <Rich text={t.t('equipos.planTransferCode', { code: pending.code })} />
          </span>
          <span style={{ color: 'var(--muted)' }}>{t.t('equipos.planTransferWait')}</span>
        </section>
      ) : onTransfer && offer.transferInfo ? (
        <SolBtn kind="sun" h={54} disabled={busy} onClick={() => onTransfer(seats)}>
          {t.t('equipos.planPayTransfer')}
        </SolBtn>
      ) : (
        note && (
          <SolBanner kind="amb" icon="alert" margin="0px">
            {note}
          </SolBanner>
        )
      )}
      <SolBtn kind="ghost" h={48} onClick={onClose}>
        {t.t(pending ? 'nav.close' : 'common.cancel')}
      </SolBtn>
    </SolSheet>
  );
}

export function CreateTeamSheet({
  t,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  t: Translator;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  useDirtyForm(name !== '');
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (clean.length < 1 || clean.length > 120) {
      setLocalError(t.t('equipos.teamNameInvalid'));
      return;
    }
    setLocalError(null);
    onSubmit(clean);
  };

  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      onClose={busy ? undefined : onClose}
      label={t.t('equipos.createTeamTitle')}
    >
      <h2 style={{ margin: '4px 0 0', fontFamily: DISPLAY, fontSize: 24, fontWeight: 800 }}>
        {t.t('equipos.createTeamTitle')}
      </h2>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <SolLabel>{t.t('equipos.teamNameLabel')}</SolLabel>
          <input
            type="text"
            value={name}
            maxLength={120}
            placeholder={t.t('equipos.teamNamePh')}
            onChange={(e) => setName(e.target.value)}
            style={eqField}
          />
        </label>
        {(localError || error) && (
          <SolBanner kind="bad" icon="alert" margin="0px">
            {localError ?? error}
          </SolBanner>
        )}
        <SolBtn type="submit" kind="sun" h={54} disabled={busy}>
          {t.t('equipos.createTeamCta')}
        </SolBtn>
        <SolBtn kind="ghost" h={48} disabled={busy} onClick={onClose}>
          {t.t('common.cancel')}
        </SolBtn>
      </form>
    </SolSheet>
  );
}

export function JoinInviteSheet({
  t,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  t: Translator;
  busy: boolean;
  error: string | null;
  onSubmit: (token: string) => void;
  onClose: () => void;
}) {
  const [raw, setRaw] = useState('');
  useDirtyForm(raw !== '');
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const token = extractInviteToken(raw);
    if (!token) {
      setLocalError(t.t('equipos.inviteFormatError'));
      return;
    }
    setLocalError(null);
    onSubmit(token);
  };

  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      onClose={busy ? undefined : onClose}
      label={t.t('equipos.joinInviteCta')}
    >
      <h2 style={{ margin: '4px 0 0', fontFamily: DISPLAY, fontSize: 24, fontWeight: 800 }}>
        {t.t('equipos.joinInviteCta')}
      </h2>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <SolLabel>{t.t('equipos.joinInviteLabel')}</SolLabel>
          <input
            type="text"
            value={raw}
            placeholder={t.t('equipos.joinInvitePh')}
            onChange={(e) => setRaw(e.target.value)}
            style={eqField}
          />
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('equipos.joinInviteHint')}
          </span>
        </label>
        {(localError || error) && (
          <SolBanner kind="bad" icon="alert" margin="0px">
            {localError ?? error}
          </SolBanner>
        )}
        <SolBtn type="submit" kind="sun" h={54} disabled={busy}>
          {t.t('equipos.inviteAcceptCta')}
        </SolBtn>
        <SolBtn kind="ghost" h={48} disabled={busy} onClick={onClose}>
          {t.t('common.cancel')}
        </SolBtn>
      </form>
    </SolSheet>
  );
}

/** Where the sheet starts: a free place of the calendar, a request or a guardia to change. */
export interface ShiftSheetStart {
  date: IsoDate;
  turn?: TeamTurn;
  roleId?: string;
  shift?: TeamShift;
  application?: TeamApplication;
  /** One more person in a turn that is already complete. */
  extra?: boolean;
}

export function ShiftSheet({
  t,
  start: from,
  members,
  rules,
  currentUserId,
  busy,
  error,
  taken,
  onSubmit,
  onClose,
}: {
  t: Translator;
  start: ShiftSheetStart;
  /** The admin's own guardias outside this team; other people's are never known here. */
  taken: readonly BusySlot[];
  members: readonly TeamMember[];
  rules: TeamRules;
  currentUserId: string | null;
  busy: boolean;
  error: string | null;
  onSubmit: (draft: TeamShiftDraft) => void;
  onClose: () => void;
}) {
  const roles = activeRoles(rules.roles);
  const { shift, application } = from;
  const [initial] = useState(() => {
    // Without professions the last guardia suggests function, hours and amount, as always.
    const last = shift ?? (roles.length === 0 ? lastShiftOf(rules.shifts) : undefined);
    const roleId = (shift ? roleOfShift(shift, roles)?.id : (from.roleId ?? roles[0]?.id)) ?? null;
    const firstTurn = last ? turnOfShift(last) : (from.turn ?? 'day');
    const hours = last
      ? { start: asuncionTimeOf(last.startsAt), end: asuncionTimeOf(last.endsAt) }
      : TURN_HOURS[firstTurn];
    const usual = TURN_HOURS[firstTurn];
    return {
      roleId,
      role: last?.role ?? '',
      memberId: shift?.memberId ?? application?.memberId ?? null,
      date: from.date,
      when: (hours.start === usual.start && hours.end === usual.end ? firstTurn : 'custom') as
        TeamTurn | 'custom',
      start: hours.start,
      end: hours.end,
      // Undefined follows what the team's rules say; typing replaces it.
      base: (last && isTeamAmount(last.amount) ? last.amount - (last.bonus ?? 0) : undefined) as
        number | null | undefined,
      bonus: shift ? (shift.bonus ?? 0) : null,
      extra: from.extra ?? shift?.extra ?? false,
    };
  });
  const [draft, setDraft] = useState(initial);
  const change = (next: Partial<typeof initial>) => setDraft((d) => ({ ...d, ...next }));
  useDirtyForm(
    (Object.keys(initial) as (keyof typeof initial)[]).some((key) => draft[key] !== initial[key]),
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const role = roles.find((r) => r.id === draft.roleId);
  const start = draft.when === 'custom' ? draft.start : TURN_HOURS[draft.when].start;
  const end = draft.when === 'custom' ? draft.end : TURN_HOURS[draft.when].end;
  const turn: TeamTurn =
    draft.when === 'custom'
      ? isHHMM(start) && start >= '07:00' && start < '19:00'
        ? 'day'
        : 'night'
      : draft.when;
  const pay = role && isIsoDate(draft.date) ? payFor(rules, role, draft.date, turn) : null;
  const base =
    draft.base !== undefined
      ? draft.base
      : pay && pay.amount !== null
        ? pay.amount - pay.bonus
        : null;
  const bonus = draft.bonus ?? pay?.bonus ?? 0;

  const range =
    isIsoDate(draft.date) && isHHMM(start) && isHHMM(end)
      ? shiftRangeIso(draft.date, start, end)
      : null;
  // Nobody can be in two guardias of the team at once: the server refuses it.
  const occupied = new Set(
    rules.shifts
      .filter(
        (s) =>
          range !== null &&
          s.id !== shift?.id &&
          Date.parse(s.startsAt) < Date.parse(range.endsAt) &&
          Date.parse(range.startsAt) < Date.parse(s.endsAt),
      )
      .map((s) => s.memberId),
  );
  // Only people of the chosen profession; another function takes anybody. Whoever already has this
  // guardia stays while its profession does, and somebody's own request is always theirs.
  const fits = (m: TeamMember) =>
    !role ||
    m.roleId === role.id ||
    m.id === application?.memberId ||
    (m.id === shift?.memberId && draft.roleId === initial.roleId);
  const active = members.filter((m) => m.userId !== null);
  const able = active.filter(fits);
  const people = able.filter((m) => !occupied.has(m.id) || m.id === application?.memberId);
  const memberId = (people.find((m) => m.id === draft.memberId) ?? people[0])?.id ?? '';
  const names = (list: readonly TeamMember[]) =>
    list
      .slice(0, 4)
      .map((m) => memberLabel(m.id, members, currentUserId, t))
      .join(', ') + (list.length > 4 ? ` +${list.length - 4}` : '');
  const onDuty = able.filter((m) => !people.includes(m));
  const unassigned = role && !application ? active.filter((m) => !m.roleId && !fits(m)) : [];
  const forMe = members.some((m) => m.id === memberId && m.userId === currentUserId);
  const clashes =
    forMe && isIsoDate(draft.date) && isHHMM(start) && isHHMM(end)
      ? clashesWith([rangeOfTimes(draft.date, start, end)], taken)
      : [];
  const full =
    isIsoDate(draft.date) && isHHMM(start) && isHHMM(end)
      ? fullTurnFor(
          rules,
          {
            roleId: role?.id ?? null,
            role: role?.name ?? draft.role,
            ...shiftRangeIso(draft.date, start, end),
          },
          shift,
        )
      : null;
  const title = t.t(
    application
      ? 'equipos.acceptRequest'
      : shift
        ? 'equipos.editShift'
        : from.extra
          ? 'equipos.addExtraTitle'
          : 'equipos.assignShift',
  );
  // Somebody's request never goes over the limit: an extra is always the admin's own idea.
  const mayBeExtra = full !== null && !application;
  // My own time cannot be taken twice; a guardia that already clashed can still be corrected.
  const sameTime =
    shift !== null &&
    shift !== undefined &&
    shift.memberId === memberId &&
    range !== null &&
    Date.parse(shift.startsAt) === Date.parse(range.startsAt) &&
    Date.parse(shift.endsAt) === Date.parse(range.endsAt);
  const timeTaken = clashes.length > 0 && !sameTime;
  const fullBlocked = full !== null && !(mayBeExtra && draft.extra);
  const blocked = fullBlocked || timeTaken;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = role?.name ?? draft.role.trim();
    if (base === null || base + bonus > MAX_TEAM_AMOUNT) {
      setLocalError(t.t('equipos.amountInvalid'));
      return;
    }
    if (
      !memberId ||
      name.length < 1 ||
      name.length > 120 ||
      !isIsoDate(draft.date) ||
      !isHHMM(start) ||
      !isHHMM(end)
    ) {
      setLocalError(t.t('equipos.assignValidation'));
      return;
    }
    setLocalError(null);
    onSubmit({
      shiftId: shift?.id ?? null,
      memberId,
      roleId: role?.id ?? null,
      role: name,
      ...shiftRangeIso(draft.date, start, end),
      amount: base + bonus,
      bonus,
      extra: mayBeExtra && draft.extra,
    });
  };

  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      onClose={busy ? undefined : onClose}
      label={title}
    >
      <h2 style={{ margin: '4px 0 0', fontFamily: DISPLAY, fontSize: 24, fontWeight: 800 }}>
        {title}
      </h2>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <fieldset
          disabled={application !== undefined}
          style={{
            border: 'none',
            margin: 0,
            padding: 0,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {roles.length > 0 && (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <SolLabel>{t.t('equipos.roleNameLabel')}</SolLabel>
              <select
                value={draft.roleId ?? ''}
                onChange={(e) => change({ roleId: e.target.value || null, base: undefined })}
                style={eqField}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
                <option value="">{t.t('equipos.otherRole')}</option>
              </select>
            </label>
          )}
          {!role && (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <SolLabel>{t.t('equipos.assignRoleLabel')}</SolLabel>
              <input
                type="text"
                value={draft.role}
                maxLength={120}
                placeholder={t.t('equipos.assignRolePh')}
                onChange={(e) => change({ role: e.target.value })}
                style={eqField}
              />
            </label>
          )}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <SolLabel>{t.t('equipos.assignMemberLabel')}</SolLabel>
            <select
              value={memberId}
              onChange={(e) => change({ memberId: e.target.value })}
              disabled={people.length === 0}
              style={eqField}
            >
              {people.length === 0 && <option value="">{t.t('equipos.nobodyFree')}</option>}
              {people.map((m) => {
                const own = roles.find((r) => r.id === m.roleId)?.name;
                const label = memberLabel(m.id, members, currentUserId, t);
                return (
                  <option key={m.id} value={m.id}>
                    {own && own !== role?.name ? `${label} · ${own}` : label}
                  </option>
                );
              })}
            </select>
          </label>
          {onDuty.length > 0 && (
            <span style={hint}>{t.t('equipos.onDutyThen', { names: names(onDuty) })}</span>
          )}
          {unassigned.length > 0 && (
            <span style={hint}>
              {t.t('equipos.withoutProfession', { names: names(unassigned) })}
            </span>
          )}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <SolLabel>{t.t('equipos.assignDateLabel')}</SolLabel>
            <input
              type="date"
              value={draft.date}
              onChange={(e) => change({ date: e.target.value })}
              style={eqField}
            />
          </label>
          <Segmented
            label={t.t('reg.jornada')}
            value={draft.when}
            options={[
              { id: 'day', label: t.t('jornada.diurna') },
              { id: 'night', label: t.t('jornada.nocturna') },
              { id: 'custom', label: t.t('equipos.customHours') },
            ]}
            onChange={(when) => change({ when, start, end })}
          />
          {draft.when === 'custom' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <SolLabel>{t.t('reg.startTime').toUpperCase()}</SolLabel>
                <input
                  type="time"
                  value={draft.start}
                  onChange={(e) => change({ start: e.target.value })}
                  style={eqField}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <SolLabel>{t.t('reg.endTime').toUpperCase()}</SolLabel>
                <input
                  type="time"
                  value={draft.end}
                  onChange={(e) => change({ end: e.target.value })}
                  style={eqField}
                />
              </label>
            </div>
          )}
        </fieldset>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <MoneyField
            label={t.t('equipos.assignAmountLabel')}
            value={base}
            placeholder={t.t('equipos.assignAmountPh')}
            onChange={(v) => change({ base: v })}
          />
          <MoneyField
            label={t.t('equipos.bonusLabel')}
            value={bonus || null}
            placeholder="0"
            onChange={(v) => change({ bonus: v ?? 0 })}
          />
        </div>
        {base !== null && bonus > 0 && (
          <strong style={{ fontSize: 14, fontWeight: 800 }}>
            {t.t('equipos.totalToPay', { amount: t.money(base + bonus) })}
          </strong>
        )}
        <ClashBanner t={t} slots={clashes} way="clash.wayPersonal" />
        {full && (
          <SolBanner
            kind={fullBlocked ? 'bad' : 'info'}
            icon={fullBlocked ? 'alert' : 'info'}
            margin="0px"
            title={t.t('equipos.fullTitle')}
          >
            {t.t('equipos.fullBody', {
              role: full.role.name,
              filled: full.filled,
              need: full.need,
              day: t.date(full.date, { day: 'numeric', month: 'short' }).replace(/\./g, ''),
              turn: t.t(full.turn === 'day' ? 'jornada.diurna' : 'jornada.nocturna'),
            })}
          </SolBanner>
        )}
        {mayBeExtra && (
          <label
            style={{
              minHeight: 56,
              padding: '8px 14px',
              borderRadius: 18,
              background: 'var(--soft)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <strong style={{ fontSize: 14, fontWeight: 800 }}>
                {t.t('equipos.extraToggle')}
              </strong>
              <span style={hint}>{t.t('equipos.extraHint')}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={draft.extra}
              onChange={(e) => change({ extra: e.target.checked })}
              style={{ width: 24, height: 24, accentColor: 'var(--sol)', flexShrink: 0 }}
            />
          </label>
        )}
        {(localError || error) && (
          <SolBanner kind="bad" icon="alert" margin="0px">
            {localError ?? error}
          </SolBanner>
        )}
        <SolBtn type="submit" kind="sun" h={54} disabled={busy || blocked || !memberId}>
          {t.t(application ? 'equipos.acceptRequest' : 'equipos.assignSave')}
        </SolBtn>
        <SolBtn kind="ghost" h={48} disabled={busy} onClick={onClose}>
          {t.t('common.cancel')}
        </SolBtn>
      </form>
    </SolSheet>
  );
}

export function RequestSwapSheet({
  t,
  shift,
  members,
  myMemberId,
  currentUserId,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  t: Translator;
  shift: TeamShift;
  members: readonly TeamMember[];
  myMemberId: string;
  currentUserId: string | null;
  busy: boolean;
  error: string | null;
  onSubmit: (targetMemberId: string) => void;
  onClose: () => void;
}) {
  // The server refuses a colleague with another profession.
  const targets = members.filter(
    (m) =>
      m.userId !== null &&
      m.id !== myMemberId &&
      (!m.roleId || !shift.roleId || m.roleId === shift.roleId),
  );
  const [targetId, setTargetId] = useState(targets[0]?.id ?? '');
  const validTarget = targets.some((target) => target.id === targetId);
  useDirtyForm(targetId !== (targets[0]?.id ?? ''));

  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      onClose={busy ? undefined : onClose}
      label={t.t('equipos.requestSwap')}
    >
      <h2 style={{ margin: '4px 0 0', fontFamily: DISPLAY, fontSize: 24, fontWeight: 800 }}>
        {t.t('equipos.requestSwap')}
      </h2>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>
        {`${t.date(asuncionDateOf(shift.startsAt)).replace(/[.,]/g, '')} · ${asuncionTimeOf(shift.startsAt)} → ${asuncionTimeOf(shift.endsAt)} · ${shift.role}`}
      </span>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <SolLabel>{t.t('equipos.swapTargetLabel')}</SolLabel>
        <select
          disabled={targets.length === 0 || busy}
          value={targetId}
          onChange={(e) => setTargetId(e.target.value)}
          style={eqField}
        >
          {targets.map((m) => (
            <option key={m.id} value={m.id}>
              {memberLabel(m.id, members, currentUserId, t)}
            </option>
          ))}
        </select>
      </label>
      {targets.length === 0 && (
        <SolBanner kind="amb" icon="alert" margin="0px">
          {t.t('equipos.swapNoTargets')}
        </SolBanner>
      )}
      {error && (
        <SolBanner kind="bad" icon="alert" margin="0px">
          {error}
        </SolBanner>
      )}
      <SolBtn
        kind="sun"
        h={54}
        disabled={busy || !validTarget}
        onClick={() => validTarget && onSubmit(targetId)}
      >
        {t.t('equipos.swapSend')}
      </SolBtn>
      <SolBtn kind="ghost" h={48} disabled={busy} onClick={onClose}>
        {t.t('common.cancel')}
      </SolBtn>
    </SolSheet>
  );
}
