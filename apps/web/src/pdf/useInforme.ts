import { useCallback, useState } from 'react';
import type { Period } from '@sun/core';
import { useSun } from '../data/SunContext';
import { buildInforme, informeFileName } from './informeModel';

export type InformeStatus =
  { kind: 'idle' } | { kind: 'busy' } | { kind: 'done'; name: string } | { kind: 'error' };

/** Builds and delivers the monthly PDF of one institution (docs/visual-reference 44). */
export function useInforme() {
  const { state } = useSun();
  const [status, setStatus] = useState<InformeStatus>({ kind: 'idle' });

  const generate = useCallback(
    async (institutionId: string, period: Period) => {
      const institution = state.institutions.find((i) => i.id === institutionId);
      if (!institution) return;
      setStatus({ kind: 'busy' });
      try {
        const data = buildInforme({
          period,
          institution,
          guardias: state.guardias,
          batches: state.batches,
          prefs: state.prefs,
          displayName: state.profile?.displayName ?? null,
          today: state.today,
        });
        const { renderInformeBlob, deliverInforme } = await import('./generate');
        const blob = await renderInformeBlob(data, state.t);
        await deliverInforme(blob, data);
        setStatus({ kind: 'done', name: informeFileName(institution.name, period) });
      } catch (err) {
        console.error('[Sun] PDF', err);
        setStatus({ kind: 'error' });
      }
      setTimeout(() => setStatus({ kind: 'idle' }), 4000);
    },
    [state],
  );

  return { status, generate };
}
