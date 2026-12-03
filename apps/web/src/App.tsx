import { useEffect, useState } from 'react';
import type { IsoDate } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { AppShell } from './components/AppShell';
import { LegacyRecovery } from './components/LegacyRecovery';
import { InstalarIphoneSheet, isIosSafariNotStandalone } from './components/InstalarIphoneSheet';
import { SolSheet } from './components/Overlays';
import { LoadingScreen, OfflineBanner, SyncErrorCard } from './components/SyncStates';
import { SunProvider, useSun } from './data/SunContext';
import { initialsFrom } from './ui/names';
import { useDesktop } from './ui/useDesktop';
import { useOnline } from './ui/useOnline';
import type { SunStore } from './data/store';
import { parseHashRoute, routeHref, type AppRoute } from './routes';
import { AjustesScreen } from './screens/AjustesScreen';
import { CalendarioScreen } from './screens/CalendarioScreen';
import {
  CuentaConfirmarScreen,
  CuentaEntrarScreen,
  CuentaErrorEnlaceScreen,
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
import { FinanzasScreen } from './screens/FinanzasScreen';
import { GuardiaDetalleScreen } from './screens/GuardiaDetalleScreen';
import { InstitucionScreen } from './screens/InstitucionScreen';
import { LoteScreen } from './screens/LoteScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { PapeleraScreen } from './screens/PapeleraScreen';
import { PerfilScreen } from './screens/PerfilScreen';
import { RegistroScreen } from './screens/RegistroScreen';
import { ResumenScreen } from './screens/ResumenScreen';

interface NavOpts {
  date?: IsoDate;
  editId?: string | null;
  duplicateId?: string | null;
  guardiaId?: string | null;
  blockMode?: 'diurna' | 'nocturna' | '24h';
  institutionId?: string | null;
  batchKey?: string | null;
  email?: string;
  createAccount?: boolean;
  returnTo?: AppRoute | 'onboarding';
}

function SunShellRouter({
  initialRoute,
  t: overrideT,
}: {
  initialRoute?: AppRoute;
  t?: Translator;
}) {
  const { state, store, auth, sync } = useSun();
  const t = overrideT ?? state.t;
  const online = useOnline();
  const desktop = useDesktop();
  const [iosTipEligible] = useState(() => isIosSafariNotStandalone());
  const [syncErrorOpen, setSyncErrorOpen] = useState(false);

  const [route, setRoute] = useState<AppRoute>(() => {
    if (initialRoute) return initialRoute;
    if (typeof window !== 'undefined') return parseHashRoute(window.location.hash);
    return 'calendario';
  });
  const [navOpts, setNavOpts] = useState<NavOpts>({});

  useEffect(() => {
    const onHash = () => setRoute(parseHashRoute(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const mode = state.prefs.theme;
    if (mode === 'oscuro') {
      root.dataset.theme = 'dark';
    } else if (mode === 'claro') {
      root.dataset.theme = 'light';
    } else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      root.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
    }
  }, [state.prefs.theme]);

  const navigate = (next: AppRoute, opts: NavOpts = {}) => {
    setNavOpts(opts);
    setRoute(next);
    if (typeof window !== 'undefined' && window.location.hash !== routeHref(next)) {
      window.location.hash = routeHref(next);
    }
  };

  const syncStatus =
    sync.status === 'syncing'
      ? t.t('sync.syncing')
      : state.pendingChanges > 0
        ? t.t('sync.pending', { count: state.pendingChanges })
        : auth.user && sync.status === 'synced'
          ? t.t('sync.cloudSynced')
          : t.t('sync.localOnly');

  const isAccountRoute = route === 'entrar' || route === 'recuperar' || route === 'confirmar';

  const needsOnboarding =
    !auth.user &&
    !auth.loading &&
    state.ready &&
    !state.prefs.onboardingDone &&
    state.institutions.length === 0 &&
    state.guardias.length === 0;
  const [onboardingFlow, setOnboardingFlow] = useState(false);
  const [deferredSignup, setDeferredSignup] = useState<string | null>(null);

  useEffect(() => {
    if (needsOnboarding) setOnboardingFlow(true);
  }, [needsOnboarding]);

  const signupAccount = auth.user?.signupOnboarding ? auth.user.id : null;
  const hasGuardiaHistory = state.guardias.length > 0 || state.deletedGuardias.length > 0;
  useEffect(() => {
    if (!signupAccount || !state.ready || !hasGuardiaHistory || state.signupProgress === 'done')
      return;
    void store.saveSignupProgress('done').catch(() => {});
  }, [signupAccount, state.ready, state.signupProgress, hasGuardiaHistory, store]);

  if (auth.recovering) {
    return (
      <CuentaNuevaClaveScreen
        onSaved={() => navigate('calendario')}
        onCanceled={() => navigate('entrar')}
      />
    );
  }

  if (auth.callbackError) {
    return (
      <CuentaErrorEnlaceScreen
        onBack={() => {
          auth.dismissCallbackError();
          if (!isAccountRoute) navigate('entrar');
        }}
        onRecover={() => {
          auth.dismissCallbackError();
          navigate('recuperar', { email: navOpts.email, returnTo: navOpts.returnTo });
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
      navigate('calendario');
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
        onDone={() => navigate('calendario')}
        onExitSignup={deferSignup}
        onFinishSignup={async () => {
          await store.saveSignupProgress('done');
          navigate('calendario');
        }}
      />
    );
  }

  if (!auth.user && !auth.loading && (needsOnboarding || onboardingFlow) && !isAccountRoute) {
    return (
      <OnboardingScreen
        initialStep={1}
        onDone={() => {
          setOnboardingFlow(false);
          navigate('calendario');
        }}
        onOpenAccount={(r, email) =>
          navigate(r, { email, returnTo: 'onboarding', createAccount: r === 'confirmar' })
        }
      />
    );
  }

  return (
    <AppShell
      route={route}
      onNavigate={(next) => navigate(next)}
      t={t}
      userName={state.profile?.displayName ?? undefined}
      userInitials={initialsFrom(state.profile?.displayName)}
      syncStatus={syncStatus}
    >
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
        <SolSheet gap={8} onClose={() => setSyncErrorOpen(false)} label={t.t('syncErr.title')}>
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
      {typeof window !== 'undefined' && !state.ready && route === 'calendario' ? (
        <LoadingScreen t={t} />
      ) : (
        route === 'calendario' && <CalendarioScreen onNavigate={navigate} />
      )}
      {route === 'resumen' && <ResumenScreen onNavigate={navigate} />}
      {(route === 'finanzas' || route === 'guardias') && (
        <FinanzasScreen key={route} activeLens={route} onNavigate={navigate} />
      )}
      {route === 'lote' && <LoteScreen batchKey={navOpts.batchKey} onNavigate={navigate} />}
      {route === 'equipos' && <EquiposScreen />}
      {route === 'perfil' && <PerfilScreen onNavigate={navigate} />}
      {route === 'institucion' && (
        <InstitucionScreen
          institutionId={navOpts.institutionId}
          onNavigate={(next, opts) => navigate(next, opts)}
        />
      )}
      {route === 'institucion-informe' && (
        <InstitucionInformeScreen
          institutionId={navOpts.institutionId}
          onBack={() => navigate('institucion', { institutionId: navOpts.institutionId })}
        />
      )}
      {route === 'editar-perfil' && <EditarPerfilScreen onBack={() => navigate('perfil')} />}
      {route === 'copia' && <CopiaSeguridadScreen onBack={() => navigate('ajustes')} />}
      {route === 'borrar-cuenta' && (
        <BorrarCuentaScreen
          onBack={() => navigate('ajustes')}
          onWiped={() => navigate('calendario')}
        />
      )}
      {route === 'ajustes' && <AjustesScreen onNavigate={(next) => navigate(next)} />}
      {route === 'papelera' && <PapeleraScreen onBack={() => navigate('ajustes')} />}
      {route === 'entrar' && (
        <CuentaEntrarScreen
          initialEmail={navOpts.email}
          initialCreateAccount={navOpts.createAccount}
          onBack={() => navigate(navOpts.returnTo === 'onboarding' ? 'calendario' : 'ajustes')}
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
          onSent={(email) => navigate('confirmar', { email, returnTo: 'recuperar' })}
        />
      )}
      {route === 'confirmar' && (
        <CuentaConfirmarScreen
          email={navOpts.email}
          recovery={navOpts.returnTo === 'recuperar'}
          onBack={() => {
            if (navOpts.returnTo === 'recuperar') {
              navigate('recuperar', { email: navOpts.email });
            } else if (navOpts.returnTo === 'onboarding') {
              navigate('calendario');
            } else {
              navigate('entrar', { email: navOpts.email });
            }
          }}
          onChangeEmail={() => {
            if (navOpts.createAccount) {
              navigate('entrar', {
                email: navOpts.email,
                returnTo: navOpts.returnTo,
                createAccount: true,
              });
            } else if (navOpts.returnTo === 'recuperar') {
              navigate('recuperar', { email: navOpts.email });
            } else if (navOpts.returnTo === 'onboarding') {
              navigate('calendario');
            } else {
              navigate('entrar', { email: navOpts.email });
            }
          }}
        />
      )}
      {route === 'registro' && (
        <>
          {desktop && <CalendarioScreen onNavigate={navigate} />}
          <RegistroScreen
            initialDate={navOpts.date}
            editGuardiaId={navOpts.editId}
            duplicateFromId={navOpts.duplicateId}
            initialBlockMode={navOpts.blockMode}
            onNavigate={(next) => navigate(next)}
          />
        </>
      )}
      {route === 'guardia' && (
        <GuardiaDetalleScreen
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
        !state.prefs.installTipDismissed && (
          <InstalarIphoneSheet
            t={t}
            onDismiss={() => void store.savePrefs({ installTipDismissed: true })}
          />
        )}
    </AppShell>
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

export function SunApp({
  initialRoute,
  t,
  store,
}: {
  initialRoute?: AppRoute;
  t?: Translator;
  store?: SunStore;
}) {
  return (
    <SunProvider store={store}>
      <SunShellRouter initialRoute={initialRoute} t={t} />
      <RecoveryGate />
    </SunProvider>
  );
}

export function App() {
  return <SunApp />;
}
