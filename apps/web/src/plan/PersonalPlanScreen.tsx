import { useEffect, useState, type CSSProperties } from 'react';
import { DISPLAY, SolBtn, SolIcon } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { PATH, Svg, circleBtn } from '../ui/sol';
import {
  PERSONAL_PLAN_PRICE,
  PLAY_STORE_URL,
  billingErrorCode,
  buyPersonalPlan,
  getBilling,
  isPlanActive,
  refreshPersonalPlan,
  usePersonalPlan,
} from './personalPlan';

const ERROR_KEYS = {
  OWNED: 'plan.errOwned',
  OFFLINE: 'plan.errOffline',
  NOT_FOUND: 'plan.errNotFound',
  BUSY: 'plan.errUnavailable',
  OTHER_ACCOUNT: 'plan.errOtherAccount',
  UNAVAILABLE: 'plan.errUnavailable',
} as const;

const localDate = (iso: string) => {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

const text: CSSProperties = { fontSize: 14, fontWeight: 600, lineHeight: 1.45 };

/**
 * EX-47: the personal plan. Opens instead of the new-institution form when the account already has
 * one, and from Ajustes to see or cancel the subscription.
 */
export function PersonalPlanScreen({ onBack }: { onBack: () => void }) {
  const { state, auth } = useSun();
  const { t } = state;
  const { client, user } = auth;
  const billing = getBilling();
  const plan = usePersonalPlan(user?.id);
  const active = isPlanActive(plan);
  const [price, setPrice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'buying' | 'checking' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!billing || active) return;
    let current = true;
    billing.product().then(
      (product) => {
        if (current) setPrice(product.price);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [billing, active]);

  const run = async (kind: 'buying' | 'checking', work: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(kind);
    setMessage(null);
    try {
      setMessage(await work());
    } catch (error) {
      const code = billingErrorCode(error);
      setMessage(code === 'CANCELED' ? null : t.t(ERROR_KEYS[code]));
    } finally {
      setBusy(null);
    }
  };
  const subscribe = () =>
    run('buying', async () => {
      if (!client || !user || !billing) return t.t('plan.errUnavailable');
      const result = await buyPersonalPlan(client, user.id, billing, () => setBusy('checking'));
      return result === 'pending' ? t.t('plan.pending') : null;
    });
  const restore = () =>
    run('checking', async () => {
      if (!client) return t.t('plan.errOffline');
      const next = await refreshPersonalPlan(client, { strict: true });
      return next.active ? null : t.t('plan.notFound');
    });

  const shownPrice = price ?? t.money(PERSONAL_PLAN_PRICE);
  const until = plan?.expiresAt ? t.date(localDate(plan.expiresAt)) : '';
  const manageUrl =
    'https://play.google.com/store/account/subscriptions?sku=sun_personal&package=com.kodaapps.sun';
  const quiet: CSSProperties = {
    alignSelf: 'center',
    minHeight: 44,
    padding: '0px 12px',
    border: 'none',
    background: 'transparent',
    color: 'var(--muted)',
    font: '800 13.5px Manrope, sans-serif',
  };

  return (
    <div
      style={{
        // The shell already leaves room for the phone's bars: without this the last button falls under them.
        minHeight:
          'calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
        paddingBottom: 22,
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 0px' }}>
        <button type="button" aria-label={t.t('nav.back')} onClick={onBack} style={circleBtn}>
          <Svg size={20} sw={2.2}>
            {PATH.back}
          </Svg>
        </button>
        <h1 style={{ margin: 0, ...DISPLAY, fontSize: 24, fontWeight: 800, letterSpacing: -0.6 }}>
          {t.t('plan.title')}
        </h1>
      </header>

      <section
        style={{
          margin: '16px 16px 0px',
          padding: '20px 18px',
          borderRadius: 26,
          background: 'var(--sol-bg)',
          color: 'var(--ink)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <h2
          style={{
            margin: 0,
            ...DISPLAY,
            fontSize: 26,
            fontWeight: 800,
            letterSpacing: -0.7,
            lineHeight: 1.12,
          }}
        >
          {t.t(active ? 'plan.activeTitle' : 'plan.heroTitle')}
        </h2>
        <span style={text}>
          {active
            ? t.t(plan?.autoRenewing ? 'plan.renews' : 'plan.ends', { date: until })
            : t.t('plan.heroBody')}
        </span>
        {!active && (
          <span style={{ ...DISPLAY, fontSize: 30, fontWeight: 800, letterSpacing: -0.8 }}>
            {shownPrice}{' '}
            <span style={{ font: '700 14px Manrope, sans-serif', letterSpacing: 0 }}>
              {t.t('plan.perMonth')}
            </span>
          </span>
        )}
      </section>

      <ul
        style={{
          listStyle: 'none',
          margin: '12px 16px 0px',
          padding: '6px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
        }}
      >
        {(['plan.point1', 'plan.point2', 'plan.point3'] as const).map((key) => (
          <li
            key={key}
            style={{ ...text, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0px' }}
          >
            <SolIcon
              name="check"
              size={18}
              sw={2.6}
              color="var(--ok-ink)"
              style={{ flexShrink: 0 }}
            />
            <span>{t.t(key)}</span>
          </li>
        ))}
      </ul>

      <div
        style={{
          margin: 'auto 16px 0px',
          paddingTop: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div role="status" style={{ textAlign: 'center' }}>
          {message && <span style={{ ...text, fontWeight: 700 }}>{message}</span>}
        </div>
        {active ? (
          billing ? (
            <SolBtn kind="ghost" h={54} onClick={() => void billing.manage().catch(() => {})}>
              {t.t('plan.manage')}
            </SolBtn>
          ) : (
            <a href={manageUrl} target="_blank" rel="noopener noreferrer" style={linkButton}>
              {t.t('plan.manage')}
            </a>
          )
        ) : billing ? (
          <>
            <SolBtn h={56} disabled={busy !== null} onClick={() => void subscribe()}>
              {t.t(busy === 'checking' ? 'plan.checking' : 'plan.subscribe', { price: shownPrice })}
            </SolBtn>
            <span
              style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.45, color: 'var(--muted)' }}
            >
              {t.t('plan.terms', { price: shownPrice })}
            </span>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void restore()}
              style={quiet}
            >
              {t.t('plan.restore')}
            </button>
          </>
        ) : (
          <>
            <span style={{ ...text, textAlign: 'center' }}>{t.t('plan.webBody')}</span>
            <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" style={linkButton}>
              {t.t('plan.webCta')}
            </a>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void restore()}
              style={quiet}
            >
              {t.t(busy ? 'plan.checking' : 'plan.restore')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const linkButton: CSSProperties = {
  height: 56,
  borderRadius: 22,
  background: 'var(--ink)',
  color: 'var(--bg)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textDecoration: 'none',
  font: '800 16px Manrope, sans-serif',
};
