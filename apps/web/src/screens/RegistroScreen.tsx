import { useEffect, useMemo, useState } from 'react';
import {
  COUNTRIES,
  formatNumber,
  isGuardiaLocked,
  jornadaOf,
  parseMoney,
  type Guardia,
  type HHMM,
  type IsoDate,
  type Jornada,
} from '@sun/core';
import { LockedError } from '@sun/data';
import { capitalize } from '../calendar/calendarModel';
import { IconAlert, IconCheck, IconClose, IconMoon, IconSun } from '../components/Icons';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import {
  dialGradient,
  evaluateRegistro,
  weekStripFor,
  type BlockMode,
} from '../guardias/registroModel';
import type { AppRoute } from '../routes';

export interface RegistroScreenProps {
  initialDate?: IsoDate;
  editGuardiaId?: string | null;
  duplicateFromId?: string | null;
  onNavigate: (route: AppRoute) => void;
}

/**
 * Full-screen Solsticio shift registration & editing (ARegistro.dc.html).
 * Institution -> Date -> 12h/24h block -> Auto times & preview -> Conflicts (informs, never blocks) -> Save.
 */
export function RegistroScreen({
  initialDate,
  editGuardiaId,
  duplicateFromId,
  onNavigate,
}: RegistroScreenProps) {
  const { store, state } = useSun();
  const { t, today, country, institutions, guardias, cobros, ratingContext } = state;
  const currency = COUNTRIES[country].currency;

  const editingGuardia = useMemo(
    () => (editGuardiaId ? guardias.find((g) => g.id === editGuardiaId) : undefined),
    [editGuardiaId, guardias],
  );
  const templateGuardia = useMemo(() => {
    if (editingGuardia) return editingGuardia;
    if (duplicateFromId) return guardias.find((g) => g.id === duplicateFromId);
    return undefined;
  }, [editingGuardia, duplicateFromId, guardias]);

  const [institutionId, setInstitutionId] = useState<string>(
    () => templateGuardia?.institutionId ?? institutions[0]?.id ?? '',
  );
  const [date, setDate] = useState<IsoDate>(() => templateGuardia?.date ?? initialDate ?? today);
  const [blockMode, setBlockMode] = useState<BlockMode>(() => templateGuardia?.jornada ?? 'diurna');
  const [startWith24, setStartWith24] = useState<Jornada>('diurna');
  const [start, setStart] = useState<HHMM>(() => {
    if (templateGuardia) return templateGuardia.start;
    const inst = institutions[0];
    return inst?.times.diurna.start ?? '07:00';
  });
  const [end, setEnd] = useState<HHMM>(() => {
    if (templateGuardia) return templateGuardia.end;
    const inst = institutions[0];
    return inst?.times.diurna.end ?? '19:00';
  });
  const [manualAmountText, setManualAmountText] = useState<string | null>(() =>
    editingGuardia?.amountIsManual ? formatNumber(editingGuardia.amount, currency) : null,
  );
  const [note, setNote] = useState<string>(() => templateGuardia?.note ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync default institution once IndexedDB finishes loading on cold start
  useEffect(() => {
    if (!institutionId && institutions[0]) {
      const first = institutions[0];
      setInstitutionId(first.id);
      if (!templateGuardia) {
        setStart(first.times.diurna.start);
        setEnd(first.times.diurna.end);
      }
    }
  }, [institutionId, institutions, templateGuardia]);

  const institution = useMemo(
    () => institutions.find((i) => i.id === institutionId) ?? institutions[0],
    [institutions, institutionId],
  );

  const institutionsById = useMemo(
    () => new Map(institutions.map((i) => [i.id, i])),
    [institutions],
  );

  const isLocked = editingGuardia ? isGuardiaLocked(editingGuardia, cobros) : false;

  const evaluation = useMemo(() => {
    if (!institution) return null;
    return evaluateRegistro({
      institution,
      date,
      blockMode,
      start,
      end,
      startWith24,
      ctx: ratingContext,
      existingGuardias: guardias,
      editingId: editingGuardia?.id,
    });
  }, [
    institution,
    date,
    blockMode,
    start,
    end,
    startWith24,
    ratingContext,
    guardias,
    editingGuardia?.id,
  ]);

  const parsedManualAmount =
    manualAmountText !== null && blockMode !== '24h'
      ? parseMoney(manualAmountText, currency)
      : null;

  const effectiveAmount =
    blockMode !== '24h' && manualAmountText !== null && parsedManualAmount !== null
      ? parsedManualAmount
      : (evaluation?.totalSuggested ?? 0);

  const isManualOverride =
    blockMode !== '24h' &&
    manualAmountText !== null &&
    parsedManualAmount !== null &&
    evaluation !== null &&
    parsedManualAmount !== evaluation.totalSuggested;

  const selectBlock = (mode: BlockMode) => {
    setErrorMsg(null);
    setBlockMode(mode);
    if (mode !== '24h' && institution) {
      setStart(institution.times[mode].start);
      setEnd(institution.times[mode].end);
    }
    if (mode === '24h') {
      setManualAmountText(null);
    }
  };

  const selectInstitution = (id: string) => {
    setErrorMsg(null);
    setInstitutionId(id);
    const nextInst = institutions.find((i) => i.id === id);
    if (nextInst && blockMode !== '24h') {
      setStart(nextInst.times[blockMode].start);
      setEnd(nextInst.times[blockMode].end);
    }
  };

  const handleSave = async () => {
    if (!institution) return;
    setErrorMsg(null);

    if (blockMode !== '24h' && manualAmountText !== null && parsedManualAmount === null) {
      setErrorMsg(t.t('error.guardia.amountInvalid'));
      return;
    }

    try {
      if (blockMode === '24h' && !editingGuardia) {
        await store.save24hGuardia(institution.id, date, startWith24);
      } else {
        await store.saveGuardia(
          institution.id,
          {
            date,
            start,
            end,
            note: note.trim(),
            amount: parsedManualAmount ?? undefined,
          },
          editingGuardia?.id,
        );
      }
      onNavigate('calendario');
    } catch (err) {
      if (err instanceof LockedError) {
        setErrorMsg(t.t('cal.lockedHint'));
      } else if (err instanceof ValidationException) {
        setErrorMsg(err.errors.map((k) => t.t(k)).join(' '));
      } else {
        throw err;
      }
    }
  };

  const handleDelete = async () => {
    if (!editingGuardia) return;
    setErrorMsg(null);
    try {
      await store.removeGuardia(editingGuardia.id);
      onNavigate('calendario');
    } catch (err) {
      if (err instanceof LockedError) {
        setErrorMsg(t.t('cal.lockedHint'));
      } else {
        throw err;
      }
    }
  };

  if (!institution || !evaluation) {
    return (
      <div className="sol-reg-page">
        <header className="sol-reg-header">
          <button
            type="button"
            className="sol-circle-btn"
            aria-label={t.t('nav.close')}
            onClick={() => onNavigate('calendario')}
          >
            <IconClose size={20} />
          </button>
          <h1 className="sol-reg-title">{t.t('reg.titleNew')}</h1>
          <span className="sol-reg-spacer" aria-hidden="true" />
        </header>
        <section className="sol-card" style={{ marginTop: 18 }}>
          <h2 className="sol-h1" style={{ fontSize: 20 }}>
            {t.t('reg.noInstitutionsTitle')}
          </h2>
          <p className="sol-muted">{t.t('reg.noInstitutionsSub')}</p>
          <button
            type="button"
            className="sol-reg-save-btn"
            style={{ marginTop: 16, justifyContent: 'center' }}
            onClick={() => onNavigate('institucion')}
          >
            {t.t('reg.addInstitution')}
          </button>
        </section>
      </div>
    );
  }

  const weekDates = weekStripFor(date);
  const monthHeading = t.date(date, { month: 'long' }).toUpperCase();
  const { gradient, activeAngles } = dialGradient(
    blockMode,
    start,
    end,
    institution.color,
    'var(--track)',
  );
  const firstPreview = evaluation.previews[0];
  const secondPreview = evaluation.previews[1];
  const isOverlap = evaluation.conflicts.level === 'overlap';
  const isSameDay = evaluation.conflicts.level === 'sameDay';
  const overlapFirst: Guardia | undefined = evaluation.conflicts.overlaps[0];
  const overlapInst = overlapFirst ? institutionsById.get(overlapFirst.institutionId) : undefined;

  return (
    <div className="sol-reg-page">
      {/* Header (ARegistro.dc.html lines 21-27) */}
      <header className="sol-reg-header">
        <button
          type="button"
          className="sol-circle-btn"
          aria-label={t.t('nav.close')}
          onClick={() => onNavigate('calendario')}
        >
          <IconClose size={20} />
        </button>
        <h1 className="sol-reg-title">
          {editingGuardia ? t.t('reg.titleEdit') : t.t('reg.titleNew')}
        </h1>
        {editingGuardia && !isLocked ? (
          <button type="button" className="sol-reg-del-btn" onClick={() => void handleDelete()}>
            {t.t('reg.delete')}
          </button>
        ) : (
          <span className="sol-reg-spacer" aria-hidden="true" />
        )}
      </header>

      {/* 24h Radial Clock Dial Preview (ARegistro.dc.html lines 29-46) */}
      <section aria-label={t.t('reg.vasAGenerar')} className="sol-reg-dial-wrap">
        <div className="sol-reg-dial">
          {isOverlap && (
            <>
              <div
                className="sol-reg-dial-conflict-ring"
                style={{
                  background: dialGradient(blockMode, start, end, '#D6336C', 'transparent')
                    .gradient,
                }}
              />
              <div className="sol-reg-dial-conflict-gap" />
            </>
          )}
          <div className="sol-reg-dial-arc" style={{ background: gradient }} />
          <div className="sol-reg-dial-center">
            <span className="sol-eyebrow">{t.t('reg.vasAGenerar')}</span>
            <span className="sol-reg-dial-fee">{t.money(effectiveAmount)}</span>
            <span className="sol-reg-dial-calc">
              {blockMode === '24h' && firstPreview && secondPreview
                ? t.t('reg.calc24h', {
                    first: t.money(firstPreview.suggestedAmount),
                    second: t.money(secondPreview.suggestedAmount),
                  })
                : firstPreview
                  ? t.t('reg.calcLine', {
                      hours: firstPreview.hours,
                      rate: t.money(firstPreview.rate),
                    })
                  : '—'}
            </span>
          </div>
          <span className={`sol-dial-lbl sol-dial-lbl--t ${activeAngles.top ? 'is-on' : ''}`}>
            00
          </span>
          <span className={`sol-dial-lbl sol-dial-lbl--b ${activeAngles.bottom ? 'is-on' : ''}`}>
            12
          </span>
          <span className={`sol-dial-lbl sol-dial-lbl--l ${activeAngles.left ? 'is-on' : ''}`}>
            18
          </span>
          <span className={`sol-dial-lbl sol-dial-lbl--r ${activeAngles.right ? 'is-on' : ''}`}>
            06
          </span>
        </div>
      </section>

      {/* Conflict Zone (R7: informs, never blocks) */}
      {isOverlap && overlapFirst && (
        <section role="alert" className="sol-reg-alert sol-reg-alert--overlap">
          <span className="sol-reg-alert-icon" aria-hidden="true">
            <IconAlert size={18} />
          </span>
          <div className="sol-reg-alert-body">
            <strong>{t.t('reg.conflictTitle')}</strong>
            <span>
              {t.t('reg.conflictOverlapDesc', {
                jornada: t.t(`jornada.${overlapFirst.jornada}`).toLowerCase(),
                inst: overlapInst?.name ?? overlapFirst.institutionId,
                date: t.date(overlapFirst.date),
                start: overlapFirst.start,
                end: overlapFirst.end,
              })}
            </span>
            {blockMode !== '24h' && (
              <button
                type="button"
                className="sol-reg-switch-btn"
                onClick={() => selectBlock(blockMode === 'diurna' ? 'nocturna' : 'diurna')}
              >
                {t.t('reg.switchTo', {
                  jornada: t
                    .t(`jornada.${blockMode === 'diurna' ? 'nocturna' : 'diurna'}`)
                    .toLowerCase(),
                })}
              </button>
            )}
          </div>
        </section>
      )}

      {isSameDay && (
        <section role="status" className="sol-reg-alert sol-reg-alert--sameday">
          <span>{t.t('conflict.sameDay')}</span>
        </section>
      )}

      {!isOverlap && !isSameDay && (
        <div className="sol-reg-free-pill">
          <IconCheck size={13} />
          <span>{t.t('conflict.free')}</span>
        </div>
      )}

      {isLocked && (
        <section role="alert" className="sol-reg-alert sol-reg-alert--overlap">
          <span>{t.t('cal.lockedHint')}</span>
        </section>
      )}

      {errorMsg && (
        <section role="alert" className="sol-reg-alert sol-reg-alert--overlap">
          <span>{errorMsg}</span>
        </section>
      )}

      {/* Institution Pills (ARegistro.dc.html lines 61-68) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('reg.institution')}</span>
        <div className="sol-reg-inst-row">
          {institutions.map((inst) => {
            const active = inst.id === institution.id;
            return (
              <button
                key={inst.id}
                type="button"
                aria-pressed={active}
                className={`sol-reg-inst-pill ${active ? 'is-active' : ''}`}
                style={active ? { background: inst.color, borderColor: inst.color } : undefined}
                onClick={() => selectInstitution(inst.id)}
              >
                <span
                  className="sol-inst-dot"
                  style={{ background: active ? '#FFFFFF' : inst.color }}
                />
                {inst.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* Date Week Strip + Date Input (ARegistro.dc.html lines 70-80) */}
      <section className="sol-reg-sec">
        <div className="sol-reg-sec-head">
          <span className="sol-eyebrow">{t.t('reg.dateMonth', { month: monthHeading })}</span>
          <input
            type="date"
            aria-label={t.t('reg.dateMonth', { month: monthHeading })}
            value={date}
            className="sol-reg-date-input"
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </div>
        <div className="sol-reg-week-grid">
          {weekDates.map((d) => {
            const active = d === date;
            const wd = t.date(d, { weekday: 'short' }).replace('.', '').slice(0, 2).toUpperCase();
            const dayNum = Number(d.slice(8, 10));
            return (
              <button
                key={d}
                type="button"
                aria-pressed={active}
                className={`sol-reg-day-btn ${active ? 'is-active' : ''}`}
                onClick={() => setDate(d)}
              >
                <span className="sol-reg-day-w">{wd}</span>
                <span className="sol-reg-day-n">{dayNum}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Jornada 12h / 24h Selector (ARegistro.dc.html lines 82-95 + R3) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('reg.jornada')}</span>
        <div className="sol-reg-blocks">
          <button
            type="button"
            aria-pressed={blockMode === 'diurna'}
            className={`sol-block-btn ${blockMode === 'diurna' ? 'is-dia' : ''}`}
            onClick={() => selectBlock('diurna')}
          >
            <IconSun size={26} strokeWidth={2} style={{ color: '#B54A00' }} />
            <span className="sol-block-text">
              <strong>{t.t('jornada.diurna')}</strong>
              <span>
                {institution.times.diurna.start} → {institution.times.diurna.end}
              </span>
            </span>
          </button>

          <button
            type="button"
            aria-pressed={blockMode === 'nocturna'}
            className={`sol-block-btn ${blockMode === 'nocturna' ? 'is-noche' : ''}`}
            onClick={() => selectBlock('nocturna')}
          >
            <IconMoon size={24} strokeWidth={2} />
            <span className="sol-block-text">
              <strong>{t.t('jornada.nocturna')}</strong>
              <span>
                {institution.times.nocturna.start} → {institution.times.nocturna.end}
              </span>
            </span>
          </button>
        </div>

        {!editingGuardia && (
          <div className="sol-reg-24h-row">
            <button
              type="button"
              aria-pressed={blockMode === '24h'}
              className={`sol-reg-24h-btn ${blockMode === '24h' ? 'is-active' : ''}`}
              onClick={() => selectBlock(blockMode === '24h' ? 'diurna' : '24h')}
            >
              <span>{t.t('reg.full24h')}</span>
              {blockMode === '24h' && (
                <span className="sol-reg-24h-badge">
                  {startWith24 === 'diurna' ? '07 → 07' : '19 → 19'}
                </span>
              )}
            </button>
            {blockMode === '24h' && (
              <button
                type="button"
                className="sol-mini-btn"
                onClick={() => setStartWith24((s) => (s === 'diurna' ? 'nocturna' : 'diurna'))}
              >
                {t.t('reg.startWith')}: {t.t(`jornada.${startWith24}`)}
              </button>
            )}
          </div>
        )}

        {firstPreview && (
          <span className="sol-reg-rate-meta">
            {t.t('reg.autoRate', {
              weekday: capitalize(t.date(date, { weekday: 'long' })),
              dayType: firstPreview.holidayName ?? t.t(`tipoDia.${firstPreview.tipoDia}`),
              inst: institution.name,
            })}
            {evaluation.inheritsFrom && (
              <>
                {' · '}
                {t.t('rate.inherits', {
                  source: `${t.t(`jornada.${evaluation.inheritsFrom.jornada}`).toLowerCase()} ${t.t(`tipoDia.${evaluation.inheritsFrom.tipoDia}`).toLowerCase()}`,
                })}
              </>
            )}
          </span>
        )}
      </section>

      {/* Optional Times, Manual Amount (R6) & Note */}
      {blockMode !== '24h' && (
        <section className="sol-reg-sec">
          <div className="sol-reg-extra-grid">
            <label className="sol-reg-field">
              <span className="sol-eyebrow">{t.t('reg.startTime')}</span>
              <input
                type="time"
                value={start}
                onChange={(e) => {
                  const v = e.target.value;
                  setStart(v);
                  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) {
                    setBlockMode(jornadaOf(v));
                  }
                }}
              />
            </label>
            <label className="sol-reg-field">
              <span className="sol-eyebrow">{t.t('reg.endTime')}</span>
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
            <label className="sol-reg-field sol-reg-field--full">
              <div className="sol-reg-amount-head">
                <span className="sol-eyebrow">{t.t('reg.amountLabel')}</span>
                {isManualOverride && evaluation && (
                  <button
                    type="button"
                    className="sol-reg-reset-btn"
                    onClick={() => setManualAmountText(null)}
                  >
                    {t.t('reg.amountReset')}
                  </button>
                )}
              </div>
              <div className="sol-reg-money-input">
                <span>{currency.symbol}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={t.t('reg.amountLabel')}
                  value={manualAmountText ?? formatNumber(evaluation.totalSuggested, currency)}
                  onChange={(e) => setManualAmountText(e.target.value)}
                />
              </div>
              {isManualOverride && evaluation && (
                <span className="sol-reg-manual-hint">
                  {t.t('reg.amountManual', { suggested: t.money(evaluation.totalSuggested) })}
                </span>
              )}
            </label>
            <label className="sol-reg-field sol-reg-field--full">
              <span className="sol-eyebrow">{t.t('reg.noteLabel')}</span>
              <input
                type="text"
                value={note}
                placeholder={t.t('reg.notePlaceholder')}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>
        </section>
      )}

      {/* Primary Save CTA (ARegistro.dc.html lines 97-102) */}
      <div className="sol-reg-footer">
        <button
          type="button"
          disabled={isLocked || !evaluation.validTimes}
          className="sol-reg-save-btn"
          onClick={() => void handleSave()}
        >
          <span>{isOverlap ? t.t('conflict.overlap.action') : t.t('reg.save')}</span>
          <span className="sol-reg-save-fee">{t.money(effectiveAmount)}</span>
        </button>
      </div>
    </div>
  );
}
