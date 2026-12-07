import { useState } from 'react';
import { useSun } from '../data/SunContext';
import { ValidationException, type RecalculatePreviewSnapshot } from '../data/store';
import type { AppRoute } from '../routes';
import type { Period, Amount } from '@sun/core';
import { SolEmptyState } from '../components/Overlays';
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

function formatNumber(n: number): string {
  return n.toLocaleString('es-PY', { useGrouping: true });
}

function money(n: Amount): string {
  return `${formatNumber(n)} ₲`;
}

function sum(arr: readonly { newAmount: Amount }[]): Amount {
  return arr.reduce((s, p) => s + p.newAmount, 0) as Amount;
}

export function RecalculacaoScreen({ institutionId, period, onNavigate }: RecalculacaoScreenProps) {
  const { store, state } = useSun();
  const { t } = state;

  const [preview, setPreview] = useState<PreviewChange[] | null>(null);
  const [previewSnapshot, setPreviewSnapshot] = useState<RecalculatePreviewSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const inst = state.institutions.find((i) => i.id === institutionId);
  if (!inst) {
    onNavigate('finanzas');
    return null;
  }

  const loadPreview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await store.recalculateGuardiasWithCurrentRates({
        institutionId,
        period,
        previewOnly: true,
      });
      setPreview(res.preview);
      setPreviewSnapshot(res.previewSnapshot ?? null);
    } catch (err) {
      if (err instanceof ValidationException) {
        setError(
          err.errors
            .map((k) => {
              // Handle pre-formatted error with period: "error.recalculate.cobroExists: 2026-12"
              if (k.startsWith('error.recalculate.cobroExists:')) {
                const periodStr = k.split(': ')[1] ?? '';
                return t.t('error.recalculate.cobroExists', { period: periodStr });
              }
              // Handle concurrent edit error - prompt to reload
              if (k === 'error.recalculate.concurrentEdit') {
                return t.t(k);
              }
              return t.t(k);
            })
            .join(' '),
        );
      } else {
        setError(t.t('recal.error'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    if (!preview || preview.length === 0) return;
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
          oldTotal: money(sum(preview.map((p) => ({ newAmount: p.oldAmount })))),
          newTotal: money(sum(preview.map((p) => ({ newAmount: p.newAmount })))),
        }),
      );
      setPreview([]);
      setPreviewSnapshot(null);
      setTimeout(() => onNavigate('finanzas'), 1500);
    } catch (err) {
      if (err instanceof ValidationException) {
        setError(
          err.errors
            .map((k) => {
              if (k.startsWith('error.recalculate.cobroExists:')) {
                const periodStr = k.split(': ')[1] ?? '';
                return t.t('error.recalculate.cobroExists', { period: periodStr });
              }
              // Handle concurrent edit error - prompt to reload
              if (k === 'error.recalculate.concurrentEdit') {
                return t.t(k);
              }
              // Handle rates changed error - prompt to reload
              if (k === 'error.recalculate.ratesChanged') {
                return t.t(k);
              }
              // Handle institution not found error - prompt to reload
              if (k === 'error.recalculate.institutionNotFound') {
                return t.t(k);
              }
              // Handle calculation inputs changed error - prompt to reload
              if (k === 'error.recalculate.calculationInputsChanged') {
                return t.t(k);
              }
              return t.t(k);
            })
            .join(' '),
        );
      } else {
        setError(t.t('recal.error'));
      }
    } finally {
      setApplying(false);
    }
  };

  const totalOld = preview ? sum(preview.map((p) => ({ newAmount: p.oldAmount }))) : 0;
  const totalNew = preview ? sum(preview.map((p) => ({ newAmount: p.newAmount }))) : 0;

  const periodLabel = `${t.t(`mes.${period.slice(5)}`)} ${period.slice(0, 4)}`;

  const changesText =
    preview && preview.length > 0
      ? preview
          .slice(0, 3)
          .map(
            (p) =>
              `${t.t(`tipoDia.${p.tipoDia}`)} ${p.date.slice(8)}: ${money(p.oldAmount)} → ${money(p.newAmount)}`,
          )
          .join(', ') + (preview.length > 3 ? ` +${preview.length - 3} more` : '')
      : '';

  return (
    <div
      style={{
        position: 'relative',
        minHeight: '100dvh',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 0px' }}>
        <button
          type="button"
          aria-label={t.t('nav.back')}
          onClick={() => onNavigate('finanzas')}
          style={circleBtn}
        >
          <Svg size={20} sw={2.2}>
            {PATH.back}
          </Svg>
        </button>
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: 26,
            fontWeight: 800,
            letterSpacing: -0.6,
          }}
        >
          {t.t('recal.title')}
        </h1>
      </header>

      <main style={{ padding: '16px 16px 100px', maxWidth: 520, margin: '0 auto' }}>
        {error && (
          <div
            role="alert"
            style={{
              padding: '12px 14px',
              borderRadius: 18,
              background: 'var(--bad-bg)',
              color: 'var(--bad-ink)',
              fontSize: 12.5,
              fontWeight: 700,
              marginBottom: 16,
            }}
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            style={{
              padding: '12px 14px',
              borderRadius: 18,
              background: 'var(--ok-bg)',
              color: 'var(--ok-ink)',
              fontSize: 12.5,
              fontWeight: 700,
              marginBottom: 16,
            }}
          >
            {success}
          </div>
        )}

        <section
          style={{
            padding: '16px',
            borderRadius: 22,
            background: 'var(--cell)',
            marginBottom: 16,
          }}
        >
          <div style={{ ...eyebrow, marginBottom: 8 }}>{t.t('recal.previewTitle')}</div>
          <div style={{ fontSize: 14.5, fontWeight: 800, marginBottom: 4 }}>
            {inst.name} · {periodLabel}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
            {preview && preview.length > 0
              ? t.t('recal.previewText', {
                  count: preview.length,
                  details: changesText,
                  oldTotal: money(totalOld),
                  newTotal: money(totalNew),
                })
              : t.t('recal.noChanges')}
          </div>

          {preview && preview.length > 0 && (
            <details style={{ marginTop: 12 }}>
              <summary
                style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13, color: 'var(--ink)' }}
              >
                {t.t('recal.previewTitle')} ({preview.length})
              </summary>
              <ul
                style={{
                  marginTop: 8,
                  paddingLeft: 18,
                  fontSize: 12.5,
                  lineHeight: 1.6,
                  color: 'var(--muted)',
                }}
              >
                {preview.map((p) => (
                  <li key={p.guardiaId}>
                    {p.date.slice(8)} {t.t(`jornada.${p.jornada}`)} ({t.t(`tipoDia.${p.tipoDia}`)}):{' '}
                    <s>{money(p.oldAmount)}</s> → <b>{money(p.newAmount)}</b>
                    <span style={{ color: 'var(--muted)' }}>
                      {' '}
                      · {money(p.oldRate)} → {money(p.newRate)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <section
          style={{
            padding: '16px',
            borderRadius: 22,
            background: 'var(--cell)',
            marginBottom: 16,
          }}
        >
          <div style={{ ...eyebrow, marginBottom: 8 }}>{t.t('recal.title')}</div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 16, lineHeight: 1.5 }}>
            {t.t('recal.confirmText', { count: preview?.length ?? 0 })}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => onNavigate('finanzas')}
              disabled={loading || applying}
              style={{
                flex: 1,
                height: 54,
                borderRadius: 22,
                border: '1.5px solid var(--line)',
                background: 'transparent',
                font: '800 16px Manrope, sans-serif',
                color: 'var(--ink)',
              }}
            >
              {t.t('recal.cancel')}
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={!preview || preview.length === 0 || loading || applying}
              style={{
                flex: 1,
                height: 54,
                borderRadius: 22,
                border: 'none',
                background: 'var(--ink)',
                font: '800 16px Manrope, sans-serif',
                color: 'var(--bg)',
              }}
            >
              {applying ? t.t('recal.apply') + '…' : t.t('recal.apply')}
            </button>
          </div>
        </section>

        {!preview && !loading && (
          <SolEmptyState
            art={
              <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
                <circle cx="75" cy="75" r="56" fill="none" stroke="var(--soft)" strokeWidth="22" />
                <path
                  d="M75 35v40M55 55l20 20 20-20"
                  stroke="var(--ink)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            }
            title={t.t('recal.noChanges')}
            body={t.t('recal.previewText', {
              count: 0,
              details: '',
              oldTotal: money(0),
              newTotal: money(0),
            })}
            action={t.t('recal.preview')}
            onAction={loadPreview}
          />
        )}

        {loading && (
          <div style={{ textAlign: 'center', padding: 32, color: 'var(--muted)' }}>
            <span style={{ display: 'inline-block', animation: 'spin 1s linear infinite' }}>
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
              </svg>
            </span>
            <p style={{ marginTop: 12, fontWeight: 700 }}>{t.t('recal.preview')}…</p>
          </div>
        )}
      </main>
    </div>
  );
}
