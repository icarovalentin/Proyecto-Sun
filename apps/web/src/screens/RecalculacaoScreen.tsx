import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { capitalize } from '../calendar/calendarModel';
import { useSun } from '../data/SunContext';
import { ValidationException, type RecalculatePreviewSnapshot } from '../data/store';
import type { AppRoute } from '../routes';
import type { Period, Amount } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolBtn, SolEmptyState, SolIcon, SolLink, SolNote } from '../components/Overlays';
import { DISPLAY, eyebrow, PATH, Svg, circleBtn } from '../ui/sol';

export interface RecalculacaoScreenProps {
  institutionId: string;
  period: Period;
  onNavigate: (route: AppRoute) => void;
}

interface PreviewChange {
  guardiaId: string;
  date: string;
  oldAmount: Amount;
  newAmount: Amount;
  oldRate: Amount;
  newRate: Amount;
  tipoDia: string;
  jornada: string;
}

function total(values: readonly Amount[]): Amount {
  return values.reduce((s, value) => s + value, 0) as Amount;
}

function errorText(t: Translator, err: unknown): string {
  if (!(err instanceof ValidationException)) return t.t('recal.error');
  return err.errors
    .map((key) => {
      // Pre-formatted error with the period: "error.recalculate.cobroExists: 2026-12".
      if (key.startsWith('error.recalculate.cobroExists:')) {
        const period = key.split(': ')[1];
        return t.t('error.recalculate.cobroExists', {
          period: period ? t.date(`${period}-01`, { month: 'long', year: 'numeric' }) : '',
        });
      }
      return t.t(key);
    })
    .join(' ');
}

/**
 * Ref 56 (`56-recalcular.html`): the preview is worked out on opening (nothing is saved), with the
 * month total now and with the current rates, one row per shift that changes, and the apply button.
 */
export function RecalculacaoScreen({ institutionId, period, onNavigate }: RecalculacaoScreenProps) {
  const { store, state } = useSun();
  const { t } = state;
  const money = t.money;

  const [preview, setPreview] = useState<PreviewChange[] | null>(null);
  const [previewSnapshot, setPreviewSnapshot] = useState<RecalculatePreviewSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const inst = state.institutions.find((i) => i.id === institutionId);
  const hasInst = inst !== undefined;

  useEffect(() => {
    if (!hasInst) return;
    let active = true;
    setLoading(true);
    setError(null);
    store
      .recalculateGuardiasWithCurrentRates({ institutionId, period, previewOnly: true })
      .then(
        (res) => {
          if (!active) return;
          setPreview(res.preview);
          setPreviewSnapshot(res.previewSnapshot ?? null);
        },
        (err: unknown) => {
          if (active) setError(errorText(t, err));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // Worked out once per institution and month: a store update (or saving) must not redo it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, institutionId, period, hasInst]);

  // A deleted institution, or an old link: there is nothing to work out here.
  const missing = state.ready && !hasInst;
  const leave = useRef(onNavigate);
  leave.current = onNavigate;
  useEffect(() => {
    if (missing) leave.current('finanzas');
  }, [missing]);
  // The result stays a moment on screen before going back, unless the person leaves first.
  useEffect(() => {
    if (!success) return;
    const id = setTimeout(() => leave.current('finanzas'), 1800);
    return () => clearTimeout(id);
  }, [success]);

  if (!inst) return null;

  const changes = preview ?? [];
  const totalOld = total(changes.map((p) => p.oldAmount));
  const totalNew = total(changes.map((p) => p.newAmount));
  const periodLabel = `${capitalize(t.date(`${period}-01`, { month: 'long' }))} ${period.slice(0, 4)}`;
  const monthShort = (iso: string) =>
    t.date(iso, { month: 'short' }).replace(/\./g, '').toLocaleUpperCase();

  const handleApply = async () => {
    if (changes.length === 0) return;
    setApplying(true);
    setError(null);
    try {
      const res = await store.recalculateGuardiasWithCurrentRates({
        institutionId,
        period,
        previewOnly: false,
        previewSnapshot: previewSnapshot ?? undefined,
      });
      setSuccess(
        t.t('recal.applied', {
          count: res.applied ?? 0,
          oldTotal: money(totalOld),
          newTotal: money(totalNew),
        }),
      );
      setPreview([]);
      setPreviewSnapshot(null);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setApplying(false);
    }
  };

  const showList = !loading && !success && changes.length > 0;
  const showEmpty = !loading && !success && !error && preview !== null && changes.length === 0;

  return (
    <div
      style={{
        minHeight: '100dvh',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 16px 0px',
        }}
      >
        <button
          type="button"
          aria-label={t.t('nav.back')}
          onClick={() => onNavigate('finanzas')}
          style={circleBtn}
        >
          <Svg size={20}>{PATH.back}</Svg>
        </button>
        <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 }}>
          {t.t('recal.shortTitle')}
        </h1>
        <span style={{ width: 44 }} />
      </header>

      <div
        style={{
          width: '100%',
          maxWidth: 520,
          margin: '0 auto',
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <section
          aria-label={t.t('recal.title')}
          style={{
            margin: '14px 16px 0px',
            padding: 16,
            borderRadius: 22,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 800, overflowWrap: 'anywhere' }}>
              {inst.name}
            </span>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
              {periodLabel}
              {showList && ` · ${t.t('recal.changesCount', { count: changes.length })}`}
            </span>
          </span>
          {showList && (
            <span style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={eyebrow}>{t.t('recal.nowLabel')}</span>
                <s style={{ fontSize: 16, fontWeight: 800, color: 'var(--muted)' }}>
                  {money(totalOld)}
                </s>
              </span>
              <SolIcon
                name="fwd"
                size={18}
                sw={2.4}
                color="var(--muted)"
                style={{ marginBottom: 4 }}
              />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ ...eyebrow, color: 'var(--sol-ink)' }}>{t.t('recal.newLabel')}</span>
                <span
                  style={{
                    fontFamily: DISPLAY,
                    fontSize: 30,
                    fontWeight: 800,
                    letterSpacing: -0.8,
                    lineHeight: 1,
                  }}
                >
                  {money(totalNew)}
                </span>
              </span>
            </span>
          )}
        </section>

        {error && (
          <p
            role="alert"
            style={{
              margin: '12px 16px 0px',
              padding: '12px 14px',
              borderRadius: 18,
              background: 'var(--bad-bg)',
              color: 'var(--bad-ink)',
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            {error}
          </p>
        )}

        {success && (
          <p
            role="status"
            style={{
              margin: '12px 16px 0px',
              padding: '12px 14px',
              borderRadius: 18,
              background: 'var(--ok-bg)',
              color: 'var(--ok-ink)',
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            {success}
          </p>
        )}

        {loading && (
          <p
            role="status"
            style={{
              margin: '28px 16px 0px',
              textAlign: 'center',
              fontSize: 13.5,
              fontWeight: 700,
              color: 'var(--muted)',
            }}
          >
            {t.t('recal.loading')}
          </p>
        )}

        {showEmpty && (
          <SolEmptyState
            paddingTop={28}
            art={
              <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
                <circle cx="75" cy="75" r="56" fill="none" stroke="var(--soft)" strokeWidth="22" />
                <path
                  d="M52 77l15 15 31-33"
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            }
            title={t.t('recal.noChanges')}
            body={t.t('recal.noChangesBody')}
            action={t.t('recal.back')}
            onAction={() => onNavigate('finanzas')}
          />
        )}

        {showList && (
          <>
            <SolNote icon="info" margin="12px 16px 0px">
              {t.t('recal.note')}
            </SolNote>
            <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('recal.changesLabel')}</h2>
            <ul
              style={{
                listStyle: 'none',
                margin: '0px 16px',
                padding: 0,
                borderRadius: 22,
                background: 'var(--cell)',
                overflow: 'hidden',
              }}
            >
              {changes.map((p, index) => (
                <li
                  key={p.guardiaId}
                  style={{
                    ...rowStyle,
                    borderBottom:
                      index === changes.length - 1 ? 'none' : '1px solid var(--line-soft)',
                  }}
                >
                  <span aria-hidden="true" style={tileStyle}>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        letterSpacing: 0.8,
                        color: 'var(--muted)',
                      }}
                    >
                      {monthShort(p.date)}
                    </span>
                    <span
                      style={{ fontFamily: DISPLAY, fontSize: 19, fontWeight: 800, lineHeight: 1 }}
                    >
                      {Number(p.date.slice(8, 10))}
                    </span>
                  </span>
                  <span
                    style={{
                      flex: '1 1 0%',
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                    }}
                  >
                    <span style={{ fontSize: 14.5, fontWeight: 800 }}>
                      <span style={srOnly}>
                        {t.date(p.date, { day: 'numeric', month: 'long' })} ·{' '}
                      </span>
                      {t.t(`jornada.${p.jornada}`)} · {t.t(`tipoDia.${p.tipoDia}`)}
                    </span>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                      {t.t('recal.rateLine', { old: money(p.oldRate), new: money(p.newRate) })}
                    </span>
                  </span>
                  <span
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-end',
                      gap: 2,
                      flexShrink: 0,
                    }}
                  >
                    <s style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                      {money(p.oldAmount)}
                    </s>
                    <span style={{ fontSize: 14.5, fontWeight: 800 }}>{money(p.newAmount)}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div
              style={{
                position: 'sticky',
                bottom: 0,
                marginTop: 'auto',
                padding: '18px 16px calc(22px + env(safe-area-inset-bottom, 0px))',
                background: 'linear-gradient(to bottom, transparent, var(--bg) 28%)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <p
                style={{
                  margin: 0,
                  textAlign: 'center',
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: 'var(--muted)',
                }}
              >
                {t.t('recal.applyNote', { count: changes.length })}
              </p>
              <SolBtn
                kind="ink"
                icon="check"
                h={56}
                disabled={applying}
                onClick={() => void handleApply()}
              >
                {applying ? `${t.t('recal.apply')}…` : t.t('recal.apply')}
              </SolBtn>
              <SolLink onClick={() => onNavigate('finanzas')}>{t.t('recal.cancel')}</SolLink>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const rowStyle: CSSProperties = {
  position: 'relative',
  minHeight: 64,
  padding: '8px 14px',
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  boxSizing: 'border-box',
};

const tileStyle: CSSProperties = {
  width: 46,
  height: 48,
  borderRadius: 14,
  background: 'var(--soft)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const srOnly: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};
