import { Capacitor } from '@capacitor/core';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useSun } from '../data/SunContext';
import { DISPLAY, Rich, SolBtn, SolField, SolIcon, SolLink, SolNote } from '../components/Overlays';
import { LegalNote } from '../components/LegalNote';
import { GoogleSignIn } from '../components/GoogleSignIn';
import { AccountCard, AccountDeck, AccountSun, type SunMood } from '../entrada/AccountScene';
import { useDirtyForm } from '../pwa/swUpdate';
import { CURRENT_PASSWORD_REQUIRED } from '../data/auth';
import { SunAuth, isAndroidApp } from '../data/authCallback';
import { authFailureText, isEmailNotConfirmed, webmailFor } from '../ui/authMessages';
import { circleBtn } from '../ui/sol';
import { KEYBOARD_STEP, keyboardScrollDelta, VISIBLE_MARGIN } from '../ui/keyboardScroll';
import { syncStatusBarWithTheme } from '../theme';

const pageStyle: CSSProperties = {
  position: 'relative',
  // The fullscreen shell already pads for both system bars.
  minHeight: 'calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
  boxSizing: 'border-box',
  color: 'var(--ink)',
  fontFamily: 'Manrope, system-ui, sans-serif',
  display: 'flex',
  flexDirection: 'column',
  maxWidth: 540,
  margin: '0 auto',
};

const footerStyle: CSSProperties = {
  margin: 'auto 22px 0px',
  paddingTop: 22,
  paddingBottom: 22,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  alignItems: 'stretch',
};

/**
 * Extra room under the page with the keyboard open. Chrome's password bar sits over the top of
 * the keyboard without the page being told its height; in the app installed from Chrome it
 * covered almost half of Entrar (Questão, 24/12). With this room the person can scroll the
 * button above the bar.
 */
const PASSWORD_BAR_ROOM = 56;

function scrollerOf(element: HTMLElement): Element {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Phone keyboard over the sign-in form. What matters, in this order:
 * - the field being typed in always shows;
 * - the main button comes up with it only when both fit in what the keyboard leaves;
 * - the person can scroll freely: the page only moves when a field takes focus or the keyboard
 *   opens, closes or changes size, never on Chrome's own panning, on scrolling or on each key.
 * In Chrome the keyboard covers the page without making it shorter, so the page gets room under
 * it (the returned inset, plus room for Chrome's password bar); in the Android app the page itself
 * gets shorter and needs no room.
 */
function useFieldAboveKeyboard(
  page: RefObject<HTMLElement | null>,
  button: RefObject<HTMLElement | null>,
): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    let settledHeight = viewport.height;
    // Set when the person scrolls by hand; small changes of the visible area then leave the page
    // where they put it. A new focus or a keyboard change clears it.
    let movedByHand = false;
    const typingField = (): HTMLElement | null => {
      const active = document.activeElement;
      return active instanceof HTMLElement &&
        page.current?.contains(active) &&
        active.matches('input')
        ? active
        : null;
    };
    const reveal = (onlyIfHidden: boolean) => {
      const field = typingField();
      if (!field) return;
      const fieldRect = field.getBoundingClientRect();
      const visibleTop = viewport.offsetTop;
      const visibleBottom = viewport.offsetTop + viewport.height;
      if (
        onlyIfHidden &&
        fieldRect.top >= visibleTop + VISIBLE_MARGIN &&
        fieldRect.bottom <= visibleBottom - VISIBLE_MARGIN
      ) {
        return;
      }
      const target = button.current?.querySelector('button[type=submit]') ?? button.current;
      const delta = keyboardScrollDelta({
        fieldTop: fieldRect.top,
        fieldBottom: fieldRect.bottom,
        // A small change only brings the field back; the button waits for the next focus.
        buttonBottom: target && !onlyIfHidden ? target.getBoundingClientRect().bottom : null,
        visibleTop,
        visibleBottom,
      });
      if (Math.abs(delta) < 1) return;
      const scroller = scrollerOf(field);
      if (scroller === document.scrollingElement || scroller === document.documentElement) {
        window.scrollBy(0, delta);
      } else {
        scroller.scrollTop += delta;
      }
    };
    // Two frames: the room under the page is laid out before measuring.
    const revealSoon = (onlyIfHidden = false) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => reveal(onlyIfHidden));
      });
    };
    const updateInset = () => {
      const covered = Math.max(0, window.innerHeight - viewport.height);
      const next = typingField() && covered > 80 ? Math.round(covered) + PASSWORD_BAR_ROOM : 0;
      setInset((previous) => (previous === next ? previous : next));
    };
    const onResize = () => {
      updateInset();
      if (!typingField()) return;
      if (Math.abs(viewport.height - settledHeight) < KEYBOARD_STEP) {
        // Address bar or a keyboard strip (suggestions) coming and going: bring the field back
        // only if it ended up hidden and the person has not scrolled the page themselves.
        if (!movedByHand) revealSoon(true);
        return;
      }
      settledHeight = viewport.height;
      movedByHand = false;
      revealSoon();
    };
    const onFocus = () => {
      updateInset();
      settledHeight = viewport.height;
      movedByHand = false;
      if (typingField()) revealSoon();
    };
    const onHand = () => {
      if (typingField()) movedByHand = true;
    };
    viewport.addEventListener('resize', onResize);
    document.addEventListener('focusin', onFocus);
    window.addEventListener('touchmove', onHand, { passive: true });
    window.addEventListener('wheel', onHand, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', onResize);
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener('touchmove', onHand);
      window.removeEventListener('wheel', onHand);
    };
  }, [page, button]);
  return inset;
}

/**
 * A tap on the buttons under the fields would first move focus off the field: the keyboard closes,
 * the page shifts and the tap lands on nothing, so the first tap on Entrar only closed the
 * keyboard. Keeping focus on the field lets that first tap send.
 */
function keepFieldFocus(event: ReactMouseEvent) {
  const active = document.activeElement;
  if (active?.matches('input') && event.currentTarget.closest('form')?.contains(active)) {
    event.preventDefault();
  }
}

function CuentaHeader({
  backLabel,
  onBack,
  children,
}: {
  backLabel: string;
  onBack: () => void;
  children?: ReactNode;
}) {
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;

    const themeObserver = new MutationObserver(syncStatusBarWithTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    syncStatusBarWithTheme();
    // No reset on the way out: the status bar keeps following Sun's theme, not the phone's.
    return () => themeObserver.disconnect();
  }, []);

  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: '16px 16px 0px',
      }}
    >
      <button type="button" aria-label={backLabel} onClick={onBack} style={circleBtn}>
        <SolIcon name="back" size={20} sw={2.2} />
      </button>
      {children ?? <span style={{ width: 44 }} />}
    </header>
  );
}

function CuentaSoonNote({ text }: { text: string }) {
  return (
    <div role="status">
      <SolNote
        icon="cloud"
        bg="var(--sol-bg)"
        color="var(--sol-ink-badge)"
        icol="var(--sol-ink-badge)"
      >
        {text}
      </SolNote>
    </div>
  );
}

function TitleBlock({
  title,
  lead,
  padding = '24px 22px 0px',
  center = false,
  headingRef,
  guestMigrationFocus = false,
}: {
  title: string;
  lead: ReactNode;
  padding?: string;
  center?: boolean;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  guestMigrationFocus?: boolean;
}) {
  return (
    <section
      style={{
        padding,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        textAlign: center ? 'center' : undefined,
      }}
    >
      <h1
        ref={headingRef}
        tabIndex={headingRef ? -1 : undefined}
        data-guest-migration-focus={guestMigrationFocus ? 'entrar' : undefined}
        style={{
          margin: 0,
          ...DISPLAY,
          fontSize: 30,
          fontWeight: 800,
          letterSpacing: -1.1,
          lineHeight: 1.05,
        }}
      >
        {title}
      </h1>
      <p
        style={{
          margin: 0,
          fontSize: 14.5,
          fontWeight: 600,
          lineHeight: 1.5,
          color: 'var(--ink-2)',
        }}
      >
        {lead}
      </p>
    </section>
  );
}

const eyeButtonStyle: CSSProperties = {
  border: 'none',
  background: 'transparent',
  padding: 10,
  margin: -10,
  display: 'inline-flex',
  color: 'var(--muted)',
};

function ShowPasswordButton({
  shown,
  onToggle,
  labels,
}: {
  shown: boolean;
  onToggle: () => void;
  labels: { show: string; hide: string };
}) {
  return (
    <button
      type="button"
      aria-label={shown ? labels.hide : labels.show}
      onClick={onToggle}
      // Pressing it must not take the focus from the password field: in Chrome on Android
      // that closes the keyboard in the middle of typing.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      style={{ ...eyeButtonStyle, color: shown ? 'var(--ink)' : 'var(--muted)' }}
    >
      <SolIcon name={shown ? 'eyeOff' : 'eye'} size={20} sw={2} />
    </button>
  );
}

/** Ref 16 (`16-cuenta-entrar.html`): sign-in screen with email and password. */
export function CuentaEntrarScreen({
  initialEmail = '',
  initialCreateAccount = false,
  onBack,
  onSignedIn = onBack,
  onForgot,
  onConfirmationRequired,
}: {
  initialEmail?: string;
  initialCreateAccount?: boolean;
  onBack: () => void;
  /** Where to go once the account is open; the back button by default. */
  onSignedIn?: () => void;
  onForgot: (email: string) => void;
  onConfirmationRequired: (email: string) => void;
}) {
  const { state, auth } = useSun();
  const { t } = state;

  const [initialEmailState] = useState(() => initialEmail || state.prefs.email);
  const [email, setEmail] = useState(initialEmailState);
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(initialCreateAccount);
  const fieldsRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const pageRef = useRef<HTMLFormElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useFieldAboveKeyboard(pageRef, footerRef);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const focusAfterSwitch = useRef(false);
  const [soon, setSoon] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState<'email' | 'password' | null>(null);
  const mood: SunMood = busy ? 'busy' : typing === 'password' && !showPwd ? 'hide' : 'idle';

  useDirtyForm(email !== initialEmailState || password.length > 0);

  useEffect(() => {
    if (auth.user) onSignedIn();
  }, [auth.user, onSignedIn]);

  useEffect(() => {
    if (focusAfterSwitch.current) {
      fieldsRef.current?.querySelector<HTMLInputElement>('input[type=email]')?.focus();
      focusAfterSwitch.current = false;
    }
  }, [creatingAccount]);

  const switchMode = (next: 0 | 1) => {
    // Someone already typing goes on typing; a swipe alone does not open the phone's keyboard.
    focusAfterSwitch.current = Boolean(
      document.activeElement?.matches('input') && pageRef.current?.contains(document.activeElement),
    );
    setTyping(null);
    setCreatingAccount(next === 1);
    setPassword('');
    setShowPwd(false);
    setSoon(false);
    setAuthError(null);
  };

  const handleSubmit = async () => {
    if (busy) return;
    if (!auth.configured) {
      setSoon(true);
      return;
    }
    const clean = email.trim();
    if (!clean.includes('@') || !clean.includes('.')) {
      setAuthError(t.t('cuenta.emailInvalid'));
      return;
    }
    if (!password || (creatingAccount && password.length < 8)) {
      setAuthError(t.t(creatingAccount ? 'cuenta.passwordShort' : 'cuenta.passwordEmpty'));
      return;
    }
    setAuthError(null);
    setBusy(true);
    const attempt = creatingAccount ? 'signUp' : 'signIn';
    try {
      const res = await (creatingAccount
        ? auth.signUpWithEmail(clean, password)
        : auth.signInWithEmail(clean, password));
      if (!res.ok && isEmailNotConfirmed(res.message)) {
        // The password is right and only the link is missing: send a new one and show that step.
        void auth.resendConfirmation(clean).catch(() => {});
        onConfirmationRequired(clean);
      } else if (!res.ok) {
        setAuthError(authFailureText(t, attempt, res.message));
      } else if (creatingAccount && res.needsConfirmation) {
        onConfirmationRequired(clean);
      }
    } catch (err) {
      setAuthError(authFailureText(t, attempt, err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      ref={pageRef}
      noValidate
      className="ent-acc"
      onFocus={(event) => {
        const field = event.target;
        setTyping(
          field instanceof HTMLInputElement
            ? field.type === 'email'
              ? 'email'
              : 'password'
            : null,
        );
      }}
      onBlur={() => setTyping(null)}
      style={{ ...pageStyle, paddingBottom: keyboardInset || undefined }}
      onSubmit={(event) => {
        // Enter on the keyboard sends the form, like tapping Entrar.
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <AccountDeck
        current={creatingAccount ? 1 : 0}
        labels={[t.t('ent.haveAccount'), t.t('ent.newAccount')]}
        groupLabel={t.t('ent.switcher')}
        disabled={busy}
        onChange={switchMode}
        header={(tabs) => (
          <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack}>
            {tabs}
          </CuentaHeader>
        )}
        sun={
          <AccountSun
            mood={mood}
            side={creatingAccount ? 1 : 0}
            gaze={typing === 'email' ? Math.min(1, email.length / 14 - 1) : 0}
          />
        }
      >
        <TitleBlock
          headingRef={headingRef}
          guestMigrationFocus
          title={t.t(creatingAccount ? 'onb.accountTitle' : 'cuenta.loginTitle')}
          lead={t.t(creatingAccount ? 'onb.accountLead' : 'cuenta.loginLead')}
        />

        <section
          ref={fieldsRef}
          style={{ padding: '22px 22px 0px', display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <GoogleSignIn disabled={busy} onStart={() => setAuthError(null)} onError={setAuthError} />
          <SolField
            label={t.t('onb.email')}
            value={email}
            onChange={setEmail}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder={t.t('onb.emailPh')}
          />

          <SolField
            label={t.t('onb.password')}
            value={password}
            onChange={setPassword}
            type={showPwd ? 'text' : 'password'}
            autoComplete={creatingAccount ? 'new-password' : 'current-password'}
            placeholder={t.t(creatingAccount ? 'onb.passwordPh' : 'cuenta.passwordPh')}
            suffix={
              <ShowPasswordButton
                shown={showPwd}
                onToggle={() => setShowPwd((v) => !v)}
                labels={{ show: t.t('cuenta.showPassword'), hide: t.t('cuenta.hidePassword') }}
              />
            }
          />

          {!creatingAccount && (
            <button
              type="button"
              onClick={() => onForgot(email.trim())}
              style={{
                alignSelf: 'flex-end',
                minHeight: 32,
                display: 'flex',
                alignItems: 'center',
                fontSize: 13.5,
                fontWeight: 800,
                color: 'var(--sol-ink)',
                background: 'none',
                border: 'none',
                padding: 0,
                textDecoration: 'underline',
              }}
            >
              {t.t('cuenta.forgotLink')}
            </button>
          )}
        </section>

        {soon && <CuentaSoonNote text={t.t('onb.accountSoon')} />}
        {authError && (
          <div role="alert">
            <SolNote icon="alert" bg="var(--bad-bg)" color="var(--bad-dark)" icol="var(--bad-ink)">
              {authError}
            </SolNote>
          </div>
        )}

        <div ref={footerRef} style={footerStyle} onMouseDown={keepFieldFocus}>
          <SolBtn kind="ink" type="submit" disabled={busy}>
            {t.t(creatingAccount ? 'onb.createAccount' : 'cuenta.loginCta')}
          </SolBtn>
          <LegalNote t={t} />
        </div>
      </AccountDeck>
    </form>
  );
}

/** Ref 17 (`17-cuenta-recuperar.html`): password recovery email screen (visual until F3). */
export function CuentaRecuperarScreen({
  initialEmail = '',
  onBack,
  onSent,
}: {
  initialEmail?: string;
  onBack: () => void;
  onSent: (email: string) => void;
}) {
  const { state, auth } = useSun();
  const { t } = state;

  const [initialEmailState] = useState(() => initialEmail || state.prefs.email);
  const [email, setEmail] = useState(initialEmailState);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pageRef = useRef<HTMLFormElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useFieldAboveKeyboard(pageRef, footerRef);

  useDirtyForm(email !== initialEmailState);

  const handleSend = async () => {
    if (busy) return;
    const clean = email.trim();
    if (!clean.includes('@') || !clean.includes('.')) {
      setError(t.t('cuenta.emailInvalid'));
      return;
    }
    setError(null);
    if (!auth.configured) {
      setError(t.t('onb.accountSoon'));
      return;
    }
    setBusy(true);
    try {
      const res = await auth.resetPassword(clean);
      if (res.ok) onSent(clean);
      else setError(authFailureText(t, 'link', res.message));
    } catch (err) {
      setError(authFailureText(t, 'link', err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      ref={pageRef}
      noValidate
      className="ent-acc"
      style={{ ...pageStyle, paddingBottom: keyboardInset || undefined }}
      onSubmit={(event) => {
        event.preventDefault();
        void handleSend();
      }}
    >
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />
      <AccountSun />
      <AccountCard>
        <section style={{ padding: '26px 22px 0px' }}>
          <span
            style={{
              width: 64,
              height: 64,
              borderRadius: 22,
              background: 'var(--soft)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--ink)',
            }}
          >
            <SolIcon name="key" size={28} sw={2} />
          </span>
        </section>

        <TitleBlock
          title={t.t('cuenta.recoverTitle')}
          lead={t.t('cuenta.recoverLead')}
          padding="18px 22px 0px"
        />

        <section
          style={{ padding: '22px 22px 0px', display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <SolField
            label={t.t('cuenta.recoverEmailLabel')}
            value={email}
            onChange={(v) => {
              setEmail(v);
              if (error) setError(null);
            }}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder={t.t('onb.emailPh')}
            focused
            error={error ?? undefined}
          />
        </section>

        <div ref={footerRef} style={footerStyle} onMouseDown={keepFieldFocus}>
          <SolBtn kind="ink" type="submit" disabled={busy}>
            {t.t('cuenta.sendLink')}
          </SolBtn>
          <SolLink onClick={onBack}>{t.t('cuenta.backToLogin')}</SolLink>
        </div>
      </AccountCard>
    </form>
  );
}

/** The server takes one e-mail per minute for the same address. */
const RESEND_WAIT_SECONDS = 60;

/** Ref 18 (`18-cuenta-confirmar-correo.html`): check-your-email confirmation screen. */
export function CuentaConfirmarScreen({
  email = '',
  recovery = false,
  onBack,
  onChangeEmail,
  onSignIn,
}: {
  email?: string;
  recovery?: boolean;
  onBack: () => void;
  onChangeEmail: () => void;
  /** The link was opened on another device, or the account already existed. */
  onSignIn?: () => void;
}) {
  const { state, auth } = useSun();
  const { t } = state;

  const [seconds, setSeconds] = useState(RESEND_WAIT_SECONDS);
  const [soon, setSoon] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (seconds <= 0) return;
    const id = window.setInterval(() => {
      setSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [seconds]);

  const targetEmail = email.trim() || state.prefs.email;
  const displayEmail = targetEmail || t.t('onb.emailPh');
  useEffect(() => {
    if (auth.user && !recovery) onBack();
  }, [auth.user, recovery, onBack]);
  const canResend = seconds === 0;
  const timeText = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const native = isAndroidApp();
  // In the Android app the button opens the Gmail app; the web page is only for when it cannot.
  const webmail =
    webmailFor(targetEmail) ?? (native ? { name: 'Gmail', url: 'https://mail.google.com/' } : null);
  const openMailApp = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!native || !webmail) return;
    event.preventDefault();
    void SunAuth.openMail().catch(() => window.open(webmail.url, '_blank', 'noopener'));
  };

  const handleResend = async () => {
    setSeconds(RESEND_WAIT_SECONDS);
    setStatusMsg(null);
    if (!auth.configured) {
      setSoon(true);
      return;
    }
    if (!targetEmail.includes('@')) {
      setStatusMsg(t.t('cuenta.emailInvalid'));
      return;
    }
    try {
      const res = await (recovery
        ? auth.resetPassword(targetEmail)
        : auth.resendConfirmation(targetEmail));
      setStatusMsg(res.ok ? t.t('cuenta.resendDone') : authFailureText(t, 'link', res.message));
    } catch (err) {
      setStatusMsg(authFailureText(t, 'link', err instanceof Error ? err.message : ''));
    }
  };

  const handleConfirmCheck = async () => {
    if (!auth.configured) {
      setSoon(true);
      return;
    }
    if (recovery) {
      setStatusMsg(t.t('cuenta.openRecoveryLink'));
      return;
    }
    const u = await auth.refreshUser();
    if (u) {
      onBack();
    } else {
      setStatusMsg(t.t('cuenta.notConfirmedYet'));
    }
  };

  return (
    <div className="ent-acc" style={pageStyle}>
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />
      <AccountSun />
      <AccountCard>
        <section style={{ padding: '26px 22px 0px', display: 'flex', justifyContent: 'center' }}>
          <span
            style={{
              position: 'relative',
              width: 104,
              height: 104,
              borderRadius: '50%',
              background: 'var(--cell)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--ink)',
            }}
          >
            <SolIcon name="mail" size={44} sw={1.8} />
            <span
              style={{
                position: 'absolute',
                right: 0,
                top: 2,
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: 'var(--sol)',
                color: 'var(--on-sol)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 0 5px var(--bg)',
              }}
            >
              <SolIcon name="check" size={18} sw={2.8} />
            </span>
          </span>
        </section>

        <TitleBlock
          title={t.t('cuenta.confirmTitle')}
          lead={
            <Rich
              text={t.t(recovery ? 'cuenta.recoverySentLead' : 'cuenta.confirmLead', {
                email: displayEmail,
              })}
            />
          }
          padding="18px 22px 0px"
          center
        />

        <div
          style={{
            margin: '18px 16px 0px',
            padding: 0,
            borderRadius: 22,
            background: 'var(--cell)',
            overflow: 'hidden',
          }}
        >
          {webmail && (
            <a
              href={webmail.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openMailApp}
              style={{
                minHeight: 56,
                padding: '10px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                borderBottom: '1px solid var(--line-soft)',
                boxSizing: 'border-box',
                textDecoration: 'none',
                color: 'var(--ink)',
              }}
            >
              <SolIcon name="mail" size={20} sw={2} color="var(--ink)" style={{ flexShrink: 0 }} />
              <div
                style={{
                  flex: '1 1 0%',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  minWidth: 0,
                }}
              >
                <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>
                  {t.t('cuenta.openMail')}
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                  {native ? 'Gmail' : webmail.name}
                </span>
              </div>
              <SolIcon name="fwd" size={18} sw={2} color="var(--muted)" style={{ flexShrink: 0 }} />
            </a>
          )}

          <button
            type="button"
            disabled={!canResend}
            onClick={() => void handleResend()}
            style={{
              width: '100%',
              minHeight: 56,
              padding: '10px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              boxSizing: 'border-box',
              border: 'none',
              background: 'transparent',
              textAlign: 'left',
              fontFamily: 'inherit',
              cursor: canResend ? 'pointer' : 'default',
            }}
          >
            <SolIcon
              name="refresh"
              size={20}
              sw={2}
              color={canResend ? 'var(--ink)' : 'var(--muted)'}
              style={{ flexShrink: 0 }}
            />
            <div
              style={{
                flex: '1 1 0%',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                minWidth: 0,
              }}
            >
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: canResend ? 'var(--ink)' : 'var(--muted)',
                }}
              >
                {t.t('cuenta.resend')}
              </span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                {canResend
                  ? t.t('cuenta.resendReady')
                  : t.t('cuenta.resendWait', { time: timeText })}
              </span>
            </div>
          </button>
        </div>

        {soon && <CuentaSoonNote text={t.t('onb.accountSoon')} />}
        {statusMsg && <CuentaSoonNote text={statusMsg} />}
        {!recovery && (
          <p
            style={{
              margin: '14px 22px 0px',
              textAlign: 'center',
              fontSize: 12.5,
              fontWeight: 600,
              lineHeight: 1.45,
              color: 'var(--muted)',
            }}
          >
            {t.t('cuenta.confirmHelp')}
          </p>
        )}

        <div style={footerStyle}>
          <SolBtn kind="ink" onClick={() => void handleConfirmCheck()}>
            {t.t(recovery ? 'cuenta.recoveryOpenedCta' : 'cuenta.confirmedCta')}
          </SolBtn>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: '0 22px',
            }}
          >
            <SolLink onClick={onChangeEmail}>{t.t('cuenta.changeEmail')}</SolLink>
            {!recovery && onSignIn && (
              <SolLink onClick={onSignIn}>{t.t('cuenta.signInInstead')}</SolLink>
            )}
          </div>
        </div>
      </AccountCard>
    </div>
  );
}

export function CuentaNuevaClaveScreen({
  onSaved,
  onCanceled,
}: {
  onSaved: () => void;
  onCanceled: () => void;
}) {
  const {
    state: { t },
    auth,
  } = useSun();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useDirtyForm(password.length > 0 || repeat.length > 0);

  async function save() {
    if (busy) return;
    if (password.length < 8 || password !== repeat) {
      setError(t.t(password.length < 8 ? 'cuenta.passwordShort' : 'cuenta.passwordMismatch'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await auth.updatePassword(password);
      if (result.ok) onSaved();
      else setError(t.t('cuenta.passwordSaveError'));
    } catch {
      setError(t.t('cuenta.passwordSaveError'));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await auth.cancelRecovery();
      if (result.ok) onCanceled();
      else setError(t.t('cuenta.recoveryCancelError'));
    } catch {
      setError(t.t('cuenta.recoveryCancelError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="ent-acc"
      style={pageStyle}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <CuentaHeader backLabel={t.t('nav.back')} onBack={() => void cancel()} />
      <AccountSun />
      <AccountCard>
        <TitleBlock title={t.t('cuenta.newPasswordTitle')} lead={t.t('cuenta.newPasswordLead')} />
        <section
          style={{ padding: '22px 22px 0px', display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <SolField
            label={t.t('cuenta.newPasswordLabel')}
            value={password}
            onChange={setPassword}
            type={showPwd ? 'text' : 'password'}
            autoComplete="new-password"
            hint={t.t('onb.passwordPh')}
            suffix={
              <ShowPasswordButton
                shown={showPwd}
                onToggle={() => setShowPwd((v) => !v)}
                labels={{ show: t.t('cuenta.showPassword'), hide: t.t('cuenta.hidePassword') }}
              />
            }
          />
          <SolField
            label={t.t('cuenta.repeatPassword')}
            value={repeat}
            onChange={setRepeat}
            type={showPwd ? 'text' : 'password'}
            autoComplete="new-password"
          />
          {error && (
            <div role="alert">
              <SolNote
                icon="alert"
                margin="0px"
                bg="var(--bad-bg)"
                color="var(--bad-dark)"
                icol="var(--bad-ink)"
              >
                {error}
              </SolNote>
            </div>
          )}
        </section>
        <div style={footerStyle}>
          <SolBtn type="submit" disabled={busy}>
            {t.t('cuenta.savePassword')}
          </SolBtn>
        </div>
      </AccountCard>
    </form>
  );
}

/**
 * Change the password with the account open (EX-55). The server closes the account on every other
 * device. An account that only enters with Google has no current password, so it is not asked.
 */
export function CuentaCambiarClaveScreen({
  onBack,
  onForgot,
}: {
  onBack: () => void;
  onForgot: (email: string) => void;
}) {
  const {
    state: { t },
    auth,
  } = useSun();
  // Kept as it was on opening: saving gives a Google account its first password.
  const [googleOnly] = useState(() => auth.user?.googleOnly === true);
  const [askCurrent, setAskCurrent] = useState(!googleOnly);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const pageRef = useRef<HTMLFormElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useFieldAboveKeyboard(pageRef, footerRef);

  useDirtyForm(!done && (current.length > 0 || password.length > 0 || repeat.length > 0));

  async function save() {
    if (busy) return;
    const invalid =
      askCurrent && !current
        ? 'cuenta.currentPasswordEmpty'
        : password.length < 8
          ? 'cuenta.passwordShort'
          : password !== repeat
            ? 'cuenta.passwordMismatch'
            : null;
    if (invalid) {
      setError(t.t(invalid));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await auth.changePassword(askCurrent ? current : null, password);
      if (result.ok) {
        setDone(true);
      } else if (result.message === CURRENT_PASSWORD_REQUIRED) {
        setAskCurrent(true);
        setError(t.t('cuenta.currentPasswordEmpty'));
      } else {
        setError(authFailureText(t, 'password', result.message));
      }
    } catch (err) {
      setError(authFailureText(t, 'password', err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="ent-acc" style={pageStyle}>
        <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />
        <AccountSun />
        <AccountCard>
          <div role="status">
            <TitleBlock
              title={t.t('cuenta.passwordChangedTitle')}
              lead={t.t('cuenta.passwordChangedLead')}
            />
          </div>
          <div style={footerStyle}>
            <SolBtn kind="ink" onClick={onBack}>
              {t.t('cuenta.passwordChangedCta')}
            </SolBtn>
          </div>
        </AccountCard>
      </div>
    );
  }

  const eye = (
    <ShowPasswordButton
      shown={showPwd}
      onToggle={() => setShowPwd((v) => !v)}
      labels={{ show: t.t('cuenta.showPassword'), hide: t.t('cuenta.hidePassword') }}
    />
  );
  const email = auth.user?.email ?? '';

  return (
    <form
      ref={pageRef}
      noValidate
      className="ent-acc"
      style={{ ...pageStyle, paddingBottom: keyboardInset || undefined }}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />
      <AccountSun />
      <AccountCard>
        <TitleBlock
          title={t.t(googleOnly ? 'cuenta.createPassword' : 'cuenta.changePassword')}
          lead={t.t(googleOnly ? 'cuenta.createPasswordLead' : 'cuenta.changePasswordLead', {
            email,
          })}
        />
        <section
          style={{ padding: '22px 22px 0px', display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {/* Lets the password manager know which account this is. */}
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          {askCurrent && (
            <>
              <SolField
                label={t.t('cuenta.currentPasswordLabel')}
                value={current}
                onChange={setCurrent}
                type={showPwd ? 'text' : 'password'}
                autoComplete="current-password"
                suffix={eye}
              />
              <SolLink onClick={() => onForgot(email)}>{t.t('cuenta.forgotLink')}</SolLink>
            </>
          )}
          <SolField
            label={t.t('cuenta.newPasswordLabel')}
            value={password}
            onChange={setPassword}
            type={showPwd ? 'text' : 'password'}
            autoComplete="new-password"
            hint={t.t('onb.passwordPh')}
            suffix={askCurrent ? undefined : eye}
          />
          <SolField
            label={t.t('cuenta.repeatPassword')}
            value={repeat}
            onChange={setRepeat}
            type={showPwd ? 'text' : 'password'}
            autoComplete="new-password"
          />
          {error && (
            <div role="alert">
              <SolNote
                icon="alert"
                margin="0px"
                bg="var(--bad-bg)"
                color="var(--bad-dark)"
                icol="var(--bad-ink)"
              >
                {error}
              </SolNote>
            </div>
          )}
        </section>
        <div ref={footerRef} style={footerStyle} onMouseDown={keepFieldFocus}>
          <SolBtn kind="ink" type="submit" disabled={busy}>
            {t.t('cuenta.savePassword')}
          </SolBtn>
        </div>
      </AccountCard>
    </form>
  );
}

export function CuentaErrorEnlaceScreen({
  onBack,
  onRecover,
}: {
  onBack: () => void;
  onRecover: () => void;
}) {
  const {
    state: { t },
  } = useSun();
  return (
    <div className="ent-acc" style={pageStyle}>
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />
      <AccountSun />
      <AccountCard>
        <TitleBlock title={t.t('cuenta.invalidLinkTitle')} lead={t.t('cuenta.invalidLinkLead')} />
        <div style={footerStyle}>
          <SolBtn onClick={onRecover}>{t.t('cuenta.requestNewLink')}</SolBtn>
          <SolLink onClick={onBack}>{t.t('nav.back')}</SolLink>
        </div>
      </AccountCard>
    </div>
  );
}
