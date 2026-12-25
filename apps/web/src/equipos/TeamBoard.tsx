import { useState } from 'react';
import { escapeCsvCell, type IsoDate, type Period } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolBanner, SolBtn, SolIcon } from '../components/Overlays';
import { downloadFile } from '../data/fileDownload';
import { buildTeamReport } from '../pdf/reportModel';
import { useInforme } from '../pdf/useInforme';
import { DISPLAY, eyebrow } from '../ui/sol';
import type {
  TeamApplication,
  TeamClosing,
  TeamMember,
  TeamNotice,
  TeamProfession,
  TeamShift,
  TeamSummary,
  TeamSwap,
  TeamTurn,
} from './equiposClient';
import { asuncionDateOf, asuncionTimeOf, memberColor, memberLabel } from './equiposModel';
import { dayTitle } from './TeamAdmin';
import { TeamAvatar } from './TeamAvatar';
import { eqCard, eqControlBtn, hint, smallBtn, smallGhostBtn, TeamSheet } from './TeamControls';
import { ClashBanner } from './ClashNotice';
import { clashesWith, rangeOfShift, rangeOfTimes, type BusySlot } from './clashes';
import { teamColor } from './calendarTeamShifts';
import {
  coverageOf,
  monthReport,
  payFor,
  pendingApplications,
  roleOfShift,
  shiftHours,
  TURN_HOURS,
  turnOfShift,
  type RoleCoverage,
  type TeamRules,
} from './teamPlanning';

function shiftWhen(t: Translator, s: Pick<TeamShift, 'startsAt' | 'endsAt'>): string {
  return `${dayTitle(t, asuncionDateOf(s.startsAt))} · ${asuncionTimeOf(s.startsAt)} → ${asuncionTimeOf(s.endsAt)}`;
}

function turnName(t: Translator, turn: TeamTurn): string {
  return t.t(turn === 'day' ? 'jornada.diurna' : 'jornada.nocturna');
}

function turnWhen(t: Translator, date: IsoDate, turn: TeamTurn): string {
  return `${dayTitle(t, date)} · ${turnName(t, turn)} ${TURN_HOURS[turn].start} → ${TURN_HOURS[turn].end}`;
}

/** Who is working now and my next guardia: the two things people open the team for. */
export function TeamNowCard({
  t,
  teamName,
  members,
  shifts,
  myMember,
  nowMs,
}: {
  t: Translator;
  teamName: string;
  members: readonly TeamMember[];
  shifts: readonly TeamShift[];
  myMember: TeamMember | null;
  nowMs: number;
}) {
  const currentUserId = myMember?.userId ?? null;
  const now = shifts.filter((s) => Date.parse(s.startsAt) <= nowMs && nowMs < Date.parse(s.endsAt));
  const next = shifts
    .filter((s) => s.memberId === myMember?.id && Date.parse(s.startsAt) > nowMs)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  return (
    <section
      aria-label={teamName}
      style={{
        padding: '14px 16px',
        borderRadius: 26,
        background: 'var(--hero-bg)',
        color: '#F4EFE6',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {now.length > 0 ? (
          <span style={{ display: 'flex', flexShrink: 0 }}>
            {now.slice(0, 3).map((s, i) => (
              <TeamAvatar
                key={s.id}
                memberId={s.memberId}
                members={members}
                currentUserId={currentUserId}
                t={t}
                size={38}
                style={{ marginLeft: i === 0 ? 0 : -12, boxShadow: '0 0 0 3px var(--hero-bg)' }}
              />
            ))}
          </span>
        ) : (
          <span
            aria-hidden="true"
            style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              background: 'rgba(244, 239, 230, 0.1)',
              color: 'var(--sol-soft)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <SolIcon name="moon" size={18} />
          </span>
        )}
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: 1.2,
              color: 'var(--sol-soft)',
            }}
          >
            {now.length > 0 && (
              <span
                aria-hidden="true"
                className="sol-teamstage-live"
                style={{ width: 8, height: 8, borderRadius: '50%', background: '#2BD4B8' }}
              />
            )}
            {t.t('equipos.nowEyebrow')}
          </span>
          <strong style={{ fontSize: 14.5, fontWeight: 800, overflowWrap: 'anywhere' }}>
            {now.length > 0
              ? now
                  .map((s) => `${memberLabel(s.memberId, members, currentUserId, t)} (${s.role})`)
                  .join(', ')
              : t.t('equipos.nobodyNow')}
          </strong>
        </span>
      </div>
      {next && (
        <span
          style={{
            paddingTop: 10,
            borderTop: '1px solid rgba(244, 239, 230, 0.16)',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          <span style={{ color: 'var(--sol-soft)' }}>{t.t('equipos.myNext')}</span>{' '}
          {shiftWhen(t, next)}
        </span>
      )}
    </section>
  );
}

/** What needs a decision, one tap away. */
export function TeamTodo({
  items,
}: {
  items: readonly { id: string; count: number; label: string; onClick: () => void }[];
}) {
  if (items.length === 0) return null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, 1fr)`, gap: 8 }}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={item.onClick}
          style={{
            ...eqControlBtn,
            padding: '10px 14px',
            borderRadius: 20,
            border: 'none',
            background: 'var(--sol-bg)',
            color: 'var(--sol-ink-badge)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            textAlign: 'left',
            fontFamily: 'inherit',
          }}
        >
          <strong style={{ fontFamily: DISPLAY, fontSize: 26, fontWeight: 800 }}>
            {item.count}
          </strong>
          <span style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.3 }}>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

/** One day, turn by turn: who is in, what is free and what can be done about it. */
export function DayCoverage({
  t,
  date,
  rules,
  members,
  applications,
  swaps,
  myMember,
  isAdmin,
  canAct,
  busy,
  today,
  taken,
  onAssign,
  onEdit,
  onRemove,
  onSwap,
  onApply,
  onWithdraw,
  onOpenRequests,
}: {
  t: Translator;
  date: IsoDate;
  rules: TeamRules;
  members: readonly TeamMember[];
  applications: readonly TeamApplication[];
  swaps: readonly TeamSwap[];
  myMember: TeamMember | null;
  isAdmin: boolean;
  /** False once the month is closed. */
  canAct: boolean;
  busy: boolean;
  today: IsoDate;
  /** My own guardias outside this team. */
  taken: readonly BusySlot[];
  onAssign: (turn: TeamTurn, roleId: string) => void;
  onEdit: (shift: TeamShift) => void;
  onRemove: (shift: TeamShift) => void;
  onSwap: (shift: TeamShift) => void;
  onApply: (turn: TeamTurn, roleId: string) => void;
  onWithdraw: (applicationId: string) => void;
  onOpenRequests: () => void;
}) {
  const currentUserId = myMember?.userId ?? null;
  const coverage = coverageOf(rules, date);
  const pendingSwaps = new Set(swaps.filter((s) => s.status === 'pending').map((s) => s.shiftId));

  const person = (s: TeamShift, showRole: boolean) => {
    const mine = s.memberId === myMember?.id;
    const clashes = mine ? clashesWith([rangeOfShift(s)], taken) : [];
    return (
      <div
        key={s.id}
        style={{
          padding: '10px 12px',
          borderRadius: 18,
          background: 'var(--soft)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <TeamAvatar
          memberId={s.memberId}
          members={members}
          currentUserId={currentUserId}
          t={t}
          size={36}
          style={{
            boxShadow: `0 0 0 3px var(--soft), 0 0 0 4.5px ${memberColor(s.memberId, members)}`,
          }}
        />
        <span style={{ flex: '1 1 120px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <strong style={{ fontSize: 14, fontWeight: 800, overflowWrap: 'anywhere' }}>
            {memberLabel(s.memberId, members, currentUserId, t)}
            {showRole && ` · ${s.role}`}
          </strong>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
            {`${asuncionTimeOf(s.startsAt)} → ${asuncionTimeOf(s.endsAt)} · `}
            {s.amount === null ? t.t('equipos.otherAmountHidden') : t.money(s.amount)}
            {s.amount !== null && (s.bonus ?? 0) > 0 && ` (${t.t('equipos.withBonus')})`}
          </span>
        </span>
        {pendingSwaps.has(s.id) ? (
          <span className="sol-pill sol-pill--pendiente">{t.t('equipos.swapPendingTag')}</span>
        ) : (
          mine &&
          canAct && (
            <button type="button" disabled={busy} onClick={() => onSwap(s)} style={smallGhostBtn}>
              {t.t('equipos.requestSwap')}
            </button>
          )
        )}
        {isAdmin && canAct && (
          <span style={{ display: 'flex', gap: 6 }}>
            {(
              [
                ['edit', 'equipos.editShift', onEdit],
                ['trash', 'equipos.cancelShift', onRemove],
              ] as const
            ).map(([icon, key, act]) => (
              <button
                key={icon}
                type="button"
                disabled={busy}
                title={t.t(key)}
                aria-label={`${t.t(key)}: ${memberLabel(s.memberId, members, currentUserId, t)}`}
                onClick={() => act(s)}
                style={{
                  ...smallGhostBtn,
                  width: 40,
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: icon === 'trash' ? 'var(--bad-ink)' : 'var(--ink)',
                }}
              >
                <SolIcon name={icon} size={17} />
              </button>
            ))}
          </span>
        )}
        <ClashBanner t={t} slots={clashes} />
      </div>
    );
  };

  const vacancy = (turn: TeamTurn, c: RoleCoverage) => {
    if (c.free === 0) return null;
    const pay = payFor(rules, c.role, date, turn);
    const asked = pendingApplications(applications, { date, turn, roleId: c.role.id });
    const mine = asked.find((a) => a.memberId === myMember?.id);
    const mayAsk =
      !isAdmin && canAct && date >= today && (!myMember?.roleId || myMember.roleId === c.role.id);
    const clashes =
      mine || mayAsk
        ? clashesWith([rangeOfTimes(date, TURN_HOURS[turn].start, TURN_HOURS[turn].end)], taken)
        : [];
    // Nobody can be in two teams at once: the server refuses it, so it is not offered.
    const inOtherTeam = clashes.some((c) => c.kind === 'team');
    return (
      <div
        style={{
          padding: '10px 12px',
          borderRadius: 18,
          border: '1.5px dashed var(--dashed)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ flex: '1 1 130px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <strong style={{ fontSize: 14, fontWeight: 800 }}>
            {t.t('equipos.freePlaces', { count: c.free })}
          </strong>
          {pay.amount !== null && (
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
              {t.money(pay.amount)}
              {pay.bonus > 0 && ` (${t.t('equipos.withBonus')})`}
            </span>
          )}
        </span>
        {isAdmin && asked.length > 0 && (
          <button type="button" onClick={onOpenRequests} style={smallGhostBtn}>
            {t.t('equipos.requestsCount', { count: asked.length })}
          </button>
        )}
        {isAdmin && canAct && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onAssign(turn, c.role.id)}
            style={smallBtn}
          >
            {t.t('equipos.assign')}
          </button>
        )}
        {mine ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onWithdraw(mine.id)}
            style={smallGhostBtn}
          >
            {t.t('equipos.withdrawRequest')}
          </button>
        ) : (
          mayAsk &&
          !inOtherTeam && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onApply(turn, c.role.id)}
              style={{ ...smallBtn, background: 'var(--sol)', color: 'var(--on-sol)' }}
            >
              {t.t('equipos.askShift')}
            </button>
          )
        )}
        <ClashBanner t={t} slots={clashes} />
      </div>
    );
  };

  const filled = coverage.filter((c) => c.roles.length > 0 || c.others.length > 0);
  if (filled.length === 0) return <p style={hint}>{t.t('equipos.dayEmpty')}</p>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {filled.map((c) => (
        <section
          key={c.turn}
          aria-label={turnName(t, c.turn)}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SolIcon
              name={c.turn === 'day' ? 'sun' : 'moon'}
              size={18}
              color={c.turn === 'day' ? 'var(--sol-ink)' : 'var(--ink)'}
            />
            <strong style={{ fontSize: 15, fontWeight: 800 }}>{turnName(t, c.turn)}</strong>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
              {`${TURN_HOURS[c.turn].start} → ${TURN_HOURS[c.turn].end}`}
            </span>
          </span>
          {c.roles.map((r) => (
            <div key={r.role.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ ...eyebrow, display: 'flex', justifyContent: 'space-between' }}>
                <span>{r.role.name.toUpperCase()}</span>
                <span
                  style={{
                    color:
                      r.over > 0
                        ? 'var(--bad-ink)'
                        : r.free > 0
                          ? 'var(--sol-ink)'
                          : 'var(--ok-ink)',
                  }}
                >
                  {t.t('equipos.filledOf', { filled: r.shifts.length, need: r.need })}
                </span>
              </span>
              {r.over > 0 && isAdmin && (
                <SolBanner kind="bad" icon="alert" margin="0px" title={t.t('equipos.overTitle')}>
                  {t.t('equipos.overBody')}
                </SolBanner>
              )}
              {r.shifts.map((s) => person(s, false))}
              {vacancy(c.turn, r)}
            </div>
          ))}
          {c.others.map((s) => person(s, true))}
        </section>
      ))}
    </div>
  );
}

const STATUS_PILL = {
  pending: 'sol-pill--pendiente',
  accepted: 'sol-pill--cobrado',
  rejected: 'sol-pill--atrasado',
  cancelled: 'sol-pill--neutro',
} as const;

export function ApplicationsPanel({
  t,
  applications,
  rules,
  members,
  closings,
  myMember,
  isAdmin,
  busy,
  onAccept,
  onReject,
  onWithdraw,
}: {
  t: Translator;
  applications: readonly TeamApplication[];
  rules: TeamRules;
  members: readonly TeamMember[];
  closings: readonly TeamClosing[];
  myMember: TeamMember | null;
  isAdmin: boolean;
  busy: boolean;
  onAccept: (application: TeamApplication) => void;
  onReject: (application: TeamApplication) => void;
  onWithdraw: (applicationId: string) => void;
}) {
  const pending = pendingApplications(applications).sort((a, b) => a.date.localeCompare(b.date));
  const history = applications.filter((a) => a.status !== 'pending').slice(-8);
  const listed = [...pending, ...history.reverse()];
  const currentUserId = myMember?.userId ?? null;
  return (
    <section style={eqCard}>
      <span style={eyebrow}>{t.t('equipos.requestsHeading')}</span>
      {listed.length === 0 && (
        <p style={hint}>{t.t(isAdmin ? 'equipos.requestsEmptyAdmin' : 'equipos.requestsEmpty')}</p>
      )}
      {listed.map((a) => {
        const role = rules.roles.find((r) => r.id === a.roleId);
        const place = coverageOf(rules, a.date)
          .find((c) => c.turn === a.turn)
          ?.roles.find((r) => r.role.id === a.roleId);
        const pay = role ? payFor(rules, role, a.date, a.turn) : null;
        const open = a.status === 'pending' && !closings.some((c) => a.date.startsWith(c.month));
        const full = open && !place?.free;
        return (
          <div
            key={a.id}
            style={{
              padding: 14,
              borderRadius: 18,
              background: 'var(--soft)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <TeamAvatar
                memberId={a.memberId}
                members={members}
                currentUserId={currentUserId}
                t={t}
                size={36}
              />
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <strong style={{ fontSize: 14, fontWeight: 800, overflowWrap: 'anywhere' }}>
                  {`${memberLabel(a.memberId, members, currentUserId, t)} · ${role?.name ?? ''}`}
                </strong>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
                  {turnWhen(t, a.date, a.turn)}
                  {open && pay && pay.amount !== null && ` · ${t.money(pay.amount)}`}
                </span>
              </span>
              <span className={`sol-pill ${STATUS_PILL[a.status]}`}>
                {t.t(`equipos.swapStatus.${a.status}`)}
              </span>
            </div>
            {full && <span style={hint}>{t.t('equipos.turnAlreadyFull')}</span>}
            {open && isAdmin && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  disabled={busy || full}
                  onClick={() => onAccept(a)}
                  style={{ ...smallBtn, flex: 1, opacity: full ? 0.5 : 1 }}
                >
                  {t.t('equipos.acceptRequest')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onReject(a)}
                  style={{ ...smallGhostBtn, flex: 1, color: 'var(--bad-ink)' }}
                >
                  {t.t('equipos.swapReject')}
                </button>
              </div>
            )}
            {open && a.memberId === myMember?.id && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onWithdraw(a.id)}
                style={smallGhostBtn}
              >
                {t.t('equipos.withdrawRequest')}
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}

// ------------------------------------------------------------------ month

export function monthCsv(
  t: Translator,
  period: Period,
  shifts: readonly TeamShift[],
  members: readonly TeamMember[],
): { filename: string; content: string } {
  const head = [
    'csvDate',
    'csvTurn',
    'csvStart',
    'csvEnd',
    'csvHours',
    'csvPerson',
    'csvRole',
    'csvValue',
    'csvBonus',
    'csvTotal',
  ].map((k) => t.t(`equipos.${k}`));
  const rows = monthReport(shifts, period)
    .flatMap((p) => p.shifts)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((s) => [
      asuncionDateOf(s.startsAt),
      turnName(t, turnOfShift(s)),
      asuncionTimeOf(s.startsAt),
      asuncionTimeOf(s.endsAt),
      String(shiftHours(s)).replace('.', ','),
      // The person's name, not "Vos": the sheet is read by somebody else.
      memberLabel(s.memberId, members, null, t),
      s.role,
      s.amount === null ? '' : String(s.amount - (s.bonus ?? 0)),
      String(s.bonus ?? 0),
      s.amount === null ? '' : String(s.amount),
    ]);
  return {
    filename: `sun-equipo-${period}.csv`,
    // Same shape as the personal export: BOM and semicolons, for spreadsheets in Spanish.
    content: `\uFEFF${[head, ...rows].map((r) => r.map(escapeCsvCell).join(';')).join('\r\n')}`,
  };
}

/** Who worked, when, how long and for how much. A member only gets their own line. */
export function MonthPeople({
  t,
  period,
  shifts,
  members,
  roles,
  myMember,
  isAdmin,
  team,
}: {
  t: Translator;
  period: Period;
  shifts: readonly TeamShift[];
  members: readonly TeamMember[];
  roles: readonly TeamProfession[];
  myMember: TeamMember | null;
  isAdmin: boolean;
  team: { name: string; color: string };
}) {
  const { status: pdf, download: downloadPdf } = useInforme();
  const [failed, setFailed] = useState(false);
  const currentUserId = myMember?.userId ?? null;
  const visible = isAdmin ? shifts : shifts.filter((s) => s.memberId === myMember?.id);
  const report = monthReport(visible, period);
  const byRole = new Map<string, { count: number; total: number }>();
  for (const s of report.flatMap((p) => p.shifts)) {
    const name = roleOfShift(s, roles)?.name ?? s.role;
    const sum = byRole.get(name) ?? { count: 0, total: 0 };
    byRole.set(name, { count: sum.count + 1, total: sum.total + (s.amount ?? 0) });
  }
  const money = (n: number | null) => (n === null ? t.t('equipos.amountUnavailable') : t.money(n));
  return (
    <section style={eqCard}>
      <span style={eyebrow}>{t.t('equipos.whoWorked')}</span>
      {report.length === 0 && <p style={hint}>{t.t('equipos.monthEmpty')}</p>}
      {isAdmin && byRole.size > 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {[...byRole].map(([name, sum]) => (
            <span
              key={name}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13 }}
            >
              <span style={{ fontWeight: 700, color: 'var(--muted)' }}>
                {`${name} · ${t.t('equipos.dayCount', { count: sum.count })}`}
              </span>
              <b>{t.money(sum.total)}</b>
            </span>
          ))}
        </div>
      )}
      {report.map((p) => (
        <details
          key={p.memberId}
          open={report.length === 1}
          style={{ borderRadius: 18, background: 'var(--soft)', padding: '0px 14px' }}
        >
          <summary
            style={{
              listStyle: 'none',
              cursor: 'pointer',
              minHeight: 60,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <TeamAvatar
              memberId={p.memberId}
              members={members}
              currentUserId={currentUserId}
              t={t}
              size={34}
            />
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <strong style={{ fontSize: 14, fontWeight: 800, overflowWrap: 'anywhere' }}>
                {memberLabel(p.memberId, members, currentUserId, t)}
              </strong>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
                {`${t.t('equipos.dayCount', { count: p.shifts.length })} · ${t.t('equipos.hoursShort', { hours: p.hours })}`}
              </span>
            </span>
            <strong style={{ fontFamily: DISPLAY, fontSize: 16, fontWeight: 800 }}>
              {money(p.total)}
            </strong>
          </summary>
          <ul style={{ listStyle: 'none', margin: 0, padding: '0px 0px 12px' }}>
            {p.shifts.map((s) => (
              <li
                key={s.id}
                style={{
                  padding: '8px 0px',
                  borderTop: '1px solid var(--line)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                <span>
                  {shiftWhen(t, s)}
                  <br />
                  <span style={{ color: 'var(--muted)' }}>{s.role}</span>
                </span>
                <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {money(s.amount)}
                  {(s.bonus ?? 0) > 0 && (
                    <>
                      <br />
                      <span style={{ color: 'var(--muted)' }}>
                        {t.t('equipos.dayBonus', { amount: t.money(s.bonus!) })}
                      </span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
      {report.length > 0 && (
        <SolBtn
          kind="sun"
          h={48}
          icon="download"
          disabled={pdf.kind === 'busy'}
          onClick={() =>
            void downloadPdf(buildTeamReport({ t, period, team, shifts: visible, members, roles }))
          }
        >
          {t.t(pdf.kind === 'busy' ? 'pdf.generating' : 'equipos.downloadMonthPdf')}
        </SolBtn>
      )}
      {(pdf.kind === 'error' || pdf.kind === 'update-required') && (
        <span role="alert">{t.t(pdf.kind === 'error' ? 'pdf.error' : 'pdf.updateRequired')}</span>
      )}
      {report.length > 0 && (
        <SolBtn
          kind="ghost"
          h={48}
          icon="download"
          onClick={() => {
            const file = monthCsv(t, period, visible, members);
            setFailed(false);
            void downloadFile(file.content, file.filename, 'text/csv;charset=utf-8').catch(() =>
              setFailed(true),
            );
          }}
        >
          {t.t('equipos.downloadMonth')}
        </SolBtn>
      )}
      {failed && <span role="alert">{t.t('equipos.downloadFailed')}</span>}
    </section>
  );
}

// ------------------------------------------------------------------ notices and teams

export function noticeText(
  t: Translator,
  notice: TeamNotice,
  members: readonly TeamMember[],
  currentUserId: string | null,
): { title: string; body: string } {
  const { kind, data } = notice;
  const name = (id?: string) => (id ? memberLabel(id, members, currentUserId, t) : '');
  const when =
    data.startsAt && data.endsAt
      ? shiftWhen(t, { startsAt: data.startsAt, endsAt: data.endsAt })
      : data.date
        ? data.turn
          ? turnWhen(t, data.date, data.turn)
          : dayTitle(t, data.date)
        : '';
  const title = t.t(`equipos.notice.${kind}`, {
    from: name(data.fromId),
    to: name(data.toId),
    label: data.label ?? '',
  });
  const extra: string[] = [];
  if (data.role) extra.push(data.role);
  if (kind === 'shift_changed' && data.before) {
    const { before } = data;
    if (before.startsAt !== data.startsAt || before.endsAt !== data.endsAt) {
      extra.push(t.t('equipos.noticeBefore', { value: shiftWhen(t, before) }));
    }
    if (before.amount !== data.amount && data.amount !== undefined) {
      extra.push(`${t.money(before.amount)} → ${t.money(data.amount)}`);
    }
  }
  if (kind === 'special_day') {
    if (data.label) extra.push(data.label);
    if (data.bonus) extra.push(t.t('equipos.dayBonus', { amount: t.money(data.bonus) }));
  }
  return { title, body: [when, ...extra].filter(Boolean).join(' · ') };
}

/** Notices about a guardia that is, or would be, mine. */
const CLASH_NOTICES: ReadonlySet<string> = new Set([
  'shift_assigned',
  'shift_changed',
  'application_accepted',
  'swap_requested',
]);

export function NoticesSheet({
  t,
  notices,
  members,
  currentUserId,
  taken,
  emailOn,
  busy,
  onEmail,
  onClose,
}: {
  t: Translator;
  notices: readonly TeamNotice[];
  members: readonly TeamMember[];
  currentUserId: string | null;
  taken: readonly BusySlot[];
  emailOn: boolean;
  busy: boolean;
  onEmail: (enabled: boolean) => void;
  onClose: () => void;
}) {
  return (
    <TeamSheet t={t} title={t.t('equipos.noticesTitle')} busy={false} onClose={onClose}>
      <label
        style={{
          padding: '12px 14px',
          borderRadius: 18,
          background: 'var(--cell)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          fontSize: 14,
          fontWeight: 700,
        }}
      >
        <SolIcon name="mail" size={20} />
        <span style={{ flex: 1 }}>{t.t('equipos.emailToggle')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={emailOn}
          disabled={busy}
          onChange={(e) => onEmail(e.target.checked)}
          style={{ width: 24, height: 24, accentColor: 'var(--sol)' }}
        />
      </label>
      {notices.length === 0 && <p style={hint}>{t.t('equipos.noticesEmpty')}</p>}
      {notices.map((n) => {
        const { title, body } = noticeText(t, n, members, currentUserId);
        const { startsAt, endsAt } = n.data;
        const clashes =
          startsAt && endsAt && CLASH_NOTICES.has(n.kind)
            ? clashesWith([rangeOfShift({ startsAt, endsAt })], taken)
            : [];
        return (
          <div
            key={n.id}
            style={{
              padding: '12px 14px',
              borderRadius: 18,
              background: 'var(--cell)',
              borderLeft: `4px solid ${n.read ? 'var(--line)' : 'var(--sol)'}`,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
            }}
          >
            <strong style={{ fontSize: 14, fontWeight: 800 }}>{title}</strong>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>{body}</span>
            <ClashBanner t={t} slots={clashes} margin="6px 0px 0px" />
          </div>
        );
      })}
      <SolBtn kind="ghost" h={48} onClick={onClose}>
        {t.t('nav.close')}
      </SolBtn>
    </TeamSheet>
  );
}

export function TeamDot({ color }: { color: string | null | undefined }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width: 12,
        height: 12,
        borderRadius: '50%',
        background: teamColor(color),
        flexShrink: 0,
      }}
    />
  );
}

export function TeamsSheet({
  t,
  teams,
  activeId,
  onSelect,
  onCreate,
  onJoin,
  onClose,
}: {
  t: Translator;
  teams: readonly TeamSummary[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onJoin: () => void;
  onClose: () => void;
}) {
  return (
    <TeamSheet t={t} title={t.t('equipos.teamsTitle')} busy={false} onClose={onClose}>
      {teams.map((team) => (
        <button
          key={team.id}
          type="button"
          aria-pressed={team.id === activeId}
          onClick={() => onSelect(team.id)}
          style={{
            ...eqControlBtn,
            minHeight: 56,
            padding: '0px 16px',
            borderRadius: 20,
            border: team.id === activeId ? '2px solid var(--ink)' : '2px solid transparent',
            background: 'var(--cell)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            font: '800 15px Manrope, sans-serif',
            textAlign: 'left',
          }}
        >
          <TeamDot color={team.color} />
          <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{team.name}</span>
          <span
            className={`sol-pill ${team.role === 'admin' ? 'sol-pill--pendiente' : 'sol-pill--neutro'}`}
          >
            {t.t(team.role === 'admin' ? 'equipos.roleAdmin' : 'equipos.roleMember')}
          </span>
        </button>
      ))}
      <SolBtn kind="soft" h={50} icon="plus" onClick={onCreate}>
        {t.t('equipos.createTeamCta')}
      </SolBtn>
      <SolBtn kind="ghost" h={48} onClick={onJoin}>
        {t.t('equipos.joinInviteCta')}
      </SolBtn>
    </TeamSheet>
  );
}
