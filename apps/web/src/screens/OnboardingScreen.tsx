import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import {
  addDays,
  COUNTRIES,
  DEFAULT_TIMES,
  parseMoney,
  preview,
  type Guardia,
  type Institution,
  type IsoDate,
  type Jornada,
} from '@sun/core';
import { Rich, SolBtn, SolIcon, SolLink } from '../components/Overlays';
import { useDirtyForm } from '../pwa/swUpdate';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import { weekStripFor } from '../guardias/registroModel';
import { INSTITUTION_COLORS } from '../theme';
import { authFailureText } from '../ui/authMessages';
import { DISPLAY, PATH, Svg, circleBtn, eyebrow } from '../ui/sol';

/** Colours offered in 14-onboarding-3-institucion.html (Verde and Grafito stay for Perfil). */
const ONB_COLORS = INSTITUTION_COLORS.filter((c) => c.hex !== '#4E8F2A' && c.hex !== '#3E3A4D');

const ORANGE = 'rgb(255, 122, 26)';
const STEP_NUMS = [1, 2, 3, 4, 5] as const;
const RAY_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

/**
 * Solsticio onboarding, ported 1:1 from docs/visual-reference/html/12–14 and 19–20:
 * welcome (country), account, first institution, first shift preview, and completion.
 */
export function OnboardingScreen({
  onDone,
  onOpenAccount,
  initialStep = 1,
  onExitSignup,
  onFinishSignup,
}: {
  onDone: () => void;
  onOpenAccount?: (
    route: 'entrar' | 'confirmar',
    options?: { email?: string; createAccount?: boolean },
  ) => void;
  initialStep?: 1 | 2 | 3 | 4 | 5;
  onExitSignup?: () => void;
  onFinishSignup?: () => Promise<void>;
}) {
  const { store, state, auth } = useSun();
  const { t, country, today, ratingContext } = state;
  const cfg = COUNTRIES[country];
  const currency = cfg.currency;

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(initialStep);
  useEffect(() => {
    if (auth.user) setStep((current) => (current === 2 ? 3 : current));
  }, [auth.user]);
  useEffect(() => {
    if (step !== 1 || Capacitor.getPlatform() !== 'android') return;

    const bar = SystemBarType.StatusBar;
    // The welcome background stays dark even when the device is in light mode.
    void SystemBars.setStyle({ bar, style: SystemBarsStyle.Dark }).catch(() => {});
    return () => {
      void SystemBars.setStyle({ bar, style: SystemBarsStyle.Default }).catch(() => {});
    };
  }, [step]);
  const [showCountries, setShowCountries] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accountSoon, setAccountSoon] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(INSTITUTION_COLORS[0].hex);
  const [rate, setRate] = useState('');
  const [payDay, setPayDay] = useState('10');
  const [errors, setErrors] = useState<string[]>([]);
  const [savingStep, setSavingStep] = useState(false);
  const stepWrite = useRef(false);
  const [createdInst, setCreatedInst] = useState<Institution | null>(null);
  const [savedGuardia, setSavedGuardia] = useState<Guardia | null>(null);
  const [selectedDate, setSelectedDate] = useState<IsoDate>(() => addDays(today, 1));
  const [jornada, setJornada] = useState<Jornada>('diurna');

  useDirtyForm(
    (step === 2 && (email.length > 0 || password.length > 0)) ||
      (step === 3 &&
        (name.length > 0 ||
          rate.length > 0 ||
          payDay !== '10' ||
          color !== INSTITUTION_COLORS[0].hex)),
  );

  const base = rate.trim() ? parseMoney(rate.trim(), currency) : null;
  const example = t.money(base && base > 0 ? base * 12 : 900_000);
  const hint = t.t('onb.rateHint', { example: '\u0000' }).split('\u0000');

  const saveInstAndContinue = async () => {
    if (stepWrite.current) return;
    setErrors([]);
    const day = Number.parseInt(payDay, 10);
    if (rate.trim() && base === null) {
      setErrors(['error.institution.rateInvalid']);
      return;
    }
    stepWrite.current = true;
    setSavingStep(true);
    try {
      const saved = await store.saveInstitution(
        {
          name: name.trim(),
          color,
          rates: {
            diurna: { semana: base ?? 0, finde: null, feriado: null },
            nocturna: { semana: null, finde: null, feriado: null },
          },
          times: DEFAULT_TIMES,
          diaPago: Number.isFinite(day) ? day : 0,
        },
        createdInst?.id,
      );
      setCreatedInst(saved);
      setStep(4);
    } catch (err) {
      if (err instanceof ValidationException) setErrors(err.errors);
      else setErrors(['onb.saveError']);
    } finally {
      stepWrite.current = false;
      setSavingStep(false);
    }
  };

  const finishSignupWithoutGuardia = async () => {
    if (!onFinishSignup || stepWrite.current) return;
    stepWrite.current = true;
    setSavingStep(true);
    setErrors([]);
    try {
      await onFinishSignup();
    } catch {
      setErrors(['onb.saveError']);
    } finally {
      stepWrite.current = false;
      setSavingStep(false);
    }
  };

  const dots = (n: 1 | 2 | 3 | 4 | 5, idle: string) => (
    <div aria-label={t.t('onb.step', { n })} style={{ display: 'flex', gap: 6 }}>
      {STEP_NUMS.map((i) => (
        <span
          key={i}
          style={{
            width: i === n ? 22 : 6,
            height: 6,
            borderRadius: 3,
            background: i === n ? ORANGE : idle,
          }}
        />
      ))}
    </div>
  );

  const field: CSSProperties = {
    borderRadius: 16,
    border: '1.5px solid var(--line)',
    background: 'var(--cell)',
    padding: '0px 14px',
    font: '700 15px Manrope, sans-serif',
    color: 'var(--ink)',
    boxSizing: 'border-box',
    width: '100%',
    minWidth: 0,
  };
  const cta = (dark: boolean): CSSProperties => ({
    height: 58,
    borderRadius: 22,
    border: 'none',
    background: dark ? 'var(--ink)' : ORANGE,
    color: dark ? 'var(--bg)' : '#1D1B2C',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    font: '800 16px Manrope, sans-serif',
    width: '100%',
  });
  const page: CSSProperties = {
    position: 'relative',
    minHeight: '100dvh',
    boxSizing: 'border-box',
    background: 'var(--bg)',
    color: 'var(--ink)',
    fontFamily: 'Manrope, system-ui, sans-serif',
    display: 'flex',
    flexDirection: 'column',
    maxWidth: 540,
    margin: '0 auto',
  };
  const header = (n: 2 | 3 | 4, back: () => void, right?: ReactNode) => (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 16px 0px',
      }}
    >
      <button type="button" aria-label={t.t('nav.back')} onClick={back} style={circleBtn}>
        <Svg size={20} sw={2.2}>
          {PATH.back}
        </Svg>
      </button>
      {dots(n, 'var(--dashed)')}
      {right ?? <span style={{ width: 44 }} />}
    </header>
  );
  const footer = (children: React.ReactNode) => (
    <div
      style={{
        position: 'sticky',
        bottom: 30,
        margin: 'auto 22px 30px',
        paddingTop: 24,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        alignItems: 'stretch',
      }}
    >
      {children}
    </div>
  );

  if (step === 1) {
    // Dark in both themes, like the reference (fixed ink and paper colours).
    // Uses normal vertical flex flow so ring, Sun, tagline and CTA never overlap across viewports or zoom.
    return (
      <div
        className="sol-onb-welcome"
        style={{
          ...page,
          background: '#1D1B2C',
          color: '#F6F1E7',
          maxWidth: 'none',
          margin: 0,
          overflowX: 'hidden',
          overflowY: 'auto',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 430,
            margin: '0 auto',
            flex: '1 1 auto',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 'clamp(18px, 3dvh, 32px)',
            paddingTop: 'max(20px, env(safe-area-inset-top, 0px))',
            paddingRight: 22,
            paddingBottom: 'max(24px, env(safe-area-inset-bottom, 0px))',
            paddingLeft: 22,
            boxSizing: 'border-box',
          }}
        >
          <div
            data-testid="onb-welcome-hero"
            style={{
              flex: '1 1 auto',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 'clamp(14px, 2.6dvh, 22px)',
              paddingTop: 'clamp(8px, 4dvh, 52px)',
              minHeight: 0,
            }}
          >
            <div
              data-testid="onb-welcome-ring"
              style={{
                position: 'relative',
                width: 'clamp(156px, min(64vw, 33dvh), 288px)',
                aspectRatio: '1 / 1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  background:
                    'conic-gradient(rgb(42, 40, 64) 0deg, rgb(42, 40, 64) 105deg, rgb(255, 122, 26) 105deg, rgb(255, 122, 26) 285deg, rgb(42, 40, 64) 285deg, rgb(42, 40, 64) 360deg)',
                }}
              />
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: '6%',
                  borderRadius: '50%',
                  background: '#1D1B2C',
                }}
              />
              <svg
                viewBox="0 0 30 30"
                role="img"
                aria-label={t.t('app.name')}
                style={{ position: 'relative', width: '37%', height: '37%' }}
              >
                <circle cx="15" cy="15" r="14" fill="#F6F1E7" />
                <path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="#FF7A1A" />
              </svg>
            </div>
            <div
              data-testid="onb-welcome-brand"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                textAlign: 'center',
              }}
            >
              <span
                style={{
                  fontFamily: DISPLAY,
                  fontSize: 'clamp(36px, min(12vw, 6.2dvh), 52px)',
                  fontWeight: 800,
                  letterSpacing: -2,
                  lineHeight: '1.05',
                }}
              >
                {t.t('app.name')}
              </span>
              <span
                style={{
                  fontSize: '0.875rem',
                  fontWeight: 700,
                  color: 'rgb(185, 178, 200)',
                  letterSpacing: 0.3,
                  lineHeight: '1.35',
                  overflowWrap: 'anywhere',
                }}
              >
                {t.t('onb.tagline')}
              </span>
            </div>
          </div>
          <section
            data-testid="onb-welcome-actions"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              flexShrink: 0,
            }}
          >
            <h1
              style={{
                margin: 0,
                fontFamily: DISPLAY,
                fontSize: 'clamp(1.5rem, min(7.2vw, 3.8dvh), 1.875rem)',
                fontWeight: 800,
                letterSpacing: -0.9,
                lineHeight: '1.12',
                overflowWrap: 'anywhere',
              }}
            >
              {t.t('onb.heading')}
            </h1>
            <div
              style={{
                padding: '12px 12px 12px 14px',
                borderRadius: 20,
                background: 'rgb(42, 40, 64)',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <span
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  background: '#F6F1E7',
                  color: '#1D1B2C',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: DISPLAY,
                  fontWeight: 800,
                  fontSize: 14,
                  flexShrink: 0,
                }}
              >
                {cfg.code}
              </span>
              <span
                style={{
                  flex: '1 1 140px',
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <b style={{ fontSize: '0.90625rem' }}>{t.t(cfg.nameKey)}</b>
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: 'rgb(185, 178, 200)',
                    lineHeight: '1.35',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {showCountries ? t.t('onb.moreSoon') : t.t('onb.countryMeta')}
                </span>
              </span>
              <button
                type="button"
                aria-expanded={showCountries}
                onClick={() => setShowCountries((v) => !v)}
                style={{
                  height: 36,
                  padding: '0px 12px',
                  borderRadius: 18,
                  border: '1.5px solid rgb(74, 71, 102)',
                  background: 'transparent',
                  color: '#F6F1E7',
                  font: '800 12px Manrope, sans-serif',
                  flexShrink: 0,
                }}
              >
                {t.t('onb.change')}
              </button>
            </div>
            <button
              type="button"
              data-guest-migration-focus="onboarding"
              onClick={() => {
                if (auth.user) setStep(3);
                else if (onOpenAccount) onOpenAccount('entrar', { createAccount: true });
                else setStep(2);
              }}
              style={cta(false)}
            >
              {t.t('onb.start')}
            </button>
            {!auth.user && onOpenAccount && (
              <SolLink color="#F6F1E7" onClick={() => onOpenAccount('entrar')}>
                {t.t('onb.existingAccount')}
              </SolLink>
            )}
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              {dots(1, 'rgb(74, 71, 102)')}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (step === 2) {
    const handleOnbSignUp = async () => {
      const clean = email.trim();
      if (!auth.configured) {
        setAccountSoon(true);
        return;
      }
      if (!clean.includes('@') || !clean.includes('.')) {
        setAccountError(t.t('cuenta.emailInvalid'));
        return;
      }
      if (password.length < 8) {
        setAccountError(t.t('cuenta.passwordShort'));
        return;
      }
      setAccountError(null);
      setAccountBusy(true);
      try {
        const res = await auth.signUpWithEmail(clean, password);
        if (!res.ok) {
          // The account exists; only this device could not keep the session, so say that.
          setAccountError(authFailureText(t, 'signUp', res.message));
        } else if (res.needsConfirmation) {
          onOpenAccount?.('confirmar', { email: clean });
        } else {
          setStep(3);
        }
      } catch {
        setAccountError(t.t('cuenta.errorSignUp'));
      } finally {
        setAccountBusy(false);
      }
    };

    return (
      <div style={page}>
        {header(2, () => setStep(1))}
        <section
          style={{ padding: '26px 22px 0px', display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <h1
            style={{
              margin: 0,
              fontFamily: DISPLAY,
              fontSize: 34,
              fontWeight: 800,
              letterSpacing: -1.1,
              lineHeight: '1.05',
            }}
          >
            {t.t('onb.accountTitle')}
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
            {t.t('onb.accountLead')}
          </p>
        </section>
        <section
          style={{ padding: '22px 22px 0px', display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="onb-correo" style={eyebrow}>
              {t.t('onb.email')}
            </label>
            <input
              id="onb-correo"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (accountError) setAccountError(null);
              }}
              autoComplete="email"
              placeholder={t.t('onb.emailPh')}
              style={{ ...field, height: 52 }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="onb-clave" style={eyebrow}>
              {t.t('onb.password')}
            </label>
            <input
              id="onb-clave"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (accountError) setAccountError(null);
              }}
              autoComplete="new-password"
              placeholder={t.t('onb.passwordPh')}
              style={{ ...field, height: 52 }}
            />
          </div>
        </section>
        <section
          role={accountError ? 'alert' : accountSoon ? 'status' : undefined}
          style={{
            margin: '18px 22px 0px',
            padding: '12px 14px',
            borderRadius: 18,
            background: accountError
              ? 'var(--bad-bg)'
              : accountSoon
                ? 'var(--sol-bg)'
                : 'var(--soft)',
            display: 'flex',
            gap: 10,
            alignItems: 'flex-start',
            fontSize: 12.5,
            fontWeight: 600,
            lineHeight: '1.45',
            color: accountError
              ? 'var(--bad-dark)'
              : accountSoon
                ? 'var(--sol-ink-badge)'
                : 'var(--ink-2)',
          }}
        >
          <Svg size={18} style={{ flexShrink: 0, marginTop: 1 }}>
            <path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 18z" />
          </Svg>
          {accountError
            ? accountError
            : accountSoon
              ? t.t('onb.accountSoon')
              : t.t('onb.offlineNote')}
        </section>
        {footer(
          <>
            <button
              type="button"
              disabled={accountBusy}
              onClick={() => void handleOnbSignUp()}
              style={cta(true)}
            >
              {t.t('onb.createAccount')}
            </button>
            {onOpenAccount && (
              <SolLink onClick={() => onOpenAccount('entrar', { email: email.trim() })}>
                {t.t('onb.existingAccount')}
              </SolLink>
            )}
          </>,
        )}
      </div>
    );
  }

  const split = (top: boolean, bottom: boolean, gapColor: string) => (
    <span
      style={{
        width: 34,
        height: 42,
        borderRadius: 9,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        border: '1.5px solid var(--line)',
        boxSizing: 'border-box',
      }}
    >
      <span style={{ flex: '1 1 0%', background: top ? color : undefined }} />
      <span style={{ height: 1.5, background: gapColor }} />
      <span style={{ flex: '1 1 0%', background: bottom ? color : undefined }} />
    </span>
  );

  const activeInst: Institution = createdInst ??
    state.institutions[0] ?? {
      id: 'preview',
      name: name.trim() || t.t('inst.namePlaceholder'),
      color,
      rates: {
        diurna: { semana: base && base > 0 ? base : 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: Number.parseInt(payDay, 10) || 10,
      createdAt: '',
      updatedAt: '',
      deletedAt: null,
    };

  if (step === 4) {
    const times = activeInst.times[jornada];
    const calc = preview(
      activeInst.rates,
      { date: selectedDate, start: times.start, end: times.end },
      ratingContext,
    );
    const monthLabel = t.date(selectedDate, { month: 'long' }).toUpperCase();
    const dayTypeText = t
      .t(calc.tipoDia === 'semana' ? 'fin.dayWorkday' : `tipoDia.${calc.tipoDia}`)
      .toLowerCase();
    const jornadaText = t
      .t(jornada === 'diurna' ? 'jornada.diurna' : 'jornada.nocturna')
      .toLowerCase();
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));

    const saveFirstGuardia = async () => {
      if (stepWrite.current) return;
      stepWrite.current = true;
      setSavingStep(true);
      setErrors([]);
      try {
        if (createdInst || state.institutions[0]) {
          const g = await store.saveGuardia(
            activeInst.id,
            { date: selectedDate, start: times.start, end: times.end },
            savedGuardia?.id,
          );
          setSavedGuardia(g);
        }
        if (onFinishSignup) await onFinishSignup();
        else setStep(5);
      } catch (err) {
        setErrors(err instanceof ValidationException ? err.errors : ['onb.saveError']);
      } finally {
        stepWrite.current = false;
        setSavingStep(false);
      }
    };

    const skipShift = () => {
      if (stepWrite.current) return;
      if (onFinishSignup) {
        void finishSignupWithoutGuardia();
        return;
      }
      setSavedGuardia(null);
      setStep(5);
    };

    return (
      <div style={page}>
        {header(
          4,
          () => {
            if (stepWrite.current) return;
            if (onExitSignup) onExitSignup();
            else setStep(3);
          },
          <button
            type="button"
            onClick={skipShift}
            disabled={savingStep}
            style={{
              width: 44,
              fontSize: 13,
              fontWeight: 800,
              color: 'var(--muted)',
              background: 'none',
              border: 'none',
              textAlign: 'right',
              padding: 0,
              fontFamily: 'inherit',
            }}
          >
            {t.t('onb.skip')}
          </button>,
        )}

        <section
          style={{ padding: '22px 22px 0px', display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <h1
            style={{
              margin: 0,
              fontFamily: DISPLAY,
              fontSize: 32,
              fontWeight: 800,
              letterSpacing: -1.1,
              lineHeight: '1.05',
            }}
          >
            {t.t(onFinishSignup ? 'onb.firstGuardiaTitle' : 'onb.shiftTitle')}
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
            {t.t('onb.shiftLead')}
          </p>
        </section>

        <section
          style={{
            margin: '18px 16px 0px',
            padding: 18,
            borderRadius: 28,
            background: 'var(--hero-bg)',
            color: '#F6F1E7',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <span style={{ position: 'relative', width: 84, height: 84, flexShrink: 0 }}>
            <svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true">
              <circle cx="42" cy="42" r="34" fill="none" stroke="#3A3850" strokeWidth="10" />
              <circle
                cx="42"
                cy="42"
                r="34"
                fill="none"
                stroke={activeInst.color}
                strokeWidth="10"
                strokeDasharray="106.8 213.6"
                transform={jornada === 'diurna' ? 'rotate(-90 42 42)' : 'rotate(90 42 42)'}
                strokeLinecap="round"
              />
            </svg>
            <span
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: DISPLAY,
                fontSize: 20,
                fontWeight: 800,
              }}
            >
              {t.t('guardia.hours', { hours: calc.hours })}
            </span>
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: '#FFB27A' }}>
              {t.t('onb.shiftWillEarn')}
            </span>
            <span
              style={{
                fontFamily: DISPLAY,
                fontSize: 34,
                fontWeight: 800,
                letterSpacing: -1.2,
                lineHeight: 1,
              }}
            >
              {t.money(calc.suggestedAmount)}
            </span>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#C9C3D6' }}>
              {t.t('onb.shiftBreakdown', {
                hours: calc.hours,
                rate: t.money(calc.rate),
                jornada: jornadaText,
                dayType: dayTypeText,
              })}
            </span>
          </div>
        </section>

        <section
          style={{ padding: '18px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <span style={eyebrow}>{t.t('onb.shiftDateLabel', { month: monthLabel })}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {days.map((iso) => {
              const active = iso === selectedDate;
              const isHol = ratingContext.holidays(iso) !== null;
              const dayNum = Number.parseInt(iso.slice(8, 10), 10);
              return (
                <button
                  key={iso}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedDate(iso)}
                  style={{
                    flex: '1 1 0%',
                    height: 52,
                    borderRadius: 16,
                    border: 'none',
                    background: active ? 'var(--ink)' : 'var(--soft)',
                    color: active ? 'var(--bg)' : 'var(--ink)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 1,
                    fontFamily: 'inherit',
                  }}
                >
                  <span style={{ fontSize: 10, fontWeight: 800, opacity: 0.75 }}>
                    {t.date(iso, { weekday: 'short' }).replace(/\./g, '').slice(0, 2).toUpperCase()}
                  </span>
                  <span
                    style={{
                      fontFamily: DISPLAY,
                      fontSize: 18,
                      fontWeight: 800,
                      color: active ? 'var(--bg)' : isHol ? 'var(--sol-ink)' : 'var(--ink)',
                    }}
                  >
                    {dayNum}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section
          style={{ padding: '16px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <span style={eyebrow}>{t.t('onb.shiftJornada')}</span>
          <div style={{ display: 'flex', gap: 10 }}>
            {(['diurna', 'nocturna'] as const).map((j) => {
              const active = jornada === j;
              const jt = activeInst.times[j];
              return (
                <button
                  key={j}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setJornada(j)}
                  style={{
                    flex: '1 1 0%',
                    height: 62,
                    borderRadius: 20,
                    background: active ? 'var(--ink)' : 'transparent',
                    color: active ? 'var(--bg)' : 'var(--ink)',
                    border: `2px solid ${active ? 'var(--ink)' : 'var(--line)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '0px 14px',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                    boxSizing: 'border-box',
                  }}
                >
                  <SolIcon
                    name={j === 'diurna' ? 'sun' : 'moon'}
                    size={24}
                    sw={2}
                    color={active ? 'var(--bg)' : 'var(--ink)'}
                  />
                  <span style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ fontSize: 15, fontWeight: 800 }}>
                      {t.t(j === 'diurna' ? 'jornada.diurna' : 'jornada.nocturna')}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.7 }}>
                      {jt.start} → {jt.end}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
            <Rich text={t.t('onb.shiftAutoRate', { inst: activeInst.name })} />
          </span>
        </section>

        {footer(
          <>
            {errors.length > 0 && (
              <p
                role="alert"
                style={{
                  margin: 0,
                  padding: '12px 14px',
                  borderRadius: 18,
                  background: 'var(--bad-bg)',
                  color: 'var(--bad-dark)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  lineHeight: 1.4,
                }}
              >
                {errors.map((error) => t.t(error)).join(' ')}
              </p>
            )}
            <SolBtn
              kind="sun"
              icon="arrow"
              disabled={savingStep}
              onClick={() => void saveFirstGuardia()}
            >
              {t.t('onb.shiftSave')}
            </SolBtn>
            <SolLink onClick={skipShift}>{t.t('onb.shiftLater')}</SolLink>
          </>,
        )}
      </div>
    );
  }

  if (step === 5) {
    const firstName = state.profile?.displayName?.trim().split(/\s+/)[0] ?? '';
    const title = firstName ? t.t('onb.doneTitleName', { name: firstName }) : t.t('onb.doneTitle');
    const lead = savedGuardia
      ? t.t('onb.doneLeadWithShift', { inst: activeInst.name })
      : t.t('onb.doneLeadSkip', { inst: activeInst.name });
    const weekDays = weekStripFor(savedGuardia?.date ?? today);

    const finishOnboarding = async () => {
      await store.savePrefs({ onboardingDone: true });
      onDone();
    };

    return (
      <div style={page}>
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '30px 16px 0px',
          }}
        >
          {dots(5, 'var(--dashed)')}
        </header>

        <section style={{ padding: '34px 22px 0px', display: 'flex', justifyContent: 'center' }}>
          <svg width="148" height="148" viewBox="0 0 148 148" aria-hidden="true">
            {RAY_ANGLES.map((deg) => (
              <rect
                key={deg}
                x="71"
                y="4"
                width="6"
                height="22"
                rx="3"
                fill="#FF7A1A"
                transform={`rotate(${deg} 74 74)`}
              />
            ))}
            <circle cx="74" cy="74" r="44" fill="var(--ink)" />
            <path d="M50 68 Q74 104 98 68 Q74 90 50 68 Z" fill="#FF7A1A" />
          </svg>
        </section>

        <section
          style={{
            padding: '22px 22px 0px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            textAlign: 'center',
          }}
        >
          <h1
            style={{
              margin: 0,
              fontFamily: DISPLAY,
              fontSize: 36,
              fontWeight: 800,
              letterSpacing: -1.2,
              lineHeight: '1.05',
            }}
          >
            {title}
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
            {lead}
          </p>
        </section>

        <div
          style={{
            margin: '24px 16px 0px',
            padding: 14,
            borderRadius: 24,
            background: 'var(--cell)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3 }}>
            {weekDays.map((iso) => {
              const isToday = iso === today;
              const topOn = savedGuardia?.date === iso && savedGuardia.jornada === 'diurna';
              const botOn = savedGuardia?.date === iso && savedGuardia.jornada === 'nocturna';
              const dayNum = Number.parseInt(iso.slice(8, 10), 10);
              return (
                <span
                  key={iso}
                  style={{
                    position: 'relative',
                    height: 54,
                    borderRadius: 10,
                    border: isToday ? '2px solid var(--ink)' : '1.5px solid var(--line)',
                    background: 'var(--cell)',
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    boxSizing: 'border-box',
                  }}
                >
                  <span style={{ flex: 1, background: topOn ? activeInst.color : 'var(--cell)' }} />
                  <span style={{ height: 1.5, background: 'var(--line)' }} />
                  <span style={{ flex: 1, background: botOn ? activeInst.color : 'var(--cell)' }} />
                  <span
                    style={{
                      position: 'absolute',
                      left: 4,
                      top: 4,
                      minWidth: 18,
                      height: 18,
                      padding: '0 4px',
                      borderRadius: 9,
                      background: isToday ? 'var(--ink)' : 'var(--cell)',
                      color: isToday ? 'var(--bg)' : 'var(--ink)',
                      fontSize: 10,
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxSizing: 'border-box',
                    }}
                  >
                    {dayNum}
                  </span>
                </span>
              );
            })}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                fontWeight: 800,
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  background: activeInst.color,
                  flexShrink: 0,
                }}
              />
              {activeInst.name} ·{' '}
              {savedGuardia
                ? t
                    .date(savedGuardia.date, { weekday: 'short', day: 'numeric', month: 'short' })
                    .replace(/\./g, '')
                : t.t('onb.doneReadyInst')}
            </span>
            {savedGuardia && (
              <b style={{ fontFamily: DISPLAY, fontSize: 16 }}>{t.money(savedGuardia.amount)}</b>
            )}
          </div>
        </div>

        {footer(
          <SolBtn kind="sun" icon="arrow" onClick={() => void finishOnboarding()}>
            {t.t('onb.goCalendar')}
          </SolBtn>,
        )}
      </div>
    );
  }

  return (
    <form
      style={page}
      onSubmit={(e) => {
        e.preventDefault();
        void saveInstAndContinue();
      }}
    >
      {header(3, () => {
        if (stepWrite.current) return;
        if (onExitSignup) onExitSignup();
        else setStep(2);
      })}
      <section
        style={{ padding: '20px 22px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: 32,
            fontWeight: 800,
            letterSpacing: -1,
            lineHeight: '1.05',
          }}
        >
          {t.t('onb.instTitle')}
        </h1>
        <p
          style={{
            margin: 0,
            fontSize: 14,
            fontWeight: 600,
            lineHeight: '1.5',
            color: 'var(--ink-2)',
          }}
        >
          {t.t(onFinishSignup ? 'onb.signupInstLead' : 'onb.instLead')}
        </p>
      </section>

      {errors.length > 0 && (
        <section
          role="alert"
          style={{
            margin: '14px 22px 0px',
            padding: '12px 14px',
            borderRadius: 18,
            background: 'var(--bad-bg)',
            color: 'var(--bad-dark)',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            fontSize: 12.5,
            fontWeight: 700,
            lineHeight: 1.4,
          }}
        >
          {errors.map((err) => (
            <span key={err}>{t.t(err)}</span>
          ))}
        </section>
      )}

      <section
        style={{ padding: '16px 22px 0px', display: 'flex', flexDirection: 'column', gap: 6 }}
      >
        <label htmlFor="onb-inst" style={eyebrow}>
          {t.t('inst.nameLabel')}
        </label>
        <input
          id="onb-inst"
          value={name}
          placeholder={t.t('inst.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          style={{ ...field, height: 50 }}
        />
      </section>

      <section
        style={{ padding: '14px 22px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <span style={eyebrow}>{t.t('onb.color')}</span>
        <div
          role="radiogroup"
          aria-label={t.t('onb.color')}
          style={{ display: 'flex', justifyContent: 'space-between' }}
        >
          {ONB_COLORS.map((c) => {
            const on = c.hex === color;
            return (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={c.label}
                onClick={() => setColor(c.hex)}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  border: 'none',
                  padding: 0,
                  background: c.hex,
                  boxShadow: on ? `var(--bg) 0px 0px 0px 3px, ${c.hex} 0px 0px 0px 5.5px` : 'none',
                }}
              />
            );
          })}
        </div>
      </section>

      <section
        style={{
          margin: '14px 22px 0px',
          padding: '12px 14px',
          borderRadius: 20,
          background: 'var(--cell)',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
        }}
      >
        <div aria-hidden="true" style={{ display: 'flex', gap: 6 }}>
          {split(true, false, 'var(--cell)')}
          {split(false, true, 'var(--line)')}
          {split(true, true, 'var(--cell)')}
        </div>
        <span style={{ fontSize: 12.5, fontWeight: 700, lineHeight: '1.4', color: 'var(--ink-2)' }}>
          {t.t('onb.preview')}
        </span>
      </section>

      <section
        style={{
          padding: '14px 22px 0px',
          display: 'grid',
          gridTemplateColumns: 'minmax(0px, 1.4fr) minmax(0px, 1fr)',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="onb-tarifa" style={eyebrow}>
            {t.t('onb.rate')}
          </label>
          <span
            style={{
              height: 50,
              borderRadius: 16,
              border: '1.5px solid var(--line)',
              background: 'var(--cell)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '0px 14px',
              boxSizing: 'border-box',
            }}
          >
            <span style={{ fontWeight: 700, color: 'var(--muted)' }}>{currency.symbol}</span>
            <input
              id="onb-tarifa"
              inputMode="numeric"
              value={rate}
              placeholder="75.000"
              onChange={(e) => setRate(e.target.value)}
              style={{
                width: '100%',
                minWidth: 0,
                border: 'none',
                background: 'transparent',
                font: '800 15px Manrope, sans-serif',
                color: 'var(--ink)',
                padding: 0,
                outline: 'none',
              }}
            />
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="onb-pago" style={eyebrow}>
            {t.t('onb.payDay')}
          </label>
          <input
            id="onb-pago"
            inputMode="numeric"
            value={payDay}
            onChange={(e) => setPayDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
            style={{ ...field, height: 50, font: '800 15px Manrope, sans-serif' }}
          />
        </div>
        <span
          style={{ gridColumn: 'span 2', fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}
        >
          {hint[0]}
          <b style={{ color: 'var(--ink)' }}>{example}</b>
          {hint[1]}
        </span>
      </section>

      {footer(
        <>
          <button type="submit" disabled={savingStep} style={cta(false)}>
            {t.t('onb.continue')}
            <Svg size={18} sw={2.6}>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </Svg>
          </button>
          {onFinishSignup && (
            <SolLink onClick={() => void finishSignupWithoutGuardia()}>
              {t.t('onb.shiftLater')}
            </SolLink>
          )}
        </>,
      )}
    </form>
  );
}
