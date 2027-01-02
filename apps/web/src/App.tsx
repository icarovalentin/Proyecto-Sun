import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { RemoteStore } from '@sun/data';
import { periodOf, type Guardia, type IsoDate, type Period } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { defaultDateForPeriod } from './calendar/calendarModel';
import { AppShell } from './components/AppShell';
import { GuestMigrationScreen } from './components/GuestMigrationScreen';
import { SignOutNotSavedNotice } from './components/SignOutNotSavedNotice';
import { LegacyRecovery } from './components/LegacyRecovery';
import { InstalarIphoneSheet, isIosSafariNotStandalone } from './components/InstalarIphoneSheet';
import { SolBtn, SolSheet, sheetDragLabels } from './components/Overlays';
import {
  LoadingScreen,
  OfflineBanner,
  SwUpdateBanner,
  SyncErrorCard,
} from './components/SyncStates';
import { isPageFormDirty, swUpdater, useDirtyForm } from './pwa/swUpdate';
import { hasMigratableGuestData, requiresAccountEntry } from './data/accessGate';
import type { AuthController } from './data/auth';
import { readGuestMigrationBackup } from './data/guestMigration';
import { SunProvider, useSun } from './data/SunContext';
import {
  bindPendingInviteUser,
  clearPendingInvite,
  markInviteAuthReturn,
  rememberIncomingInvite,
  type InviteIntent,
} from './equipos/inviteSession';
import { NoticesProvider, noticeTarget, type NoticeTarget } from './equipos/Notices';
import { isValidInviteToken } from './equipos/equiposClient';
import { initialsFrom } from './ui/names';
import { useLeaveGuard } from './ui/useLeaveGuard';
import { useDesktop } from './ui/useDesktop';
import { useOnline } from './ui/useOnline';
import { useRouteScroll } from './ui/useRouteScroll';
import { advanceSessionEpoch, isCurrentEpoch } from './ui/sessionEpoch';
import { applyNavigationPlan, planNavigation, syncBackStack } from './navigation/backStack';
import { changePageAfterSheets, sheetStepOnly } from './navigation/sheetBack';
import {
  discardOtherOwnersUndo,
  sameDeletedGuardia,
  sameMovedGuardia,
  type UndoDeleteOffer,
} from './ui/undo';
import type { SunStore } from './data/store';
import { useDayRollover } from './data/useDayRollover';
import {
  equiposV2Enabled,
  isAccountRoute,
  parseHashRoute,
  routeHref,
  takeEquiposInviteFromUrl,
  type AppRoute,
} from './routes';
import { AjustesScreen } from './screens/AjustesScreen';
import { SobreScreen } from './screens/SobreScreen';
import { CalendarioScreen } from './screens/CalendarioScreen';
import {
  CuentaConfirmarScreen,
  CuentaEntrarScreen,
  CuentaErrorEnlaceScreen,
  CuentaCambiarClaveScreen,
  CuentaNuevaClaveScreen,
  CuentaRecuperarScreen,
} from './screens/CuentaScreens';
import {
  BorrarCuentaScreen,
  CopiaSeguridadScreen,
  EditarPerfilScreen,
  InstitucionInformeScreen,
} from './screens/DatosScreens';
import { EquiposScreen } from './screens/EquiposScreen';
import { PersonalPlanScreen } from './plan/PersonalPlanScreen';
import { PersonalPlanSync } from './plan/PersonalPlanSync';
import { TeamPushOwner, useOpenedPush } from './push/teamPush';
import { ReminderScheduler } from './reminders/ReminderScheduler';
import { useWidgetPinStatus, WidgetOfferSheet } from './widget/WidgetOffer';
import { useWidgetLaunchRoute, WidgetSync } from './widget/WidgetSync';
import type { PeriodFilter } from './finanzas/finanzasModel';
import { FinanzasScreen } from './screens/FinanzasScreen';
import { GuardiaDetalleScreen } from './screens/GuardiaDetalleScreen';
import { FeriadosScreen } from './screens/FeriadosScreen';
import { InstitucionScreen } from './screens/InstitucionScreen';
import { LoteScreen } from './screens/LoteScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { PapeleraScreen } from './screens/PapeleraScreen';
import { CobroConflictToast } from './finanzas/CobroConflictToast';
import { PerfilScreen } from './screens/PerfilScreen';
import { RegistroScreen } from './screens/RegistroScreen';
import { RecalculacaoScreen } from './screens/RecalculacaoScreen';
import { ResumenScreen } from './screens/ResumenScreen';
import { SolDialog } from './components/Overlays';
import { PdfReadySheet } from './pdf/PdfReadySheet';
import { GestureDemoOverlay } from './demo/GestureDemoOverlay';
import { applyThemeMode } from './theme';

interface NavOpts {
  date?: IsoDate;
  /** The date was suggested by the app, not picked by the person. */
  automaticDate?: boolean;
  dates?: IsoDate[];
  editId?: string | null;
  duplicateId?: string | null;
  guardiaId?: string | null;
  blockMode?: 'diurna' | 'nocturna' | '24h';
  institutionId?: string | null;
  batchKey?: string | null;
  periodFilter?: PeriodFilter;
  email?: string;
  createAccount?: boolean;
  recovery?: boolean;
  returnTo?: AppRoute | 'onboarding';
  period?: string;
  notice?: NoticeTarget;
}

const LEAVE_GUARDED_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  'institucion',
  'institucion-informe',
  'editar-perfil',
  'feriados',
]);

/** Screens built from the stored data. The shift form keeps its own drafts and waits by itself. */
const DATA_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  'calendario',
  'resumen',
  'finanzas',
  'guardias',
  'lote',
  'guardia',
  'perfil',
  'institucion',
  'institucion-informe',
  'editar-perfil',
  'feriados',
  'recalculacao',
]);

/** F3-4: main screens where the notice of a payment set aside by a sync can show. */
const COBRO_NOTICE_ROUTES: ReadonlySet<string> = new Set([
  'calendario',
  'resumen',
  'finanzas',
  'guardias',
  'lote',
]);

function isCobroNoticeRoute(route: string): route is AppRoute {
  return COBRO_NOTICE_ROUTES.has(route);
}

function SunShellRouter({
  initialRoute,
  initialEquiposInvite,
  t: overrideT,
  onGuestMigrationDone,
}: {
  initialRoute?: AppRoute;
  initialEquiposInvite?: InviteIntent | null;
  t?: Translator;
  onGuestMigrationDone: (message: string) => void;
}) {
  const { state, store, auth, sync } = useSun();
  useDayRollover(store);
  const t = overrideT ?? state.t;
  const online = useOnline();
  const desktop = useDesktop();
  const [iosTipEligible] = useState(() => isIosSafariNotStandalone());
  const [syncErrorOpen, setSyncErrorOpen] = useState(false);
  const [pendingDraftDiscard, setPendingDraftDiscard] = useState<string | null>(null);

  const [route, setRoute] = useState<AppRoute>(() => {
    if (initialRoute) return initialRoute;
    if (typeof window !== 'undefined') return parseHashRoute(window.location.hash);
    return 'calendario';
  });
  const backStack = useRef<readonly AppRoute[]>([route]);
  const historyKeys = useRef<readonly string[]>([`${Date.now()}-${Math.random()}`]);
  const [navOpts, setNavOpts] = useState<NavOpts>(() =>
    initialEquiposInvite?.token && ['equipos', 'entrar', 'confirmar', 'recuperar'].includes(route)
      ? { returnTo: 'equipos' }
      : {},
  );
  const backOpts = useRef<{ route: AppRoute; opts: NavOpts } | null>(null);
  const initialNavigation = useRef({ route, navOpts });
  const [inviteIntent, setInviteIntent] = useState(initialEquiposInvite ?? null);
  const inviteOwner = inviteIntent?.userId;
  const authUserId = auth.user?.id ?? null;
  const authKnown = auth.configured && !auth.loading;
  const invite =
    inviteOwner && (!authKnown || inviteOwner !== authUserId)
      ? null
      : (inviteIntent?.token ?? null);
  useDirtyForm(equiposV2Enabled && Boolean(invite));
  const [calendarPeriod, setCalendarPeriod] = useState<Period | null>(null);
  const [calendarInstitutionFilter, setCalendarInstitutionFilter] = useState<string | null>(null);
  const owner = `${store.db.name}:${auth.user?.id ?? 'guest'}`;
  const [noticeDay, setNoticeDay] = useState<{ owner: string; date: IsoDate } | null>(null);
  const [registroEntries, setRegistroEntries] = useState<
    { owner: string; key: string; historyKey: string; opts: NavOpts; dirty: boolean }[]
  >([]);
  const registroKey =
    route === 'registro' ? historyKeys.current[historyKeys.current.length - 1] : undefined;
  const currentRegistroEntries = registroEntries.filter((entry) => entry.owner === owner);
  const displayedRegistroEntries =
    registroKey && !currentRegistroEntries.some((entry) => entry.historyKey === registroKey)
      ? [
          ...currentRegistroEntries,
          { owner, key: registroKey, historyKey: registroKey, opts: navOpts, dirty: false },
        ]
      : currentRegistroEntries;
  useEffect(() => {
    setRegistroEntries((entries) => {
      const current = entries.filter((entry) => entry.owner === owner);
      if (!registroKey || current.some((entry) => entry.historyKey === registroKey)) return current;
      return [
        ...current,
        { owner, key: registroKey, historyKey: registroKey, opts: navOpts, dirty: false },
      ];
    });
  }, [owner, registroKey, navOpts]);
  const currentSession = useRef({ owner, generation: 0 });
  currentSession.current = advanceSessionEpoch(currentSession.current, owner);
  const capturedSession = currentSession.current;
  const isSessionCurrent = useCallback(
    () => isCurrentEpoch(currentSession.current, capturedSession),
    [capturedSession],
  );
  const [movedUndo, setMovedUndo] = useState<{
    owner: string;
    generation: number;
    value: { before: Guardia; after: Guardia };
  } | null>(null);
  const [deletedUndo, setDeletedUndo] = useState<{
    owner: string;
    generation: number;
    value: UndoDeleteOffer;
  } | null>(null);
  const activeMoved =
    movedUndo?.owner === owner && movedUndo.generation === capturedSession.generation
      ? movedUndo.value
      : null;
  const activeDeleted =
    deletedUndo?.owner === owner && deletedUndo.generation === capturedSession.generation
      ? deletedUndo.value
      : null;
  const setSessionMoved = useCallback(
    (value: { before: Guardia; after: Guardia } | null) => {
      if (isSessionCurrent())
        setMovedUndo(value ? { owner, generation: capturedSession.generation, value } : null);
    },
    [owner, capturedSession.generation, isSessionCurrent],
  );
  const setSessionDeleted = useCallback(
    (value: UndoDeleteOffer | null) => {
      if (isSessionCurrent())
        setDeletedUndo(value ? { owner, generation: capturedSession.generation, value } : null);
    },
    [owner, capturedSession.generation, isSessionCurrent],
  );
  const clearSessionMoved = useCallback(
    (expected: { before: Guardia; after: Guardia }) => {
      if (!isSessionCurrent()) return;
      setMovedUndo((current) =>
        current?.owner === owner &&
        current.generation === capturedSession.generation &&
        current.value === expected
          ? null
          : current,
      );
    },
    [owner, capturedSession.generation, isSessionCurrent],
  );
  const clearSessionDeleted = useCallback(
    (expected: UndoDeleteOffer) => {
      if (!isSessionCurrent()) return;
      setDeletedUndo((current) =>
        current?.owner === owner &&
        current.generation === capturedSession.generation &&
        current.value === expected
          ? null
          : current,
      );
    },
    [owner, capturedSession.generation, isSessionCurrent],
  );
  const captureRouteScroll = useRouteScroll(route, owner);
  const visibleCalendarPeriod = calendarPeriod ?? periodOf(state.today);

  useEffect(() => {
    setCalendarPeriod(null);
    setCalendarInstitutionFilter(null);
  }, [owner]);

  useEffect(() => {
    if (!deletedUndo || deletedUndo.owner !== owner) return;
    const timer = setTimeout(
      () => setDeletedUndo((current) => (current === deletedUndo ? null : current)),
      Math.max(0, deletedUndo.value.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [deletedUndo, owner]);

  useEffect(() => {
    discardOtherOwnersUndo(owner);
    setMovedUndo((current) => (current && current.owner !== owner ? null : current));
    setDeletedUndo((current) => (current && current.owner !== owner ? null : current));
  }, [owner]);

  useEffect(() => {
    if (!state.ready) return;
    if (activeMoved && !state.guardias.some((item) => sameMovedGuardia(item, activeMoved.after)))
      clearSessionMoved(activeMoved);
    if (
      activeDeleted &&
      !state.deletedGuardias.some((item) => sameDeletedGuardia(item, activeDeleted))
    )
      clearSessionDeleted(activeDeleted);
  }, [
    state.ready,
    state.guardias,
    state.deletedGuardias,
    activeMoved,
    activeDeleted,
    clearSessionMoved,
    clearSessionDeleted,
  ]);

  useEffect(() => {
    if (
      state.ready &&
      calendarInstitutionFilter &&
      !state.institutions.some((institution) => institution.id === calendarInstitutionFilter)
    ) {
      setCalendarInstitutionFilter(null);
    }
  }, [state.ready, state.institutions, calendarInstitutionFilter]);

  useEffect(() => {
    const onHash = (event?: Event) => {
      // Opening or closing a sheet's history entry on the web does not change the page.
      if (event?.type === 'popstate' && sheetStepOnly(event)) return;
      const nextInvite = takeEquiposInviteFromUrl();
      if (nextInvite !== null) setInviteIntent(rememberIncomingInvite(nextInvite));
      const next = window.location.hash
        ? parseHashRoute(window.location.hash)
        : (initialRoute ?? 'calendario');
      captureRouteScroll(next);
      const asked = backOpts.current;
      backOpts.current = null;
      if (asked?.route === next && window.history.state?.sunNavigation?.route === next) {
        const { sunNavigation } = window.history.state;
        window.history.replaceState(
          { ...window.history.state, sunNavigation: { ...sunNavigation, opts: asked.opts } },
          '',
        );
      }
      const saved = window.history.state?.sunNavigation;
      if (saved?.route === next && typeof saved.key === 'string') {
        setNavOpts(saved.opts ?? {});
        const index = historyKeys.current.lastIndexOf(saved.key);
        if (index >= 0) {
          historyKeys.current = historyKeys.current.slice(0, index + 1);
          backStack.current = backStack.current.slice(0, index + 1);
        } else {
          historyKeys.current = [...historyKeys.current, saved.key];
          backStack.current = [...backStack.current, next];
        }
      } else {
        backStack.current = syncBackStack(backStack.current, next);
        historyKeys.current = backStack.current.map(() => `${Date.now()}-${Math.random()}`);
        window.history.replaceState(
          {
            ...window.history.state,
            sunNavigation: {
              route: next,
              opts: {},
              key: historyKeys.current[historyKeys.current.length - 1],
            },
          },
          '',
        );
        setNavOpts({});
      }
      setRoute(next);
    };
    const existing = window.history.state?.sunNavigation;
    if (existing?.route === initialNavigation.current.route && typeof existing.key === 'string') {
      historyKeys.current = [existing.key];
      setNavOpts(existing.opts ?? {});
    } else {
      window.history.replaceState(
        {
          ...window.history.state,
          sunNavigation: {
            route: initialNavigation.current.route,
            opts: initialNavigation.current.navOpts,
            key: historyKeys.current[0],
          },
        },
        '',
      );
    }
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, [initialRoute, captureRouteScroll]);

  useEffect(() => {
    if (!inviteIntent || !authKnown) return;
    const { token, userId } = inviteIntent;
    if (userId && authUserId !== userId) {
      clearPendingInvite(token);
      setInviteIntent((current) => (current === inviteIntent ? null : current));
    } else if (!userId && authUserId && isValidInviteToken(token)) {
      bindPendingInviteUser(token, authUserId);
      setInviteIntent((current) =>
        current === inviteIntent ? { ...current, userId: authUserId } : current,
      );
    }
  }, [authKnown, authUserId, inviteIntent]);

  useEffect(() => {
    if (!inviteIntent?.token) return;
    const { token, discardAfter } = inviteIntent;
    const discardIfExpired = () => {
      if (Date.now() < discardAfter) return;
      clearPendingInvite(token, discardAfter);
      setInviteIntent((current) => (current === inviteIntent ? null : current));
    };
    const timer = window.setTimeout(discardIfExpired, Math.max(0, discardAfter - Date.now()));
    document.addEventListener('visibilitychange', discardIfExpired);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', discardIfExpired);
    };
  }, [inviteIntent]);

  useEffect(() => applyThemeMode(state.prefs.theme), [state.prefs.theme]);

  const navigate = (next: AppRoute, opts: NavOpts = {}) => {
    const plan = planNavigation(
      backStack.current,
      next,
      next === 'guardia' && Boolean(opts.guardiaId),
    );
    if (plan.action === 'noop') {
      setNavOpts(opts);
      return;
    }
    captureRouteScroll(next);
    setNavOpts(opts);
    setRoute(next);
    backStack.current = applyNavigationPlan(backStack.current, plan, next);
    if (plan.action === 'push')
      historyKeys.current = [...historyKeys.current, `${Date.now()}-${Math.random()}`];
    if (plan.action === 'back') historyKeys.current = historyKeys.current.slice(0, -plan.steps);
    if (typeof window === 'undefined') return;
    const href = routeHref(next);
    const key = historyKeys.current[historyKeys.current.length - 1];
    // With a sheet open on the web, its history entry goes first, so the new page replaces or
    // follows the page itself.
    changePageAfterSheets(() => {
      if (plan.action === 'replace') {
        window.history.replaceState(
          {
            ...window.history.state,
            sunNavigation: {
              route: next,
              opts,
              key,
            },
          },
          '',
          href,
        );
        return;
      }
      if (plan.action === 'push') {
        window.history.pushState(
          {
            ...window.history.state,
            sunNavigation: {
              route: next,
              opts,
              key,
            },
          },
          '',
          href,
        );
        return;
      }
      // The entry reached by going back remembers what it showed before, maybe another institution.
      backOpts.current = Object.keys(opts).length > 0 ? { route: next, opts } : null;
      window.history.go(-plan.steps);
    });
  };

  const syncStatus =
    sync.status === 'syncing'
      ? t.t('sync.syncing')
      : state.pendingChanges > state.rejectedChanges
        ? t.t('sync.pending', { count: state.pendingChanges })
        : state.rejectedChanges > 0
          ? t.t('sync.rejected', { count: state.rejectedChanges })
          : auth.user && sync.status === 'synced'
            ? t.t('sync.cloudSynced')
            : t.t('sync.localOnly');

  const onAccountRoute = isAccountRoute(route);
  // On a computer the sidebar stays beside the forms: one click must not lose what was typed.
  // The shift form is left out because it keeps its own draft.
  const { guard: guardLeave, leaveDialog } = useLeaveGuard(
    t,
    () => LEAVE_GUARDED_ROUTES.has(route) && isPageFormDirty(null, true),
  );
  const showingInvite = route === 'equipos' && invite !== null;
  const accountBack = navOpts.returnTo === 'equipos' ? 'equipos' : 'calendario';

  const needsOnboarding = requiresAccountEntry({
    user: auth.user,
    authLoading: auth.loading,
    ready: state.ready,
    state,
  });
  const hasLocalGuestMigration = hasMigratableGuestData({
    user: auth.user,
    authLoading: auth.loading,
    ready: state.ready,
    state,
  });
  const guestLookupKey =
    auth.user && store.db.accountId === auth.user.id ? `${store.db.name}:${auth.user.id}` : null;
  const [guestLookup, setGuestLookup] = useState<{
    key: string;
    backup: string | null;
    error: boolean;
    loading: boolean;
  } | null>(null);
  const [guestLookupRevision, setGuestLookupRevision] = useState(0);
  useEffect(() => {
    const key = guestLookupKey;
    if (!key || auth.loading || !state.ready) return;
    let active = true;
    setGuestLookup({ key, backup: null, error: false, loading: true });
    void readGuestMigrationBackup().then(
      (backup) => {
        if (active) setGuestLookup({ key, backup, error: false, loading: false });
      },
      () => {
        if (active) setGuestLookup({ key, backup: null, error: true, loading: false });
      },
    );
    return () => {
      active = false;
    };
  }, [guestLookupKey, auth.loading, state.ready, guestLookupRevision]);
  const currentGuestLookup =
    guestLookupKey && guestLookup?.key === guestLookupKey ? guestLookup : null;
  const accountGuestLoading = Boolean(
    guestLookupKey &&
    !auth.loading &&
    state.ready &&
    (!currentGuestLookup || currentGuestLookup.loading),
  );
  const showGuestMigrationScreen =
    (hasLocalGuestMigration && !onAccountRoute) ||
    Boolean(
      auth.user &&
      guestLookupKey &&
      (accountGuestLoading || currentGuestLookup?.backup || currentGuestLookup?.error),
    );
  const [onboardingFlow, setOnboardingFlow] = useState(false);
  const [guestMigrationFocusPending, setGuestMigrationFocusPending] = useState<
    'onboarding' | 'entrar' | 'calendario' | null
  >(null);
  const [deferredSignup, setDeferredSignup] = useState<string | null>(null);
  const [demoReplayOpen, setDemoReplayOpen] = useState(false);
  const [demoSessionDismissed, setDemoSessionDismissed] = useState(false);
  const resolvedOwner = auth.loading ? null : owner;
  const previousResolvedOwner = useRef<string | null>(null);

  useEffect(() => {
    if (resolvedOwner === null) return;
    if (previousResolvedOwner.current !== null && previousResolvedOwner.current !== resolvedOwner) {
      setDemoReplayOpen(false);
      setDemoSessionDismissed(false);
    }
    previousResolvedOwner.current = resolvedOwner;
  }, [resolvedOwner]);

  useEffect(() => {
    if (!guestMigrationFocusPending || showGuestMigrationScreen) return;
    const target = document.querySelector<HTMLElement>(
      `[data-guest-migration-focus="${guestMigrationFocusPending}"]`,
    );
    if (!target) return;
    target.focus();
    setGuestMigrationFocusPending(null);
  }, [guestMigrationFocusPending, showGuestMigrationScreen, route, state.ready]);

  useEffect(() => {
    if (needsOnboarding) setOnboardingFlow(true);
    else if (auth.user || state.institutions.length > 0 || state.guardias.length > 0) {
      setOnboardingFlow(false);
    }
  }, [needsOnboarding, auth.user, state.institutions.length, state.guardias.length]);

  // V11-5: "Registrar guardia" on the home-screen widget opens the registro screen.
  useWidgetLaunchRoute(navigate, state.ready && !needsOnboarding && !onboardingFlow);
  // EX-48: a tapped team notice opens its team.
  useOpenedPush(
    (notice) => guardLeave(() => navigate('equipos', { notice: noticeTarget(notice) })),
    authUserId,
    equiposV2Enabled && state.ready && !needsOnboarding && !onboardingFlow,
  );

  const signupAccount = auth.user?.signupOnboarding ? auth.user.id : null;
  // EX-43: after the first steps and the tutorial, a new account is offered the widget, once.
  const offerWidget =
    signupAccount !== null &&
    state.ready &&
    state.prefs.gestureDemoDone &&
    !state.prefs.widgetOfferDone;
  const widgetPin = useWidgetPinStatus(offerWidget);
  const hasGuardiaHistory = state.guardias.length > 0 || state.deletedGuardias.length > 0;
  useEffect(() => {
    if (!signupAccount || !state.ready || !hasGuardiaHistory || state.signupProgress === 'done')
      return;
    void store.saveSignupProgress('done').catch(() => {});
  }, [signupAccount, state.ready, state.signupProgress, hasGuardiaHistory, store]);

  if (auth.recovering) {
    return (
      <CuentaNuevaClaveScreen
        onSaved={() => navigate(accountBack)}
        onCanceled={() => navigate('entrar', { returnTo: navOpts.returnTo })}
      />
    );
  }

  if (auth.callbackError) {
    return (
      <CuentaErrorEnlaceScreen
        onBack={() => {
          auth.dismissCallbackError();
          if (!onAccountRoute) navigate(showingInvite ? 'equipos' : 'entrar');
        }}
        onRecover={() => {
          auth.dismissCallbackError();
          navigate('recuperar', { email: navOpts.email, returnTo: navOpts.returnTo });
        }}
      />
    );
  }

  // The last-call gate also takes priority over post-signup onboarding.
  if (showGuestMigrationScreen) {
    if (auth.user && accountGuestLoading) return <LoadingScreen t={t} />;
    return (
      <GuestMigrationScreen
        backup={auth.user ? (currentGuestLookup?.backup ?? null) : null}
        loadError={Boolean(auth.user && currentGuestLookup?.error)}
        onRetry={() => setGuestLookupRevision((revision) => revision + 1)}
        onCreateAccount={() => {
          setGuestMigrationFocusPending('entrar');
          navigate('entrar', { createAccount: true });
        }}
        onSignIn={() => {
          setGuestMigrationFocusPending('entrar');
          navigate('entrar');
        }}
        onDone={(message) => {
          setGuestMigrationFocusPending(guestLookupKey ? 'calendario' : 'onboarding');
          if (guestLookupKey) {
            setGuestLookup({ key: guestLookupKey, backup: null, error: false, loading: false });
          }
          if (guestLookupKey || onAccountRoute) navigate('calendario');
          onGuestMigrationDone(message);
        }}
      />
    );
  }

  const signupSyncPending = online && (sync.status === 'idle' || sync.status === 'syncing');
  if (signupAccount && (!state.ready || (state.signupProgress === null && signupSyncPending))) {
    return <LoadingScreen t={t} />;
  }

  if (
    signupAccount &&
    signupAccount !== deferredSignup &&
    !hasGuardiaHistory &&
    state.signupProgress !== 'done'
  ) {
    const deferSignup = () => {
      setDeferredSignup(signupAccount);
      navigate(invite !== null ? 'equipos' : 'calendario');
    };
    if (state.signupProgress === null) {
      return (
        <EditarPerfilScreen
          key={signupAccount}
          onBack={deferSignup}
          onSaved={async () => {
            await store.saveSignupProgress('guardia');
            navigate('calendario');
          }}
        />
      );
    }
    return (
      <OnboardingScreen
        key={signupAccount}
        initialStep={state.institutions.length > 0 ? 4 : 3}
        onDone={() => navigate(invite !== null ? 'equipos' : 'calendario')}
        onExitSignup={deferSignup}
        onFinishSignup={async () => {
          await store.saveSignupProgress('done');
          navigate(invite !== null ? 'equipos' : 'calendario');
        }}
      />
    );
  }

  if (
    !auth.user &&
    !auth.loading &&
    (needsOnboarding || onboardingFlow) &&
    !onAccountRoute &&
    !showingInvite
  ) {
    return (
      <OnboardingScreen
        initialStep={1}
        onDone={() => {
          setOnboardingFlow(false);
          navigate('calendario');
        }}
        onOpenAccount={(r, options) =>
          navigate(r, {
            email: options?.email,
            returnTo: 'onboarding',
            createAccount: r === 'confirmar' || options?.createAccount,
          })
        }
      />
    );
  }

  const shouldAutostartDemo =
    Boolean(signupAccount) &&
    signupAccount !== deferredSignup &&
    state.ready &&
    !state.prefs.gestureDemoDone &&
    !demoSessionDismissed &&
    !showingInvite &&
    !onAccountRoute;
  const demoOpen = demoReplayOpen || shouldAutostartDemo;

  // Screens that fill themselves from the saved data wait for it: opened from a link or a reload,
  // they would show an empty state, or a form without what is stored, for a moment.
  const loadingData =
    typeof window !== 'undefined' && !state.ready && DATA_ROUTES.has(route) && !demoOpen;
  // An institution opened from the shift form goes back to it, with what was typed.
  const previousRoute = backStack.current[backStack.current.length - 2];
  const institutionBack: AppRoute = previousRoute === 'registro' ? 'registro' : 'perfil';

  const closeGestureDemo = () => {
    setDemoReplayOpen(false);
    setDemoSessionDismissed(true);
    if (shouldAutostartDemo && !state.prefs.gestureDemoDone) {
      void store.savePrefs({ gestureDemoDone: true }).catch(() => {});
    }
  };

  return (
    <NoticesProvider
      enabled={equiposV2Enabled && auth.configured}
      route={route}
      onOpenTarget={(notice) => guardLeave(() => navigate('equipos', { notice }))}
      onOpenDay={(date) =>
        guardLeave(() => {
          setNoticeDay({ owner, date });
          navigate('calendario');
        })
      }
    >
      <AppShell
        route={route}
        onNavigate={(next) =>
          guardLeave(() =>
            navigate(
              next,
              next === 'registro' && route === 'calendario'
                ? {
                    date: defaultDateForPeriod(visibleCalendarPeriod, state.today),
                    automaticDate: true,
                  }
                : undefined,
            ),
          )
        }
        t={t}
        userName={state.profile?.displayName ?? undefined}
        userInitials={initialsFrom(state.profile?.displayName)}
        syncStatus={syncStatus}
        equiposAvailable={equiposV2Enabled && auth.configured}
        previewIdentity={`${store.db.name}:${auth.user?.id ?? 'guest'}:${auth.loading}`}
        previewData={
          auth.loading
            ? undefined
            : {
                state,
                calendarPeriod: visibleCalendarPeriod,
                institutionFilter: calendarInstitutionFilter,
              }
        }
      >
        {leaveDialog}
        {!online && <OfflineBanner pendingChanges={state.pendingChanges} t={t} />}
        {online && sync.error && !syncErrorOpen && (
          <div
            role="alert"
            style={{
              margin: '10px 16px 0px',
              padding: '10px 14px',
              borderRadius: 18,
              background: 'var(--amb-bg)',
              color: 'var(--amb-ink)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            <span>{t.t('syncErr.title')}</span>
            <button
              type="button"
              onClick={() => setSyncErrorOpen(true)}
              style={{
                height: 30,
                padding: '0 12px',
                borderRadius: 15,
                border: 'none',
                background: 'var(--ink)',
                color: 'var(--bg)',
                font: '800 12px Manrope, sans-serif',
              }}
            >
              {t.t('syncErr.detail')}
            </button>
          </div>
        )}
        {syncErrorOpen && sync.error && (
          <SolSheet
            draggableLabels={sheetDragLabels(t)}
            compactDrag
            gap={8}
            onClose={() => setSyncErrorOpen(false)}
            label={t.t('syncErr.title')}
          >
            <SyncErrorCard
              t={t}
              lastAttempt={sync.lastAttempt ?? ''}
              pendingCount={state.pendingChanges}
              items={[]}
              onRetry={() => {
                setSyncErrorOpen(false);
                void sync.syncNow();
              }}
            />
          </SolSheet>
        )}
        {route !== 'registro' &&
          currentRegistroEntries
            .filter((entry) => entry.dirty)
            .map((entry) => (
              <section
                key={entry.key}
                aria-label={t.t('reg.draftPending')}
                style={{
                  margin: '12px 16px',
                  padding: 12,
                  border: '1px solid var(--line-soft)',
                  borderRadius: 16,
                  background: 'var(--bg)',
                }}
              >
                <p>{t.t('reg.draftPending')}</p>
                <SolBtn
                  onClick={() => {
                    navigate('registro', entry.opts);
                    const nextKey = historyKeys.current[historyKeys.current.length - 1];
                    if (nextKey)
                      setRegistroEntries((entries) =>
                        entries.map((item) =>
                          item.key === entry.key ? { ...item, historyKey: nextKey } : item,
                        ),
                      );
                  }}
                >
                  {t.t('reg.resumeDraft')}
                </SolBtn>
                <SolBtn kind="ghost" onClick={() => setPendingDraftDiscard(entry.key)}>
                  {t.t('reg.discardDraft')}
                </SolBtn>
              </section>
            ))}
        {pendingDraftDiscard &&
          currentRegistroEntries.some((entry) => entry.key === pendingDraftDiscard) && (
            <SolDialog
              icon="trash"
              kind="bad"
              manageFocus
              title={t.t('reg.discardDraftTitle')}
              text={t.t('reg.discardDraftText')}
              onClose={() => setPendingDraftDiscard(null)}
              actions={
                <>
                  <SolBtn
                    kind="bad"
                    onClick={() => {
                      setRegistroEntries((entries) =>
                        entries.filter((entry) => entry.key !== pendingDraftDiscard),
                      );
                      setPendingDraftDiscard(null);
                    }}
                  >
                    {t.t('reg.discardDraft')}
                  </SolBtn>
                  <SolBtn kind="ghost" onClick={() => setPendingDraftDiscard(null)}>
                    {t.t('common.cancel')}
                  </SolBtn>
                </>
              }
            />
          )}
        {loadingData && <LoadingScreen t={t} />}
        {!loadingData && route === 'calendario' && (
          <CalendarioScreen
            onNavigate={navigate}
            viewPeriod={visibleCalendarPeriod}
            onPeriodChange={setCalendarPeriod}
            institutionFilter={calendarInstitutionFilter}
            onInstitutionFilterChange={setCalendarInstitutionFilter}
            openDay={noticeDay?.owner === owner ? noticeDay.date : null}
            onDayOpened={() => setNoticeDay(null)}
            isSessionCurrent={isSessionCurrent}
            undoSession={{
              moved: activeMoved,
              deleted: activeDeleted,
              setMoved: setSessionMoved,
              clearMoved: clearSessionMoved,
              setDeleted: setSessionDeleted,
              clearDeleted: clearSessionDeleted,
            }}
          />
        )}
        {!loadingData && route === 'resumen' && <ResumenScreen onNavigate={navigate} />}
        {!loadingData && (route === 'finanzas' || route === 'guardias') && (
          <FinanzasScreen
            key={route}
            activeLens={route}
            initialPeriodFilter={navOpts.periodFilter}
            onNavigate={navigate}
          />
        )}
        {!loadingData && route === 'lote' && (
          <LoteScreen batchKey={navOpts.batchKey} onNavigate={navigate} />
        )}
        {route === 'equipos' && (
          <EquiposScreen
            key={auth.user?.id ?? 'guest'}
            previewOnly={!showingInvite && (!equiposV2Enabled || !auth.configured)}
            inviteUnavailable={!equiposV2Enabled || (!auth.configured && !auth.loading)}
            inviteToken={invite}
            target={navOpts.notice ?? null}
            onOpenAccount={
              equiposV2Enabled && auth.configured && !auth.loading
                ? () => {
                    if (invite) markInviteAuthReturn(invite);
                    navigate('entrar', { returnTo: 'equipos' });
                  }
                : undefined
            }
            onInviteHandled={() => {
              if (invite !== null) clearPendingInvite(invite);
              setInviteIntent((current) => (current === inviteIntent ? null : current));
            }}
          />
        )}
        {!loadingData && route === 'perfil' && (
          <PerfilScreen onNavigate={navigate} onOpenGestureDemo={() => setDemoReplayOpen(true)} />
        )}
        {!loadingData && route === 'institucion' && (
          <InstitucionScreen
            institutionId={navOpts.institutionId}
            onNavigate={(next, opts) => navigate(next === 'perfil' ? institutionBack : next, opts)}
          />
        )}
        {!loadingData && route === 'institucion-informe' && (
          <InstitucionInformeScreen
            institutionId={navOpts.institutionId}
            onBack={() => navigate('institucion', { institutionId: navOpts.institutionId })}
          />
        )}
        {!loadingData && route === 'editar-perfil' && (
          <EditarPerfilScreen onBack={() => navigate('perfil')} />
        )}
        {route === 'copia' && <CopiaSeguridadScreen onBack={() => navigate('ajustes')} />}
        {route === 'borrar-cuenta' && (
          <BorrarCuentaScreen
            onBack={() => navigate('ajustes')}
            onWiped={() => navigate('calendario')}
          />
        )}
        {route === 'cambiar-clave' && auth.user && (
          <CuentaCambiarClaveScreen
            onBack={() => navigate('ajustes')}
            onForgot={(email) => navigate('recuperar', { email })}
          />
        )}
        {route === 'ajustes' && <AjustesScreen onNavigate={(next) => navigate(next)} />}
        {route === 'plan' && <PersonalPlanScreen onBack={() => navigate('ajustes')} />}
        {route === 'sobre' && <SobreScreen onBack={() => navigate('ajustes')} />}
        {!loadingData && route === 'feriados' && (
          <FeriadosScreen onBack={() => navigate('ajustes')} />
        )}
        {route === 'papelera' && (
          <PapeleraScreen
            onBack={() =>
              navOpts.returnTo && isCobroNoticeRoute(navOpts.returnTo)
                ? navigate(navOpts.returnTo, { batchKey: navOpts.batchKey })
                : navigate('ajustes')
            }
          />
        )}
        {state.ready && isCobroNoticeRoute(route) && (
          <CobroConflictToast
            key={owner}
            owner={owner}
            waitForGuardiaNotice={route === 'calendario'}
            onView={() =>
              navigate('papelera', {
                returnTo: route,
                batchKey: route === 'lote' ? navOpts.batchKey : undefined,
              })
            }
          />
        )}
        {!loadingData && route === 'recalculacao' && (
          <RecalculacaoScreen
            institutionId={navOpts.institutionId as string}
            period={navOpts.period as Period}
            onNavigate={navigate}
          />
        )}
        {route === 'entrar' && (
          <CuentaEntrarScreen
            initialEmail={navOpts.email}
            initialCreateAccount={navOpts.createAccount}
            onBack={() =>
              navigate(
                navOpts.returnTo === 'onboarding' || navOpts.returnTo === 'equipos'
                  ? accountBack
                  : 'ajustes',
              )
            }
            onSignedIn={() => navigate(accountBack)}
            onForgot={(email) => navigate('recuperar', { email, returnTo: navOpts.returnTo })}
            onConfirmationRequired={(email) =>
              navigate('confirmar', { email, returnTo: navOpts.returnTo, createAccount: true })
            }
          />
        )}
        {route === 'recuperar' && (
          <CuentaRecuperarScreen
            initialEmail={navOpts.email}
            onBack={() => navigate('entrar', { email: navOpts.email, returnTo: navOpts.returnTo })}
            onSent={(email) =>
              navigate('confirmar', {
                email,
                returnTo: navOpts.returnTo ?? 'recuperar',
                recovery: true,
              })
            }
          />
        )}
        {route === 'confirmar' && (
          <CuentaConfirmarScreen
            email={navOpts.email}
            recovery={navOpts.recovery || navOpts.returnTo === 'recuperar'}
            onSignIn={() =>
              navigate('entrar', {
                email: navOpts.email,
                returnTo: navOpts.returnTo ?? 'onboarding',
              })
            }
            onBack={() => {
              if (navOpts.recovery || navOpts.returnTo === 'recuperar') {
                navigate('recuperar', { email: navOpts.email, returnTo: navOpts.returnTo });
              } else if (navOpts.returnTo === 'onboarding') {
                navigate('calendario');
              } else if (navOpts.returnTo === 'equipos') {
                navigate('equipos');
              } else {
                navigate('entrar', { email: navOpts.email, returnTo: navOpts.returnTo });
              }
            }}
            onChangeEmail={() => {
              if (navOpts.createAccount) {
                navigate('entrar', {
                  email: navOpts.email,
                  returnTo: navOpts.returnTo,
                  createAccount: true,
                });
              } else if (navOpts.recovery || navOpts.returnTo === 'recuperar') {
                navigate('recuperar', { email: navOpts.email, returnTo: navOpts.returnTo });
              } else if (navOpts.returnTo === 'onboarding') {
                navigate('calendario');
              } else {
                navigate('entrar', { email: navOpts.email, returnTo: navOpts.returnTo });
              }
            }}
          />
        )}
        {route === 'registro' && (
          <>
            {desktop && (
              <CalendarioScreen
                onNavigate={navigate}
                viewPeriod={visibleCalendarPeriod}
                onPeriodChange={setCalendarPeriod}
                institutionFilter={calendarInstitutionFilter}
                onInstitutionFilterChange={setCalendarInstitutionFilter}
                isSessionCurrent={isSessionCurrent}
                undoSession={{
                  moved: activeMoved,
                  deleted: activeDeleted,
                  setMoved: setSessionMoved,
                  clearMoved: clearSessionMoved,
                  setDeleted: setSessionDeleted,
                  clearDeleted: clearSessionDeleted,
                }}
              />
            )}
          </>
        )}
        {displayedRegistroEntries.map((entry) => (
          <div key={entry.key} hidden={entry.historyKey !== registroKey}>
            <RegistroScreen
              active={entry.historyKey === registroKey}
              onDirtyChange={(dirty) =>
                setRegistroEntries((entries) =>
                  entries.some((item) => item.key === entry.key && item.dirty !== dirty)
                    ? entries.map((item) => (item.key === entry.key ? { ...item, dirty } : item))
                    : entries,
                )
              }
              isSessionCurrent={isSessionCurrent}
              initialDate={entry.opts.date}
              automaticDate={entry.opts.automaticDate ?? !entry.opts.date}
              initialDates={entry.opts.dates}
              editGuardiaId={entry.opts.editId}
              duplicateFromId={entry.opts.duplicateId}
              initialBlockMode={entry.opts.blockMode}
              onComplete={() =>
                setRegistroEntries((entries) => entries.filter((item) => item.key !== entry.key))
              }
              onNavigate={(next) => navigate(next)}
            />
          </div>
        ))}
        {!loadingData && route === 'guardia' && (
          <GuardiaDetalleScreen
            isSessionCurrent={isSessionCurrent}
            guardiaId={navOpts.guardiaId}
            onBack={() =>
              navOpts.returnTo && navOpts.returnTo !== 'onboarding'
                ? navigate(navOpts.returnTo, { batchKey: navOpts.batchKey })
                : navigate('calendario')
            }
            onNavigate={(next, opts) => navigate(next, opts)}
          />
        )}
        {route === 'calendario' &&
          state.ready &&
          iosTipEligible &&
          !state.prefs.installTipDismissed &&
          !demoOpen && (
            <InstalarIphoneSheet
              t={t}
              onDismiss={() => void store.savePrefs({ installTipDismissed: true })}
            />
          )}
        {offerWidget && widgetPin?.count === 0 && route === 'calendario' && !demoOpen && (
          <WidgetOfferSheet
            onClose={() => void store.savePrefs({ widgetOfferDone: true }).catch(() => {})}
          />
        )}
        <PdfReadySheet t={t} />
        {demoOpen && (
          <GestureDemoOverlay
            key={owner}
            t={t}
            mode={demoReplayOpen ? 'replay' : 'onboarding'}
            onClose={closeGestureDemo}
            onComplete={closeGestureDemo}
          />
        )}
      </AppShell>
    </NoticesProvider>
  );
}

function RecoveryGate() {
  const { auth } = useSun();
  return <RecoveryGateForAccount key={auth.user?.id ?? 'guest'} />;
}

function RecoveryGateForAccount() {
  const [open, setOpen] = useState(true);
  return open ? <LegacyRecovery onClose={() => setOpen(false)} /> : null;
}

function SwUpdateGate({ t: overrideT }: { t?: Translator }) {
  const { state } = useSun();
  const swState = useSyncExternalStore(
    swUpdater.subscribe,
    swUpdater.getSnapshot,
    swUpdater.getSnapshot,
  );
  return (
    <SwUpdateBanner
      state={swState}
      t={overrideT ?? state.t}
      onUpdate={() => {
        swUpdater.applyUpdate();
      }}
      onDismiss={() => {
        swUpdater.dismiss();
      }}
    />
  );
}

function PostCommitRecoveryGate() {
  const { state, store } = useSun();
  const [retrying, setRetrying] = useState(false);
  if (!state.postCommitRefreshFailed || typeof document === 'undefined') return null;
  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await store.refresh();
    } catch {
      // Keep the warning visible until a full refresh succeeds.
    } finally {
      setRetrying(false);
    }
  };
  return createPortal(
    <SolSheet
      draggableLabels={sheetDragLabels(state.t)}
      compactDrag
      label={state.t.t('localRefresh.title')}
      manageFocus
    >
      <h2>{state.t.t('localRefresh.title')}</h2>
      <p>{state.t.t('localRefresh.description')}</p>
      <SolBtn disabled={retrying} onClick={() => void retry()}>
        {retrying ? state.t.t('localRefresh.retrying') : state.t.t('localRefresh.retry')}
      </SolBtn>
    </SolSheet>,
    document.body,
  );
}

export function SunApp({
  initialRoute,
  initialEquiposInvite,
  t,
  store,
  auth,
  remote,
}: {
  initialRoute?: AppRoute;
  initialEquiposInvite?: InviteIntent | null;
  t?: Translator;
  store?: SunStore;
  auth?: AuthController;
  remote?: RemoteStore | null;
}) {
  const [guestMigrationMessage, setGuestMigrationMessage] = useState('');
  useEffect(() => {
    if (!guestMigrationMessage) return;
    const clearMessage = () => setGuestMigrationMessage('');
    window.addEventListener('pointerdown', clearMessage, { once: true });
    window.addEventListener('keydown', clearMessage, { once: true });
    window.addEventListener('click', clearMessage, { once: true });
    return () => {
      window.removeEventListener('pointerdown', clearMessage);
      window.removeEventListener('keydown', clearMessage);
      window.removeEventListener('click', clearMessage);
    };
  }, [guestMigrationMessage]);

  return (
    <SunProvider store={store} auth={auth} remote={remote}>
      <SignOutNotSavedNotice t={t} />
      <SunShellRouter
        initialRoute={initialRoute}
        initialEquiposInvite={initialEquiposInvite}
        t={t}
        onGuestMigrationDone={setGuestMigrationMessage}
      />
      <span className="sol-visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {guestMigrationMessage}
      </span>
      <RecoveryGate />
      <SwUpdateGate t={t} />
      <PostCommitRecoveryGate />
      <ReminderScheduler />
      <WidgetSync />
      <PersonalPlanSync />
      <TeamPushOwner />
    </SunProvider>
  );
}

export function App(props: {
  initialRoute?: AppRoute;
  initialEquiposInvite?: InviteIntent | null;
}) {
  return <SunApp {...props} />;
}
