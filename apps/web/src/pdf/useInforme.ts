import { useCallback, useRef, useState } from 'react';
import type { Period } from '@sun/core';
import { useSun } from '../data/SunContext';
import { swUpdater, type SwUpdatePhase } from '../pwa/swUpdate';
import { buildInforme, informeFileName } from './informeModel';
import type { ReportData } from './reportModel';

export type InformeStatus =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'done'; name: string }
  | { kind: 'error' }
  | { kind: 'update-required' };

export function informeImportFailureKind(phase: SwUpdatePhase): 'error' | 'update-required' {
  return phase === 'idle' ? 'error' : 'update-required';
}

/** Loads the PDF engine, runs one download at a time and tells how it went. */
function usePdfTask() {
  const [status, setStatus] = useState<InformeStatus>({ kind: 'idle' });
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const run = useCallback(
    async (name: string, make: (engine: typeof import('./generate')) => Promise<unknown>) => {
      // The timer of the previous download must not clear the notice of this one.
      clearTimeout(idleTimer.current);
      setStatus({ kind: 'busy' });
      let importFailed = false;
      try {
        const engine = await import('./generate').catch((error) => {
          importFailed = true;
          throw error;
        });
        await make(engine);
        setStatus({ kind: 'done', name });
      } catch (err) {
        console.error('[Sun] PDF', err);
        setStatus({
          kind: importFailed ? informeImportFailureKind(swUpdater.getSnapshot().phase) : 'error',
        });
      }
      idleTimer.current = setTimeout(() => setStatus({ kind: 'idle' }), 4000);
    },
    [],
  );
  return { status, run };
}

/**
 * `generate` delivers the monthly PDF of one institution (docs/visual-reference 44); `download`, a
 * list report: guardias or cobros of a period, or the month of a team.
 */
export function useInforme() {
  const { state, auth } = useSun();
  const { status, run } = usePdfTask();

  const generate = useCallback(
    async (institutionId: string, period: Period) => {
      const institution = state.institutions.find((i) => i.id === institutionId);
      if (!institution) return;
      await run(informeFileName(institution.name, period), async (engine) => {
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
        await engine.deliverInforme(await engine.renderInformeBlob(data, state.t), data);
      });
    },
    [state, auth.user?.email, run],
  );

  const download = useCallback(
    (data: ReportData) =>
      run(data.filename, async (engine) => {
        await engine.deliverPdf(await engine.renderReportBlob(data, state.t), data.filename);
      }),
    [state.t, run],
  );

  return { status, generate, download };
}
