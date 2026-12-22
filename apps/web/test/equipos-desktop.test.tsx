// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';
import type { EquiposApi, TeamSnapshot } from '../src/equipos/equiposClient';
import { EquiposScreen } from '../src/screens/EquiposScreen';

// Approved desktop drawing ("Equipos: antes e depois", PC): the team sun stays on the left
// and the tabs only change the right column. Equipos itself stays behind its flag.

const dbs: SunDatabase[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

function stubWidth(desktop: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: desktop && query.includes('960px'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
}

function makeAuth(user: AuthUser | null): AuthController {
  return {
    configured: true,
    client: null,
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

const ADMIN: AuthUser = { id: 'user-admin-1', email: 'admin@sun.test', name: 'Dra. Admin' };

const snap: TeamSnapshot = {
  teams: [{ id: 'team-1', name: 'Urgencias Ingavi', role: 'admin' }],
  team: { id: 'team-1', name: 'Urgencias Ingavi', createdAt: '2026-12-01T12:00:00Z' },
  members: [
    { id: 'mem-1', userId: ADMIN.id, role: 'admin', createdAt: '2026-12-01T12:00:00Z' },
    { id: 'mem-2', userId: 'user-2', role: 'member', createdAt: '2026-12-01T13:00:00Z' },
  ],
  invites: [],
  shifts: [
    {
      id: 'sh-1',
      memberId: 'mem-1',
      role: 'Clínica Médica',
      startsAt: '2026-12-03T10:00:00Z',
      endsAt: '2026-12-03T22:00:00Z',
      amount: 600_000,
    },
  ],
  swaps: [],
  closings: [],
  paymentOrders: [],
};

// A fake API that always answers with the same team, so the screen keeps it after mounting.
const fakeApi = (): EquiposApi => ({
  snapshot: vi.fn(async () => snap),
  action: vi.fn(async () => {
    throw new Error('not used');
  }) as EquiposApi['action'],
});

async function renderScreen(element: ReactElement, user: AuthUser | null) {
  const db = new SunDatabase(`sun-eq-desktop-${crypto.randomUUID()}`);
  dbs.push(db);
  const store = new SunStore({ db, nowDate: () => new Date('2026-12-03T12:00:00Z') });
  await store.refresh();
  const view = render(
    <SunProvider store={store} auth={makeAuth(user)}>
      {element}
    </SunProvider>,
  );
  await act(async () => {});
  await act(async () => {});
  return view;
}

describe('Equipos on the computer', () => {
  it('puts the locked sun on the left and the invitation on the right', async () => {
    stubWidth(true);
    const view = await renderScreen(<EquiposScreen previewOnly />, null);
    const sun = view.container.querySelector('.sol-teamsun')!;
    const heading = screen.getByRole('heading', { name: 'Equipos' });
    const notify = screen.getByRole('button', { name: 'Avisame cuando esté' });
    const grid = sun.closest('.sol-teamstage')!.parentElement!;
    expect(grid.getAttribute('style')).toContain('grid-template-columns');
    expect(grid).toContainElement(heading);
    expect(grid).toContainElement(notify);
    expect(sun.closest('.sol-teamstage')).not.toContainElement(heading);
    expect(sun.getAttribute('width')).toBe('440');
  });

  it('keeps the team sun fixed while the tabs change the right column', async () => {
    stubWidth(true);
    await renderScreen(
      <EquiposScreen api={fakeApi()} initialUser={ADMIN} initialSnapshot={snap} />,
      ADMIN,
    );
    const stage = screen.getByRole('region', { name: 'Urgencias Ingavi' });
    const sunColumn = stage.parentElement!;
    expect(sunColumn.getAttribute('style')).toContain('sticky');
    const tablist = screen.getByRole('tablist');
    expect(sunColumn).not.toContainElement(tablist);
    expect(stage.querySelector('.sol-teamsun')!.getAttribute('width')).toBe('420');

    fireEvent.click(screen.getByRole('tab', { name: /Equipo/ }));
    expect(screen.getByRole('region', { name: 'Urgencias Ingavi' })).toBe(stage);
    expect(sunColumn).not.toContainElement(screen.getByRole('tabpanel'));
  });

  it('leaves the phone layout as it was', async () => {
    stubWidth(false);
    await renderScreen(
      <EquiposScreen api={fakeApi()} initialUser={ADMIN} initialSnapshot={snap} />,
      ADMIN,
    );
    const stage = screen.getByRole('region', { name: 'Urgencias Ingavi' });
    expect(stage.parentElement!.getAttribute('style') ?? '').not.toContain('sticky');
    expect(stage.querySelector('.sol-teamsun')!.getAttribute('width')).toBe('250');
  });
});
