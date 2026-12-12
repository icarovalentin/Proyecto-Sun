import { guardiaTipo, type Guardia } from '@sun/core';

/** Presentation-only inference; the stored legacy record remains unchanged. */
export function presentationTipo(guardia: Guardia) {
  return guardia.tipo == null && guardia.coberturaDe ? 'cobertura' : guardiaTipo(guardia);
}
