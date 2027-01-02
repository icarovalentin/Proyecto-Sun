// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import { SunApp } from '../src/App';
import { OFFLINE_TOAST_MS, OfflineBanner } from '../src/components/SyncStates';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { SwapsPanel } from '../src/equipos/EquiposPanels';
import type { TeamMember, TeamSwap } from '../src/equipos/equiposClient';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';
import { authFailureText, isEmailNotConfirmed, webmailFor } from '../src/ui/authMessages';
import { useLeaveGuard } from '../src/ui/useLeaveGuard';

const t = createTranslator('PY', 'es-PY');
const dbs: SunDatabase[] = [];

async function storeWith(...names: string[]) {
  const db = new SunDatabase(`sun-screens-review-${crypto.randomUUID()}`);
  dbs.push(db);
  const store = new SunStore({ db, nativeBridge: null });
  await store.refresh();
  const saved = [];
  for (const name of names) {
    saved.push(
      await store.saveInstitution({
        name,
        color: '#0F9D8A',
        rates: {
          diurna: { semana: 75_000, finde: null, feriado: null },
          nocturna: { semana: null, finde: null, feriado: null },
        },
        times: DEFAULT_TIMES,
        diaPago: 10,
      }),
    );
  }
  return { store, saved };
}

const user: AuthUser = { id: 'test-user', email: 'test@example.com', name: 'Test User' };
const auth: AuthController = {
  configured: true,
  client: null,
  getUser: async () => user,
  subscribe(listener) {
    listener(user, 'INITIAL_SESSION');
    return () => {};
  },
  watchCallbacks: () => () => {},
  isRecovering: () => false,
  updatePassword: async () => ({ ok: true }),
  cancelRecovery: async () => ({ ok: true }),
  signInWithGoogle: async () => ({ ok: true }),
  signUpWithEmail: async () => ({ ok: true }),
  signInWithEmail: async () => ({ ok: true }),
  resetPassword: async () => ({ ok: true }),
  resendConfirmation: async () => ({ ok: true }),
  signOut: async () => ({ ok: true }),
  deleteAccount: async () => ({ ok: true }),
};

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  for (const db of dbs.splice(0)) await db.delete();
});

describe('opening another institution', () => {
  it('shows the one that was tapped when the page is reached by going back', async () => {
    const { store } = await storeWith('Clínica Norte');
    window.history.replaceState({}, '', '#/calendario');
    render(<SunApp initialRoute="calendario" store={store} auth={auth} remote={null} />);
    const visit = async (hash: string, text: string) => {
      window.location.hash = hash;
      await screen.findByText(text);
    };
    await visit('#/institucion', t.t('inst.titleNew'));
    await visit('#/perfil', t.t('perfil.myInstitutions'));
    fireEvent.click(screen.getAllByRole('button', { name: /Clínica Norte/ })[0]!);
    await waitFor(() => expect(window.location.hash).toBe('#/institucion'));
    // The history event arrives after the click: the form must not turn into a new institution.
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(screen.getByText(t.t('inst.titleEdit'))).toBeTruthy();
    expect(screen.queryByText(t.t('inst.titleNew'))).toBeNull();
  });
});

describe('leaving a form', () => {
  function Form({ dirty, onLeave }: { dirty: () => boolean; onLeave: () => void }) {
    const { guard, leaveDialog } = useLeaveGuard(t, dirty);
    return (
      <>
        <button onClick={() => guard(onLeave)}>Volver</button>
        {leaveDialog}
      </>
    );
  }

  it('asks only when something was typed', () => {
    const onLeave = vi.fn();
    const { rerender } = render(<Form dirty={() => false} onLeave={onLeave} />);
    fireEvent.click(screen.getByText('Volver'));
    expect(onLeave).toHaveBeenCalledTimes(1);

    rerender(<Form dirty={() => true} onLeave={onLeave} />);
    fireEvent.click(screen.getByText('Volver'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(t.t('leave.stay')));
    expect(screen.queryByText(t.t('leave.title'))).toBeNull();
    fireEvent.click(screen.getByText('Volver'));
    fireEvent.click(screen.getByText(t.t('leave.confirm')));
    expect(onLeave).toHaveBeenCalledTimes(2);
  });
});

describe('offline notice', () => {
  it('leaves after a while and returns with the next change', () => {
    vi.useFakeTimers();
    const { rerender } = render(<OfflineBanner pendingChanges={1} t={t} />);
    const toast = () => screen.getByRole('status', { hidden: true });
    expect(toast().style.display).toBe('flex');
    act(() => vi.advanceTimersByTime(OFFLINE_TOAST_MS));
    expect(toast().style.display).toBe('none');
    expect(screen.getByText(t.t('state.offlinePill'))).toBeTruthy();
    rerender(<OfflineBanner pendingChanges={2} t={t} />);
    expect(toast().style.display).toBe('flex');
  });
});

describe('trash', () => {
  it('brings back every guardia of a deleted institution, and the institution', async () => {
    const { store, saved } = await storeWith('Clínica Norte');
    const id = saved[0]!.id;
    for (const date of ['2026-11-03', '2026-11-04', '2026-11-05']) {
      await store.saveGuardia(id, { date, start: '07:00', end: '19:00' });
    }
    await store.removeInstitution(id);
    render(
      <SunProvider store={store}>
        <PapeleraScreen onBack={() => {}} />
      </SunProvider>,
    );
    expect((await screen.findAllByText(/^Norte ·/)).length).toBe(3);
    const all = screen.getByRole('button', { name: t.t('trash.restoreAll', { count: 3 }) });
    await waitFor(() => expect((all as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(all);
    // One tap never brings everything back: it asks first, and cancelling changes nothing.
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: t.t('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(store.getSnapshot().guardias).toHaveLength(0);
    fireEvent.click(all);
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: t.t('trash.restoreAll', { count: 3 }),
      }),
    );
    expect(await screen.findByText(t.t('trash.empty'))).toBeTruthy();
    const { guardias, institutions } = store.getSnapshot();
    expect(guardias.length).toBe(3);
    expect(institutions.map((i) => i.id)).toEqual([id]);
  });
});

describe('withdrawing a swap', () => {
  const member = (id: string, role: 'admin' | 'member') =>
    ({ id, userId: `u-${id}`, role, displayName: id, removedAt: null }) as unknown as TeamMember;
  const members = [member('ana', 'admin'), member('bruno', 'member'), member('carla', 'member')];
  const swap: TeamSwap = {
    id: 's1',
    shiftId: 'g1',
    fromMemberId: 'bruno',
    targetMemberId: 'carla',
    status: 'pending',
    createdAt: '2026-12-01T00:00:00Z',
    resolvedAt: null,
  };
  const show = (who: number, onCancel: (id: string) => void) =>
    render(
      <SwapsPanel
        t={t}
        swaps={[swap]}
        shifts={[]}
        members={members}
        closings={[]}
        myMember={members[who]!}
        isAdmin={who === 0}
        busy={false}
        onResolve={() => {}}
        onCancel={onCancel}
      />,
    );

  it.each([
    [0, true],
    [1, true],
    [2, false],
  ])('member %i can withdraw it: %s', (who, allowed) => {
    const onCancel = vi.fn();
    show(who, onCancel);
    const button = screen.queryByRole('button', { name: t.t('equipos.swapCancel') });
    expect(button !== null).toBe(allowed);
    if (button) fireEvent.click(button);
    expect(onCancel.mock.calls).toEqual(allowed ? [['s1']] : []);
  });
});

describe('account messages', () => {
  it('says what the person can do', () => {
    expect(authFailureText(t, 'signIn', 'Failed to fetch')).toBe(t.t('cuenta.errorOffline'));
    expect(authFailureText(t, 'signUp', 'User already registered')).toBe(t.t('cuenta.errorExists'));
    expect(authFailureText(t, 'link', 'email rate limit exceeded')).toBe(
      t.t('cuenta.errorTooMany'),
    );
    expect(authFailureText(t, 'signIn', 'Invalid login credentials')).toBe(t.t('cuenta.errorAuth'));
    expect(isEmailNotConfirmed('Email not confirmed')).toBe(true);
  });

  it('knows where the usual mailboxes are read', () => {
    expect(webmailFor('ana@gmail.com')?.name).toBe('Gmail');
    expect(webmailFor('ana@hospital.gov.py')).toBeNull();
  });
});
