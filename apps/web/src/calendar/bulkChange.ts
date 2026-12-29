import type { Guardia, Institution } from '@sun/core';
import type { GuardiaPair } from '../data/store';
import {
  blockingClashes,
  clashesWith,
  personalSlots,
  rangeOfTimes,
  type BusySlot,
} from '../equipos/clashes';

export interface SettledChange {
  /** The ones that can change. */
  pairs: GuardiaPair[];
  /** The ones that stay as they are, with what takes their new time. */
  stopped: Map<string, BusySlot>;
  /** Guardias at another institution at the new time: the person is warned twice about them. */
  clashes: BusySlot[];
}

/**
 * Leaves out of a bulk edit whatever would land on a team guardia or on one at the same
 * institution. One that stays keeps its old time, which may stop another: repeat until none does.
 */
export function settleChange(
  pairs: readonly GuardiaPair[],
  busy: readonly BusySlot[],
  institutions: readonly Institution[],
): SettledChange {
  let going = [...pairs];
  const stopped = new Map<string, BusySlot>();
  for (;;) {
    const ids = new Set(going.map((p) => p.before.id));
    const slots = [
      ...busy.filter((s) => !ids.has(s.id)),
      ...personalSlots(
        going.map((p) => p.after),
        institutions,
      ),
    ];
    const hits = going.map(({ after }) => ({
      after,
      slots: clashesWith([rangeOfTimes(after.date, after.start, after.end)], slots, after.id),
    }));
    let anyStopped = false;
    for (const hit of hits) {
      const [block] = blockingClashes(hit.slots, hit.after.institutionId);
      if (!block) continue;
      stopped.set(hit.after.id, block);
      anyStopped = true;
    }
    if (!anyStopped) {
      const clashes = new Map(hits.flatMap((h) => h.slots).map((s) => [s.id, s]));
      return { pairs: going, stopped, clashes: [...clashes.values()] };
    }
    going = going.filter((p) => !stopped.has(p.before.id));
  }
}

/** The turn all of them have, if it is one. */
export function commonJornada(guardias: readonly Guardia[]): Guardia['jornada'] | null {
  const [first] = guardias;
  return first && guardias.every((g) => g.jornada === first.jornada) ? first.jornada : null;
}
