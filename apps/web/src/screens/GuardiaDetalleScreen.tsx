import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { crossesMidnight, guardiaTipo, isGuardiaLocked } from '@sun/core';
import { GuardiaConflictError, LockedError } from '@sun/data';
import { capitalize } from '../calendar/calendarModel';
import { DISPLAY, Rich, SolBanner, SolBtn, SolDialog, SolIcon } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import type { AppRoute } from '../routes';
import { circleBtn, eyebrow } from '../ui/sol';
import { offerUndoDelete } from '../ui/undo';

export interface GuardiaDetalleScreenProps {
  isSessionCurrent?: () => boolean;
  guardiaId?: string | null;
  onBack: () => void;
  onNavigate: (
    route: AppRoute,
    opts?: { editId?: string; duplicateId?: string; batchKey?: string },
  ) => void;
}

const pageStyle: CSSProperties = {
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

function cleanDate(text: string): string {
  return text.replace(/[.,]/g, '').trim();
}

function DetailRow({
  label,
  value,
  last = false,
  onClick,
}: {
  label: string;
  value: ReactNode;
  last?: boolean;
  onClick?: () => void;
}) {
  const style: CSSProperties = {
    minHeight: 46,
    padding: '0px 16px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottom: last ? 'none' : '1px solid var(--line-soft)',
    boxSizing: 'border-box',
  };
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        style={{
          ...style,
          width: '100%',
          borderTop: 'none',
          borderLeft: 'none',
          borderRight: 'none',
          background: 'transparent',
          color: 'var(--ink)',
          fontFamily: 'inherit',
          textAlign: 'left',
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>{label}</span>
        <span style={{ fontSize: 14, fontWeight: 800, textAlign: 'right' }}>{value}</span>
      </button>
    );
  }
  return (
    <div style={style}>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>{label}</span>
      <span style={{ fontSize: 14, fontWeight: 800, textAlign: 'right' }}>{value}</span>
    </div>
  );
}

/**
 * Full-screen Solsticio shift detail (refs 21 and 23).
 * Shows locked banner + actions when in a paid batch (R12), or Edit / Duplicate / Delete (ref 29).
 */
export function GuardiaDetalleScreen({
  guardiaId,
  onBack,
  onNavigate,
  isSessionCurrent,
}: GuardiaDetalleScreenProps) {
  const { store, state, auth } = useSun();
  const { t, institutions, guardias, cobros, batches } = state;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const guardia = useMemo(
    () => (guardiaId ? guardias.find((g) => g.id === guardiaId) : guardias[0]) ?? null,
    [guardiaId, guardias],
  );

  const inst = useMemo(
    () => (guardia ? institutions.find((i) => i.id === guardia.institutionId) : undefined),
    [guardia, institutions],
  );

  const batch = useMemo(
    () =>
      guardia
        ? batches.find(
            (b) =>
              b.institutionId === guardia.institutionId && b.period === guardia.date.slice(0, 7),
          )
        : undefined,
    [batches, guardia],
  );

  const locked = guardia ? isGuardiaLocked(guardia, cobros) : false;

  const header = (right?: ReactNode) => (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 16px 0px',
      }}
    >
      <button type="button" aria-label={t.t('nav.back')} onClick={onBack} style={circleBtn}>
        <SolIcon name="back" size={20} sw={2.2} />
      </button>
      <h1 style={{ margin: 0, ...DISPLAY, fontSize: 20, fontWeight: 800 }}>
        {t.t('guardia.detailTitle')}
      </h1>
      {right ?? <span style={{ width: 44 }} />}
    </header>
  );

  if (!guardia) {
    return (
      <div style={pageStyle}>
        {header()}
        <section
          style={{
            margin: '14px 16px 0px',
            padding: 18,
            borderRadius: 28,
            background: 'var(--cell)',
            fontSize: 13,
            fontWeight: 600,
            color: 'var(--muted)',
          }}
        >
          {t.t('guardia.notFound')}
        </section>
      </div>
    );
  }

  const instName = inst?.name ?? guardia.institutionId;
  const instColor = inst?.color ?? '#3E3A4D';
  const tipo = guardia.tipo == null && guardia.coberturaDe ? 'cobertura' : guardiaTipo(guardia);
  const rateSourceName =
    guardia.institucionOriginalId && guardia.institucionOriginalId !== guardia.institutionId
      ? (institutions.find((item) => item.id === guardia.institucionOriginalId)?.name ??
        guardia.institucionOriginalId)
      : null;
  const crosses = crossesMidnight(guardia.start, guardia.end);
  const shortDate = cleanDate(t.date(guardia.date));
  const monthLabelLower = t.date(`${guardia.date.slice(0, 7)}-01`, { month: 'long' });
  const monthLabelCap = capitalize(monthLabelLower);

  const statusPill = (() => {
    if (locked) {
      return {
        bg: 'var(--ok-bg)',
        fg: 'var(--ok-ink)',
        label: t.t('fin.statusCobrado'),
        lock: true,
      };
    }
    if (batch?.status === 'atrasado') {
      return {
        bg: 'var(--bad-bg)',
        fg: 'var(--bad-ink)',
        label: t.t('fin.statusVencido'),
        lock: false,
      };
    }
    return {
      bg: 'var(--sol-bg)',
      fg: 'var(--sol-ink-badge)',
      label: t.t('fin.statusPendiente'),
      lock: false,
    };
  })();

  const dueStr = batch ? cleanDate(t.date(batch.dueDate, { day: 'numeric', month: 'short' })) : '';
  const dueText = batch
    ? batch.status === 'atrasado'
      ? t.t('fin.duePast', { date: dueStr })
      : t.t('fin.dueFuture', { date: dueStr })
    : '';
  const paidDateText = batch?.cobro
    ? cleanDate(t.date(batch.cobro.paidOn, { day: 'numeric', month: 'short' }))
    : '';

  const handleDelete = async () => {
    setConfirmDelete(false);
    setDeleteError(null);
    try {
      const offer = await store.removeGuardiaForUndo(guardia);
      if (isSessionCurrent && !isSessionCurrent()) return;
      offerUndoDelete(offer, `${store.db.name}:${auth.user?.id ?? 'guest'}`);
      onNavigate('calendario');
    } catch (err) {
      if (isSessionCurrent && !isSessionCurrent()) return;
      setDeleteError(
        t.t(
          err instanceof LockedError
            ? 'cal.lockedHint'
            : err instanceof GuardiaConflictError
              ? 'guardia.deleteConflict'
              : 'guardia.deleteFailed',
        ),
      );
    }
  };

  return (
    <div style={pageStyle}>
      {header(
        !locked ? (
          <button
            type="button"
            aria-label={t.t('guardia.moreOptions')}
            onClick={() => onNavigate('registro', { editId: guardia.id })}
            style={circleBtn}
          >
            <SolIcon name="dots" size={20} sw={2.2} />
          </button>
        ) : undefined,
      )}

      <section
        style={{
          margin: '14px 16px 0px',
          padding: 18,
          borderRadius: 28,
          background: 'var(--cell)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <span
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 800 }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: instColor,
                flexShrink: 0,
              }}
            />
            {instName}
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              height: 26,
              padding: '0px 10px',
              borderRadius: 13,
              background: statusPill.bg,
              color: statusPill.fg,
              fontSize: 11.5,
              fontWeight: 800,
              whiteSpace: 'nowrap',
            }}
          >
            {statusPill.lock && <SolIcon name="lock" size={12} sw={2.6} />}
            {statusPill.label}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span
            style={{
              width: 44,
              height: 54,
              borderRadius: 12,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              border: '1.5px solid var(--line)',
              boxSizing: 'border-box',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                flex: '1 1 0%',
                background: guardia.jornada === 'diurna' ? instColor : 'transparent',
              }}
            />
            <span style={{ height: 1.5, background: 'var(--cell)' }} />
            <span
              style={{
                flex: '1 1 0%',
                background: guardia.jornada === 'nocturna' ? instColor : 'transparent',
              }}
            />
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span
              style={{
                ...DISPLAY,
                fontSize: 40,
                fontWeight: 800,
                letterSpacing: -1.4,
                lineHeight: 1,
              }}
            >
              {t.money(guardia.amount)}
            </span>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>
              {`${shortDate} · ${guardia.start} → ${guardia.end}`}
              {crosses ? ` (${t.t('guardia.nextDay')})` : ''}
            </span>
          </div>
        </div>
      </section>

      {locked && (
        <SolBanner
          kind="ok"
          icon="lock"
          title={t.t('guardia.lockedTitle')}
          action={batch ? t.t('fin.openBatch') : undefined}
          onAction={batch ? () => onNavigate('lote', { batchKey: batch.key }) : undefined}
        >
          {t.t('guardia.lockedText', { month: monthLabelLower })}
        </SolBanner>
      )}

      {deleteError && (
        <div role="alert" style={{ margin: '14px 16px 0', color: 'var(--bad-ink)' }}>
          {deleteError}
        </div>
      )}

      <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('guardia.sectionDetail')}</h2>
      <div
        style={{
          margin: '0px 16px',
          padding: 0,
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        {tipo !== 'regular' && (
          <DetailRow label={t.t('guardia.rowType')} value={t.t(`guardia.tipo.${tipo}`)} />
        )}
        {tipo === 'cobertura' && guardia.coberturaDe && (
          <DetailRow label={t.t('guardia.rowCoveredPerson')} value={guardia.coberturaDe} />
        )}
        {rateSourceName && (
          <DetailRow label={t.t('guardia.rowRateSource')} value={rateSourceName} />
        )}
        <DetailRow
          label={t.t('guardia.rowJornada')}
          value={`${t.t(`jornada.${guardia.jornada}`)} · ${t.t('guardia.hours', { hours: guardia.hours })}`}
        />
        <DetailRow
          label={t.t('guardia.rowDayType')}
          value={
            guardia.holidayOverride ? (
              <>
                {t.t(`tipoDia.${guardia.tipoDia}`)}{' '}
                <span style={{ fontWeight: 700, color: 'var(--muted)' }}>
                  · {t.t('guardia.manualTag')}
                </span>
              </>
            ) : guardia.holidayName ? (
              `${t.t(`tipoDia.${guardia.tipoDia}`)} · ${guardia.holidayName}`
            ) : (
              t.t(`tipoDia.${guardia.tipoDia}`)
            )
          }
        />
        <DetailRow label={t.t('guardia.rowRate')} value={`${t.money(guardia.rate)}/h`} />
        {(guardia.bonificacion ?? 0) > 0 && (
          <DetailRow
            label={t.t('guardia.bonificacionRow')}
            value={`+ ${t.money(guardia.bonificacion ?? 0)}`}
          />
        )}
        {!locked && (
          <DetailRow
            label={t.t('guardia.rowAmount')}
            last={!batch}
            value={
              <>
                {t.money(guardia.amount)}{' '}
                <span style={{ fontWeight: 700, color: 'var(--muted)' }}>
                  · {t.t(guardia.amountIsManual ? 'guardia.manualTag' : 'guardia.suggestedTag')}
                </span>
              </>
            }
          />
        )}
        {!locked && batch && (
          <DetailRow
            label={t.t('guardia.rowBatch')}
            last
            onClick={() => onNavigate('lote', { batchKey: batch.key })}
            value={`${monthLabelCap} · ${dueText}`}
          />
        )}
        {locked && batch?.cobro && (
          <DetailRow
            label={t.t('guardia.rowPaid')}
            last
            onClick={() => onNavigate('lote', { batchKey: batch.key })}
            value={t.t('guardia.paidBatchLine', {
              date: paidDateText,
              total: t.money(batch.total),
            })}
          />
        )}
      </div>

      {guardia.note.trim().length > 0 && (
        <>
          <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('guardia.sectionNote')}</h2>
          <div
            style={{
              margin: '0px 16px',
              padding: 0,
              borderRadius: 22,
              background: 'var(--cell)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '14px 16px',
                display: 'flex',
                gap: 10,
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.45,
                color: 'var(--ink-2)',
              }}
            >
              <SolIcon
                name="note"
                size={18}
                sw={2}
                color="var(--muted)"
                style={{ flexShrink: 0, marginTop: 1 }}
              />
              <span>{guardia.note}</span>
            </div>
          </div>
        </>
      )}

      {!locked ? (
        <div style={{ display: 'flex', gap: 8, padding: '16px 16px 22px' }}>
          <button
            type="button"
            onClick={() => onNavigate('registro', { editId: guardia.id })}
            style={actionBtn('var(--cell)', 'var(--ink)')}
          >
            <SolIcon name="edit" size={22} sw={2} />
            {t.t('cal.edit')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('registro', { duplicateId: guardia.id })}
            style={actionBtn('var(--cell)', 'var(--ink)')}
          >
            <SolIcon name="copy" size={22} sw={2} />
            {t.t('cal.duplicate')}
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            style={actionBtn('var(--bad-bg)', 'var(--bad-ink)')}
          >
            <SolIcon name="trash" size={22} sw={2} />
            {t.t('reg.delete')}
          </button>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, padding: '16px 16px 0px', opacity: 0.45 }}>
            <button type="button" disabled style={actionBtn('var(--cell)', 'var(--ink)', true)}>
              <SolIcon name="edit" size={22} sw={2} />
              {t.t('cal.edit')}
            </button>
            <button type="button" disabled style={actionBtn('var(--cell)', 'var(--ink)', true)}>
              <SolIcon name="lock" size={22} sw={2} />
              {t.t('cal.move')}
            </button>
            <button
              type="button"
              disabled
              style={actionBtn('var(--bad-bg)', 'var(--bad-ink)', true)}
            >
              <SolIcon name="trash" size={22} sw={2} />
              {t.t('reg.delete')}
            </button>
          </div>
          <div style={{ margin: 'auto 16px 0px', paddingTop: 24, paddingBottom: 22 }}>
            <SolBtn
              kind="outline"
              h={56}
              icon="copy"
              onClick={() => onNavigate('registro', { duplicateId: guardia.id })}
            >
              {t.t('guardia.duplicateOtherDate')}
            </SolBtn>
          </div>
        </>
      )}

      {confirmDelete && (
        <SolDialog
          icon="trash"
          kind="bad"
          onClose={() => setConfirmDelete(false)}
          title={t.t('guardia.deleteTitle')}
          text={
            <Rich
              text={t.t('guardia.deleteText', {
                jornada: t.t(`jornada.${guardia.jornada}`),
                inst: instName,
                date: cleanDate(t.date(guardia.date)),
                amount: t.money(guardia.amount),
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
    </div>
  );
}

function actionBtn(background: string, color: string, disabled = false): CSSProperties {
  return {
    flex: '1 1 0%',
    height: 74,
    borderRadius: 20,
    border: 'none',
    background,
    color,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    fontSize: 12.5,
    fontWeight: 800,
    fontFamily: 'inherit',
    cursor: disabled ? 'default' : 'pointer',
  };
}
