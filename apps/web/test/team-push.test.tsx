// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';
import { setPushPlugin, type SunPushPluginApi } from '../src/push/teamPush';
import { nativeReminderPlatform } from '../src/reminders/nativePlatform';
import { setReminderPlatform } from '../src/reminders/platform';

// EX-48: the team notices reach the phone with Sun closed (Android only).

const dbs: SunDatabase[] = [];
let seq = 0;

afterEach(async () => {
  cleanup();
  setPushPlugin(undefined);
  setReminderPlatform(null);
  window.location.hash = '';
  for (const db of dbs.splice(0)) await db.delete();
});

const TEAM = { id: 't1', name: 'Urgencias', color: null, email: true };

async function openPhone({
  available = true,
  permission = 'default',
  teams = [TEAM],
}: { available?: boolean; permission?: string; teams?: (typeof TEAM)[] } = {}) {
  const id = `team-push-${++seq}`;
  const system = { permission };
  const request = vi.fn(async () => {
    system.permission = 'granted';
    return { state: 'granted' };
  });
  setReminderPlatform(
    nativeReminderPlatform({
      plugin: {
        permission: async () => ({ state: system.permission }),
        request,
        sync: async () => {},
      },
    }),
  );
  let opened: { target?: string; owner?: string } = {};
  let onOpened = () => {};
  const push = {
    status: vi.fn(async () => ({ available })),
    setOwner: vi.fn(async () => {}),
    register: vi.fn(async () => ({ device: 'phone-code-1' })),
    takeOpened: vi.fn(async () => {
      const value = opened;
      opened = {};
      return value;
    }),
    addListener: vi.fn(async (_event: 'opened', listener: () => void) => {
      onOpened = listener;
      return { remove: async () => {} };
    }),
  } satisfies SunPushPluginApi;
  setPushPlugin(push);

  const rpc = vi.fn<(name: string, args?: unknown) => Promise<unknown>>(async (name) => ({
    data: name === 'sun_my_notices' ? { teams, unread: 0, notices: [] } : null,
    error: null,
  }));
  const db = SunDatabase.forAccount(id);
  dbs.push(db);
  const store = new SunStore({ db, nativeBridge: null });
  await store.refresh();
  const user: AuthUser = { id, email: 'ana@example.com', name: 'Ana' };
  let tell: (next: AuthUser | null) => void = () => {};
  const auth = {
    configured: true,
    client: { rpc },
    getUser: async () => user,
    watchCallbacks: () => () => {},
    isRecovering: () => false,
    subscribe: (cb: (next: AuthUser | null) => void) => {
      tell = cb;
      cb(user);
      return () => {};
    },
  } as unknown as AuthController;
  render(<SunApp initialRoute="calendario" store={store} auth={auth} remote={null} />);
  await act(async () => {});
  const devices = () =>
    rpc.mock.calls.filter(([name]) => name === 'sun_push_device').map(([, args]) => args);
  return {
    id,
    store,
    push,
    request,
    devices,
    signOut: () => act(async () => tell(null)),
    tap: (target: unknown, owner = id) =>
      act(async () => {
        opened = { target: JSON.stringify(target), owner };
        onOpened();
      }),
  };
}

const openBell = async () => {
  fireEvent.click((await screen.findAllByRole('button', { name: 'Avisos' }))[0]!);
  return screen.findByRole('switch', { name: /Avisarme en este celular/ });
};

describe('team notices on the phone', () => {
  it('asks once for the permission and joins the phone to the account', async () => {
    const phone = await openPhone();
    await waitFor(() => expect(phone.devices()).toEqual([{ p_device: 'phone-code-1' }]));
    expect(phone.request).toHaveBeenCalledTimes(1);
    expect(phone.store.getSnapshot().prefs.reminderAsked).toBe(true);
    expect(phone.push.setOwner).toHaveBeenLastCalledWith({ owner: phone.id });
  });

  it('leaves people without teams, and builds without Firebase, alone', async () => {
    for (const opts of [{ teams: [] }, { available: false }]) {
      const phone = await openPhone(opts);
      await act(async () => {});
      expect(phone.request).not.toHaveBeenCalled();
      expect(phone.push.register).not.toHaveBeenCalled();
      expect(phone.devices()).toEqual([]);
      cleanup();
    }
  });

  it('turns off and on from the bell', async () => {
    const phone = await openPhone({ permission: 'granted' });
    await waitFor(() => expect(phone.devices()).toHaveLength(1));
    const toggle = await openBell();
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(phone.devices().at(-1)).toEqual({ p_device: null }));
    expect(phone.push.setOwner).toHaveBeenLastCalledWith({ owner: '' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(phone.devices().at(-1)).toEqual({ p_device: 'phone-code-1' }));
    expect(phone.push.setOwner).toHaveBeenLastCalledWith({ owner: phone.id });
  });

  it('says where to allow it when Android has it blocked', async () => {
    const phone = await openPhone({ permission: 'denied' });
    const toggle = await openBell();
    expect(toggle).toBeDisabled();
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/Notificaciones bloqueadas/)).toBeInTheDocument();
    expect(phone.push.register).not.toHaveBeenCalled();
  });

  it('shows nothing more on this phone after signing out', async () => {
    const phone = await openPhone({ permission: 'granted' });
    await phone.signOut();
    await waitFor(() => expect(phone.push.setOwner).toHaveBeenLastCalledWith({ owner: '' }));
  });

  it('opens the team when a notice is tapped, only for the account it was for', async () => {
    const phone = await openPhone({ permission: 'granted' });
    const target = {
      teamId: 't1',
      kind: 'shift_assigned',
      data: { startsAt: '2026-12-31T10:00:00Z' },
    };
    await phone.tap(target, 'somebody-else');
    await phone.tap('garbage');
    expect(window.location.hash).not.toContain('equipos');
    await phone.tap(target);
    await waitFor(() => expect(window.location.hash).toContain('equipos'));
    expect(window.history.state.sunNavigation.opts.notice).toEqual({
      teamId: 't1',
      date: '2026-12-31',
      requests: false,
    });
  });
});
