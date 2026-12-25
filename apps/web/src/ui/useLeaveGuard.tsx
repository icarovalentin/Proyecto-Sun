import { useState, type ReactNode } from 'react';
import type { Translator } from '@sun/i18n';
import { SolBtn, SolDialog } from '../components/Overlays';

/**
 * Asks before a form with unsaved changes is left through one of its own buttons. `guard` runs
 * the action at once when nothing changed; `leaveDialog` goes at the end of the screen.
 */
export function useLeaveGuard(
  t: Translator,
  dirty: boolean | (() => boolean),
): { guard: (action: () => void) => void; leaveDialog: ReactNode } {
  const [pending, setPending] = useState<{ action: () => void } | null>(null);
  const stay = () => setPending(null);
  return {
    guard: (action) => {
      if (typeof dirty === 'function' ? dirty() : dirty) setPending({ action });
      else action();
    },
    leaveDialog: pending && (
      <SolDialog
        icon="alert"
        kind="amb"
        title={t.t('leave.title')}
        text={t.t('leave.text')}
        onClose={stay}
        actions={
          <>
            <SolBtn kind="ink" h={54} onClick={stay}>
              {t.t('leave.stay')}
            </SolBtn>
            <SolBtn
              kind="ghost"
              h={54}
              onClick={() => {
                stay();
                pending.action();
              }}
            >
              {t.t('leave.confirm')}
            </SolBtn>
          </>
        }
      />
    ),
  };
}
