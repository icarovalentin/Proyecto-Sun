import type { Guardia } from '@sun/core';

/** What can differ between the two versions of a guardia shown in the Papelera (ref 53). */
export type ConflictField = 'institution' | 'date' | 'jornada' | 'horario' | 'valor';

const ORDER: ConflictField[] = ['institution', 'date', 'jornada', 'horario', 'valor'];

/** Fields that differ between the kept version and the one saved in the trash, in reading order. */
export function conflictChanges(kept: Guardia, lost: Guardia): ConflictField[] {
  const differs: Record<ConflictField, boolean> = {
    institution: kept.institutionId !== lost.institutionId,
    date: kept.date !== lost.date,
    jornada: kept.jornada !== lost.jornada,
    horario: kept.start !== lost.start || kept.end !== lost.end,
    valor: kept.amount !== lost.amount || kept.amountIsManual !== lost.amountIsManual,
  };
  return ORDER.filter((field) => differs[field]);
}
