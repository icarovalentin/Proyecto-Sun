import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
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
import { useDirtyForm } from '../pwa/swUpdate';
import { circleBtn } from '../ui/sol';

const pageStyle: CSSProperties = {
  position: 'relative',
  // The fullscreen shell already pads for both system bars.
  minHeight: 'calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
  boxSizing: 'border-box',
  background: 'var(--bg)',
  color: 'var(--ink)',
  fontFamily: 'Manrope, system-ui, sans-serif',
  display: 'flex',
  flexDirection: 'column',
  maxWidth: 540,
  margin: '0 auto',
};

const footerStyle: CSSProperties = {
  margin: 'auto 22px 0px',
  paddingTop: 24,
  paddingBottom: 30,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  alignItems: 'stretch',
};

/** Gap kept between what must show and the edges of the visible area. */
const VISIBLE_MARGIN = 8;
/** A change of the visible height this big is the keyboard; smaller ones are Chrome's address bar. */
const KEYBOARD_STEP = 100;

export interface KeyboardScrollInput {
  fieldTop: number;
  fieldBottom: number;
  /** Bottom of the main button, when it should come along with the field. */
  buttonBottom: number | null;
  visibleTop: number;
  visibleBottom: number;
}

/**
 * How far to scroll (positive: the page moves up) so the field being typed in shows, with the main
 * button under it only when both fit. Moves as little as it can, and not at all when both already
 * show, so the page never jumps away from where the person left it.
 */
export function keyboardScrollDelta({
  fieldTop,
  fieldBottom,
  buttonBottom,
  visibleTop,
  visibleBottom,
}: KeyboardScrollInput): number {
  const room = visibleBottom - visibleTop - 2 * VISIBLE_MARGIN;
  const bothFit = buttonBottom !== null && buttonBottom - fieldTop <= room;
  const lowest = bothFit ? buttonBottom : fieldBottom;
  // Scrolling less than `least` leaves the bottom covered; more than `most` hides the field's top.
  const least = lowest - (visibleBottom - VISIBLE_MARGIN);
  const most = fieldTop - (visibleTop + VISIBLE_MARGIN);
  if (least > most) return most;
  if (least > 0) return least;
  if (most < 0) return most;
  return 0;
}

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
 * it (the returned inset); in the Android app the page itself gets shorter and needs no room.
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
      const next = typingField() && covered > 80 ? Math.round(covered) : 0;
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

function CuentaHeader({ backLabel, onBack }: { backLabel: string; onBack: () => void }) {
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;

    const root = document.documentElement;
    const bar = SystemBarType.StatusBar;
    const updateStyle = () => {
      const style = root.dataset.theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
      void SystemBars.setStyle({ bar, style }).catch(() => {});
    };
    const themeObserver = new MutationObserver(updateStyle);
    themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    updateStyle();
    return () => {
      themeObserver.disconnect();
      void SystemBars.setStyle({ bar, style: SystemBarsStyle.Default }).catch(() => {});
    };
  }, []);

  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 16px 0px',
      }}
    >
      <button type="button" aria-label={backLabel} onClick={onBack} style={circleBtn}>
        <SolIcon name="back" size={20} sw={2.2} />
      </button>
      <h1 style={{ margin: 0, ...DISPLAY, fontSize: 20, fontWeight: 800 }}>{''}</h1>
      <span style={{ width: 44 }} />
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
  padding = '26px 22px 0px',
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
          fontSize: 34,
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

/** Ref 16 (`16-cuenta-entrar.html`): sign-in screen with email and password. */
export function CuentaEntrarScreen({
  initialEmail = '',
  initialCreateAccount = false,
  onBack,
  onForgot,
  onConfirmationRequired,
}: {
  initialEmail?: string;
  initialCreateAccount?: boolean;
  onBack: () => void;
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

  useDirtyForm(email !== initialEmailState || password.length > 0);

  useEffect(() => {
    if (auth.user) onBack();
  }, [auth.user, onBack]);

  useEffect(() => {
    if (focusAfterSwitch.current) {
      fieldsRef.current?.querySelector<HTMLInputElement>('input[type=email]')?.focus();
      focusAfterSwitch.current = false;
    }
  }, [creatingAccount]);

  const switchMode = () => {
    focusAfterSwitch.current = true;
    setCreatingAccount((current) => !current);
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
      setAuthError(t.t('cuenta.passwordShort'));
      return;
    }
    setAuthError(null);
    setBusy(true);
    const failure = t.t(creatingAccount ? 'cuenta.errorSignUp' : 'cuenta.errorAuth');
    try {
      const res = await (creatingAccount
        ? auth.signUpWithEmail(clean, password)
        : auth.signInWithEmail(clean, password));
      if (!res.ok) {
        setAuthError(failure);
      } else if (creatingAccount && res.needsConfirmation) {
        onConfirmationRequired(clean);
      }
    } catch {
      setAuthError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      ref={pageRef}
      noValidate
      style={{ ...pageStyle, paddingBottom: keyboardInset || undefined }}
      onSubmit={(event) => {
        // Enter on the keyboard sends the form, like tapping Entrar.
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />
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
            <button
              type="button"
              aria-label={showPwd ? t.t('cuenta.hidePassword') : t.t('cuenta.showPassword')}
              onClick={() => setShowPwd((v) => !v)}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 0,
                display: 'inline-flex',
                color: 'var(--muted)',
              }}
            >
              <SolIcon name="eye" size={20} sw={2} />
            </button>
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
        {!busy && (
          <SolLink onClick={switchMode}>
            {t.t(creatingAccount ? 'cuenta.backToLogin' : 'cuenta.firstTime')}
          </SolLink>
        )}
      </div>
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
      else setError(t.t('cuenta.linkSendError'));
    } catch {
      setError(t.t('cuenta.linkSendError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      ref={pageRef}
      noValidate
      style={{ ...pageStyle, paddingBottom: keyboardInset || undefined }}
      onSubmit={(event) => {
        event.preventDefault();
        void handleSend();
      }}
    >
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />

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
    </form>
  );
}

/** Ref 18 (`18-cuenta-confirmar-correo.html`): check-your-email confirmation screen. */
export function CuentaConfirmarScreen({
  email = '',
  recovery = false,
  onBack,
  onChangeEmail,
}: {
  email?: string;
  recovery?: boolean;
  onBack: () => void;
  onChangeEmail: () => void;
}) {
  const { state, auth } = useSun();
  const { t } = state;

  const [seconds, setSeconds] = useState(42);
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
  const timeText = `0:${String(seconds).padStart(2, '0')}`;

  const handleResend = async () => {
    setSeconds(42);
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
      if (!res.ok) setStatusMsg(t.t('cuenta.linkSendError'));
    } catch {
      setStatusMsg(t.t('cuenta.linkSendError'));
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
    <div style={pageStyle}>
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />

      <section style={{ padding: '40px 22px 0px', display: 'flex', justifyContent: 'center' }}>
        <span
          style={{
            position: 'relative',
            width: 132,
            height: 132,
            borderRadius: '50%',
            background: 'var(--cell)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--ink)',
          }}
        >
          <SolIcon name="mail" size={56} sw={1.8} />
          <span
            style={{
              position: 'absolute',
              right: 6,
              top: 8,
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
        padding="28px 22px 0px"
        center
      />

      <div
        style={{
          margin: '26px 16px 0px',
          padding: 0,
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        <a
          href="mailto:"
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
              {t.t('cuenta.openMailSub')}
            </span>
          </div>
          <SolIcon name="fwd" size={18} sw={2} color="var(--muted)" style={{ flexShrink: 0 }} />
        </a>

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
              {canResend ? t.t('cuenta.resendReady') : t.t('cuenta.resendWait', { time: timeText })}
            </span>
          </div>
        </button>
      </div>

      {soon && <CuentaSoonNote text={t.t('onb.accountSoon')} />}
      {statusMsg && <CuentaSoonNote text={statusMsg} />}

      <div style={footerStyle}>
        <SolBtn kind="ink" onClick={() => void handleConfirmCheck()}>
          {t.t(recovery ? 'cuenta.recoveryOpenedCta' : 'cuenta.confirmedCta')}
        </SolBtn>
        <SolLink onClick={onChangeEmail}>{t.t('cuenta.changeEmail')}</SolLink>
      </div>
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
      style={pageStyle}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <CuentaHeader backLabel={t.t('nav.back')} onBack={() => void cancel()} />
      <TitleBlock title={t.t('cuenta.newPasswordTitle')} lead={t.t('cuenta.newPasswordLead')} />
      <section
        style={{ padding: '22px 22px 0px', display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <SolField
          label={t.t('cuenta.newPasswordLabel')}
          value={password}
          onChange={setPassword}
          type="password"
          autoComplete="new-password"
          hint={t.t('onb.passwordPh')}
        />
        <SolField
          label={t.t('cuenta.repeatPassword')}
          value={repeat}
          onChange={setRepeat}
          type="password"
          autoComplete="new-password"
        />
        {error && (
          <div role="alert">
            <SolNote icon="info">{error}</SolNote>
          </div>
        )}
      </section>
      <div style={footerStyle}>
        <SolBtn type="submit" disabled={busy}>
          {t.t('cuenta.savePassword')}
        </SolBtn>
      </div>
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
    <div style={pageStyle}>
      <CuentaHeader backLabel={t.t('nav.back')} onBack={onBack} />
      <TitleBlock title={t.t('cuenta.invalidLinkTitle')} lead={t.t('cuenta.invalidLinkLead')} />
      <div style={footerStyle}>
        <SolBtn onClick={onRecover}>{t.t('cuenta.requestNewLink')}</SolBtn>
        <SolLink onClick={onBack}>{t.t('nav.back')}</SolLink>
      </div>
    </div>
  );
}
