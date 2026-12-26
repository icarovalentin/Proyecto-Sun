import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Capacitor } from '@capacitor/core';
import { addDays, periodOf, type IsoDate, type Period } from '@sun/core';
import { SolBanner, SolBtn, SolLink } from '../components/Overlays';
import type { AuthUser } from '../data/auth';
import { useSun } from '../data/SunContext';
import {
  classifyEquiposError,
  createSupabaseEquiposApi,
  generateInviteToken,
  isValidInviteToken,
  newRequestId,
  type EquiposApi,
  type EquiposErrorCode,
  type TeamActionName,
  type TeamActionPayloads,
  type TeamActionResults,
  type TeamApplication,
  type TeamDay,
  type TeamMember,
  type TeamProfession,
  type TeamShift,
  type TeamShiftDraft,
  type TeamSnapshot,
  type TeamTurn,
} from '../equipos/equiposClient';
import {
  asuncionDateOf,
  asuncionPeriodOf,
  buildTeamMonthGrid,
  equiposErrorMessageKey,
  equiposTabIndexForKey,
  myMemberInSnapshot,
  type InviteExpiryDays,
} from '../equipos/equiposModel';
import {
  ClosingOrdersPanel,
  CreateTeamSheet,
  InviteRecoveryLink,
  JoinInviteSheet,
  RequestSwapSheet,
  ShiftSheet,
  SwapsPanel,
  TeamCalendarPanel,
  TeamManagementPanel,
  TeamPlanSheet,
  type ShiftSheetStart,
} from '../equipos/EquiposPanels';
import {
  AdminMenu,
  DaysPanel,
  DaySheet,
  RolesPanel,
  RoleSheet,
  SectionPage,
  TeamNameForm,
  type AdminSection,
} from '../equipos/TeamAdmin';
import {
  ApplicationsPanel,
  MonthPeople,
  TeamDot,
  TeamNowCard,
  TeamsSheet,
  TeamTodo,
} from '../equipos/TeamBoard';
import { teamColor } from '../equipos/calendarTeamShifts';
import { ClashDialog } from '../equipos/ClashNotice';
import {
  clashesWith,
  personalSlots,
  rangeOfShift,
  rangeOfTimes,
  teamSlots,
  type BusySlot,
} from '../equipos/clashes';
import { NoticeBell, type NoticeTarget } from '../equipos/Notices';
import { useMyTeamShifts } from '../equipos/useMyTeamShifts';
import { eqControlBtn } from '../equipos/TeamControls';
import {
  activeRoles,
  coverageOf,
  overfullDates,
  freePlaces,
  payFor,
  TURN_HOURS,
  pendingApplications,
  type TeamRules,
} from '../equipos/teamPlanning';
import { useDirtyForm } from '../pwa/swUpdate';
import { InviteStage, TeamStage, TeamSunSeed, TeamSunTeaser } from '../equipos/TeamStage';
import { DISPLAY, PATH, Svg } from '../ui/sol';
import { useOnline } from '../ui/useOnline';
import { useDesktop } from '../ui/useDesktop';

export interface EquiposScreenProps {
  /** What a tapped notice wants to show. */
  target?: NoticeTarget | null;
  previewOnly?: boolean;
  inviteUnavailable?: boolean;
  inviteToken?: string | null;
  onOpenAccount?: () => void;
  onInviteHandled?: () => void;
  /** Optional API client for tests/harnesses; defaults to authenticated SupabaseClient. */
  api?: EquiposApi | null;
  /** Optional preloaded snapshot for SSR/tests; live mounts always refresh from `api`. */
  initialSnapshot?: TeamSnapshot | null;
  /** Optional preloaded user for SSR/tests when SunProvider has not resolved async getUser yet. */
  initialUser?: AuthUser | null;
}

/** Refusals that mean that what the screen shows is no longer how the team is. */
const STALE_VIEW_ERRORS: ReadonlySet<EquiposErrorCode> = new Set<EquiposErrorCode>([
  'INVALID_STATE',
  'MONTH_CLOSED',
  'PENDING_SWAPS',
  'SEATS_FULL',
  'PLAN_REQUIRED',
  'FORBIDDEN',
  'TURN_FULL',
  'ROLE_MISMATCH',
]);

type EquiposTab = 'calendario' | 'swaps' | 'team' | 'closing';

const TAB_ICONS = {
  calendario: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  swaps: <path d="M7 7h11l-3-3M17 17H6l3 3" />,
  team: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </>
  ),
  closing: (
    <>
      <rect x="3" y="6" width="18" height="14" rx="3" />
      <path d="M3 10h18M15.5 15h2.5" />
    </>
  ),
} as const;

const LOCK = (
  <>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </>
);

const roundBtn: CSSProperties = {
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
};

function EquiposHero({
  t,
  pillText,
  desktop = false,
  action,
}: {
  t: ReturnType<typeof useSun>['state']['t'];
  pillText?: string;
  /** Approved desktop layout: the sun on the left, the invitation on the right. */
  desktop?: boolean;
  /** Desktop only: the call to action under the features. */
  action?: React.ReactNode;
}) {
  const featureIcon = (children: React.ReactNode) => (
    <span
      aria-hidden="true"
      style={{
        width: 34,
        height: 34,
        borderRadius: 12,
        background: 'var(--cell)',
        color: 'var(--ink)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <Svg size={18}>{children}</Svg>
    </span>
  );
  const feature: CSSProperties = {
    display: 'flex',
    gap: 12,
    alignItems: 'center',
    fontSize: 13.5,
    fontWeight: 700,
  };

  const copy = (
    <>
      <section
        style={{
          padding: desktop ? 0 : '20px 22px 0px',
          display: 'flex',
          flexDirection: 'column',
          gap: desktop ? 14 : 10,
        }}
      >
        {pillText && (
          <span
            style={{
              alignSelf: 'flex-start',
              height: 26,
              padding: '0px 10px',
              borderRadius: 13,
              background: 'var(--sol-bg)',
              color: 'var(--sol-ink-badge)',
              fontSize: 11.5,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Svg size={12} sw={2.8}>
              {LOCK}
            </Svg>
            {pillText}
          </span>
        )}
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: desktop ? 56 : 34,
            fontWeight: 800,
            letterSpacing: desktop ? -2 : -1.1,
            lineHeight: '1',
          }}
        >
          {t.t('equipos.heading')}
        </h1>
        <p
          style={{
            margin: 0,
            fontSize: 14.5,
            fontWeight: 600,
            lineHeight: '1.5',
            color: 'var(--ink-2)',
          }}
        >
          {t.t('equipos.desc')}
        </p>
      </section>

      <ul
        style={{
          listStyle: 'none',
          margin: desktop ? '18px 0px 0px' : '14px 22px 0px',
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <li style={feature}>
          {featureIcon(
            <>
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M3 10h18M8 3v4M16 3v4" />
            </>,
          )}
          {t.t('equipos.featCalendar')}
        </li>
        <li style={feature}>
          {featureIcon(<path d="M7 7h11l-3-3M17 17H6l3 3" />)}
          {t.t('equipos.featSwap')}
        </li>
        <li style={feature}>
          {featureIcon(
            <>
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </>,
          )}
          {t.t('equipos.featSync')}
        </li>
      </ul>
    </>
  );

  if (desktop) {
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0px, 1.1fr) minmax(0px, 1fr)',
          gap: 32,
          alignItems: 'stretch',
          padding: '28px 32px',
          flex: '1 1 0%',
        }}
      >
        <TeamSunTeaser
          size={440}
          style={{ margin: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        />
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '0px 12px',
          }}
        >
          {copy}
          {action && <div style={{ marginTop: 24 }}>{action}</div>}
        </div>
      </div>
    );
  }

  return (
    <>
      <TeamSunTeaser />
      {copy}
    </>
  );
}

/**
 * Solsticio Equipos (v2 contract: sun_team_snapshot / sun_team_action).
 * Keeps the v1 preview card when auth is unconfigured in offline-only builds,
 * and serves the full team workspace when signed in or handling an invitation.
 */
export function EquiposScreen({
  previewOnly = false,
  inviteUnavailable = false,
  inviteToken = null,
  onOpenAccount,
  onInviteHandled,
  target = null,
  api: providedApi,
  initialSnapshot = null,
  initialUser = null,
}: EquiposScreenProps = {}) {
  const { store, state, auth } = useSun();
  const desktop = useDesktop();
  const { t, prefs, today } = state;
  const online = useOnline();
  const notified = prefs.equiposNotify;
  const currentUser =
    previewOnly || (inviteUnavailable && inviteToken !== null) ? null : (auth.user ?? initialUser);

  const api = useMemo<EquiposApi | null>(() => {
    if (providedApi !== undefined) return providedApi;
    return auth.client ? createSupabaseEquiposApi(auth.client) : null;
  }, [providedApi, auth.client]);

  const [snapshot, setSnapshot] = useState<TeamSnapshot | null>(initialSnapshot);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(
    initialSnapshot?.team?.id ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<EquiposErrorCode | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [tab, setTab] = useState<EquiposTab>('calendario');
  const [inviteExpiryByTeam, setInviteExpiryByTeam] = useState<Record<string, InviteExpiryDays>>(
    {},
  );
  const tabGroupId = useId();
  const [period, setPeriod] = useState<Period>(() => periodOf(today));
  const [selectedDate, setSelectedDate] = useState<IsoDate>(today);

  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [shiftSheet, setShiftSheet] = useState<ShiftSheetStart | null>(null);
  const [section, setSection] = useState<AdminSection>('menu');
  const [roleSheet, setRoleSheet] = useState<{ role: TeamProfession | null; name: string } | null>(
    null,
  );
  const [daySheet, setDaySheet] = useState<IsoDate | null>(null);
  const myTeamShifts = useMyTeamShifts(!previewOnly);
  const [clashAsk, setClashAsk] = useState<{
    slots: readonly BusySlot[];
    go: () => void;
  } | null>(null);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [swapShift, setSwapShift] = useState<TeamShift | null>(null);

  // Kept strictly in memory for one-time link display and idempotent retries.
  const [lastCreatedInvite, setLastCreatedInvite] = useState<{
    inviteId: string;
    token: string;
    expiresAt: string;
  } | null>(null);
  const intentRequests = useRef(new Map<string, string>());
  const pendingInviteDraft = useRef<{
    key: string;
    requestId: string;
    token: string;
    expiresAt: string;
  } | null>(null);

  useDirtyForm(busy || lastCreatedInvite !== null || pendingInviteDraft.current !== null);

  const pageShellStyle: CSSProperties = {
    minHeight:
      'calc(100dvh - 112px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
    boxSizing: 'border-box',
    background: 'var(--bg)',
    color: 'var(--ink)',
    fontFamily: 'Manrope, system-ui, sans-serif',
    display: 'flex',
    flexDirection: 'column',
  };

  // Only the last question counts: a slow answer about another team must not replace the open one.
  const snapshotRequest = useRef(0);
  const loadSnapshot = useCallback(
    async (targetTeamId: string | null, { background = false } = {}) => {
      if (!api || !currentUser) return;
      const request = ++snapshotRequest.current;
      const isLast = () => request === snapshotRequest.current;
      // The root answer only lists the teams; the first one is opened with a second question.
      const fetchFirst = async () => {
        const root = await api.snapshot(null);
        const first = root.teams[0]?.id;
        return first ? api.snapshot(first) : root;
      };
      if (!background) {
        setLoading(true);
        setErrorCode(null);
      }
      try {
        const snap = await (targetTeamId === null
          ? fetchFirst()
          : api.snapshot(targetTeamId).catch((err: unknown) => {
              if (classifyEquiposError(err).code !== 'NOT_FOUND') throw err;
              return fetchFirst();
            }));
        if (!isLast()) return;
        setSnapshot(snap);
        setSelectedTeamId(snap.team?.id ?? null);
      } catch (err) {
        if (isLast() && !background) setErrorCode(classifyEquiposError(err).code);
      } finally {
        if (isLast()) setLoading(false);
      }
    },
    [api, currentUser],
  );

  const loadedUserId = useRef(currentUser?.id);
  useEffect(() => {
    intentRequests.current.clear();
    pendingInviteDraft.current = null;
    const sameUser = loadedUserId.current === currentUser?.id;
    loadedUserId.current = currentUser?.id;
    if (!currentUser || !api || !sameUser) {
      setSnapshot(null);
      setSelectedTeamId(null);
      setLastCreatedInvite(null);
      if (!currentUser || !api) return;
    }
    void loadSnapshot(target?.teamId ?? (sameUser ? selectedTeamId : null));
    // Load when signed-in user or API instance changes; explicit switches call loadSnapshot directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, api]);

  // A notice opens its team on the day it talks about, also when this screen is already open.
  const openedTarget = useRef<NoticeTarget | null>(null);
  useEffect(() => {
    if (!target || openedTarget.current === target) return;
    openedTarget.current = target;
    setTab(target.requests ? 'swaps' : 'calendario');
    if (target.date) {
      setSelectedDate(target.date);
      setPeriod(periodOf(target.date));
    }
    void loadSnapshot(target.teamId);
  }, [target, loadSnapshot]);

  // Colleagues change the team from their own phones: ask again when the person comes back.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      void loadSnapshot(selectedTeamId, { background: true });
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [loadSnapshot, selectedTeamId]);

  // The answer appears above the team, out of sight for whoever tapped a button further down.
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (statusBanner || errorCode) {
      noticeRef.current?.firstElementChild?.scrollIntoView?.({ block: 'center' });
    }
  }, [statusBanner, errorCode]);

  function getOrCreateRequestId(intentKey: string): string {
    const existing = intentRequests.current.get(intentKey);
    if (existing) return existing;
    const rid = newRequestId();
    intentRequests.current.set(intentKey, rid);
    return rid;
  }

  async function runAction<A extends TeamActionName>(
    intentKey: string,
    action: A,
    buildPayload: (requestId: string) => TeamActionPayloads[A],
    opts: { keepRequestIdOnRetryableError?: boolean; inSheet?: boolean } = {},
  ): Promise<TeamActionResults[A] | null> {
    if (!api) return null;
    setBusy(true);
    setErrorCode(null);
    setSheetError(null);
    setStatusBanner(null);
    const requestId = getOrCreateRequestId(intentKey);
    try {
      const result = await api.action(action, buildPayload(requestId));
      intentRequests.current.delete(intentKey);
      return result;
    } catch (err) {
      const classified = classifyEquiposError(err);
      if (
        !opts.keepRequestIdOnRetryableError &&
        classified.code !== 'OFFLINE' &&
        classified.code !== 'UNKNOWN'
      ) {
        intentRequests.current.delete(intentKey);
      }
      // An open sheet covers the page, so its error is shown there and only there.
      if (opts.inSheet) setSheetError(t.t(equiposErrorMessageKey(classified.code)));
      else setErrorCode(classified.code);
      // Somebody else changed the team first: show how it is now, next to the reason.
      if (STALE_VIEW_ERRORS.has(classified.code)) {
        void loadSnapshot(selectedTeamId, { background: true });
      }
      return null;
    } finally {
      setBusy(false);
    }
  }

  const showUnconfiguredPreview =
    previewOnly ||
    (!currentUser &&
      !auth.configured &&
      inviteToken === null &&
      providedApi === undefined &&
      !onOpenAccount);

  if (showUnconfiguredPreview) {
    const notifyButton = (
      <button
        type="button"
        aria-pressed={notified}
        onClick={() => void store.savePrefs({ equiposNotify: !notified })}
        style={{
          ...eqControlBtn,
          width: desktop ? 'fit-content' : '100%',
          padding: desktop ? '0px 32px' : undefined,
          height: 56,
          borderRadius: 22,
          border: notified ? '2px solid var(--ok)' : 'none',
          background: notified ? 'transparent' : 'rgb(255, 122, 26)',
          color: notified ? 'var(--ok-ink)' : '#1D1B2C',
          font: '800 15px Manrope, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        {notified && (
          <Svg size={18} sw={2.6}>
            {PATH.check}
          </Svg>
        )}
        {notified ? t.t('equipos.notified') : t.t('equipos.notify')}
      </button>
    );
    if (desktop) {
      return (
        <div style={pageShellStyle}>
          <EquiposHero t={t} pillText={t.t('equipos.pill')} desktop action={notifyButton} />
        </div>
      );
    }
    return (
      <div style={pageShellStyle}>
        <EquiposHero t={t} pillText={t.t('equipos.pill')} />
        <div style={{ marginTop: 'auto', padding: '22px 16px 0px', marginBottom: -8 }}>
          {notifyButton}
        </div>
      </div>
    );
  }

  if (!currentUser) {
    const hasInvite = inviteToken !== null;
    const accountCard = (
      <section
        style={{
          margin: desktop ? 0 : '18px 16px 0px',
          padding: 18,
          borderRadius: 24,
          background: 'var(--cell)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <strong style={{ fontFamily: DISPLAY, fontSize: 18, fontWeight: 800 }}>
          {t.t('equipos.accountTitle')}
        </strong>
        <span style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.45, color: 'var(--muted)' }}>
          {t.t('equipos.accountSub')}
        </span>
        {!online && (
          <SolBanner kind="amb" icon="wifi_off" margin="0px">
            {t.t('equipos.err.offline')}
          </SolBanner>
        )}
        {onOpenAccount && (
          <SolBtn kind="sun" h={54} onClick={onOpenAccount}>
            {t.t('equipos.accountCta')}
          </SolBtn>
        )}
      </section>
    );

    return (
      <div style={pageShellStyle}>
        {hasInvite ? (
          <section
            style={{
              margin: '20px 16px 0px',
              padding: 20,
              borderRadius: 28,
              background: 'var(--cell)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 26, fontWeight: 800 }}>
              {t.t('equipos.invitePendingTitle')}
            </h1>
            {inviteToken && isValidInviteToken(inviteToken) ? (
              <>
                <p
                  style={{
                    margin: 0,
                    fontSize: 14,
                    fontWeight: 600,
                    lineHeight: 1.5,
                    color: 'var(--ink-2)',
                  }}
                >
                  {t.t(
                    inviteUnavailable ? 'equipos.inviteUnavailable' : 'equipos.invitePendingBody',
                  )}
                </p>
                {!inviteUnavailable && onOpenAccount && (
                  <SolBtn kind="sun" h={54} onClick={onOpenAccount}>
                    {t.t('equipos.accountCta')}
                  </SolBtn>
                )}
                <InviteRecoveryLink
                  key={inviteToken}
                  t={t}
                  token={inviteToken}
                  unavailable={inviteUnavailable}
                />
              </>
            ) : (
              <SolBanner kind="bad" icon="alert" margin="0px">
                {t.t('equipos.inviteFormatError')}
              </SolBanner>
            )}
            {onInviteHandled && (
              <SolLink onClick={onInviteHandled}>{t.t('equipos.inviteDiscard')}</SolLink>
            )}
          </section>
        ) : (
          <>
            <EquiposHero t={t} desktop={desktop} action={desktop ? accountCard : undefined} />
            {!desktop && accountCard}
          </>
        )}
      </div>
    );
  }

  const activeTeam = snapshot?.team ?? null;
  const activeSummary = snapshot?.teams.find((tm) => tm.id === activeTeam?.id) ?? null;
  const isAdmin = activeSummary?.role === 'admin';
  const myMember: TeamMember | null = myMemberInSnapshot(snapshot, currentUser.id);
  const incomingPendingCount = snapshot
    ? snapshot.swaps.filter((sw) => sw.status === 'pending' && sw.targetMemberId === myMember?.id)
        .length
    : 0;

  const rules: TeamRules = {
    roles: snapshot?.roles ?? [],
    days: snapshot?.days ?? [],
    shifts: snapshot?.shifts ?? [],
    holidays: state.ratingContext.holidays,
  };
  const applications = snapshot?.applications ?? [];
  const closedMonths = new Set(snapshot?.closings.map((c) => c.month));
  const openRequests = isAdmin
    ? pendingApplications(applications).filter((a) => !closedMonths.has(a.date.slice(0, 7))).length
    : 0;
  const pendingCount = incomingPendingCount + openRequests;
  // The next week: what the admin has to cover, or what the member may ask for.
  const freeDays = Array.from({ length: 7 }, (_, i) => addDays(today, i))
    .filter((date) => !closedMonths.has(date.slice(0, 7)))
    .map((date) => ({
      date,
      free: freePlaces(coverageOf(rules, date), isAdmin ? null : myMember?.roleId),
    }))
    .filter((d) => d.free > 0);
  // Only on this device: nobody else in the team learns about my other guardias.
  const taken = [
    ...personalSlots(state.guardias, state.institutions),
    ...teamSlots(myTeamShifts.filter((s) => s.teamId !== snapshot?.team?.id)),
  ];
  const myClashDates = (snapshot?.shifts ?? [])
    .filter(
      (s) =>
        s.memberId === myMember?.id &&
        Date.parse(s.endsAt) > Date.now() &&
        clashesWith([rangeOfShift(s)], taken).length > 0,
    )
    .map((s) => asuncionDateOf(s.startsAt))
    .sort();
  const overDates = isAdmin ? overfullDates(rules, today) : [];
  const goToDay = (date: IsoDate) => {
    setSelectedDate(date);
    setPeriod(periodOf(date));
    setTab('calendario');
  };

  const cells = snapshot
    ? buildTeamMonthGrid({
        period,
        shifts: snapshot.shifts,
        members: snapshot.members,
        closings: snapshot.closings,
        today,
      })
    : [];

  // Without the plan the server refuses a new team; show what it costs instead of the form.
  const planOffer = snapshot?.planOffer ?? null;
  const planMissing = snapshot?.plan?.active === false;
  // Google Play does not allow offering another way to pay inside the Android app.
  const isNative = Capacitor.isNativePlatform();
  const openPlan = () => {
    setSheetError(null);
    setPlanOpen(true);
  };
  const handleTransfer = async (seats: number) => {
    if (!api?.orderPlan) return;
    setBusy(true);
    setSheetError(null);
    try {
      const order = await api.orderPlan(seats, 'transfer');
      setSnapshot((current) => (current ? { ...current, planOrder: order } : current));
    } catch (err) {
      setSheetError(t.t(equiposErrorMessageKey(classifyEquiposError(err).code)));
    } finally {
      setBusy(false);
    }
  };
  const openCreate = () => {
    setSheetError(null);
    if (planMissing && planOffer) setPlanOpen(true);
    else setCreateOpen(true);
  };

  const handleAcceptToken = async (token: string, fromBanner = false) => {
    const res = await runAction(
      `accept_invite:${token}`,
      'accept_invite',
      (requestId) => ({ requestId, token }),
      { keepRequestIdOnRetryableError: true, inSheet: !fromBanner },
    );
    if (!res) return;
    setJoinOpen(false);
    setStatusBanner(t.t('equipos.inviteAcceptedToast'));
    if (fromBanner) onInviteHandled?.();
    await loadSnapshot(res.teamId);
  };

  const handleCreateTeam = async (name: string) => {
    const res = await runAction(
      `create_team:${name}`,
      'create_team',
      (requestId) => ({ requestId, name }),
      { keepRequestIdOnRetryableError: true, inSheet: true },
    );
    if (!res) return;
    setCreateOpen(false);
    await loadSnapshot(res.teamId);
  };

  const handleCreateInvite = async (days: InviteExpiryDays) => {
    if (!activeTeam) return;
    const key = `create_invite:${activeTeam.id}:${days}`;
    if (!pendingInviteDraft.current || pendingInviteDraft.current.key !== key) {
      pendingInviteDraft.current = {
        key,
        requestId: newRequestId(),
        token: generateInviteToken(),
        expiresAt: new Date(Date.now() + days * 86_400_000).toISOString(),
      };
    }
    const draft = pendingInviteDraft.current;
    if (!api) return;
    setBusy(true);
    setErrorCode(null);
    setStatusBanner(null);
    try {
      const res = await api.action('create_invite', {
        requestId: draft.requestId,
        teamId: activeTeam.id,
        expiresAt: draft.expiresAt,
        token: draft.token,
      });
      setLastCreatedInvite({
        inviteId: res.inviteId,
        token: draft.token,
        expiresAt: res.expiresAt,
      });
      pendingInviteDraft.current = null;
      await loadSnapshot(activeTeam.id);
    } catch (err) {
      const classified = classifyEquiposError(err);
      if (classified.code !== 'OFFLINE' && classified.code !== 'UNKNOWN') {
        pendingInviteDraft.current = null;
      }
      setErrorCode(classified.code);
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!activeTeam) return;
    const res = await runAction(
      `revoke_invite:${activeTeam.id}:${inviteId}`,
      'revoke_invite',
      (requestId) => ({
        requestId,
        teamId: activeTeam.id,
        inviteId,
      }),
    );
    if (!res) return;
    if (lastCreatedInvite?.inviteId === inviteId) setLastCreatedInvite(null);
    await loadSnapshot(activeTeam.id);
  };

  const handleTransferAdmin = async (member: TeamMember) => {
    if (!activeTeam) return;
    const res = await runAction(
      `transfer_admin:${activeTeam.id}:${member.id}`,
      'transfer_admin',
      (requestId) => ({
        requestId,
        teamId: activeTeam.id,
        memberId: member.id,
      }),
    );
    if (!res) return;
    await loadSnapshot(activeTeam.id);
  };

  const handleRemoveMember = async (member: TeamMember) => {
    if (!activeTeam) return;
    const res = await runAction(
      `remove_member:${activeTeam.id}:${member.id}`,
      'remove_member',
      (requestId) => ({ requestId, teamId: activeTeam.id, memberId: member.id }),
    );
    if (!res) return;
    await loadSnapshot(activeTeam.id);
  };

  const handleExitTeam = async (action: 'leave_team' | 'archive_team') => {
    if (!activeTeam) return;
    const res = await runAction(`${action}:${activeTeam.id}`, action, (requestId) => ({
      requestId,
      teamId: activeTeam.id,
    }));
    if (!res) return;
    setLastCreatedInvite(null);
    setTab('calendario');
    setStatusBanner(
      t.t(action === 'archive_team' ? 'equipos.archivedBanner' : 'equipos.leftBanner', {
        team: activeTeam.name,
      }),
    );
    await loadSnapshot(null);
  };

  const handleCancelShift = async (shift: TeamShift) => {
    if (!activeTeam) return;
    const res = await runAction(
      `cancel_shift:${activeTeam.id}:${shift.id}`,
      'cancel_shift',
      (requestId) => ({ requestId, teamId: activeTeam.id, shiftId: shift.id }),
      { keepRequestIdOnRetryableError: true },
    );
    if (!res) return;
    await loadSnapshot(activeTeam.id);
  };

  /** The usual shape of an action on the open team: run it, and show the team as it is now. */
  const act = async <A extends TeamActionName>(
    action: A,
    payload: Omit<TeamActionPayloads[A], 'requestId' | 'teamId'>,
    opts: { inSheet?: boolean } = {},
  ): Promise<boolean> => {
    if (!activeTeam) return false;
    const res = await runAction(
      `${action}:${activeTeam.id}:${JSON.stringify(payload)}`,
      action,
      (requestId) =>
        ({ ...payload, requestId, teamId: activeTeam.id }) as unknown as TeamActionPayloads[A],
      { keepRequestIdOnRetryableError: true, inSheet: opts.inSheet },
    );
    if (!res) return false;
    await loadSnapshot(activeTeam.id, { background: true });
    return true;
  };

  const handleColor = async (color: string) => {
    if (!activeTeam || !api?.setColor) return;
    setBusy(true);
    try {
      await api.setColor(activeTeam.id, color);
      await loadSnapshot(activeTeam.id, { background: true });
    } catch (err) {
      setErrorCode(classifyEquiposError(err).code);
    } finally {
      setBusy(false);
    }
  };

  const openShiftSheet = (start: ShiftSheetStart) => {
    setSheetError(null);
    setShiftSheet(start);
  };

  const handleSaveShift = async (draft: TeamShiftDraft) => {
    const application = shiftSheet?.application;
    const saved = application
      ? await act(
          'resolve_application',
          {
            applicationId: application.id,
            accept: true,
            amount: draft.amount,
            bonus: draft.bonus,
          },
          { inSheet: true },
        )
      : await act('save_shift', draft, { inSheet: true });
    if (!saved) return;
    setShiftSheet(null);
    if (application) return;
    setSelectedDate(asuncionDateOf(draft.startsAt));
    setPeriod(asuncionPeriodOf(draft.startsAt));
  };

  const handleKeepExtra = async (over: readonly TeamShift[]) => {
    for (const s of over) {
      const saved = await act('save_shift', {
        shiftId: s.id,
        memberId: s.memberId,
        roleId: s.roleId ?? null,
        role: s.role,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        amount: s.amount ?? 0,
        bonus: s.bonus ?? 0,
        extra: true,
      });
      if (!saved) return;
    }
  };

  // One tap when the team's rules already say what the guardia pays; otherwise ask for the amount.
  const handleAcceptApplication = (a: TeamApplication) => {
    const role = rules.roles.find((r) => r.id === a.roleId);
    const pay = role && payFor(rules, role, a.date, a.turn);
    if (pay && pay.amount !== null) {
      void act('resolve_application', {
        applicationId: a.id,
        accept: true,
        amount: pay.amount,
        bonus: pay.bonus,
      });
    } else {
      openShiftSheet({ date: a.date, turn: a.turn, roleId: a.roleId, application: a });
    }
  };

  const handleApply = async (
    date: IsoDate,
    turn: TeamTurn,
    roleId: string,
    clashAccepted = false,
  ) => {
    const hours = TURN_HOURS[turn];
    const slots = clashesWith([rangeOfTimes(date, hours.start, hours.end)], taken);
    if (!clashAccepted && slots.length > 0) {
      setClashAsk({ slots, go: () => void handleApply(date, turn, roleId, true) });
      return;
    }
    if (await act('apply', { date, turn, roleId })) setStatusBanner(t.t('equipos.requestSent'));
  };

  const handleSaveDay = async (day: TeamDay, announce: boolean) => {
    if (!(await act('save_day', { ...day, announce }, { inSheet: true }))) return;
    setDaySheet(null);
    setSelectedDate(day.date);
    setPeriod(periodOf(day.date));
  };

  const handleRequestSwap = async (targetMemberId: string) => {
    if (!activeTeam || !swapShift) return;
    const key = `request_swap:${activeTeam.id}:${swapShift.id}:${targetMemberId}`;
    const res = await runAction(
      key,
      'request_swap',
      (requestId) => ({
        requestId,
        teamId: activeTeam.id,
        shiftId: swapShift.id,
        targetMemberId,
      }),
      { keepRequestIdOnRetryableError: true, inSheet: true },
    );
    if (!res) return;
    setSwapShift(null);
    setStatusBanner(t.t('equipos.swapSentBanner'));
    await loadSnapshot(activeTeam.id);
  };

  const handleCancelSwap = async (swapId: string) => {
    if (!activeTeam) return;
    const res = await runAction(
      `cancel_swap:${activeTeam.id}:${swapId}`,
      'cancel_swap',
      (requestId) => ({ requestId, teamId: activeTeam.id, swapId }),
      { keepRequestIdOnRetryableError: true },
    );
    if (!res) return;
    await loadSnapshot(activeTeam.id);
  };

  const handleResolveSwap = async (swapId: string, accept: boolean, clashAccepted = false) => {
    if (!activeTeam) return;
    const swap = snapshot?.swaps.find((s) => s.id === swapId);
    const shift = snapshot?.shifts.find((s) => s.id === swap?.shiftId);
    const slots = accept && shift ? clashesWith([rangeOfShift(shift)], taken) : [];
    if (!clashAccepted && slots.length > 0) {
      setClashAsk({ slots, go: () => void handleResolveSwap(swapId, accept, true) });
      return;
    }
    const res = await runAction(
      `resolve_swap:${activeTeam.id}:${swapId}:${accept}`,
      'resolve_swap',
      (requestId) => ({ requestId, teamId: activeTeam.id, swapId, accept }),
      { keepRequestIdOnRetryableError: true },
    );
    if (!res) return;
    await loadSnapshot(activeTeam.id);
  };

  const handleCloseMonth = async (month: Period) => {
    if (!activeTeam) return;
    const res = await runAction(
      `close_month:${activeTeam.id}:${month}`,
      'close_month',
      (requestId) => ({ requestId, teamId: activeTeam.id, month }),
      { keepRequestIdOnRetryableError: true },
    );
    if (!res) return;
    await loadSnapshot(activeTeam.id);
  };

  const backToMenu = () => setSection('menu');
  const teamPanel = (show: 'all' | 'people' | 'exit') =>
    snapshot &&
    activeTeam && (
      <TeamManagementPanel
        t={t}
        show={show}
        roles={rules.roles}
        onSetRole={(m, roleId) => void act('set_member_role', { memberId: m.id, roleId })}
        members={snapshot.members}
        shifts={snapshot.shifts}
        period={period}
        invites={snapshot.invites}
        myMember={myMember}
        isAdmin={isAdmin}
        busy={busy}
        expiryDays={inviteExpiryByTeam[activeTeam.id] ?? 7}
        onExpiryDaysChange={(days) =>
          setInviteExpiryByTeam((current) => ({ ...current, [activeTeam.id]: days }))
        }
        lastCreatedInvite={
          // Once somebody used it, its link is no longer worth copying.
          snapshot.invites.some((inv) => inv.id === lastCreatedInvite?.inviteId)
            ? lastCreatedInvite
            : null
        }
        onDismissInvite={() => setLastCreatedInvite(null)}
        onCreateInvite={(days) => void handleCreateInvite(days)}
        onRevokeInvite={(inviteId) => void handleRevokeInvite(inviteId)}
        onTransferAdmin={(m) => void handleTransferAdmin(m)}
        teamName={activeTeam.name}
        onRemoveMember={(m) => void handleRemoveMember(m)}
        onLeaveTeam={() => void handleExitTeam('leave_team')}
        onArchiveTeam={() => void handleExitTeam('archive_team')}
      />
    );

  // Approved desktop layout: who is on duty stays fixed on the left and the tabs
  // only change the right column. On the phone both wrappers are transparent.
  const contentsStyle: CSSProperties = { display: 'contents' };
  const desktopGrid: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'minmax(0px, 1fr) minmax(0px, 1.5fr)',
    gap: 24,
    alignItems: 'start',
  };
  const desktopSideColumn: CSSProperties = {
    position: 'sticky',
    top: 16,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
  };
  const desktopPanelColumn: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    minWidth: 0,
  };

  return (
    <div
      style={{
        ...pageShellStyle,
        padding: desktop ? '28px 32px 32px' : '16px 16px 24px',
        gap: desktop ? 18 : 14,
      }}
    >
      <header
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          {activeTeam && (
            <span
              style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: 'var(--sol-ink)' }}
            >
              <TeamDot color={activeTeam.color} />{' '}
              {t.t(isAdmin ? 'equipos.eyebrowAdmin' : 'equipos.eyebrowMember')}
            </span>
          )}
          <h1
            style={{
              margin: 0,
              fontFamily: DISPLAY,
              fontSize: desktop ? 44 : activeTeam ? 25 : 30,
              fontWeight: 800,
              lineHeight: 1.1,
              letterSpacing: desktop ? -1.6 : -0.6,
              overflowWrap: 'anywhere',
            }}
          >
            {activeTeam ? activeTeam.name : t.t('equipos.heading')}
          </h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          {!desktop && <NoticeBell />}
          {activeTeam && (
            <>
              <button
                type="button"
                onClick={() => setTeamsOpen(true)}
                aria-label={t.t('equipos.teamsTitle')}
                style={roundBtn}
              >
                <Svg size={18} sw={2.2}>
                  <path d="M7 7h11l-3-3M17 17H6l3 3" />
                </Svg>
              </button>
            </>
          )}
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadSnapshot(selectedTeamId)}
            aria-label={t.t('equipos.refresh')}
            style={roundBtn}
          >
            <Svg size={18} sw={2.2}>
              <path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4" />
            </Svg>
          </button>
        </div>
      </header>

      {!online && (
        <SolBanner kind="amb" icon="wifi_off" margin="0px">
          {t.t('equipos.err.offline')}
        </SolBanner>
      )}

      <div ref={noticeRef} style={{ display: 'contents' }}>
        {statusBanner && (
          <SolBanner kind="ok" icon="check" margin="0px">
            {statusBanner}
          </SolBanner>
        )}

        {errorCode && (online || errorCode !== 'OFFLINE') && (
          <SolBanner
            kind="bad"
            icon="alert"
            margin="0px"
            action={
              errorCode === 'OFFLINE' || errorCode === 'UNKNOWN'
                ? t.t('equipos.retry')
                : errorCode === 'SEATS_FULL' && isAdmin && planOffer
                  ? t.t('equipos.planSee')
                  : undefined
            }
            onAction={
              errorCode === 'OFFLINE' || errorCode === 'UNKNOWN'
                ? () => void loadSnapshot(selectedTeamId)
                : errorCode === 'SEATS_FULL' && isAdmin && planOffer
                  ? openPlan
                  : undefined
            }
          >
            {t.t(equiposErrorMessageKey(errorCode))}
          </SolBanner>
        )}
      </div>

      {activeTeam && snapshot?.teamPlanActive === false && (
        <SolBanner
          kind="amb"
          icon="alert"
          margin="0px"
          action={isAdmin && planOffer ? t.t('equipos.planSee') : undefined}
          onAction={isAdmin && planOffer ? openPlan : undefined}
        >
          {t.t(isAdmin ? 'equipos.planInactiveAdmin' : 'equipos.planInactiveMember')}
        </SolBanner>
      )}

      {inviteToken !== null && (
        <section
          style={{
            padding: desktop ? 20 : 16,
            borderRadius: 24,
            background: 'var(--cell)',
            border: '1.5px solid var(--sol)',
            gap: 10,
            ...(desktop
              ? {
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0px, 1.05fr) minmax(0px, 1fr)',
                  columnGap: 24,
                  alignContent: 'start',
                }
              : { display: 'flex', flexDirection: 'column' }),
          }}
        >
          <TeamStage
            style={{
              borderRadius: 20,
              padding: '14px 0px',
              ...(desktop ? { gridRow: '1 / span 4', alignSelf: 'stretch' } : {}),
            }}
          >
            <InviteStage youLabel={t.t('equipos.you')} />
          </TeamStage>
          <strong style={{ fontFamily: DISPLAY, fontSize: 19, fontWeight: 800 }}>
            {t.t('equipos.inviteAcceptTitle')}
          </strong>
          {isValidInviteToken(inviteToken) ? (
            <>
              <span
                style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.45, color: 'var(--ink-2)' }}
              >
                {t.t('equipos.inviteAcceptBody')}
                {currentUser.email && (
                  <>
                    <br />
                    {t.t('equipos.inviteAcceptAccount', { email: currentUser.email })}
                  </>
                )}
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 180px' }}>
                  <SolBtn
                    kind="sun"
                    h={48}
                    disabled={busy}
                    onClick={() => void handleAcceptToken(inviteToken, true)}
                  >
                    {t.t('equipos.inviteAcceptCta')}
                  </SolBtn>
                </div>
                {onInviteHandled && (
                  <div style={{ flex: '1 1 150px' }}>
                    <SolBtn kind="ghost" h={48} disabled={busy} onClick={onInviteHandled}>
                      {t.t('equipos.inviteDiscard')}
                    </SolBtn>
                  </div>
                )}
              </div>
              <InviteRecoveryLink key={inviteToken} t={t} token={inviteToken} />
            </>
          ) : (
            <>
              <SolBanner kind="bad" icon="alert" margin="0px">
                {t.t('equipos.inviteFormatError')}
              </SolBanner>
              {onInviteHandled && (
                <SolBtn kind="ghost" h={46} onClick={onInviteHandled}>
                  {t.t('equipos.inviteDiscard')}
                </SolBtn>
              )}
            </>
          )}
        </section>
      )}

      {loading && !snapshot && (
        <section
          role="status"
          style={{ padding: 20, borderRadius: 24, background: 'var(--cell)', fontWeight: 700 }}
        >
          {t.t('equipos.loading')}
        </section>
      )}

      {snapshot && snapshot.teams.length === 0 && (
        <TeamSunSeed title={t.t('equipos.emptyTitle')} body={t.t('equipos.emptyBody')}>
          <SolBtn kind="sun" h={54} icon="plus" onClick={openCreate}>
            {t.t('equipos.createTeamCta')}
          </SolBtn>
          <button
            type="button"
            onClick={() => {
              setSheetError(null);
              setJoinOpen(true);
            }}
            style={{
              ...eqControlBtn,
              height: 52,
              borderRadius: 20,
              border: '1.5px solid rgba(244, 239, 230, 0.35)',
              background: 'transparent',
              color: '#F4EFE6',
              font: '800 15px Manrope, sans-serif',
            }}
          >
            {t.t('equipos.joinInviteCta')}
          </button>
        </TeamSunSeed>
      )}

      {snapshot && activeTeam && (
        <div style={desktop ? desktopGrid : contentsStyle}>
          <div style={desktop ? desktopSideColumn : contentsStyle}>
            <TeamNowCard
              t={t}
              teamName={activeTeam.name}
              members={snapshot.members}
              shifts={snapshot.shifts}
              myMember={myMember}
              nowMs={Date.now()}
            />
            <TeamTodo
              items={[
                {
                  id: 'requests',
                  count: pendingCount,
                  label: t.t('equipos.todoRequests', { count: pendingCount }),
                  onClick: () => setTab('swaps'),
                },
                {
                  id: 'free',
                  count: freeDays.reduce((sum, d) => sum + d.free, 0),
                  label: t.t(isAdmin ? 'equipos.todoFree' : 'equipos.todoFreeMember'),
                  onClick: () => goToDay(freeDays[0]!.date),
                },
                {
                  id: 'over',
                  count: overDates.length,
                  label: t.t('equipos.overDays', { count: overDates.length }),
                  alert: true,
                  onClick: () => goToDay(overDates[0]!),
                },
              ].filter((item) => item.count > 0)}
            />
            {myClashDates.length > 0 && (
              <SolBanner
                kind="bad"
                icon="alert"
                margin="0px"
                title={t.t('clash.title')}
                action={t.t('equipos.clashSee')}
                onAction={() => goToDay(myClashDates[0]!)}
              >
                {t.t('equipos.clashUpcoming', { count: myClashDates.length })}
              </SolBanner>
            )}
            {isAdmin &&
              tab !== 'team' &&
              snapshot.roles &&
              activeRoles(rules.roles).length === 0 && (
                <SolBanner
                  kind="info"
                  icon="info"
                  margin="0px"
                  title={t.t('equipos.setupTitle')}
                  action={t.t('equipos.setupCta')}
                  onAction={() => {
                    setTab('team');
                    setSection('roles');
                  }}
                >
                  {t.t('equipos.setupBody')}
                </SolBanner>
              )}
          </div>
          <div style={desktop ? desktopPanelColumn : contentsStyle}>
            <div
              role="tablist"
              aria-label={t.t('equipos.heading')}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(max-content, 1fr))',
                minWidth: 0,
                overflowX: 'auto',
                padding: 4,
                gap: 4,
                borderRadius: 18,
                background: 'var(--soft)',
              }}
            >
              {(
                [
                  {
                    id: 'calendario',
                    label: t.t('equipos.tabCalendario'),
                    icon: TAB_ICONS.calendario,
                  },
                  {
                    id: 'swaps',
                    label:
                      pendingCount > 0
                        ? `${t.t('equipos.tabSwaps')} (${pendingCount})`
                        : t.t('equipos.tabSwaps'),
                    icon: TAB_ICONS.swaps,
                  },
                  { id: 'closing', label: t.t('equipos.tabClosing'), icon: TAB_ICONS.closing },
                  {
                    id: 'team',
                    label: t.t(isAdmin ? 'equipos.tabAdmin' : 'equipos.tabTeam'),
                    icon: TAB_ICONS.team,
                  },
                ] as const
              ).map((item, index, items) => {
                const on = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`${tabGroupId}-${item.id}-tab`}
                    aria-controls={`${tabGroupId}-${item.id}-panel`}
                    aria-selected={on}
                    tabIndex={on ? 0 : -1}
                    onClick={() => {
                      setTab(item.id);
                      setSection('menu');
                    }}
                    onKeyDown={(event) => {
                      const nextIndex = equiposTabIndexForKey(event, index, items.length);
                      if (nextIndex === null) return;
                      const next = items[nextIndex];
                      if (!next) return;
                      event.preventDefault();
                      setTab(next.id);
                      event.currentTarget.ownerDocument
                        .getElementById(`${tabGroupId}-${next.id}-tab`)
                        ?.focus();
                    }}
                    style={{
                      ...eqControlBtn,
                      minHeight: 44,
                      padding: '0px 8px',
                      borderRadius: 14,
                      border: 'none',
                      background: on ? 'var(--ink)' : 'transparent',
                      color: on ? 'var(--bg)' : 'var(--ink)',
                      font: `${on ? 800 : 700} 12px Manrope, sans-serif`,
                      whiteSpace: 'nowrap',
                      outlineOffset: -3,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    {desktop && (
                      <Svg size={15} sw={2.2}>
                        {item.icon}
                      </Svg>
                    )}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              id={`${tabGroupId}-calendario-panel`}
              aria-labelledby={`${tabGroupId}-calendario-tab`}
              hidden={tab !== 'calendario'}
            >
              {tab === 'calendario' && (
                <TeamCalendarPanel
                  t={t}
                  color={teamColor(activeTeam.color)}
                  covered={Boolean(shiftSheet || swapShift || daySheet || clashAsk)}
                  notice={
                    errorCode ? (
                      <SolBanner kind="bad" icon="alert" margin="0px">
                        {t.t(equiposErrorMessageKey(errorCode))}
                      </SolBanner>
                    ) : (
                      statusBanner && (
                        <SolBanner kind="ok" icon="check" margin="0px">
                          {statusBanner}
                        </SolBanner>
                      )
                    )
                  }
                  period={period}
                  selectedDate={selectedDate}
                  cells={cells}
                  rules={rules}
                  applications={applications}
                  today={today}
                  swaps={snapshot.swaps}
                  members={snapshot.members}
                  closings={snapshot.closings}
                  myMember={myMember}
                  isAdmin={isAdmin}
                  busy={busy}
                  onSelectDate={setSelectedDate}
                  onChangePeriod={setPeriod}
                  onOpenAssign={(date, turn, roleId, extra) =>
                    openShiftSheet({ date, turn, roleId, extra })
                  }
                  onKeepExtra={(over) => void handleKeepExtra(over)}
                  onEditShift={(shift) =>
                    openShiftSheet({ date: asuncionDateOf(shift.startsAt), shift })
                  }
                  onEditDay={(date) => {
                    setSheetError(null);
                    setDaySheet(date);
                  }}
                  taken={taken}
                  onApply={(date, turn, roleId) => void handleApply(date, turn, roleId)}
                  onWithdraw={(applicationId) => void act('cancel_application', { applicationId })}
                  onOpenRequests={() => setTab('swaps')}
                  onOpenSwap={(sh) => {
                    setSheetError(null);
                    setSwapShift(sh);
                  }}
                  onCancelShift={(sh) => void handleCancelShift(sh)}
                />
              )}
            </div>

            <div
              role="tabpanel"
              id={`${tabGroupId}-swaps-panel`}
              aria-labelledby={`${tabGroupId}-swaps-tab`}
              hidden={tab !== 'swaps'}
              tabIndex={0}
            >
              {tab === 'swaps' && snapshot.roles && (
                <div style={{ marginBottom: 14 }}>
                  <ApplicationsPanel
                    t={t}
                    applications={applications}
                    rules={rules}
                    members={snapshot.members}
                    closings={snapshot.closings}
                    myMember={myMember}
                    isAdmin={isAdmin}
                    busy={busy}
                    onAccept={handleAcceptApplication}
                    onReject={(a) =>
                      void act('resolve_application', { applicationId: a.id, accept: false })
                    }
                    onWithdraw={(applicationId) =>
                      void act('cancel_application', { applicationId })
                    }
                  />
                </div>
              )}
              {tab === 'swaps' && (
                <SwapsPanel
                  t={t}
                  swaps={snapshot.swaps}
                  shifts={snapshot.shifts}
                  members={snapshot.members}
                  closings={snapshot.closings}
                  myMember={myMember}
                  isAdmin={isAdmin}
                  busy={busy}
                  taken={taken}
                  onResolve={(swapId, accept) => void handleResolveSwap(swapId, accept)}
                  onCancel={(swapId) => void handleCancelSwap(swapId)}
                />
              )}
            </div>

            <div
              role="tabpanel"
              id={`${tabGroupId}-team-panel`}
              aria-labelledby={`${tabGroupId}-team-tab`}
              hidden={tab !== 'team'}
              tabIndex={0}
            >
              {tab === 'team' && !isAdmin && teamPanel('all')}
              {tab === 'team' && isAdmin && section === 'menu' && (
                <AdminMenu
                  t={t}
                  teamName={activeTeam.name}
                  roles={rules.roles}
                  color={activeTeam.color ?? ''}
                  people={snapshot.members.filter((m) => !m.removedAt && m.userId !== null)}
                  specialDays={rules.days.filter((d) => d.date >= today).length}
                  plan={
                    planOffer && snapshot.plan
                      ? {
                          sub: snapshot.plan.active
                            ? t.t('equipos.planUntil', {
                                date: t.date(asuncionDateOf(snapshot.plan.activeUntil!), {
                                  day: 'numeric',
                                  month: 'long',
                                  year: 'numeric',
                                }),
                              })
                            : t.t('equipos.planSee'),
                          used: snapshot.plan.seatsUsed,
                          seats: snapshot.plan.active ? snapshot.plan.seats : 0,
                        }
                      : null
                  }
                  onOpen={setSection}
                  onOpenPlan={openPlan}
                />
              )}
              {tab === 'team' && isAdmin && section === 'people' && (
                <SectionPage t={t} title={t.t('equipos.menuPeople')} onBack={backToMenu}>
                  {teamPanel('people')}
                </SectionPage>
              )}
              {tab === 'team' && isAdmin && section === 'profile' && (
                <SectionPage t={t} title={t.t('equipos.menuProfile')} onBack={backToMenu}>
                  <TeamNameForm
                    key={activeTeam.name}
                    t={t}
                    name={activeTeam.name}
                    color={activeTeam.color}
                    busy={busy}
                    onColor={(color) => void handleColor(color)}
                    onSave={(name) => void act('rename_team', { name })}
                  />
                  {teamPanel('exit')}
                </SectionPage>
              )}
              {tab === 'team' && isAdmin && section === 'roles' && (
                <SectionPage
                  t={t}
                  title={t.t('equipos.menuRoles')}
                  body={t.t('equipos.rolesBody')}
                  onBack={backToMenu}
                >
                  <RolesPanel
                    t={t}
                    roles={rules.roles}
                    busy={busy}
                    onEdit={(role, name = '') => {
                      setSheetError(null);
                      setRoleSheet({ role, name });
                    }}
                  />
                </SectionPage>
              )}
              {tab === 'team' && isAdmin && section === 'days' && (
                <SectionPage
                  t={t}
                  title={t.t('equipos.menuDays')}
                  body={t.t('equipos.daysBody')}
                  onBack={backToMenu}
                >
                  <DaysPanel
                    t={t}
                    days={rules.days}
                    roles={rules.roles}
                    today={today}
                    busy={busy}
                    onEdit={(date) => {
                      setSheetError(null);
                      setDaySheet(date);
                    }}
                  />
                </SectionPage>
              )}
            </div>

            <div
              role="tabpanel"
              id={`${tabGroupId}-closing-panel`}
              aria-labelledby={`${tabGroupId}-closing-tab`}
              hidden={tab !== 'closing'}
            >
              {tab === 'closing' && (
                <ClosingOrdersPanel
                  t={t}
                  period={period}
                  today={today}
                  shifts={snapshot.shifts}
                  swaps={snapshot.swaps}
                  closings={snapshot.closings}
                  paymentOrders={snapshot.paymentOrders}
                  members={snapshot.members}
                  myMember={myMember}
                  isAdmin={isAdmin}
                  busy={busy}
                  onChangePeriod={setPeriod}
                  onCloseMonth={(m) => void handleCloseMonth(m)}
                >
                  <MonthPeople
                    t={t}
                    period={period}
                    shifts={snapshot.shifts}
                    members={snapshot.members}
                    roles={rules.roles}
                    myMember={myMember}
                    isAdmin={isAdmin}
                    team={{ name: activeTeam?.name ?? '', color: teamColor(activeTeam?.color) }}
                  />
                </ClosingOrdersPanel>
              )}
            </div>
          </div>
        </div>
      )}

      {planOpen && planOffer && (
        <TeamPlanSheet
          t={t}
          plan={snapshot?.plan}
          offer={planOffer}
          busy={busy}
          error={sheetError}
          note={t.t(isNative ? 'equipos.planOnWeb' : 'equipos.planSoon')}
          order={snapshot?.planOrder}
          onTransfer={
            isNative || !api?.orderPlan ? undefined : (seats) => void handleTransfer(seats)
          }
          onClose={() => setPlanOpen(false)}
        />
      )}

      {createOpen && (
        <CreateTeamSheet
          t={t}
          busy={busy}
          error={sheetError}
          onSubmit={(name) => void handleCreateTeam(name)}
          onClose={() => setCreateOpen(false)}
        />
      )}

      {joinOpen && (
        <JoinInviteSheet
          t={t}
          busy={busy}
          error={sheetError}
          onSubmit={(token) => void handleAcceptToken(token)}
          onClose={() => setJoinOpen(false)}
        />
      )}

      {shiftSheet && snapshot && (
        <ShiftSheet
          t={t}
          start={shiftSheet}
          members={snapshot.members}
          rules={rules}
          currentUserId={currentUser.id}
          busy={busy}
          error={sheetError}
          taken={taken}
          onSubmit={(draft) => void handleSaveShift(draft)}
          onClose={() => setShiftSheet(null)}
        />
      )}

      {roleSheet && (
        <RoleSheet
          t={t}
          role={roleSheet.role}
          initialName={roleSheet.name}
          busy={busy}
          error={sheetError}
          onSubmit={(draft) =>
            void act('save_role', draft, { inSheet: true }).then((ok) => ok && setRoleSheet(null))
          }
          onRemove={(role) =>
            void act('remove_role', { roleId: role.id }, { inSheet: true }).then(
              (ok) => ok && setRoleSheet(null),
            )
          }
          onClose={() => setRoleSheet(null)}
        />
      )}

      {daySheet && snapshot && (
        <DaySheet
          t={t}
          initialDate={daySheet}
          days={rules.days}
          roles={rules.roles}
          closings={snapshot.closings}
          holidays={rules.holidays}
          today={today}
          busy={busy}
          error={sheetError}
          onSubmit={(day, announce) => void handleSaveDay(day, announce)}
          onClear={(date) =>
            void act('clear_day', { date }, { inSheet: true }).then((ok) => ok && setDaySheet(null))
          }
          onClose={() => setDaySheet(null)}
        />
      )}

      {clashAsk && (
        <ClashDialog
          t={t}
          slots={clashAsk.slots}
          onConfirm={() => {
            setClashAsk(null);
            clashAsk.go();
          }}
          onClose={() => setClashAsk(null)}
        />
      )}

      {teamsOpen && snapshot && activeTeam && (
        <TeamsSheet
          t={t}
          teams={snapshot.teams}
          activeId={activeTeam.id}
          onSelect={(id) => {
            setTeamsOpen(false);
            if (id === activeTeam.id) return;
            setLastCreatedInvite(null);
            setSection('menu');
            void loadSnapshot(id);
          }}
          onCreate={() => {
            setTeamsOpen(false);
            openCreate();
          }}
          onJoin={() => {
            setTeamsOpen(false);
            setSheetError(null);
            setJoinOpen(true);
          }}
          onClose={() => setTeamsOpen(false)}
        />
      )}

      {swapShift && snapshot && myMember && (
        <RequestSwapSheet
          t={t}
          shift={swapShift}
          members={snapshot.members}
          myMemberId={myMember.id}
          currentUserId={currentUser.id}
          busy={busy}
          error={sheetError}
          onSubmit={(targetId) => void handleRequestSwap(targetId)}
          onClose={() => setSwapShift(null)}
        />
      )}
    </div>
  );
}
