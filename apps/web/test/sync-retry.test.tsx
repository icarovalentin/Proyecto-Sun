// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { SunDatabase, type RemoteStore, type SupabaseClient } from '@sun/data';
import { SunProvider, useSun } from '../src/data/SunContext';
import type { AuthController, AuthUser } from '../src/data/auth';

// F3-3 (emulator, 23/12): after the connection came back, the sync only resumed when someone
// pressed "Reintentar ahora". A failed sync must retry by itself, and reopening the app syncs.

const A: AuthUser = { id: 'aaaaaaaa-0000-4000-8000-0000000000aa', email: null, name: null };

function signedInAuth(user: AuthUser): AuthController {
  return {
    configured: true,
    client: {} as SupabaseClient,
    getUser: async () => user,
    subscribe: () => () => {},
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
}

/** A server that is unreachable for the first `failures` rounds, then answers. */
function flakyRemote(failures: number) {
  let rounds = 0;
  let down = failures;
  const remote: RemoteStore = {
    async push() {},
    async pull(entity) {
      // One round starts with the first entity pulled.
      if (entity === 'profiles') rounds++;
      if (down > 0) {
        if (entity === 'profiles') down--;
        throw new TypeError('Failed to fetch');
      }
      return { rows: [], cursor: null };
    },
  };
  return { remote, rounds: () => rounds };
}

function SyncProbe() {
  const { sync, state } = useSun();
  return <output data-testid="sync" data-status={sync.status} data-ready={state.ready} />;
}

afterEach(async () => {
  cleanup();
  await new SunDatabase(`sun:account:${A.id}`).delete();
});

describe('automatic sync after a failure', () => {
  it('retries by itself after a failed sync, with no online event and no tap', async () => {
    const server = flakyRemote(2);
    render(
      <SunProvider auth={signedInAuth(A)} remote={server.remote} retryDelaysMs={[30, 30]}>
        <SyncProbe />
      </SunProvider>,
    );
    await waitFor(
      () => expect(screen.getByTestId('sync')).toHaveAttribute('data-status', 'synced'),
      {
        timeout: 3000,
      },
    );
    expect(server.rounds()).toBe(3);
  });

  it('syncs again when the app comes back to the front', async () => {
    const server = flakyRemote(0);
    render(
      <SunProvider auth={signedInAuth(A)} remote={server.remote} retryDelaysMs={[30]}>
        <SyncProbe />
      </SunProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('sync')).toHaveAttribute('data-status', 'synced'),
    );
    const before = server.rounds();
    act(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(server.rounds()).toBe(before + 1));
  });
});
