import { useEffect, useId, useMemo, useState } from 'react';
import {
  isGuardiaLocked,
  sumAmounts,
  type Cobro,
  type Guardia,
  type Institution,
  type Jornada,
} from '@sun/core';
import type { Translator } from '@sun/i18n';
import { DISPLAY, SolBtn, SolSheet, sheetDragLabels } from '../components/Overlays';
import type { GuardiaPair, GuardiasChange, GuardiasChangePlan, SunStore } from '../data/store';
import { slotPlace, type BusySlot } from '../equipos/clashes';
import { commonJornada, settleChange } from './bulkChange';

const hours = (g: Guardia) => `${g.start}–${g.end}`;

/**
 * The guardias of the chosen days, to change or delete together. Each one can be left out, and the
 * list shows the new time and amount before anything is saved.
 */
export function BulkGuardiasSheet({
  t,
  mode,
  store,
  guardias,
  institutions,
  cobros,
  busySlots,
  hasTeamShifts,
  saving,
  onClose,
  onChange,
  onDelete,
}: {
  t: Translator;
  mode: 'change' | 'delete';
  store: SunStore;
  guardias: readonly Guardia[];
  institutions: readonly Institution[];
  cobros: readonly Cobro[];
  busySlots: readonly BusySlot[];
  hasTeamShifts: boolean;
  saving: boolean;
  onClose: () => void;
  onChange: (pairs: GuardiaPair[], change: GuardiasChange, clashes: BusySlot[]) => void;
  onDelete: (guardias: Guardia[]) => void;
}) {
  const id = useId();
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const open = useMemo(
    () => guardias.filter((g) => !isGuardiaLocked(g, cobros)),
    [guardias, cobros],
  );
  const chosen = useMemo(() => open.filter((g) => !excluded.has(g.id)), [open, excluded]);
  // All of them at night: the change is almost surely to day, and the other way round.
  const [jornada, setJornada] = useState<Jornada | null>(() => {
    const common = commonJornada(open);
    return common && (common === 'diurna' ? 'nocturna' : 'diurna');
  });
  const [institutionId, setInstitutionId] = useState('');
  const [planned, setPlanned] = useState<{
    key: object;
    plan: GuardiasChangePlan;
  } | null>(null);
  const [failed, setFailed] = useState(false);

  const change = useMemo<GuardiasChange>(
    () => ({ ...(jornada && { jornada }), ...(institutionId && { institutionId }) }),
    [jornada, institutionId],
  );
  const asked = mode === 'change' && Boolean(jornada || institutionId);
  // One object per question: an answer to an older one is never shown.
  const request = useMemo(
    () => ({ chosen, change, institutions, cobros }),
    [chosen, change, institutions, cobros],
  );
  useEffect(() => {
    if (!asked) return;
    let current = true;
    store.planGuardiasChange(request.chosen, request.change).then(
      (plan) => {
        if (!current) return;
        setFailed(false);
        setPlanned({ key: request, plan });
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [asked, store, request]);
  const plan = asked && planned?.key === request ? planned.plan : null;
  const settled = useMemo(
    () => (plan ? settleChange(plan.pairs, busySlots, institutions) : null),
    [plan, busySlots, institutions],
  );

  const names = new Map(institutions.map((i) => [i.id, i.name]));
  const nameOf = (g: Guardia) => names.get(g.institutionId) ?? t.t('inst.deletedName');
  const pairOf = new Map(settled?.pairs.map((p) => [p.before.id, p]));
  const noteOf = (g: Guardia): { text: string; bad?: boolean } | null => {
    if (isGuardiaLocked(g, cobros) || plan?.locked.includes(g)) return { text: t.t('bulk.locked') };
    const slot = settled?.stopped.get(g.id);
    if (slot) return { text: t.t('bulk.taken', { place: slotPlace(t, slot) }), bad: true };
    if (plan?.unpriced.includes(g)) return { text: t.t('bulk.unpriced'), bad: true };
    if (plan?.unchanged.includes(g)) return { text: t.t('bulk.same') };
    return null;
  };

  const affected = mode === 'delete' ? chosen : (settled?.pairs.map((p) => p.before) ?? []);
  const before = sumAmounts(affected.map((g) => g.amount));
  const after = sumAmounts(settled?.pairs.map((p) => p.after.amount) ?? []);
  const manual = settled?.pairs.filter((p) => p.after.amountIsManual).length ?? 0;
  const title =
    mode === 'delete'
      ? t.t('bulk.deleteTitle', { count: chosen.length })
      : t.t('bulk.changeTitle', { count: chosen.length });
  const turn = (g: Guardia) => `${t.t(`jornada.${g.jornada}`)} ${hours(g)}`;

  const option = (group: string, label: string, checked: boolean, pick: () => void) => (
    <label className="sol-recurrence-option" key={`${group}-${label}`}>
      <input type="radio" name={`${id}-${group}`} checked={checked} onChange={pick} />
      <span>{label}</span>
    </label>
  );

  return (
    <SolSheet
      className="sol-recurrence-sheet"
      label={title}
      gap={12}
      compactDrag
      draggableLabels={sheetDragLabels(t)}
      onClose={saving ? undefined : onClose}
    >
      <h2 style={{ margin: 0, ...DISPLAY, fontSize: 24, fontWeight: 800, letterSpacing: -0.6 }}>
        {title}
      </h2>
      {mode === 'delete' && <p>{t.t('bulk.deleteText')}</p>}

      {mode === 'change' && (
        <fieldset className="sol-recurrence-group">
          <legend>{t.t('bulk.turn')}</legend>
          <div className="sol-recurrence-options">
            {(['diurna', 'nocturna'] as const).map((j) =>
              option('turn', t.t(`jornada.${j}`), jornada === j, () => setJornada(j)),
            )}
            {(institutions.length > 1 || !commonJornada(open)) &&
              option('turn', t.t('bulk.keepTurn'), jornada === null, () => setJornada(null))}
          </div>
        </fieldset>
      )}
      {mode === 'change' && institutions.length > 1 && (
        <fieldset className="sol-recurrence-group">
          <legend>{t.t('bulk.place')}</legend>
          <div className="sol-recurrence-options">
            {option('place', t.t('bulk.keepPlace'), institutionId === '', () =>
              setInstitutionId(''),
            )}
            {institutions.map((i) =>
              option('place', i.name, institutionId === i.id, () => setInstitutionId(i.id)),
            )}
          </div>
        </fieldset>
      )}

      {commonJornada(open) === null && (
        <div role="group" aria-label={t.t('bulk.only')} className="sol-recurrence-options">
          {(
            [
              ['bulk.all', () => true],
              ['bulk.days', (g: Guardia) => g.jornada === 'diurna'],
              ['bulk.nights', (g: Guardia) => g.jornada === 'nocturna'],
            ] as const
          ).map(([key, keep]) => (
            <button
              key={key}
              type="button"
              aria-pressed={open.every((g) => keep(g) !== excluded.has(g.id))}
              onClick={() => setExcluded(new Set(open.filter((g) => !keep(g)).map((g) => g.id)))}
            >
              {t.t(key)}
            </button>
          ))}
        </div>
      )}

      <ul className="sol-bulk-list" aria-label={t.t('bulk.list')}>
        {guardias.map((g) => {
          const next = pairOf.get(g.id)?.after;
          const note = noteOf(g);
          return (
            <li key={g.id}>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.includes(g)}
                  disabled={saving || !open.includes(g)}
                  onChange={() =>
                    setExcluded((current) => {
                      const set = new Set(current);
                      if (!set.delete(g.id)) set.add(g.id);
                      return set;
                    })
                  }
                />
                <span className="sol-bulk-row">
                  <b>
                    {t
                      .date(g.date, { weekday: 'short', day: 'numeric', month: 'short' })
                      .replace(/[.,]/g, '')}
                    {' · '}
                    {nameOf(next ?? g)}
                  </b>
                  <span>{next ? `${turn(g)} → ${turn(next)}` : turn(g)}</span>
                  {note && <span className={note.bad ? 'is-stopped' : undefined}>{note.text}</span>}
                </span>
                <span className="sol-bulk-amount">
                  {next && next.amount !== g.amount && <s>{t.money(g.amount)}</s>}
                  {t.money((next ?? g).amount)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      {hasTeamShifts && <p>{t.t('bulk.team')}</p>}
      {mode === 'change' && !asked && <p>{t.t('bulk.pick')}</p>}
      {manual > 0 && <p>{t.t('bulk.manual', { count: manual })}</p>}
      {failed && asked && !plan && <p role="alert">{t.t('bulk.failed')}</p>}
      {affected.length > 0 && (
        <div className="sol-bulk-total" role="status">
          <span>{t.t('bulk.total')}</span>
          <span>
            {mode === 'delete' ? t.money(before) : `${t.money(before)} → ${t.money(after)}`}
          </span>
        </div>
      )}

      {mode === 'delete' ? (
        <SolBtn
          kind="bad"
          disabled={saving || chosen.length === 0}
          onClick={() => onDelete(chosen)}
        >
          {t.t('bulk.doDelete', { count: chosen.length })}
        </SolBtn>
      ) : (
        <SolBtn
          kind="ink"
          disabled={saving || affected.length === 0}
          onClick={() => settled && onChange(settled.pairs, change, settled.clashes)}
        >
          {t.t('bulk.doChange', { count: affected.length })}
        </SolBtn>
      )}
    </SolSheet>
  );
}
