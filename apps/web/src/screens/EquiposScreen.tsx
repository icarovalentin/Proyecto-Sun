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
import { periodOf, type IsoDate, type Period } from '@sun/core';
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
  type TeamMember,
  type TeamShift,
  type TeamSnapshot,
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
  AssignShiftSheet,
  ClosingOrdersPanel,
  CreateTeamSheet,
  eqControlBtn,
  InviteRecoveryLink,
  JoinInviteSheet,
  RequestSwapSheet,
  SwapsPanel,
  TeamCalendarPanel,
  TeamManagementPanel,
  TeamPlanSheet,
} from '../equipos/EquiposPanels';
import { useDirtyForm } from '../pwa/swUpdate';
import {
  InviteStage,
  TeamHeroCard,
  TeamStage,
  TeamSunSeed,
  TeamSunTeaser,
} from '../equipos/TeamStage';
import { DISPLAY, PATH, Svg } from '../ui/sol';
import { useOnline } from '../ui/useOnline';
import { useDesktop } from '../ui/useDesktop';

export interface EquiposScreenProps {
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
  closing: <path d="M5 12.5l4.5 4.5L19 7.5" />,
} as const;

const LOCK = (
  <>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </>
);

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
  const [assignDate, setAssignDate] = useState<IsoDate | null>(null);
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
    void loadSnapshot(sameUser ? selectedTeamId : null);
    // Load when signed-in user or API instance changes; explicit switches call loadSnapshot directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, api]);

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

  const handleAssignShift = async (payload: {
    memberId: string;
    role: string;
    startsAt: string;
    endsAt: string;
    amount: number;
  }) => {
    if (!activeTeam) return;
    const key = `assign_shift:${activeTeam.id}:${payload.memberId}:${payload.startsAt}:${payload.endsAt}:${payload.role}:${payload.amount}`;
    const res = await runAction(
      key,
      'assign_shift',
      (requestId) => ({ requestId, teamId: activeTeam.id, ...payload }),
      { keepRequestIdOnRetryableError: true, inSheet: true },
    );
    if (!res) return;
    setAssignDate(null);
    setSelectedDate(asuncionDateOf(payload.startsAt));
    setPeriod(asuncionPeriodOf(payload.startsAt));
    await loadSnapshot(activeTeam.id);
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

  const handleResolveSwap = async (swapId: string, accept: boolean) => {
    if (!activeTeam) return;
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

  // Approved desktop layout: the team sun stays fixed on the left and the tabs
  // only change the right column. On the phone both wrappers are transparent.
  const contentsStyle: CSSProperties = { display: 'contents' };
  const desktopGrid: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'minmax(0px, 1.05fr) minmax(0px, 1fr)',
    gap: 24,
    alignItems: 'start',
  };
  const desktopSunColumn: CSSProperties = { position: 'sticky', top: 16 };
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
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: desktop ? 44 : 30,
            fontWeight: 800,
            letterSpacing: desktop ? -1.6 : undefined,
          }}
        >
          {t.t('equipos.heading')}
        </h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadSnapshot(selectedTeamId)}
            aria-label={t.t('equipos.refresh')}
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
          <div style={desktop ? desktopSunColumn : contentsStyle}>
            <TeamHeroCard
              t={t}
              teamName={activeTeam.name}
              role={isAdmin ? 'admin' : 'member'}
              period={period}
              members={snapshot.members}
              shifts={snapshot.shifts}
              currentUserId={currentUser.id}
              nowMs={Date.now()}
              sunSize={desktop ? 420 : 250}
            />
          </div>
          <div style={desktop ? desktopPanelColumn : contentsStyle}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {snapshot.teams.map((tm) => {
                const on = tm.id === activeTeam.id;
                return (
                  <button
                    key={tm.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setLastCreatedInvite(null);
                      void loadSnapshot(tm.id);
                    }}
                    style={{
                      ...eqControlBtn,
                      height: 38,
                      padding: '0px 14px',
                      borderRadius: 19,
                      border: on ? 'none' : '1.5px solid var(--line)',
                      background: on ? 'var(--ink)' : 'var(--cell)',
                      color: on ? 'var(--bg)' : 'var(--ink)',
                      font: '800 13px Manrope, sans-serif',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <span>{tm.name}</span>
                    <span style={{ opacity: 0.75, fontSize: 11 }}>
                      {t.t(tm.role === 'admin' ? 'equipos.roleAdmin' : 'equipos.roleMember')}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={openCreate}
                style={{
                  ...eqControlBtn,
                  height: 38,
                  padding: '0px 12px',
                  borderRadius: 19,
                  border: '1.5px dashed var(--line)',
                  background: 'transparent',
                  color: 'var(--ink)',
                  font: '700 12.5px Manrope, sans-serif',
                }}
              >
                + {t.t('equipos.createTeamCta')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSheetError(null);
                  setJoinOpen(true);
                }}
                style={{
                  ...eqControlBtn,
                  height: 38,
                  padding: '0px 12px',
                  borderRadius: 19,
                  border: '1.5px solid var(--line)',
                  background: 'transparent',
                  color: 'var(--ink)',
                  font: '700 12.5px Manrope, sans-serif',
                }}
              >
                {t.t('equipos.joinInviteCta')}
              </button>
            </div>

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
                      incomingPendingCount > 0
                        ? `${t.t('equipos.tabSwaps')} (${incomingPendingCount})`
                        : t.t('equipos.tabSwaps'),
                    icon: TAB_ICONS.swaps,
                  },
                  { id: 'team', label: t.t('equipos.tabTeam'), icon: TAB_ICONS.team },
                  { id: 'closing', label: t.t('equipos.tabClosing'), icon: TAB_ICONS.closing },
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
                    onClick={() => setTab(item.id)}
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
                    <Svg size={15} sw={2.2}>
                      {item.icon}
                    </Svg>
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
                  period={period}
                  selectedDate={selectedDate}
                  cells={cells}
                  shifts={snapshot.shifts}
                  swaps={snapshot.swaps}
                  members={snapshot.members}
                  closings={snapshot.closings}
                  myMember={myMember}
                  isAdmin={isAdmin}
                  busy={busy}
                  onSelectDate={setSelectedDate}
                  onChangePeriod={setPeriod}
                  onOpenAssign={(d) => {
                    setSheetError(null);
                    setAssignDate(d);
                  }}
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
              {tab === 'team' && isAdmin && planOffer && snapshot.plan?.active && (
                <SolBanner
                  kind="ok"
                  icon="check"
                  margin="0px 0px 12px"
                  action={t.t('equipos.planSee')}
                  onAction={openPlan}
                >
                  {t.t('equipos.planStatus', {
                    date: t.date(asuncionDateOf(snapshot.plan.activeUntil!), {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    }),
                    used: snapshot.plan.seatsUsed,
                    seats: snapshot.plan.seats,
                  })}
                </SolBanner>
              )}
              {tab === 'team' && (
                <TeamManagementPanel
                  t={t}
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
                />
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

      {assignDate && snapshot && (
        <AssignShiftSheet
          t={t}
          initialDate={assignDate}
          members={snapshot.members}
          shifts={snapshot.shifts}
          currentUserId={currentUser.id}
          busy={busy}
          error={sheetError}
          onSubmit={(payload) => void handleAssignShift(payload)}
          onClose={() => setAssignDate(null)}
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
