import { useEffect, useMemo, useRef, useState } from 'react';
import { COUNTRIES, formatNumber, parseMoney, type Amount } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolField, SolIcon, SolSheet, sheetDragLabels } from '../components/Overlays';
import { compactMoney } from '../ui/names';
import { DISPLAY, eyebrow } from '../ui/sol';
import type { RevenueGoalSnapshot } from './resumenModel';

export interface RevenueGoalCardProps {
  t: Translator;
  snapshot: RevenueGoalSnapshot;
  avgPerMonth: Amount;
  desktop?: boolean;
  onSave: (goal: Amount) => Promise<void> | void;
  onRemove: () => Promise<void> | void;
}

function monthEyebrow(t: Translator, period: string): string {
  return t
    .date(`${period}-01`, { month: 'long' })
    .replace(/^[a-záéíóúñ]/u, (letter) => letter.toUpperCase());
}

export function RevenueGoalCard({
  t,
  snapshot,
  avgPerMonth,
  desktop = false,
  onSave,
  onRemove,
}: RevenueGoalCardProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<'invalid' | 'save' | null>(null);
  const [busy, setBusy] = useState(false);
  /**
   * What was typed when the sheet closed without saving, like a Registro draft: closing (drag,
   * backdrop, Cerrar) never throws the edit away; reopening brings it back. It remembers the month
   * and the saved goal it was typed over, so a goal that changed since (another device, another
   * month) is shown instead of the old draft.
   */
  const [draft, setDraft] = useState<{ value: string; period: string; base: string } | null>(null);
  const currency = COUNTRIES[t.country].currency;
  const prefix = currency.symbol;
  const month = monthEyebrow(t, snapshot.period);
  const eyebrowText =
    snapshot.status === 'empty'
      ? t.t('res.goalEyebrow')
      : t.t('res.goalMonthEyebrow', { month: month.toUpperCase() });
  const suggestions = useMemo(() => {
    if (avgPerMonth <= 0) return [] as Amount[];
    const rounded = Math.ceil(avgPerMonth / 500_000) * 500_000;
    return [...new Set([avgPerMonth, rounded, rounded + 500_000])].filter((amount) => amount > 0);
  }, [avgPerMonth]);

  const savedInput = snapshot.goal ? formatNumber(snapshot.goal, currency) : '';
  /** The month and the saved goal the open sheet started from. */
  const openedWith = useRef<{ period: string; base: string } | null>(null);
  const openSheet = () => {
    const current = draft && draft.period === snapshot.period && draft.base === savedInput;
    setInput(current ? draft.value : savedInput);
    if (!current) setDraft(null);
    openedWith.current = { period: snapshot.period, base: savedInput };
    setError(null);
    setSheetOpen(true);
  };
  // While the sheet is open, the goal can change on another device or the month can turn. The
  // value being edited was typed over the old goal, so it gives way to the new one: Guardar must
  // never write the old value over a goal saved since.
  useEffect(() => {
    const opened = openedWith.current;
    if (!sheetOpen || !opened) return;
    if (opened.period === snapshot.period && opened.base === savedInput) return;
    openedWith.current = { period: snapshot.period, base: savedInput };
    setInput(savedInput);
    setDraft(null);
  }, [sheetOpen, snapshot.period, savedInput]);

  const save = async () => {
    const goal = parseMoney(input, currency);
    if (goal === null || goal <= 0) {
      setError('invalid');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onSave(goal);
      setDraft(null);
      setSheetOpen(false);
    } catch {
      setError('save');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setError(null);
    setBusy(true);
    try {
      await onRemove();
      setDraft(null);
      setSheetOpen(false);
    } catch {
      setError('save');
    } finally {
      setBusy(false);
    }
  };

  const card = (
    <section
      aria-label={eyebrowText}
      style={{
        margin: desktop ? undefined : '8px 16px 0',
        padding: desktop ? 18 : 14,
        borderRadius: desktop ? 24 : 22,
        background: 'var(--cell)',
        display: 'flex',
        flexDirection: 'column',
        gap: desktop ? 12 : 10,
      }}
    >
      {snapshot.status === 'empty' ? (
        <>
          <span style={eyebrow}>{eyebrowText}</span>
          <span style={{ fontSize: desktop ? 13 : 12.5, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('res.goalEmptyBody')}
          </span>
          <button
            type="button"
            onClick={openSheet}
            style={{
              alignSelf: 'flex-start',
              minHeight: 40,
              padding: '0 14px 0 12px',
              borderRadius: 20,
              border: '1.5px solid var(--line)',
              background: 'transparent',
              color: 'var(--ink)',
              font: '800 13px Manrope, sans-serif',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <SolIcon name="plus" size={15} sw={2.2} />
            {t.t('res.goalSetAction')}
          </button>
        </>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span style={eyebrow}>{eyebrowText}</span>
            <button
              type="button"
              onClick={openSheet}
              style={{
                minHeight: 36,
                padding: '0 10px 0 8px',
                borderRadius: 14,
                border: '1px solid var(--line)',
                background: 'transparent',
                color: 'var(--ink-2)',
                WebkitTapHighlightColor: 'transparent',
                font: '700 12px Manrope, sans-serif',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <SolIcon name="edit" size={14} sw={2.1} />
              {t.t('res.goalEditAction')}
            </button>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                fontFamily: DISPLAY,
                fontSize: desktop ? 24 : 22,
                fontWeight: 800,
                letterSpacing: -0.6,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {t.money(snapshot.generated)}
              <span
                style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)', letterSpacing: 0 }}
              >
                {' / '}
                {t.money(snapshot.goal ?? 0)}
              </span>
            </span>
            <span
              style={{
                background: snapshot.status === 'reached' ? 'var(--ok-bg)' : 'var(--sol-bg)',
                color: snapshot.status === 'reached' ? 'var(--ok-ink)' : 'var(--sol-ink-badge)',
                borderRadius: 999,
                padding: '3px 10px',
                fontSize: 12,
                fontWeight: 800,
                fontVariantNumeric: 'tabular-nums',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
              }}
            >
              {snapshot.status === 'reached' && <SolIcon name="check" size={12} sw={2.4} />}
              {snapshot.percent}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.max(0, Math.min(100, snapshot.percent))}
            aria-label={eyebrowText}
            aria-valuetext={`${snapshot.percent}%`}
            style={{
              height: 12,
              borderRadius: 6,
              background: 'var(--track)',
              boxShadow: 'inset 0 0 0 1px var(--line)',
              overflow: 'hidden',
              outline: '1px solid transparent',
              outlineOffset: -1,
            }}
          >
            <span
              className="sol-revenue-goal-progress"
              style={{
                display: 'block',
                height: '100%',
                transform: `scaleX(${snapshot.barPercent / 100})`,
                background: snapshot.status === 'reached' ? 'var(--ok)' : 'var(--sol-ink-badge)',
              }}
            />
          </div>
          <span
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: snapshot.status === 'reached' ? 'var(--ok-ink)' : 'var(--muted)',
            }}
          >
            {snapshot.status === 'reached'
              ? snapshot.generated === snapshot.goal
                ? t.t('res.goalReached')
                : t.t('res.goalExceeded', {
                    amount: t.money(snapshot.generated - (snapshot.goal ?? 0)),
                  })
              : t.t('res.goalRemaining', {
                  amount: t.money((snapshot.goal ?? 0) - snapshot.generated),
                })}
          </span>
        </>
      )}
    </section>
  );

  return (
    <>
      {card}
      {sheetOpen && (
        <SolSheet
          manageFocus
          gap={12}
          onClose={
            busy
              ? undefined
              : () => {
                  setDraft(
                    input !== savedInput
                      ? { value: input, period: snapshot.period, base: savedInput }
                      : null,
                  );
                  setSheetOpen(false);
                }
          }
          label={t.t('res.goalSheetTitle')}
          draggableLabels={sheetDragLabels(t)}
          compactDrag
        >
          <h2 style={{ fontFamily: DISPLAY, margin: 0, fontSize: 24, lineHeight: 1.05 }}>
            {t.t('res.goalSheetTitle')}
          </h2>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13, fontWeight: 600 }}>
            {t.t('res.goalSheetSub')}
          </p>
          <SolField
            label={t.t('res.goalSheetTitle')}
            value={input}
            onChange={(value) => {
              setInput(value);
              setError(null);
            }}
            prefix={prefix}
            inputMode="numeric"
            error={error === 'invalid' ? t.t('res.goalInvalid') : undefined}
          />
          {error === 'save' && (
            <p role="alert" style={{ margin: 0, color: 'var(--bad-text-on-bg)' }}>
              {t.t('res.goalSaveError')}
            </p>
          )}
          {suggestions.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {suggestions.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  onClick={() => {
                    setInput(formatNumber(amount, currency));
                    setError(null);
                  }}
                  style={{
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 18,
                    border: 'none',
                    background: 'var(--soft)',
                    color: 'var(--ink)',
                    font: '700 12px Manrope, sans-serif',
                  }}
                >
                  {compactMoney(t, amount)}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            style={{
              minHeight: 52,
              borderRadius: 22,
              border: 'none',
              background: 'var(--ink)',
              color: 'var(--bg)',
              font: '800 15px Manrope, sans-serif',
              opacity: busy ? 0.6 : 1,
            }}
          >
            {t.t('res.goalSave')}
          </button>
          {snapshot.goal !== null && (
            <button
              type="button"
              onClick={() => void remove()}
              disabled={busy}
              style={{
                minHeight: 42,
                border: 'none',
                background: 'transparent',
                color: 'var(--bad-text-on-bg)',
                font: '700 13px Manrope, sans-serif',
              }}
            >
              {t.t('res.goalRemove')}
            </button>
          )}
        </SolSheet>
      )}
    </>
  );
}
