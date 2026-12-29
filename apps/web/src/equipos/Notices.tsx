import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { IsoDate } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolBanner, SolBtn, SolIcon } from '../components/Overlays';
import { restAlertText } from '../components/RestAlertBanner';
import { useSun } from '../data/SunContext';
import type { PersonalNotice } from '../notices/personalNotices';
import { useTeamPush, type TeamPush } from '../push/teamPush';
import { usePersonalNotices } from '../notices/usePersonalNotices';
import { circleBtn, eyebrow, Svg } from '../ui/sol';
import { ClashBanner } from './ClashNotice';
import { clashesWith, personalSlots, rangeOfShift, teamSlots } from './clashes';
import { createSupabaseEquiposApi, newRequestId, type TeamNotice } from './equiposClient';
import { asuncionDateOf, asuncionTimeOf } from './equiposModel';
import { dayTitle } from './TeamAdmin';
import { shiftWhen, TeamDot, turnWhen } from './TeamBoard';
import { eqControlBtn, hint, TeamSheet } from './TeamControls';
import { useMyTeamShifts } from './useMyTeamShifts';

export interface MyNotice extends TeamNotice {
  teamId: string;
}

interface NoticeTeam {
  id: string;
  name: string;
  color: string | null;
  /** Whether this team's notices reach me by mail too. */
  email: boolean;
}

export interface MyNotices {
  teams: NoticeTeam[];
  unread: number;
  notices: MyNotice[];
}

/** What a notice opens: the day it talks about, or the requests that wait for an answer. */
export interface NoticeTarget {
  teamId: string;
  date?: IsoDate;
  requests: boolean;
}

const CACHE_KEY = 'equipos:myNotices';
const BELL = 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4';
const POLL_MS = 120_000;

export function parseMyNotices(value: unknown): MyNotices | null {
  if (typeof value !== 'object' || value === null) return null;
  const { teams, notices, unread } = value as Partial<MyNotices>;
  if (!Array.isArray(teams) || !Array.isArray(notices) || typeof unread !== 'number') return null;
  return {
    teams,
    unread,
    notices: notices.filter((n) => typeof n?.data === 'object' && n.data !== null),
  };
}

export function noticeText(t: Translator, notice: TeamNotice): { title: string; body: string } {
  const { kind, data } = notice;
  const when =
    data.startsAt && data.endsAt
      ? shiftWhen(t, { startsAt: data.startsAt, endsAt: data.endsAt })
      : data.date
        ? data.turn
          ? turnWhen(t, data.date, data.turn)
          : dayTitle(t, data.date)
        : '';
  const title = t.t(`equipos.notice.${kind}`, {
    from: data.from || t.t('equipos.someone'),
    to: data.to || t.t('equipos.someone'),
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

export function noticeTarget({ teamId, kind, data }: MyNotice): NoticeTarget {
  return {
    teamId,
    date: data.date ?? (data.startsAt ? asuncionDateOf(data.startsAt) : undefined),
    requests: kind === 'application_new' || kind === 'swap_requested',
  };
}

export function personalNoticeText(
  t: Translator,
  notice: PersonalNotice,
): { title: string; body: string } {
  if (notice.kind === 'rest') {
    return {
      title: t.t(notice.severity === 'high' ? 'rest.alertTitleHigh' : 'rest.alertTitle'),
      body: t.t('rest.calBody', { count: notice.count, ...restAlertText(t, notice) }),
    };
  }
  if (notice.kind === 'overlap') {
    return {
      title: t.t('notice.overlapTitle'),
      body: t.t('notice.overlapBody', {
        count: notice.count,
        date: t.date(notice.date).replace(/[.,]/g, ''),
      }),
    };
  }
  return {
    title: t.t('notice.rateTitle', { inst: notice.institution }),
    body: t.t('cal.rateWarning', {
      tipoDia: t.t(`tipoDia.${notice.tipoDia}`),
      rate: t.money(notice.rate),
      baseRate: t.money(notice.baseRate),
      ratio: notice.ratio.toFixed(1),
    }),
  };
}

/** Notices about a guardia that is, or would be, mine. */
const CLASH_NOTICES: ReadonlySet<string> = new Set([
  'shift_assigned',
  'shift_changed',
  'application_accepted',
  'swap_requested',
]);

const NoticesContext = createContext<{ t: Translator; unread: number; open: () => void } | null>(
  null,
);

/**
 * My own notices and those of all my teams, one tap away from any main screen. The last answer about
 * the teams stays in the account's own database, so the history can be read offline.
 */
export function NoticesProvider({
  enabled,
  route,
  onOpenTarget,
  onOpenDay,
  children,
}: {
  /** Whether there are teams to ask about. The person's own notices do not depend on it. */
  enabled: boolean;
  /** Changing screen is a good moment to ask again. */
  route: string;
  onOpenTarget: (target: NoticeTarget) => void;
  /** Shows a day of the personal calendar. */
  onOpenDay: (date: IsoDate) => void;
  children: ReactNode;
}) {
  const { store, state, auth } = useSun();
  const client = auth.client;
  const userId = auth.user?.id ?? null;
  const signedIn = Boolean(userId) && state.ready && store.db.accountId === userId;
  const ready = enabled && client && userId && signedIn;
  const { notices: personal, markRead } = usePersonalNotices(signedIn);
  const [loaded, setLoaded] = useState<{ userId: string; data: MyNotices } | null>(null);
  const [isOpen, setOpen] = useState(false);
  const mine = ready && loaded?.userId === userId ? loaded.data : null;
  const request = useRef(0);
  const push = useTeamPush({
    signedIn: Boolean(ready),
    hasTeams: (mine?.teams.length ?? 0) > 0,
  });

  const save = useCallback(
    (owner: string, data: MyNotices) => {
      setLoaded({ userId: owner, data });
      void store.db.meta
        .put({ key: CACHE_KEY, value: JSON.stringify(data) })
        .catch(() => undefined);
    },
    [store],
  );

  const refresh = useCallback(async () => {
    if (!ready || navigator.onLine === false) return;
    const current = ++request.current;
    try {
      const { data, error } = await client.rpc('sun_my_notices');
      const next = error ? null : parseMyNotices(data);
      if (next && current === request.current) save(userId, next);
    } catch {
      // The last answer stays; the next moment asks again.
    }
  }, [ready, client, userId, save]);

  useEffect(() => {
    if (!ready) return;
    void store.db.meta.get(CACHE_KEY).then(
      (item) => {
        // Only until the first answer, which is newer.
        if (!item) return;
        try {
          const data = parseMyNotices(JSON.parse(String(item.value)));
          if (data) setLoaded((now) => (now?.userId === userId ? now : { userId, data }));
        } catch {
          // An unreadable copy is replaced by the next answer.
        }
      },
      () => undefined,
    );
    return () => {
      // An answer for the previous account is not shown.
      request.current += 1;
    };
  }, [ready, userId, store]);

  useEffect(() => {
    void refresh();
  }, [refresh, route]);

  useEffect(() => {
    if (!ready) return;
    const run = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(run, POLL_MS);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [ready, refresh]);

  const unread = (mine?.unread ?? 0) + personal.filter((n) => !n.read).length;
  const context = useMemo(
    () => (signedIn ? { t: state.t, unread, open: () => setOpen(true) } : null),
    [signedIn, state.t, unread],
  );

  return (
    <NoticesContext.Provider value={context}>
      {children}
      {isOpen && signedIn && (
        <NoticesSheet
          t={state.t}
          data={mine}
          personal={personal}
          push={push}
          onReadPersonal={markRead}
          onRead={async (until) => {
            if (!client || navigator.onLine === false) return;
            const { error } = await client.rpc('sun_read_my_notices', { p_until: until });
            if (!error) await refresh();
          }}
          onEmail={async (teamId, email) => {
            if (!client) return;
            await createSupabaseEquiposApi(client).action('set_email', {
              requestId: newRequestId(),
              teamId,
              enabled: email,
            });
            await refresh();
          }}
          onOpenTarget={(target) => {
            setOpen(false);
            onOpenTarget(target);
          }}
          onOpenDay={(date) => {
            setOpen(false);
            onOpenDay(date);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </NoticesContext.Provider>
  );
}

/** The bell. It draws nothing without an account, so any header can carry it. */
export function NoticeBell({ onDark = false }: { onDark?: boolean }) {
  const notices = useContext(NoticesContext);
  if (!notices) return null;
  const { t, unread, open } = notices;
  return (
    <button
      type="button"
      onClick={open}
      aria-haspopup="dialog"
      aria-label={
        unread > 0 ? t.t('equipos.noticesUnread', { count: unread }) : t.t('equipos.noticesTitle')
      }
      title={t.t('equipos.noticesTitle')}
      style={{
        ...circleBtn,
        position: 'relative',
        cursor: 'pointer',
        ...(onDark && { background: 'rgba(246, 241, 231, 0.1)', color: '#F6F1E7' }),
      }}
    >
      <Svg size={19} sw={2.2}>
        <path d={BELL} />
      </Svg>
      {unread > 0 && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: -3,
            right: -3,
            minWidth: 20,
            height: 20,
            padding: '0px 5px',
            boxSizing: 'border-box',
            borderRadius: 10,
            background: 'var(--sol)',
            color: 'var(--on-sol)',
            font: '800 11px/20px Manrope, sans-serif',
            textAlign: 'center',
          }}
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </button>
  );
}

function NoticeCard({
  t,
  mark,
  from,
  isNew,
  at,
  title,
  body,
  onClick,
  children,
}: {
  t: Translator;
  mark: ReactNode;
  from: string | undefined;
  isNew: boolean;
  at: string;
  title: string;
  body: string;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        ...eqControlBtn,
        padding: '12px 14px',
        borderRadius: 18,
        border: 'none',
        borderLeft: `4px solid ${isNew ? 'var(--sol)' : 'var(--line)'}`,
        background: 'var(--cell)',
        color: 'var(--ink)',
        fontFamily: 'inherit',
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12 }}>
        {mark}
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontWeight: 700,
            color: 'var(--muted)',
            overflowWrap: 'anywhere',
          }}
        >
          {from}
        </span>
        {isNew && <b style={{ color: 'var(--sol-ink)' }}>{t.t('equipos.noticeNew')}</b>}
        <span style={{ fontWeight: 700, color: 'var(--muted)' }}>{asuncionTimeOf(at)}</span>
      </span>
      <strong style={{ fontSize: 14.5, fontWeight: 800 }}>{title}</strong>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>{body}</span>
      {children}
    </button>
  );
}

function NoticeSwitch({
  icon,
  label,
  hint: note,
  checked,
  disabled,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      style={{
        padding: '12px 14px',
        borderRadius: 18,
        background: 'var(--soft)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        fontSize: 14,
        fontWeight: 700,
      }}
    >
      {icon}
      <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
        {label}
        {note && (
          <span
            style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}
          >
            {note}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        style={{ width: 24, height: 24, accentColor: 'var(--sol)' }}
      />
    </label>
  );
}

function NoticesSheet({
  t,
  data,
  personal,
  push,
  onRead,
  onReadPersonal,
  onEmail,
  onOpenTarget,
  onOpenDay,
  onClose,
}: {
  t: Translator;
  data: MyNotices | null;
  personal: readonly PersonalNotice[];
  /** The team notices on this phone; null where there is nothing to offer. */
  push: TeamPush | null;
  onRead: (until: string) => Promise<void>;
  onReadPersonal: () => Promise<void>;
  onEmail: (teamId: string, enabled: boolean) => Promise<void>;
  onOpenTarget: (target: NoticeTarget) => void;
  onOpenDay: (date: IsoDate) => void;
  onClose: () => void;
}) {
  const { state } = useSun();
  const myTeamShifts = useMyTeamShifts();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const notices = data?.notices ?? [];
  const teams = data?.teams ?? [];

  // What was new keeps its mark while the sheet is open, even once the server knows it was read.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const newest = notices.find((n) => !n.read);
  const newestId = newest?.id;
  useEffect(() => {
    if (!newest) return;
    setFresh((old) => new Set([...old, ...notices.filter((n) => !n.read).map((n) => n.id)]));
    void onRead(newest.createdAt).catch(() => undefined);
    // Once per new notice, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestId]);
  const unreadPersonal = personal.filter((n) => !n.read).map((n) => n.key);
  useEffect(() => {
    if (unreadPersonal.length === 0) return;
    setFresh((old) => new Set([...old, ...unreadPersonal]));
    void onReadPersonal().catch(() => undefined);
    // Once per new notice, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unreadPersonal.join()]);

  const busySlots = personalSlots(state.guardias, state.institutions);
  const all = [
    ...personal.map((own) => ({ at: own.createdAt, own, team: null })),
    ...notices.map((n) => ({ at: n.createdAt, own: null, team: n })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const days = new Map<IsoDate, typeof all>();
  for (const n of all) {
    const day = asuncionDateOf(n.at);
    days.set(day, [...(days.get(day) ?? []), n]);
  }

  return (
    <TeamSheet t={t} title={t.t('equipos.noticesTitle')} busy={false} onClose={onClose}>
      {all.length === 0 && <p style={hint}>{t.t('equipos.noticesEmpty')}</p>}
      {[...days].map(([day, items]) => (
        <section key={day} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ ...eyebrow, margin: 0 }}>
            {(day === state.today ? t.t('equipos.noticesToday') : dayTitle(t, day)).toUpperCase()}
          </h3>
          {items.map(({ own, team: n }) => {
            if (own) {
              return (
                <NoticeCard
                  key={own.key}
                  t={t}
                  mark={<SolIcon name="cal" size={14} sw={2.4} color="var(--sol-ink)" />}
                  from={t.t('notice.mine')}
                  isNew={!own.read || fresh.has(own.key)}
                  at={own.createdAt}
                  {...personalNoticeText(t, own)}
                  onClick={() => onOpenDay(own.date)}
                />
              );
            }
            const team = teams.find((x) => x.id === n.teamId);
            const { startsAt, endsAt } = n.data;
            const clashes =
              startsAt && endsAt && CLASH_NOTICES.has(n.kind)
                ? clashesWith(
                    [rangeOfShift({ startsAt, endsAt })],
                    [...busySlots, ...teamSlots(myTeamShifts.filter((s) => s.teamId !== n.teamId))],
                  )
                : [];
            return (
              <NoticeCard
                key={n.id}
                t={t}
                mark={<TeamDot color={team?.color} />}
                from={team?.name}
                isNew={!n.read || fresh.has(n.id)}
                at={n.createdAt}
                {...noticeText(t, n)}
                onClick={() => onOpenTarget(noticeTarget(n))}
              >
                <ClashBanner
                  t={t}
                  slots={clashes}
                  way={n.kind === 'swap_requested' ? 'clash.wayPersonal' : 'clash.wayTeamMine'}
                  margin="6px 0px 0px"
                />
              </NoticeCard>
            );
          })}
        </section>
      ))}
      {push && (
        <NoticeSwitch
          icon={
            <Svg size={20} sw={2.2}>
              <path d={BELL} />
            </Svg>
          }
          label={t.t('equipos.pushToggle')}
          hint={push.blocked ? t.t('reminders.permDeniedAndroid') : undefined}
          checked={push.on}
          disabled={push.blocked}
          onChange={push.set}
        />
      )}
      {teams.map((team) => (
        <NoticeSwitch
          key={team.id}
          icon={<SolIcon name="mail" size={20} />}
          label={`${t.t('equipos.emailToggle')}${teams.length > 1 ? ` · ${team.name}` : ''}`}
          checked={team.email}
          disabled={busy}
          onChange={(checked) => {
            setBusy(true);
            setFailed(false);
            onEmail(team.id, checked)
              .catch(() => setFailed(true))
              .finally(() => setBusy(false));
          }}
        />
      ))}
      {failed && (
        <SolBanner kind="bad" icon="alert" margin="0px">
          {t.t('equipos.err.unknown')}
        </SolBanner>
      )}
      <SolBtn kind="ghost" h={48} onClick={onClose}>
        {t.t('nav.close')}
      </SolBtn>
    </TeamSheet>
  );
}
