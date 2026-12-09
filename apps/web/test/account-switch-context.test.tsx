// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase, type SupabaseClient } from '@sun/data';
import { SunProvider, useSun } from '../src/data/SunContext';
import type { AuthController, AuthUser } from '../src/data/auth';
import { openAccountStore } from '../src/data/accountStorage';
import type { SunStore } from '../src/data/store';

const { remoteOwners } = vi.hoisted(() => ({ remoteOwners: [] as string[] }));

vi.mock('@sun/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sun/data')>();
  return {
    ...actual,
    SupabaseRemote: class {
      constructor(_client: SupabaseClient, accountId: string) {
        remoteOwners.push(accountId);
      }
      async push() {}
      async pull() {
        return { rows: [], cursor: null };
      }
    },
  };
});

const A: AuthUser = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  email: null,
  name: null,
};
const B: AuthUser = {
  id: 'bbbbbbbb-0000-4000-8000-000000000002',
  email: null,
  name: null,
};

function createAuth(initialUser: AuthUser) {
  let user = initialUser;
  const listeners = new Set<(user: AuthUser | null, event: 'SIGNED_IN') => void>();
  const controller: AuthController = {
    configured: true,
    client: {} as SupabaseClient,
    getUser: async () => user,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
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
  return {
    controller,
    signIn(next: AuthUser) {
      user = next;
      for (const listener of listeners) listener(next, 'SIGNED_IN');
    },
  };
}

async function seedInstitution(accountId: string, name: string) {
  const store = openAccountStore(accountId);
  await store.init();
  await store.saveInstitution({
    name,
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.db.outbox.clear();
  store.db.close();
}

let activeStore: SunStore | null = null;

function AccountProbe() {
  const { store, state } = useSun();
  activeStore = store;
  return (
    <output
      data-testid="account-state"
      data-account={store.db.accountId ?? 'guest'}
      data-ready={state.ready}
    >
      {state.institutions.map((institution) => institution.name).join(',')}
    </output>
  );
}

afterEach(async () => {
  cleanup();
  activeStore = null;
  remoteOwners.length = 0;
  for (const name of ['sun:guest', `sun:account:${A.id}`, `sun:account:${B.id}`]) {
    await new SunDatabase(name).delete();
  }
});

describe('SunProvider account switching', () => {
  it('replaces store, visible state and remote on A to B to A', async () => {
    await seedInstitution(A.id, 'Institución A');
    await seedInstitution(B.id, 'Institución B');
    const auth = createAuth(A);
    render(
      <SunProvider auth={auth.controller}>
        <AccountProbe />
      </SunProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('account-state')).toHaveAttribute('data-account', A.id);
      expect(screen.getByTestId('account-state')).toHaveAttribute('data-ready', 'true');
      expect(screen.getByTestId('account-state')).toHaveTextContent('Institución A');
    });
    expect(screen.getByTestId('account-state')).not.toHaveTextContent('Institución B');
    const storeA = activeStore;
    expect(storeA?.db.accountId).toBe(A.id);
    expect(remoteOwners).toEqual([A.id]);

    act(() => auth.signIn(B));
    await waitFor(() => {
      expect(screen.getByTestId('account-state')).toHaveAttribute('data-account', B.id);
      expect(screen.getByTestId('account-state')).toHaveAttribute('data-ready', 'true');
      expect(screen.getByTestId('account-state')).toHaveTextContent('Institución B');
    });
    expect(screen.getByTestId('account-state')).not.toHaveTextContent('Institución A');
    const storeB = activeStore;
    expect(storeB?.db.accountId).toBe(B.id);
    expect(storeB).not.toBe(storeA);
    expect(remoteOwners).toEqual([A.id, B.id]);

    act(() => auth.signIn(A));
    await waitFor(() => {
      expect(screen.getByTestId('account-state')).toHaveAttribute('data-account', A.id);
      expect(screen.getByTestId('account-state')).toHaveAttribute('data-ready', 'true');
      expect(screen.getByTestId('account-state')).toHaveTextContent('Institución A');
    });
    expect(screen.getByTestId('account-state')).not.toHaveTextContent('Institución B');
    expect(activeStore).not.toBe(storeB);
    expect(activeStore?.db.accountId).toBe(A.id);
    expect(remoteOwners).toEqual([A.id, B.id, A.id]);
  });
});
