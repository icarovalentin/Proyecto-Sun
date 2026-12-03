import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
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
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import {
  dialGradient,
  evaluateRegistro,
  weekStripFor,
  type BlockMode,
} from '../guardias/registroModel';
import type { AppRoute } from '../routes';
import { shortName } from '../ui/names';
import { circleBtn, DISPLAY, eyebrow, field, PATH, Svg } from '../ui/sol';
import { offerUndoDelete } from '../ui/undo';
import { useDesktop } from '../ui/useDesktop';
import { Rich, SolBanner, SolBtn, SolDialog } from '../components/Overlays';

export interface RegistroScreenProps {
  initialDate?: IsoDate;
  editGuardiaId?: string | null;
  duplicateFromId?: string | null;
  initialBlockMode?: BlockMode;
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
  initialBlockMode,
  onNavigate,
}: RegistroScreenProps) {
  const { store, state } = useSun();
  const { t, today, country, institutions, guardias, cobros, ratingContext } = state;
  const currency = COUNTRIES[country].currency;
  const desktop = useDesktop();
  const pageStyle: CSSProperties = desktop
    ? { ...page, minHeight: 'auto', paddingBottom: 16 }
    : page;
  const wrapDesktop = (content: ReactNode) =>
    desktop ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingGuardia ? t.t('reg.titleEdit') : t.t('reg.titleNew')}
        onClick={() => onNavigate('calendario')}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 40,
          background: 'rgba(29, 27, 44, 0.45)',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          padding: '28px 16px',
          overflowY: 'auto',
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            width: 390,
            maxWidth: '100%',
            maxHeight: 'calc(100vh - 56px)',
            overflowY: 'auto',
            borderRadius: 32,
            boxShadow: '0 24px 60px rgba(29,27,44,.35)',
            background: 'var(--bg)',
          }}
        >
          {content}
        </div>
      </div>
    ) : (
      content
    );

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
  const [blockMode, setBlockMode] = useState<BlockMode>(
    () => templateGuardia?.jornada ?? initialBlockMode ?? 'diurna',
  );
  const [startWith24, setStartWith24] = useState<Jornada>('diurna');
  const [start, setStart] = useState<HHMM>(() => {
    if (templateGuardia) return templateGuardia.start;
    const inst = institutions[0];
    if (initialBlockMode === 'nocturna') return inst?.times.nocturna.start ?? '19:00';
    return inst?.times.diurna.start ?? '07:00';
  });
  const [end, setEnd] = useState<HHMM>(() => {
    if (templateGuardia) return templateGuardia.end;
    const inst = institutions[0];
    if (initialBlockMode === 'nocturna') return inst?.times.nocturna.end ?? '07:00';
    return inst?.times.diurna.end ?? '19:00';
  });
  const [manualAmountText, setManualAmountText] = useState<string | null>(() =>
    editingGuardia?.amountIsManual ? formatNumber(editingGuardia.amount, currency) : null,
  );
  const [note, setNote] = useState<string>(() => templateGuardia?.note ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Extra controls (24 h, other date, times, amount, note) live below the reference's first screen.
  const [showMore, setShowMore] = useState<boolean>(() =>
    Boolean(editingGuardia?.amountIsManual || templateGuardia?.note),
  );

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
      offerUndoDelete(editingGuardia);
      onNavigate('calendario');
    } catch (err) {
      if (err instanceof LockedError) {
        setErrorMsg(t.t('cal.lockedHint'));
      } else {
        throw err;
      }
    }
  };

  const header = (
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
        aria-label={t.t('nav.close')}
        onClick={() => onNavigate('calendario')}
        style={circleBtn}
      >
        <Svg size={20} sw={2.2} join={false}>
          {PATH.close}
        </Svg>
      </button>
      <h1
        style={{
          margin: 0,
          fontFamily: DISPLAY,
          fontSize: 20,
          fontWeight: 800,
          letterSpacing: -0.3,
        }}
      >
        {editingGuardia ? t.t('reg.titleEdit') : t.t('reg.titleNew')}
      </h1>
      {editingGuardia && !isLocked ? (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          style={{
            height: 44,
            padding: '0px 14px',
            borderRadius: 22,
            border: 'none',
            background: 'var(--bad-bg)',
            color: 'var(--bad-ink)',
            font: '800 13px Manrope, sans-serif',
          }}
        >
          {t.t('reg.delete')}
        </button>
      ) : (
        <span style={{ width: 44 }} />
      )}
    </header>
  );

  if (!institution || !evaluation) {
    return wrapDesktop(
      <div style={pageStyle}>
        {header}
        <section
          style={{
            margin: '18px 16px 0px',
            padding: 18,
            borderRadius: 24,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 }}>
            {t.t('reg.noInstitutionsTitle')}
          </h2>
          <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('reg.noInstitutionsSub')}
          </span>
        </section>
        <div style={footer}>
          <button
            type="button"
            onClick={() => onNavigate('institucion')}
            style={{ ...saveBtn, justifyContent: 'center' }}
          >
            {t.t('reg.addInstitution')}
          </button>
        </div>
      </div>,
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
  const sameDayFirst: Guardia | undefined = evaluation.conflicts.sameDay[0];
  const overlapInst = overlapFirst ? institutionsById.get(overlapFirst.institutionId) : undefined;
  const lbl = (on: boolean) => (on ? '#FFFFFF' : 'var(--muted)');
  const otherJornada = blockMode === 'diurna' ? 'nocturna' : 'diurna';

  const alertBox = (tone: 'bad' | 'soft', children: ReactNode, role: 'alert' | 'status') => (
    <section
      role={role}
      style={{
        margin: '14px 16px 0px',
        padding: '12px 14px',
        borderRadius: 20,
        background: tone === 'bad' ? 'var(--bad-bg)' : 'var(--soft)',
        color: tone === 'bad' ? 'var(--bad-dark)' : 'var(--ink)',
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
      }}
    >
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          background: tone === 'bad' ? '#D6336C' : 'var(--ink)',
          color: tone === 'bad' ? '#FFFFFF' : 'var(--bg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Svg size={18} sw={2.2}>
          {PATH.alert}
        </Svg>
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        {children}
      </div>
    </section>
  );

  return wrapDesktop(
    <div style={pageStyle}>
      {header}

      <section
        aria-label={t.t('reg.feePreview')}
        style={{ display: 'flex', justifyContent: 'center', paddingTop: 14 }}
      >
        <div style={{ position: 'relative', width: 236, height: 236 }}>
          {isOverlap && overlapFirst && (
            <>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  background: dialGradient(
                    overlapFirst.jornada,
                    overlapFirst.start,
                    overlapFirst.end,
                    '#D6336C',
                    'transparent',
                  ).gradient,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 6,
                  borderRadius: '50%',
                  background: 'var(--bg)',
                }}
              />
            </>
          )}
          <div
            style={{ position: 'absolute', inset: 10, borderRadius: '50%', background: gradient }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 28,
              borderRadius: '50%',
              background: 'var(--cell)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              boxShadow: '0 6px 18px rgba(29,27,44,0.08)',
            }}
          >
            <span style={eyebrow}>{t.t('reg.vasAGenerar')}</span>
            <span
              style={{
                fontFamily: DISPLAY,
                fontSize: 31,
                fontWeight: 800,
                letterSpacing: -1,
                lineHeight: 1.05,
              }}
            >
              {t.money(effectiveAmount)}
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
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
          <span
            style={{
              ...dialLbl,
              top: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              color: lbl(activeAngles.top),
            }}
          >
            00
          </span>
          <span
            style={{
              ...dialLbl,
              bottom: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              color: lbl(activeAngles.bottom),
            }}
          >
            12
          </span>
          <span
            style={{
              ...dialLbl,
              left: 13,
              top: '50%',
              transform: 'translateY(-50%)',
              color: lbl(activeAngles.left),
            }}
          >
            18
          </span>
          <span
            style={{
              ...dialLbl,
              right: 13,
              top: '50%',
              transform: 'translateY(-50%)',
              color: lbl(activeAngles.right),
            }}
          >
            06
          </span>
        </div>
      </section>

      {isOverlap &&
        overlapFirst &&
        alertBox(
          'bad',
          <>
            <strong style={{ fontSize: 14, fontWeight: 800 }}>{t.t('reg.conflictTitle')}</strong>
            <span style={{ fontSize: 12.5, lineHeight: 1.4, fontWeight: 600 }}>
              {t.t('reg.conflictLead', {
                jornada: t.t(`jornada.${overlapFirst.jornada}`).toLowerCase(),
              })}{' '}
              <b>{overlapInst?.name ?? overlapFirst.institutionId}</b>{' '}
              {t.t('reg.conflictWhen', {
                date: t.date(overlapFirst.date).replace(/[.,]/g, ''),
                start: overlapFirst.start,
                end: overlapFirst.end,
              })}
            </span>
            {blockMode !== '24h' && (
              <button
                type="button"
                onClick={() => selectBlock(otherJornada)}
                style={{
                  alignSelf: 'flex-start',
                  height: 32,
                  padding: '0px 12px',
                  borderRadius: 16,
                  border: 'none',
                  background: 'var(--bad-dark)',
                  color: '#FFFFFF',
                  font: '800 12px Manrope, sans-serif',
                }}
              >
                {t.t('reg.switchTo', { jornada: t.t(`jornada.${otherJornada}`).toLowerCase() })}
              </button>
            )}
          </>,
          'alert',
        )}

      {isSameDay &&
        sameDayFirst &&
        (() => {
          const inst = institutionsById.get(sameDayFirst.institutionId);
          return (
            <SolBanner kind="amb" icon="info" title={t.t('reg.sameDayTitle')}>
              <Rich
                text={t.t('reg.sameDayText', {
                  jornada: t.t(`jornada.${sameDayFirst.jornada}`),
                  inst: inst?.name ?? '',
                  date: t.date(sameDayFirst.date).replace(/[.,]/g, ''),
                  start: sameDayFirst.start,
                  end: sameDayFirst.end,
                })}
              />
            </SolBanner>
          );
        })()}

      {(isLocked || errorMsg) &&
        alertBox(
          'bad',
          <span style={{ fontSize: 12.5, lineHeight: 1.4, fontWeight: 600 }}>
            {isLocked ? t.t('cal.lockedHint') : errorMsg}
          </span>,
          'alert',
        )}

      <section
        style={{ padding: '16px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <span style={eyebrow}>{t.t('reg.institution')}</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {institutions.map((inst) => {
            const active = inst.id === institution.id;
            return (
              <button
                key={inst.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectInstitution(inst.id)}
                style={{
                  height: 38,
                  padding: '0px 14px',
                  borderRadius: 19,
                  border: active ? 'none' : '1.5px solid var(--line)',
                  background: active ? inst.color : 'transparent',
                  color: active ? '#FFFFFF' : 'var(--ink)',
                  font: `${active ? 800 : 700} 13px Manrope, sans-serif`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: active ? '#FFFFFF' : inst.color,
                  }}
                />
                {shortName(inst.name)}
              </button>
            );
          })}
        </div>
      </section>

      <section
        style={{ padding: '14px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <span style={eyebrow}>{t.t('reg.dateMonth', { month: monthHeading })}</span>
        <div
          style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0px, 1fr))', gap: 6 }}
        >
          {weekDates.map((d) => {
            const active = d === date;
            const wd = t.date(d, { weekday: 'short' }).replace('.', '').slice(0, 2).toUpperCase();
            return (
              <button
                key={d}
                type="button"
                aria-pressed={active}
                onClick={() => setDate(d)}
                style={{
                  height: 52,
                  borderRadius: 16,
                  border: 'none',
                  background: active ? 'var(--ink)' : 'var(--soft)',
                  color: active ? 'var(--bg)' : 'var(--ink)',
                  fontFamily: 'Manrope, sans-serif',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 1,
                  padding: 0,
                }}
              >
                <span style={{ fontSize: 10, fontWeight: 800, opacity: 0.75 }}>{wd}</span>
                <span style={{ fontSize: 16, fontWeight: 800 }}>{Number(d.slice(8, 10))}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        style={{ padding: '14px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <span style={eyebrow}>{t.t('reg.jornada')}</span>
        <div
          style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0px, 1fr))', gap: 10 }}
        >
          {(['diurna', 'nocturna'] as const).map((j) => {
            const on = blockMode === j || blockMode === '24h';
            const dia = j === 'diurna';
            return (
              <button
                key={j}
                type="button"
                aria-pressed={blockMode === j}
                onClick={() => selectBlock(j)}
                style={{
                  height: 62,
                  borderRadius: 20,
                  border: `2px solid ${on ? (dia ? '#FF7A1A' : 'var(--ink)') : 'var(--line)'}`,
                  background: on ? (dia ? 'var(--sol-bg)' : 'var(--ink)') : 'transparent',
                  color: on && !dia ? 'var(--bg)' : 'var(--ink)',
                  fontFamily: 'Manrope, sans-serif',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '0px 14px',
                  textAlign: 'left',
                }}
              >
                {dia ? (
                  <Svg size={26} join={false} style={{ color: 'var(--sol-ink)' }}>
                    {PATH.sun}
                  </Svg>
                ) : (
                  <Svg size={24}>{PATH.moon}</Svg>
                )}
                <span style={{ display: 'flex', flexDirection: 'column' }}>
                  <b style={{ fontSize: 14 }}>{t.t(`jornada.${j}`)}</b>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      ...(on && !dia ? { opacity: 0.75 } : { color: 'var(--muted)' }),
                    }}
                  >
                    {`${institution.times[j].start} → ${institution.times[j].end}`}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {firstPreview && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
            {t.t('reg.autoRate', {
              weekday: t.date(date, { weekday: 'long' }),
              dayType:
                firstPreview.holidayName ?? t.t(`tipoDia.${firstPreview.tipoDia}`).toLowerCase(),
              inst: institution.name,
            })}
            {evaluation.inheritsFrom &&
              ` · ${t.t('rate.inherits', {
                source: `${t.t(`jornada.${evaluation.inheritsFrom.jornada}`).toLowerCase()} ${t
                  .t(`tipoDia.${evaluation.inheritsFrom.tipoDia}`)
                  .toLowerCase()}`,
              })}`}
          </span>
        )}
      </section>

      {!showMore && (
        <div style={footer}>
          <button
            type="button"
            disabled={isLocked || !evaluation.validTimes}
            onClick={() => void handleSave()}
            style={{ ...saveBtn, opacity: isLocked || !evaluation.validTimes ? 0.5 : 1 }}
          >
            <span>{isOverlap ? t.t('conflict.overlap.action') : t.t('reg.save')}</span>
            <span style={{ fontFamily: DISPLAY, color: '#FFB27A' }}>
              {t.money(effectiveAmount)}
            </span>
          </button>
        </div>
      )}

      {/* Beyond the reference's first screen: 24 h, other date, times, final amount and note. */}
      <section
        style={{ padding: '18px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <button
          type="button"
          aria-expanded={showMore}
          onClick={() => setShowMore((v) => !v)}
          style={{
            alignSelf: 'flex-start',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            border: 'none',
            background: 'transparent',
            padding: 0,
            ...eyebrow,
            font: '800 11px Manrope, sans-serif',
          }}
        >
          {t.t('reg.moreOptions')}
          <Svg size={14} sw={2.4} style={{ transform: showMore ? 'rotate(180deg)' : undefined }}>
            {PATH.chevronDown}
          </Svg>
        </button>
        {showMore && (
          <>
            {!editingGuardia && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  aria-pressed={blockMode === '24h'}
                  onClick={() => selectBlock(blockMode === '24h' ? 'diurna' : '24h')}
                  style={{
                    height: 38,
                    padding: '0px 14px',
                    borderRadius: 19,
                    border: blockMode === '24h' ? 'none' : '1.5px solid var(--line)',
                    background: blockMode === '24h' ? 'var(--ink)' : 'transparent',
                    color: blockMode === '24h' ? 'var(--bg)' : 'var(--ink)',
                    font: '700 13px Manrope, sans-serif',
                  }}
                >
                  {t.t('reg.full24h')}
                </button>
                {blockMode === '24h' && (
                  <button
                    type="button"
                    onClick={() => setStartWith24((s) => (s === 'diurna' ? 'nocturna' : 'diurna'))}
                    style={{
                      height: 38,
                      padding: '0px 14px',
                      borderRadius: 19,
                      border: '1.5px solid var(--line)',
                      background: 'transparent',
                      color: 'var(--ink)',
                      font: '700 13px Manrope, sans-serif',
                    }}
                  >
                    {t.t('reg.startWith')}: {t.t(`jornada.${startWith24}`)}
                  </button>
                )}
              </div>
            )}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0px, 1fr))',
                gap: 10,
              }}
            >
              <label
                style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn: '1 / -1' }}
              >
                <span style={eyebrow}>{t.t('reg.otherDate')}</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    if (e.target.value) setDate(e.target.value);
                  }}
                  style={field}
                />
              </label>
              {blockMode !== '24h' && (
                <>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ ...eyebrow, textTransform: 'uppercase' }}>
                      {t.t('reg.startTime')}
                    </span>
                    <input
                      type="time"
                      value={start}
                      onChange={(e) => {
                        const v = e.target.value;
                        setStart(v);
                        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) setBlockMode(jornadaOf(v));
                      }}
                      style={field}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ ...eyebrow, textTransform: 'uppercase' }}>
                      {t.t('reg.endTime')}
                    </span>
                    <input
                      type="time"
                      value={end}
                      onChange={(e) => setEnd(e.target.value)}
                      style={field}
                    />
                  </label>
                  <label
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      gridColumn: '1 / -1',
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span style={eyebrow}>{t.t('reg.amountLabel')}</span>
                      {isManualOverride && (
                        <button
                          type="button"
                          onClick={() => setManualAmountText(null)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--sol-ink)',
                            font: '800 12px Manrope, sans-serif',
                            padding: 0,
                          }}
                        >
                          {t.t('reg.amountReset')}
                        </button>
                      )}
                    </span>
                    <span style={{ ...field, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ color: 'var(--muted)' }}>{currency.symbol}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={t.t('reg.amountLabel')}
                        value={
                          manualAmountText ?? formatNumber(evaluation.totalSuggested, currency)
                        }
                        onChange={(e) => setManualAmountText(e.target.value)}
                        style={{
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          font: 'inherit',
                          flex: 1,
                          minWidth: 0,
                          padding: 0,
                        }}
                      />
                    </span>
                    {isManualOverride && (
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                        {t.t('reg.amountManual', { suggested: t.money(evaluation.totalSuggested) })}
                      </span>
                    )}
                  </label>
                  <label
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      gridColumn: '1 / -1',
                    }}
                  >
                    <span style={eyebrow}>{t.t('reg.noteLabel')}</span>
                    <input
                      type="text"
                      value={note}
                      placeholder={t.t('reg.notePlaceholder')}
                      onChange={(e) => setNote(e.target.value)}
                      style={field}
                    />
                  </label>
                </>
              )}
            </div>
          </>
        )}
      </section>

      {showMore && (
        <div style={footer}>
          <button
            type="button"
            disabled={isLocked || !evaluation.validTimes}
            onClick={() => void handleSave()}
            style={{ ...saveBtn, opacity: isLocked || !evaluation.validTimes ? 0.5 : 1 }}
          >
            <span>{isOverlap ? t.t('conflict.overlap.action') : t.t('reg.save')}</span>
            <span style={{ fontFamily: DISPLAY, color: '#FFB27A' }}>
              {t.money(effectiveAmount)}
            </span>
          </button>
        </div>
      )}
      {confirmDelete && editingGuardia && (
        <SolDialog
          icon="trash"
          kind="bad"
          onClose={() => setConfirmDelete(false)}
          title={t.t('guardia.deleteTitle')}
          text={
            <Rich
              text={t.t('guardia.deleteText', {
                jornada: t.t(`jornada.${editingGuardia.jornada}`),
                inst: institutionsById.get(editingGuardia.institutionId)?.name ?? '',
                date: t.date(editingGuardia.date).replace(/[.,]/g, ''),
                amount: t.money(editingGuardia.amount),
              })}
            />
          }
          extra={
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
              {t.t('guardia.deleteUndoHint')}
            </span>
          }
          actions={
            <>
              <SolBtn kind="bad" h={54} onClick={() => void handleDelete()}>
                {t.t('guardia.deleteConfirm')}
              </SolBtn>
              <SolBtn kind="ghost" h={54} onClick={() => setConfirmDelete(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </div>,
  );
}

const page: CSSProperties = {
  position: 'relative',
  minHeight: '100dvh',
  boxSizing: 'border-box',
  background: 'var(--bg)',
  color: 'var(--ink)',
  fontFamily: 'Manrope, system-ui, sans-serif',
  display: 'flex',
  flexDirection: 'column',
};

/** The reference pins the CTA 22 px above the bottom edge; sticky keeps that on long pages. */
const footer: CSSProperties = {
  position: 'sticky',
  bottom: 22,
  margin: 'auto 16px 22px',
  paddingTop: 28,
  zIndex: 2,
};

const saveBtn: CSSProperties = {
  width: '100%',
  height: 58,
  borderRadius: 22,
  border: 'none',
  background: 'var(--ink)',
  color: 'var(--bg)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0px 22px',
  font: '800 15px Manrope, sans-serif',
};

const dialLbl: CSSProperties = { position: 'absolute', fontSize: 10, fontWeight: 800 };
