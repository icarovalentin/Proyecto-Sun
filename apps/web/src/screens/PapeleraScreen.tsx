import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { GuardiaConflictError, LockedError } from '@sun/data';
import { COUNTRIES, todayIn, type Guardia, type IsoDate } from '@sun/core';
import { DISPLAY, SolBanner, SolBtn, SolDialog, SolIcon } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import { ClashDialog } from '../equipos/ClashNotice';
import {
  blockingClashes,
  clashesWith,
  personalSlots,
  rangeOfTimes,
  teamSlots,
  type BusySlot,
} from '../equipos/clashes';
import { useMyTeamShifts } from '../equipos/useMyTeamShifts';
import { shortName } from '../ui/names';
import { circleBtn, eyebrow } from '../ui/sol';
import { conflictChanges, type ConflictField } from './conflictDiff';
import { CobroConflictCard } from '../finanzas/CobroConflictCard';

export interface ConflictVersionPair {
  kept: Guardia;
  keptSource: string;
  lost: Guardia;
  lostSource: string;
}

const pageStyle: CSSProperties = {
  position: 'relative',
  minHeight: '100dvh',
  boxSizing: 'border-box',
  paddingBottom: 28,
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

/** "22:41" in the country's time zone, as ref 39 shows the moment of each version. */
function editedTime(iso: string, locale: string, timeZone: string): string | null {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(when);
}

/**
 * Whole days between the deletion day and today, both in the country's time zone,
 * for ref 39's "eliminada hace 2 días". Null when the deletion time can't be read.
 */
export function daysSinceDeletion(
  deletedAt: string,
  today: IsoDate,
  timeZone: string,
): number | null {
  const when = new Date(deletedAt);
  if (Number.isNaN(when.getTime())) return null;
  const day = todayIn(timeZone, when);
  const diff = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000,
  );
  return Number.isNaN(diff) ? null : Math.max(0, diff);
}

function SplitBadge({ jornada, color }: { jornada: Guardia['jornada']; color: string }) {
  return (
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
        flexShrink: 0,
      }}
    >
      <span
        style={{
          flex: '1 1 0%',
          background: jornada === 'diurna' ? color : 'transparent',
        }}
      />
      <span style={{ height: 1.5, background: 'var(--cell)' }} />
      <span
        style={{
          flex: '1 1 0%',
          background: jornada === 'nocturna' ? color : 'transparent',
        }}
      />
    </span>
  );
}

/**
 * Ref 39 (`39-conflicto-papelera.html`), with ref 53 for what changed: Trash & sync-conflict versions.
 * Lists soft-deleted guardias from local DB (`deletedGuardias`) with working Restore.
 */
export function PapeleraScreen({
  onBack,
  conflict: initialConflict = null,
}: {
  onBack: () => void;
  conflict?: ConflictVersionPair | null;
}) {
  const { store, state } = useSun();
  const {
    t,
    institutions,
    deletedInstitutions,
    guardias,
    deletedGuardias,
    conflicts,
    cobroConflicts: cobroCards,
  } = state;
  const myTeamShifts = useMyTeamShifts();
  const [clash, setClash] = useState<{ slots: BusySlot[]; accept?: () => void } | null>(null);
  /**
   * Whether the time was taken meanwhile. It opens the warnings, and `retry` runs once both are
   * accepted; the same institution or a team offers no way on.
   */
  const asksAboutClash = (shown: Guardia, retry: () => void): boolean => {
    const slots = clashesWith(
      [rangeOfTimes(shown.date, shown.start, shown.end)],
      [...personalSlots(guardias, institutions), ...teamSlots(myTeamShifts)],
      shown.id,
    );
    if (slots.length === 0) return false;
    const blocks = blockingClashes(slots, shown.institutionId);
    setClash(blocks.length > 0 ? { slots: blocks } : { slots, accept: retry });
    return true;
  };
  const restoreBusy = useRef(false);
  const deletedHeadingRef = useRef<HTMLHeadingElement>(null);
  const restoreAlertRef = useRef<HTMLDivElement>(null);
  const [restoring, setRestoring] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [confirmAll, setConfirmAll] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [manualConflict, setManualConflict] = useState<ConflictVersionPair | null>(initialConflict);

  useEffect(() => {
    let active = true;
    setRefreshing(true);
    setRefreshFailed(false);
    void store
      .refresh()
      .catch(() => {
        if (active) setRefreshFailed(true);
      })
      .finally(() => {
        if (active) setRefreshing(false);
      });
    return () => {
      active = false;
    };
  }, [store]);

  useEffect(() => {
    if (restoreError || refreshFailed) restoreAlertRef.current?.focus();
  }, [restoreError, refreshFailed]);

  const instById = useMemo(
    () => new Map([...deletedInstitutions, ...institutions].map((i) => [i.id, i])),
    [institutions, deletedInstitutions],
  );
  const timeZone = COUNTRIES[t.country].timeZone;

  /** Ref 53: the field that differs between the two versions, on a soft amber background. */
  const mark = (text: string, changed: boolean): ReactNode =>
    changed ? (
      <span
        data-changed="true"
        style={{
          padding: '1px 6px',
          borderRadius: 7,
          background: 'var(--amb-bg)',
          color: 'var(--amb-ink)',
          fontWeight: 800,
        }}
      >
        {text}
      </span>
    ) : (
      text
    );

  /** Institution and date of a version, each marked when it differs from the other version. */
  const versionTitle = (g: Guardia, changed: ConflictField[]): ReactNode => (
    <>
      {mark(
        shortName(instById.get(g.institutionId)?.name ?? t.t('inst.deletedName')),
        changed.includes('institution'),
      )}{' '}
      · {mark(cleanDate(t.date(g.date)), changed.includes('date'))}
    </>
  );

  /** Ref 53 meta lines: jornada and hours, then the kind of value and where and when it was edited. */
  const versionMeta = (g: Guardia, source: string, changed: ConflictField[]): ReactNode => {
    const amountKind = t.t(g.amountIsManual ? 'trash.amountManual' : 'trash.amountSuggested');
    const time = editedTime(g.updatedAt, t.locale, timeZone);
    const where =
      time === null
        ? t.t('trash.versionSourceNoTime', { source })
        : t.t('trash.versionSource', { source, time });
    const lineStyle: CSSProperties = { fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' };
    return (
      <>
        <span style={lineStyle}>
          {mark(t.t(`jornada.${g.jornada}`), changed.includes('jornada'))} ·{' '}
          {mark(
            t.t('trash.versionHours', { start: g.start, end: g.end }),
            changed.includes('horario'),
          )}
        </span>
        <span style={lineStyle}>
          {mark(amountKind, changed.includes('valor'))} · {where}
        </span>
      </>
    );
  };

  const storedConflict = useMemo(() => {
    const first = conflicts.find((c) => c.entity === 'guardias');
    if (!first || first.seq === undefined) return null;
    const lost = first.record as Guardia;
    // Deleted on another device while it was edited here: the deletion is what stayed.
    const kept = [...guardias, ...deletedGuardias].find((g) => g.id === lost.id) ?? lost;
    return {
      seq: first.seq,
      pair: {
        kept,
        keptSource: t.t('sync.serverSource'),
        lost,
        lostSource: t.t('sync.deviceSource'),
      },
    };
  }, [conflicts, guardias, deletedGuardias, t]);

  const conflict = manualConflict ?? storedConflict?.pair ?? null;
  const changed = conflict ? conflictChanges(conflict.kept, conflict.lost) : [];
  const changedSummary =
    changed.length === 0
      ? ''
      : t.t(changed.length === 1 ? 'trash.changedOne' : 'trash.changedMany', {
          fields: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(
            changed.map((field) => t.t(`trash.field.${field}`)),
          ),
        });

  const handleRestoreDeleted = async (shown: Guardia, acceptClash = false) => {
    if (restoreBusy.current || refreshing) return;
    if (!acceptClash && asksAboutClash(shown, () => void handleRestoreDeleted(shown, true))) return;
    restoreBusy.current = true;
    setRestoring(true);
    setRestoreError('');
    setRefreshFailed(false);
    try {
      await store.restoreGuardia(shown, shown, undefined, acceptClash);
      deletedHeadingRef.current?.focus();
    } catch (error) {
      if (error instanceof ValidationException) {
        setRestoreError(error.errors.map((key) => t.t(key)).join(' '));
        return;
      }
      if (error instanceof GuardiaConflictError || error instanceof LockedError) {
        setRestoreError(
          error instanceof GuardiaConflictError
            ? t.t('trash.restoreConflict')
            : t.t('trash.restoreLocked'),
        );
        return;
      }
      try {
        const refreshed = await store.refresh();
        if (refreshed.guardias.some((guardia) => guardia.id === shown.id)) {
          deletedHeadingRef.current?.focus();
        } else {
          setRestoreError(t.t('trash.restoreFailed'));
        }
      } catch {
        setRefreshFailed(true);
      }
    } finally {
      restoreBusy.current = false;
      setRestoring(false);
    }
  };

  /** Deleting an institution sends all its guardias here; one by one they would take forever. */
  const handleRestoreAll = async () => {
    setConfirmAll(false);
    if (restoreBusy.current || refreshing) return;
    restoreBusy.current = true;
    setRestoring(true);
    setRestoreError('');
    setRefreshFailed(false);
    let failed = 0;
    for (const shown of deletedGuardias) {
      try {
        // One that clashes stays here: restored one by one, it shows its warnings.
        const range = rangeOfTimes(shown.date, shown.start, shown.end);
        if (clashesWith([range], teamSlots(myTeamShifts)).length > 0) throw new Error('clash');
        await store.restoreGuardia(shown, shown);
      } catch {
        failed += 1;
      }
    }
    if (failed > 0) setRestoreError(t.t('trash.restoreAllFailed', { count: failed }));
    else deletedHeadingRef.current?.focus();
    restoreBusy.current = false;
    setRestoring(false);
  };

  const resolveConflict = async (useLost: boolean, acceptClash = false) => {
    if (!conflict || restoreBusy.current) return;
    const { kept, lost } = conflict;
    // Keeping the time it already has takes nothing new.
    const sameTime =
      !kept.deletedAt &&
      kept.institutionId === lost.institutionId &&
      kept.date === lost.date &&
      kept.start === lost.start &&
      kept.end === lost.end;
    if (
      useLost &&
      !acceptClash &&
      !sameTime &&
      asksAboutClash(lost, () => void resolveConflict(true, true))
    )
      return;
    restoreBusy.current = true;
    setRestoring(true);
    setRestoreError('');
    try {
      if (storedConflict && !manualConflict) {
        await store.resolveConflict(storedConflict.seq, useLost, acceptClash);
        return;
      }
      if (useLost) await store.restoreGuardia(lost, undefined, undefined, acceptClash);
      setManualConflict(null);
    } catch (error) {
      setRestoreError(
        error instanceof ValidationException
          ? error.errors.map((key) => t.t(key)).join(' ')
          : t.t(error instanceof LockedError ? 'trash.restoreLocked' : 'trash.restoreFailed'),
      );
    } finally {
      restoreBusy.current = false;
      setRestoring(false);
    }
  };

  return (
    <div style={pageStyle}>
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
          {t.t('trash.title')}
        </h1>
        <span style={{ width: 44 }} />
      </header>

      {clash && (
        <ClashDialog
          t={t}
          slots={clash.slots}
          way="clash.wayTeam"
          onAccept={
            clash.accept &&
            (() => {
              setClash(null);
              clash.accept?.();
            })
          }
          onClose={() => setClash(null)}
        />
      )}

      {cobroCards.map((item) => (
        <CobroConflictCard key={item.seq} conflict={item} />
      ))}

      {conflict && (
        <>
          <SolBanner
            kind="amb"
            icon="refresh"
            title={t.t(
              conflict.kept.deletedAt ? 'trash.conflictDeletedTitle' : 'trash.conflictTitle',
            )}
          >
            {changedSummary ? `${changedSummary} ` : ''}
            {t.t(conflict.kept.deletedAt ? 'trash.conflictDeletedBody' : 'trash.conflictBody')}
          </SolBanner>

          <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('trash.keptHeading')}</h2>
          <div
            style={{
              margin: '0px 16px',
              borderRadius: 22,
              background: 'var(--cell)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center' }}>
              <SplitBadge
                jornada={conflict.kept.jornada}
                color={instById.get(conflict.kept.institutionId)?.color ?? '#3E3A4D'}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ fontSize: 14.5, fontWeight: 800 }}>
                  {versionTitle(conflict.kept, changed)}
                </span>
                {versionMeta(conflict.kept, conflict.keptSource, changed)}
              </div>
              <b style={{ ...DISPLAY, fontSize: 15 }}>{t.money(conflict.kept.amount)}</b>
            </div>
          </div>

          <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('trash.lostHeading')}</h2>
          <div
            style={{
              margin: '0px 16px',
              borderRadius: 22,
              background: 'var(--cell)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: 14,
                display: 'flex',
                gap: 12,
                alignItems: 'center',
                borderBottom: '1px solid var(--line-soft)',
              }}
            >
              <SplitBadge
                jornada={conflict.lost.jornada}
                color={instById.get(conflict.lost.institutionId)?.color ?? '#3E3A4D'}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ fontSize: 14.5, fontWeight: 800 }}>
                  {versionTitle(conflict.lost, changed)}
                </span>
                {versionMeta(conflict.lost, conflict.lostSource, changed)}
              </div>
              <b style={{ ...DISPLAY, fontSize: 15, color: 'var(--muted)' }}>
                {t.money(conflict.lost.amount)}
              </b>
            </div>
            <div style={{ padding: '10px 14px', display: 'flex', gap: 8 }}>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void resolveConflict(true)}
                style={{
                  flex: 1,
                  height: 42,
                  borderRadius: 18,
                  border: 'none',
                  background: 'var(--ink)',
                  color: 'var(--bg)',
                  font: '800 13px Manrope, sans-serif',
                }}
              >
                {t.t('trash.useVersion')}
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void resolveConflict(false)}
                style={{
                  flex: 1,
                  height: 42,
                  borderRadius: 18,
                  border: '1.5px solid var(--line)',
                  background: 'transparent',
                  color: 'var(--ink)',
                  font: '800 13px Manrope, sans-serif',
                }}
              >
                {t.t('trash.discard')}
              </button>
            </div>
          </div>
          {changed.length > 0 && (
            <p
              style={{
                margin: '10px 24px 0px',
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--muted)',
              }}
            >
              {t.t('trash.diffHint')}
            </p>
          )}
        </>
      )}

      {(restoreError || refreshFailed) && (
        <div
          ref={restoreAlertRef}
          role="alert"
          tabIndex={-1}
          style={{
            margin: '16px 16px 0',
            padding: '12px 14px',
            borderRadius: 18,
            background: 'var(--bad-bg)',
            color: 'var(--bad-dark)',
            fontSize: 12.5,
            fontWeight: 700,
            lineHeight: 1.4,
          }}
        >
          {restoreError || t.t('trash.refreshFailed')}
        </div>
      )}

      <h2 ref={deletedHeadingRef} tabIndex={-1} style={{ ...eyebrow, margin: '16px 20px 8px' }}>
        {t.t('trash.deletedHeading')}
      </h2>
      <div
        style={{
          margin: '0px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        {deletedGuardias.length === 0 ? (
          <div
            style={{
              padding: 16,
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1.45,
              color: 'var(--muted)',
            }}
          >
            {t.t('trash.empty')}
          </div>
        ) : (
          deletedGuardias.map((g, idx) => {
            const inst = instById.get(g.institutionId);
            const delDay = g.deletedAt ? g.deletedAt.slice(0, 10) : g.date;
            const daysAgo = g.deletedAt
              ? daysSinceDeletion(g.deletedAt, state.today, timeZone)
              : null;
            return (
              <div
                key={g.id}
                style={{
                  padding: '12px 14px',
                  display: 'flex',
                  gap: 12,
                  alignItems: 'center',
                  borderBottom:
                    idx === deletedGuardias.length - 1 ? 'none' : '1px solid var(--line-soft)',
                }}
              >
                <SplitBadge jornada={g.jornada} color={inst?.color ?? '#3E3A4D'} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 14.5, fontWeight: 800 }}>
                    {shortName(inst?.name ?? t.t('inst.deletedName'))} · {cleanDate(t.date(g.date))}
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                    {daysAgo === null
                      ? t.t('trash.deletedMeta', {
                          jornada: t.t(`jornada.${g.jornada}`),
                          date: cleanDate(t.date(delDay)),
                        })
                      : t.t('trash.deletedAgo', {
                          jornada: t.t(`jornada.${g.jornada}`),
                          days: daysAgo,
                        })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRestoreDeleted(g)}
                  disabled={restoring || refreshing}
                  style={{
                    height: 36,
                    padding: '0 14px',
                    borderRadius: 18,
                    border: '1.5px solid var(--line)',
                    background: 'transparent',
                    color: 'var(--ink)',
                    font: '800 12.5px Manrope, sans-serif',
                    flexShrink: 0,
                  }}
                >
                  {t.t('trash.restore')}
                </button>
              </div>
            );
          })
        )}
      </div>
      {deletedGuardias.length > 1 && (
        <div style={{ margin: '12px 16px 0px' }}>
          <SolBtn
            kind="ghost"
            h={48}
            disabled={restoring || refreshing}
            onClick={() => setConfirmAll(true)}
          >
            {t.t('trash.restoreAll', { count: deletedGuardias.length })}
          </SolBtn>
        </div>
      )}
      {confirmAll && deletedGuardias.length > 0 && (
        <SolDialog
          icon="alert"
          kind="amb"
          title={t.t('trash.restoreAllTitle', { count: deletedGuardias.length })}
          text={t.t('trash.restoreAllText')}
          onClose={() => setConfirmAll(false)}
          actions={
            <>
              <SolBtn kind="ink" onClick={() => void handleRestoreAll()}>
                {t.t('trash.restoreAll', { count: deletedGuardias.length })}
              </SolBtn>
              <SolBtn kind="ghost" onClick={() => setConfirmAll(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </div>
  );
}
