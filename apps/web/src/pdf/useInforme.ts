import { useCallback, useState } from 'react';
import type { Period } from '@sun/core';
import { useSun } from '../data/SunContext';
import { swUpdater, type SwUpdatePhase } from '../pwa/swUpdate';
import { buildInforme, informeFileName } from './informeModel';

export type InformeStatus =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'done'; name: string }
  | { kind: 'error' }
  | { kind: 'update-required' };

export function informeImportFailureKind(phase: SwUpdatePhase): 'error' | 'update-required' {
  return phase === 'idle' ? 'error' : 'update-required';
}

/** Builds and delivers the monthly PDF of one institution (docs/visual-reference 44). */
export function useInforme() {
  const { state, auth } = useSun();
  const [status, setStatus] = useState<InformeStatus>({ kind: 'idle' });

  const generate = useCallback(
    async (institutionId: string, period: Period) => {
      const institution = state.institutions.find((i) => i.id === institutionId);
      if (!institution) return;
      setStatus({ kind: 'busy' });
      let importFailed = false;
      try {
        const data = buildInforme({
          period,
          institution,
          guardias: state.guardias,
          batches: state.batches,
          // Same address as in the profile: the one of the account.
          prefs: { ...state.prefs, email: auth.user?.email || state.prefs.email },
          displayName: state.profile?.displayName ?? null,
          today: state.today,
        });
        const { renderInformeBlob, deliverInforme } = await import('./generate').catch((error) => {
          importFailed = true;
          throw error;
        });
        const blob = await renderInformeBlob(data, state.t);
        await deliverInforme(blob, data);
        setStatus({ kind: 'done', name: informeFileName(institution.name, period) });
      } catch (err) {
        console.error('[Sun] PDF', err);
        setStatus({
          kind: importFailed ? informeImportFailureKind(swUpdater.getSnapshot().phase) : 'error',
        });
      }
      setTimeout(() => setStatus({ kind: 'idle' }), 4000);
    },
    [state, auth.user?.email],
  );

  return { status, generate };
}
