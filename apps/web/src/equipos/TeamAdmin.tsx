import { useState, type ReactNode } from 'react';
import { isIsoDate, periodOf, type IsoDate } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolBanner, SolBtn, SolDialog, SolIcon, SolLabel } from '../components/Overlays';
import { capitalize } from '../calendar/calendarModel';
import { weekStripFor } from '../guardias/registroModel';
import { useDirtyForm } from '../pwa/swUpdate';
import { DISPLAY, eyebrow } from '../ui/sol';
import type {
  TeamClosing,
  TeamDay,
  TeamDayRole,
  TeamMember,
  TeamProfession,
  TeamRates,
} from './equiposClient';
import { TeamAvatar } from './TeamAvatar';
import { SwipeArea } from './TeamCoverage';
import { activeRoles, needFor, rateFor, TURNS, usualNeed, withNeed } from './teamPlanning';
import { INSTITUTION_COLORS } from '../theme';
import { TEAM_SHIFT_COLOR, teamColor } from './calendarTeamShifts';
import {
  eqCard,
  eqControlBtn,
  eqField,
  hint,
  MenuRow,
  MoneyField,
  smallGhostBtn,
  Stepper,
  TeamSheet,
} from './TeamControls';

const WEEKDAYS = weekStripFor('2026-12-01');

function weekdayName(t: Translator, day: number, style: 'long' | 'short'): string {
  return capitalize(t.date(WEEKDAYS[day]!, { weekday: style }).replace('.', ''));
}

export type AdminSection = 'menu' | 'profile' | 'people' | 'roles' | 'days';

function AdminCard({
  icon,
  title,
  sub,
  figure,
  wide = false,
  onClick,
  children,
}: {
  icon: Parameters<typeof SolIcon>[0]['name'];
  title: string;
  sub: string;
  /** The number that sums the section up. */
  figure?: ReactNode;
  wide?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`sol-admin-card${wide ? ' is-wide' : ''}`}
      style={eqControlBtn}
      onClick={onClick}
    >
      <span className="sol-admin-card-top">
        <span className="sol-admin-card-icon">
          <SolIcon name={icon} size={20} />
        </span>
        {figure !== undefined && <span className="sol-admin-card-figure">{figure}</span>}
      </span>
      {children}
      <span className="sol-admin-card-text">
        <strong>{title}</strong>
        <span>{sub}</span>
      </span>
    </button>
  );
}

/** The admin's menu; each card opens its own page inside the tab. */
export function AdminMenu({
  t,
  teamName,
  color,
  roles,
  people,
  specialDays,
  plan,
  onOpen,
  onOpenPlan,
}: {
  t: Translator;
  teamName: string;
  color: string;
  roles: readonly TeamProfession[];
  /** Who is in the team now. */
  people: readonly TeamMember[];
  /** Special days from today on. */
  specialDays: number;
  /** Null when the plan is not known. */
  plan: { sub: string; used: number; seats: number } | null;
  onOpen: (section: AdminSection) => void;
  onOpenPlan: () => void;
}) {
  const names = activeRoles(roles).map((r) => r.name);
  const faces = people.slice(0, 5);
  return (
    <div className="sol-admin-grid">
      <AdminCard
        icon="clock"
        title={t.t('equipos.menuRoles')}
        sub={names.length > 0 ? names.join(' · ') : t.t('equipos.menuRolesEmpty')}
        figure={names.length}
        onClick={() => onOpen('roles')}
      />
      <AdminCard
        icon="sun"
        title={t.t('equipos.menuDays')}
        sub={
          specialDays > 0
            ? t.t('equipos.menuDaysCount', { count: specialDays })
            : t.t('equipos.menuDaysEmpty')
        }
        figure={specialDays}
        onClick={() => onOpen('days')}
      />
      <AdminCard
        icon="n_eq"
        title={t.t('equipos.menuPeople')}
        sub={t.t('equipos.menuPeopleSub', { count: people.length })}
        figure={people.length}
        onClick={() => onOpen('people')}
      >
        <span style={{ display: 'flex', paddingLeft: 2 }}>
          {faces.map((m, i) => (
            <TeamAvatar
              key={m.id}
              memberId={m.id}
              members={people}
              currentUserId={null}
              t={t}
              size={30}
              style={{ marginLeft: i === 0 ? 0 : -8, boxShadow: '0 0 0 2.5px var(--cell)' }}
            />
          ))}
        </span>
      </AdminCard>
      <AdminCard
        icon="gear"
        title={t.t('equipos.menuProfile')}
        sub={teamName}
        figure={
          <span
            style={{
              display: 'block',
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: teamColor(color),
            }}
          />
        }
        onClick={() => onOpen('profile')}
      />
      {plan && (
        <AdminCard
          wide
          icon="shield"
          title={t.t('equipos.planTitle')}
          sub={plan.sub}
          figure={plan.seats > 0 ? `${plan.used}/${plan.seats}` : undefined}
          onClick={onOpenPlan}
        >
          {plan.seats > 0 && (
            <span className="sol-admin-card-bar">
              <span style={{ width: `${Math.min(100, (plan.used / plan.seats) * 100)}%` }} />
            </span>
          )}
        </AdminCard>
      )}
    </div>
  );
}

export function SectionPage({
  t,
  title,
  body,
  onBack,
  children,
}: {
  t: Translator;
  title: string;
  body?: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <SwipeArea
      onSwipe={(direction) => direction < 0 && onBack()}
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <button
          type="button"
          autoFocus
          aria-label={t.t('equipos.backToMenu')}
          onClick={onBack}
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
            flexShrink: 0,
          }}
        >
          <SolIcon name="back" size={18} />
        </button>
        <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 21, fontWeight: 800 }}>{title}</h2>
      </div>
      {body && <p style={hint}>{body}</p>}
      {children}
    </SwipeArea>
  );
}

export function TeamNameForm({
  t,
  name,
  color,
  busy,
  onSave,
  onColor,
}: {
  t: Translator;
  name: string;
  color: string | null | undefined;
  busy: boolean;
  onSave: (name: string) => void;
  /** Saved as soon as it is chosen. */
  onColor: (color: string) => void;
}) {
  const current = teamColor(color).toUpperCase();
  const [value, setValue] = useState(name);
  const clean = value.trim();
  const changed = clean !== name;
  useDirtyForm(changed);
  return (
    <form
      style={eqCard}
      onSubmit={(e) => {
        e.preventDefault();
        if (clean && changed) onSave(clean);
      }}
    >
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <SolLabel>{t.t('equipos.teamNameLabel')}</SolLabel>
        <input
          type="text"
          value={value}
          maxLength={120}
          onChange={(e) => setValue(e.target.value)}
          style={eqField}
        />
      </label>
      <SolBtn type="submit" kind="ink" h={48} disabled={busy || !clean || !changed}>
        {t.t('equipos.saveChanges')}
      </SolBtn>
      <span style={eyebrow}>{t.t('equipos.colorLabel')}</span>
      <div
        role="radiogroup"
        aria-label={t.t('equipos.colorLabel')}
        style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 44px)', gap: 10 }}
      >
        {[{ hex: TEAM_SHIFT_COLOR, label: t.t('equipos.colorOrange') }, ...INSTITUTION_COLORS].map(
          (c) => {
            const on = c.hex.toUpperCase() === current;
            const bg = c.hex === '#3E3A4D' ? 'var(--ink-2)' : c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={c.label}
                disabled={busy}
                onClick={() => !on && onColor(c.hex)}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '50%',
                  border: '4px solid var(--cell)',
                  padding: 0,
                  background: bg,
                  backgroundClip: 'padding-box',
                  boxShadow: on ? `0 0 0 2.5px ${bg}` : 'none',
                }}
              />
            );
          },
        )}
      </div>
      <p style={hint}>{t.t('equipos.colorHint')}</p>
    </form>
  );
}

// ------------------------------------------------------------------ professions

function turnSummary(t: Translator, role: TeamProfession, turn: 'day' | 'night'): string {
  const need = turn === 'day' ? role.needDay : role.needNight;
  const usual = usualNeed(need);
  const other = need
    .map((n, i) => (n === usual ? null : `${weekdayName(t, i, 'short').toLowerCase()} ${n}`))
    .filter(Boolean);
  return other.length > 0 ? `${usual} (${other.join(', ')})` : String(usual);
}

export function RolesPanel({
  t,
  roles,
  busy,
  onEdit,
}: {
  t: Translator;
  roles: readonly TeamProfession[];
  busy: boolean;
  onEdit: (role: TeamProfession | null, name?: string) => void;
}) {
  const active = activeRoles(roles);
  const money = (n: number | null | undefined) =>
    n === null || n === undefined ? t.t('equipos.noValue') : t.money(n);
  const suggestions = [t.t('equipos.roleDoctor'), t.t('equipos.roleNurse')].filter(
    (name) => !active.some((r) => r.name === name),
  );
  return (
    <>
      {active.map((role) => (
        <button
          key={role.id}
          type="button"
          onClick={() => onEdit(role)}
          style={{
            ...eqControlBtn,
            ...eqCard,
            gap: 8,
            border: 'none',
            color: 'var(--ink)',
            textAlign: 'left',
            fontFamily: 'inherit',
            width: '100%',
          }}
        >
          <span
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <strong style={{ fontFamily: DISPLAY, fontSize: 18, fontWeight: 800 }}>
              {role.name}
            </strong>
            <SolIcon name="edit" size={18} color="var(--muted)" />
          </span>
          {TURNS.map((turn) => (
            <span
              key={turn}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <SolIcon
                name={turn === 'day' ? 'sun' : 'moon'}
                size={16}
                color={turn === 'day' ? 'var(--sol-ink)' : 'var(--ink)'}
              />
              <span style={{ flex: 1 }}>
                {t.t('equipos.peoplePerTurn', { count: turnSummary(t, role, turn) })}
              </span>
              <span style={{ color: 'var(--muted)' }}>
                {role.rateDay && role.rateNight
                  ? money(rateFor(role.rateDay, role.rateNight, turn, 0))
                  : t.t('equipos.noValue')}
              </span>
            </span>
          ))}
        </button>
      ))}
      {suggestions.length > 0 && active.length < 2 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {suggestions.map((name) => (
            <button
              key={name}
              type="button"
              disabled={busy}
              onClick={() => onEdit(null, name)}
              style={smallGhostBtn}
            >
              + {name}
            </button>
          ))}
        </div>
      )}
      <SolBtn kind="sun" h={50} icon="plus" disabled={busy} onClick={() => onEdit(null)}>
        {t.t('equipos.addRole')}
      </SolBtn>
    </>
  );
}

export interface RoleDraft {
  roleId: string | null;
  name: string;
  needDay: number[];
  needNight: number[];
  rateDay: TeamRates;
  rateNight: TeamRates;
}

export function RoleSheet({
  t,
  role,
  initialName = '',
  busy,
  error,
  onSubmit,
  onRemove,
  onClose,
}: {
  t: Translator;
  role: TeamProfession | null;
  initialName?: string;
  busy: boolean;
  error: string | null;
  onSubmit: (draft: RoleDraft) => void;
  onRemove: (role: TeamProfession) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<RoleDraft>(() => ({
    roleId: role?.id ?? null,
    name: role?.name ?? initialName,
    needDay: role?.needDay ?? [1, 1, 1, 1, 1, 1, 1],
    needNight: role?.needNight ?? [1, 1, 1, 1, 1, 1, 1],
    rateDay: role?.rateDay ?? [null, null, null],
    rateNight: role?.rateNight ?? [null, null, null],
  }));
  const [saved] = useState(draft);
  useDirtyForm(draft !== saved);
  // Null is "every day": it moves the usual number and leaves the different days alone.
  const [weekday, setWeekday] = useState<number | null>(null);
  const [nameMissing, setNameMissing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const title = t.t(role ? 'equipos.editRole' : 'equipos.addRole');

  const rate = (turn: 'day' | 'night', kind: 0 | 1 | 2) => {
    const key = turn === 'day' ? 'rateDay' : 'rateNight';
    const inherited = rateFor(
      turn === 'day'
        ? (draft.rateDay.map((v, i) => (i === kind ? null : v)) as TeamRates)
        : draft.rateDay,
      turn === 'night'
        ? (draft.rateNight.map((v, i) => (i === kind ? null : v)) as TeamRates)
        : draft.rateNight,
      turn,
      kind,
    );
    const turnLabel = t.t(turn === 'day' ? 'jornada.diurna' : 'jornada.nocturna');
    return (
      <MoneyField
        label={turnLabel.toUpperCase()}
        ariaLabel={`${t.t(RATE_KINDS[kind])}, ${turnLabel}`}
        value={draft[key][kind]}
        placeholder={
          inherited === null
            ? t.t('equipos.assignAmountPh')
            : t.t('equipos.inherits', { amount: t.money(inherited) })
        }
        onChange={(v) =>
          setDraft((d) => ({
            ...d,
            [key]: d[key].map((x, i) => (i === kind ? v : x)) as TeamRates,
          }))
        }
      />
    );
  };

  return (
    <TeamSheet t={t} title={title} busy={busy} onClose={onClose}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          const name = draft.name.trim();
          setNameMissing(!name);
          if (name) onSubmit({ ...draft, name });
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <SolLabel>{t.t('equipos.roleNameLabel')}</SolLabel>
          <input
            type="text"
            value={draft.name}
            maxLength={60}
            placeholder={t.t('equipos.roleNamePh')}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            style={eqField}
          />
        </label>

        <section style={{ ...eqCard, gap: 10 }}>
          <span style={eyebrow}>{t.t('equipos.needHeading')}</span>
          <div
            role="radiogroup"
            aria-label={t.t('equipos.needWhichDay')}
            style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}
          >
            {[null, 0, 1, 2, 3, 4, 5, 6].map((day) => {
              const on = weekday === day;
              const differs =
                day !== null &&
                (draft.needDay[day] !== usualNeed(draft.needDay) ||
                  draft.needNight[day] !== usualNeed(draft.needNight));
              return (
                <button
                  key={String(day)}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={
                    day === null
                      ? t.t('equipos.everyDay')
                      : `${weekdayName(t, day, 'long')}${differs ? `, ${t.t('equipos.dayDiffers')}` : ''}`
                  }
                  onClick={() => setWeekday(day)}
                  style={{
                    ...eqControlBtn,
                    minHeight: 40,
                    borderRadius: 14,
                    border: differs ? '1.5px solid var(--sol)' : '1.5px solid transparent',
                    background: on ? 'var(--ink)' : 'var(--soft)',
                    color: on ? 'var(--bg)' : 'var(--ink)',
                    font: '800 12.5px Manrope, sans-serif',
                  }}
                >
                  {day === null ? t.t('equipos.everyDayShort') : weekdayName(t, day, 'short')}
                </button>
              );
            })}
          </div>
          {TURNS.map((turn) => {
            const key = turn === 'day' ? 'needDay' : 'needNight';
            const label = t.t(turn === 'day' ? 'jornada.diurna' : 'jornada.nocturna');
            return (
              <div key={turn} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <SolIcon name={turn === 'day' ? 'sun' : 'moon'} size={18} />
                <span style={{ flex: 1, fontSize: 14, fontWeight: 800 }}>{label}</span>
                <Stepper
                  t={t}
                  label={label}
                  value={weekday === null ? usualNeed(draft[key]) : draft[key][weekday]!}
                  onChange={(n) => setDraft((d) => ({ ...d, [key]: withNeed(d[key], weekday, n) }))}
                />
              </div>
            );
          })}
          <p style={hint}>
            {weekday === null
              ? t.t('equipos.needHintAll')
              : t.t('equipos.needHintDay', { day: weekdayName(t, weekday, 'long').toLowerCase() })}
          </p>
        </section>

        <section style={{ ...eqCard, gap: 10 }}>
          <span style={eyebrow}>{t.t('equipos.ratesHeading')}</span>
          {([0, 1, 2] as const).map((kind) => (
            <div key={kind} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <strong style={{ fontSize: 13.5, fontWeight: 800 }}>{t.t(RATE_KINDS[kind])}</strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {rate('day', kind)}
                {rate('night', kind)}
              </div>
            </div>
          ))}
          <p style={hint}>{t.t('equipos.ratesHint')}</p>
        </section>

        {(nameMissing || error) && (
          <SolBanner kind="bad" icon="alert" margin="0px">
            {nameMissing ? t.t('equipos.roleNameMissing') : error}
          </SolBanner>
        )}
        <SolBtn type="submit" kind="sun" h={54} disabled={busy}>
          {t.t('equipos.saveChanges')}
        </SolBtn>
        {role && (
          <SolBtn kind="badsoft" h={48} disabled={busy} onClick={() => setConfirmRemove(true)}>
            {t.t('equipos.removeRole')}
          </SolBtn>
        )}
        <SolBtn kind="ghost" h={48} disabled={busy} onClick={onClose}>
          {t.t('common.cancel')}
        </SolBtn>
      </form>
      {confirmRemove && role && (
        <SolDialog
          manageFocus
          icon="trash"
          kind="bad"
          onClose={() => setConfirmRemove(false)}
          title={t.t('equipos.removeRoleTitle', { role: role.name })}
          text={t.t('equipos.removeRoleText')}
          actions={
            <>
              <SolBtn
                kind="bad"
                h={50}
                onClick={() => {
                  setConfirmRemove(false);
                  onRemove(role);
                }}
              >
                {t.t('equipos.removeRole')}
              </SolBtn>
              <SolBtn kind="ghost" h={48} onClick={() => setConfirmRemove(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </TeamSheet>
  );
}

const RATE_KINDS = ['equipos.rateWeek', 'equipos.rateWeekend', 'equipos.rateHoliday'] as const;

// ------------------------------------------------------------------ special days

export function dayTitle(t: Translator, date: IsoDate): string {
  return capitalize(
    t.date(date, { weekday: 'long', day: 'numeric', month: 'short' }).replace(/\./g, ''),
  );
}

/** "Bono ₲ 100.000 · Médico/a: 2 de día, ₲ 900.000 de noche" */
export function daySummary(t: Translator, day: TeamDay, roles: readonly TeamProfession[]): string {
  const parts = day.bonus > 0 ? [t.t('equipos.dayBonus', { amount: t.money(day.bonus) })] : [];
  for (const own of day.roles) {
    const role = roles.find((r) => r.id === own.roleId);
    if (!role) continue;
    const bits = [
      own.needDay !== null && t.t('equipos.dayNeedDay', { count: own.needDay }),
      own.needNight !== null && t.t('equipos.dayNeedNight', { count: own.needNight }),
      own.amountDay !== null && t.t('equipos.dayAmountDay', { amount: t.money(own.amountDay) }),
      own.amountNight !== null &&
        t.t('equipos.dayAmountNight', { amount: t.money(own.amountNight) }),
    ].filter(Boolean);
    if (bits.length > 0) parts.push(`${role.name}: ${bits.join(', ')}`);
  }
  return parts.join(' · ');
}

export function DaysPanel({
  t,
  days,
  roles,
  today,
  busy,
  onEdit,
}: {
  t: Translator;
  days: readonly TeamDay[];
  roles: readonly TeamProfession[];
  today: IsoDate;
  busy: boolean;
  onEdit: (date: IsoDate) => void;
}) {
  const next = days.filter((d) => d.date >= today);
  return (
    <>
      {next.length === 0 && (
        <section style={eqCard}>
          <p style={hint}>{t.t('equipos.daysEmpty')}</p>
        </section>
      )}
      {next.map((d) => (
        <MenuRow
          key={d.date}
          icon="sun"
          title={d.label ? `${dayTitle(t, d.date)} · ${d.label}` : dayTitle(t, d.date)}
          sub={daySummary(t, d, roles) || t.t('equipos.dayNoChanges')}
          onClick={() => onEdit(d.date)}
        />
      ))}
      <SolBtn kind="sun" h={50} icon="plus" disabled={busy} onClick={() => onEdit(today)}>
        {t.t('equipos.addDay')}
      </SolBtn>
    </>
  );
}

const EMPTY_DAY_ROLE = { needDay: null, needNight: null, amountDay: null, amountNight: null };

export function DaySheet({
  t,
  initialDate,
  days,
  roles,
  closings,
  holidays,
  today,
  busy,
  error,
  onSubmit,
  onClear,
  onClose,
}: {
  t: Translator;
  initialDate: IsoDate;
  days: readonly TeamDay[];
  roles: readonly TeamProfession[];
  closings: readonly TeamClosing[];
  holidays: (date: IsoDate) => string | null;
  today: IsoDate;
  busy: boolean;
  error: string | null;
  onSubmit: (day: TeamDay, announce: boolean) => void;
  onClear: (date: IsoDate) => void;
  onClose: () => void;
}) {
  const active = activeRoles(roles);
  const load = (date: IsoDate) => {
    const day = days.find((d) => d.date === date);
    return {
      date,
      existing: day !== undefined,
      label: day?.label ?? holidays(date) ?? '',
      bonus: day && day.bonus > 0 ? day.bonus : null,
      roles: active.map(
        (r): TeamDayRole =>
          day?.roles.find((x) => x.roleId === r.id) ?? { roleId: r.id, ...EMPTY_DAY_ROLE },
      ),
    };
  };
  const [draft, setDraft] = useState(() => load(initialDate));
  const [touched, setTouched] = useState(false);
  const [announce, setAnnounce] = useState(!draft.existing);
  useDirtyForm(touched);
  const closed = closings.some((c) => c.month === periodOf(draft.date));
  const change = (next: Partial<typeof draft>) => {
    setTouched(true);
    setDraft((d) => ({ ...d, ...next }));
  };
  const changeRole = (roleId: string, next: Partial<TeamDayRole>) =>
    change({ roles: draft.roles.map((r) => (r.roleId === roleId ? { ...r, ...next } : r)) });

  return (
    <TeamSheet t={t} title={t.t('equipos.dayRulesTitle')} busy={busy} onClose={onClose}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          const day: TeamDay = {
            date: draft.date,
            label: draft.label.trim() || null,
            bonus: draft.bonus ?? 0,
            // Only what differs from the usual rules is kept.
            roles: draft.roles.filter(
              (r) =>
                r.needDay !== null ||
                r.needNight !== null ||
                r.amountDay !== null ||
                r.amountNight !== null,
            ),
          };
          // Nothing different about it: not a special day, and nothing to announce.
          if (!day.label && !day.bonus && day.roles.length === 0) {
            if (draft.existing) onClear(day.date);
            else onClose();
            return;
          }
          onSubmit(day, announce && draft.date >= today);
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <SolLabel>{t.t('equipos.assignDateLabel')}</SolLabel>
          <input
            type="date"
            required
            value={draft.date}
            onChange={(e) => {
              const date = e.target.value;
              if (!isIsoDate(date)) return;
              // Another date brings its own rules; what was typed stays if it has none.
              if (days.some((d) => d.date === date) || !touched) {
                const next = load(date);
                setDraft(next);
                setAnnounce(!next.existing);
              } else setDraft((d) => ({ ...d, date, existing: false }));
            }}
            style={eqField}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <SolLabel>{t.t('equipos.dayLabelLabel')}</SolLabel>
          <input
            type="text"
            value={draft.label}
            maxLength={80}
            placeholder={t.t('equipos.dayLabelPh')}
            onChange={(e) => change({ label: e.target.value })}
            style={eqField}
          />
        </label>
        <MoneyField
          label={t.t('equipos.dayBonusLabel')}
          value={draft.bonus}
          placeholder={t.t('equipos.dayBonusPh')}
          onChange={(bonus) => change({ bonus })}
        />

        {active.map((role) => {
          const own = draft.roles.find((r) => r.roleId === role.id)!;
          return (
            <section key={role.id} style={{ ...eqCard, gap: 10 }}>
              <strong style={{ fontFamily: DISPLAY, fontSize: 17, fontWeight: 800 }}>
                {role.name}
              </strong>
              {TURNS.map((turn) => {
                const needKey = turn === 'day' ? 'needDay' : 'needNight';
                const amountKey = turn === 'day' ? 'amountDay' : 'amountNight';
                const usual = needFor(role, [], draft.date, turn);
                const turnLabel = t.t(turn === 'day' ? 'jornada.diurna' : 'jornada.nocturna');
                const kind =
                  holidays(draft.date) !== null
                    ? 2
                    : [0, 6].includes(new Date(`${draft.date}T12:00:00Z`).getUTCDay())
                      ? 1
                      : 0;
                const rate =
                  role.rateDay && role.rateNight
                    ? rateFor(role.rateDay, role.rateNight, turn, kind)
                    : null;
                return (
                  <div
                    key={turn}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'auto minmax(0, 1fr)',
                      alignItems: 'end',
                      gap: 12,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <SolIcon name={turn === 'day' ? 'sun' : 'moon'} size={14} />
                        <SolLabel>{turnLabel.toUpperCase()}</SolLabel>
                      </span>
                      <Stepper
                        t={t}
                        label={`${role.name}, ${turnLabel}`}
                        value={own[needKey] ?? usual}
                        muted={own[needKey] === null}
                        onChange={(n) => changeRole(role.id, { [needKey]: n === usual ? null : n })}
                      />
                    </div>
                    <MoneyField
                      label={t.t('equipos.valueLabel')}
                      ariaLabel={`${t.t('equipos.valueLabel')}, ${role.name}, ${turnLabel}`}
                      value={own[amountKey]}
                      placeholder={
                        rate === null
                          ? t.t('equipos.assignAmountPh')
                          : t.t('equipos.inherits', { amount: t.money(rate) })
                      }
                      onChange={(v) => changeRole(role.id, { [amountKey]: v })}
                    />
                  </div>
                );
              })}
            </section>
          );
        })}
        {active.length === 0 && <p style={hint}>{t.t('equipos.dayNeedsRoles')}</p>}

        {draft.date >= today && (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              minHeight: 44,
              fontSize: 14,
              fontWeight: 700,
            }}
          >
            <input
              type="checkbox"
              checked={announce}
              onChange={(e) => setAnnounce(e.target.checked)}
              style={{ width: 22, height: 22, accentColor: 'var(--sol)' }}
            />
            {t.t('equipos.dayAnnounce')}
          </label>
        )}
        {(closed || error) && (
          <SolBanner kind="bad" icon="alert" margin="0px">
            {error ?? t.t('equipos.err.monthClosed')}
          </SolBanner>
        )}
        <SolBtn type="submit" kind="sun" h={54} disabled={busy || closed}>
          {t.t('equipos.saveChanges')}
        </SolBtn>
        {draft.existing && (
          <SolBtn
            kind="badsoft"
            h={48}
            disabled={busy || closed}
            onClick={() => onClear(draft.date)}
          >
            {t.t('equipos.dayClear')}
          </SolBtn>
        )}
        <SolBtn kind="ghost" h={48} disabled={busy} onClick={onClose}>
          {t.t('common.cancel')}
        </SolBtn>
      </form>
    </TeamSheet>
  );
}
