import { useState, type CSSProperties } from 'react';
import { COUNTRIES, DEFAULT_TIMES, parseMoney } from '@sun/core';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import { INSTITUTION_COLORS } from '../theme';
import { DISPLAY, PATH, Svg, circleBtn, eyebrow } from '../ui/sol';

/** Colours offered in 14-onboarding-3-institucion.html (Verde and Grafito stay for Perfil). */
const ONB_COLORS = INSTITUTION_COLORS.filter((c) => c.hex !== '#4E8F2A' && c.hex !== '#3E3A4D');

const ORANGE = 'rgb(255, 122, 26)';

/**
 * Solsticio onboarding, ported 1:1 from docs/visual-reference/html/12–14:
 * welcome (country), account, first institution. Accounts arrive with the back end,
 * so step 2 only explains that and lets the user continue on this device.
 */
export function OnboardingScreen({
  onDone,
  onOpenAccount,
}: {
  onDone: () => void;
  onOpenAccount?: (route: 'entrar' | 'confirmar', email?: string) => void;
}) {
  const { store, state } = useSun();
  const { t, country } = state;
  const cfg = COUNTRIES[country];
  const currency = cfg.currency;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [showCountries, setShowCountries] = useState(false);
  const [email, setEmail] = useState('');
  const [accountSoon, setAccountSoon] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(INSTITUTION_COLORS[0].hex);
  const [rate, setRate] = useState('');
  const [payDay, setPayDay] = useState('10');
  const [errors, setErrors] = useState<string[]>([]);

  const base = rate.trim() ? parseMoney(rate.trim(), currency) : null;
  const example = t.money(base && base > 0 ? base * 12 : 900_000);
  const hint = t.t('onb.rateHint', { example: '\u0000' }).split('\u0000');

  const finish = async () => {
    setErrors([]);
    const day = Number.parseInt(payDay, 10);
    if (rate.trim() && base === null) {
      setErrors(['error.institution.rateInvalid']);
      return;
    }
    try {
      await store.saveInstitution({
        name: name.trim(),
        color,
        rates: {
          diurna: { semana: base ?? 0, finde: null, feriado: null },
          nocturna: { semana: null, finde: null, feriado: null },
        },
        times: DEFAULT_TIMES,
        diaPago: Number.isFinite(day) ? day : 0,
      });
      await store.savePrefs({ onboardingDone: true });
      onDone();
    } catch (err) {
      if (err instanceof ValidationException) setErrors(err.errors);
      else throw err;
    }
  };

  const dots = (n: 1 | 2 | 3, idle: string) => (
    <div aria-label={t.t('onb.step', { n })} style={{ display: 'flex', gap: 6 }}>
      {[1, 2, 3].map((i) => (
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
  const header = (n: 2 | 3, back: () => void) => (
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
      <span style={{ width: 44 }} />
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
    return (
      <div
        style={{
          ...page,
          background: '#1D1B2C',
          color: '#F6F1E7',
          maxWidth: 'none',
          margin: 0,
        }}
      >
        <div
          style={{
            position: 'relative',
            width: 390,
            maxWidth: '100%',
            margin: '0 auto',
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '50%',
              top: 128,
              width: 300,
              height: 300,
              marginLeft: -150,
              borderRadius: '50%',
              background:
                'conic-gradient(rgb(42, 40, 64) 0deg, rgb(42, 40, 64) 105deg, rgb(255, 122, 26) 105deg, rgb(255, 122, 26) 285deg, rgb(42, 40, 64) 285deg, rgb(42, 40, 64) 360deg)',
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '50%',
              top: 146,
              width: 264,
              height: 264,
              marginLeft: -132,
              borderRadius: '50%',
              background: '#1D1B2C',
            }}
          />
          <svg
            width="112"
            height="112"
            viewBox="0 0 30 30"
            role="img"
            aria-label="Sun"
            style={{ position: 'absolute', left: '50%', marginLeft: -56, top: 222 }}
          >
            <circle cx="15" cy="15" r="14" fill="#F6F1E7" />
            <path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="#FF7A1A" />
          </svg>
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 446,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              style={{
                fontFamily: DISPLAY,
                fontSize: 52,
                fontWeight: 800,
                letterSpacing: -2,
                lineHeight: '1',
              }}
            >
              Sun
            </span>
            <span
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: 'rgb(185, 178, 200)',
                letterSpacing: 0.3,
              }}
            >
              {t.t('onb.tagline')}
            </span>
          </div>
          <section
            style={{
              position: 'absolute',
              left: 22,
              right: 22,
              bottom: 34,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <h1
              style={{
                margin: 0,
                fontFamily: DISPLAY,
                fontSize: 30,
                fontWeight: 800,
                letterSpacing: -0.9,
                lineHeight: '1.1',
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
              <span style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column' }}>
                <b style={{ fontSize: 14.5 }}>{t.t(cfg.nameKey)}</b>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'rgb(185, 178, 200)' }}>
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
            <button type="button" onClick={() => setStep(2)} style={cta(false)}>
              {t.t('onb.start')}
            </button>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              {dots(1, 'rgb(74, 71, 102)')}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (step === 2) {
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
          <button
            type="button"
            onClick={() => setAccountSoon(true)}
            style={{
              height: 56,
              borderRadius: 20,
              border: '1.5px solid var(--line)',
              background: 'var(--cell)',
              color: 'var(--ink)',
              font: '800 15px Manrope, sans-serif',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <span
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                background: 'var(--ink)',
                color: 'var(--cell)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                font: '800 14px Manrope, sans-serif',
              }}
            >
              G
            </span>
            {t.t('onb.google')}
          </button>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--muted)',
            }}
          >
            <span style={{ flex: '1 1 0%', height: 1.5, background: 'var(--line)' }} />
            {t.t('onb.orEmail')}
            <span style={{ flex: '1 1 0%', height: 1.5, background: 'var(--line)' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="onb-correo" style={eyebrow}>
              {t.t('onb.email')}
            </label>
            <input
              id="onb-correo"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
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
              autoComplete="new-password"
              placeholder={t.t('onb.passwordPh')}
              style={{ ...field, height: 52 }}
            />
          </div>
        </section>
        <section
          role={accountSoon ? 'status' : undefined}
          style={{
            margin: '18px 22px 0px',
            padding: '12px 14px',
            borderRadius: 18,
            background: accountSoon ? 'var(--sol-bg)' : 'var(--soft)',
            display: 'flex',
            gap: 10,
            alignItems: 'flex-start',
            fontSize: 12.5,
            fontWeight: 600,
            lineHeight: '1.45',
            color: accountSoon ? 'var(--sol-ink-badge)' : 'var(--ink-2)',
          }}
        >
          <Svg size={18} style={{ flexShrink: 0, marginTop: 1 }}>
            <path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 18z" />
          </Svg>
          {accountSoon ? t.t('onb.accountSoon') : t.t('onb.offlineNote')}
        </section>
        {footer(
          <>
            <button
              type="button"
              onClick={() => {
                if (email.trim().includes('@') && onOpenAccount) {
                  onOpenAccount('confirmar', email.trim());
                } else {
                  setAccountSoon(true);
                }
              }}
              style={cta(true)}
            >
              {t.t('onb.createAccount')}
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              style={{
                alignSelf: 'center',
                minHeight: 44,
                display: 'flex',
                alignItems: 'center',
                border: 'none',
                background: 'transparent',
                font: '700 14px Manrope, sans-serif',
                color: 'var(--ink)',
                textDecoration: 'underline',
              }}
            >
              {t.t('onb.skipAccount')}
            </button>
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

  return (
    <form
      style={page}
      onSubmit={(e) => {
        e.preventDefault();
        void finish();
      }}
    >
      {header(3, () => setStep(2))}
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
          {t.t('onb.instLead')}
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
        <button type="submit" style={cta(false)}>
          {t.t('onb.finish')}
          <Svg size={18} sw={2.6}>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </Svg>
        </button>,
      )}
    </form>
  );
}
