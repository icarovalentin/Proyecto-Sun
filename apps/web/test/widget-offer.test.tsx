// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';
import { setWidgetPlugin, type SunWidgetPluginApi } from '../src/widget/WidgetSync';

// EX-43: a new account is offered the home-screen widget after the tutorial (Android only).

const dbs: SunDatabase[] = [];
let seq = 0;

afterEach(async () => {
  cleanup();
  setWidgetPlugin(undefined);
  for (const db of dbs.splice(0)) await db.delete();
});

type PinResult = 'added' | 'dismissed' | 'notShown';

function phone(opts: { supported?: boolean; count?: number; result?: PinResult } = {}) {
  const status = { supported: opts.supported ?? true, count: opts.count ?? 0 };
  const api = {
    update: vi.fn(async () => {}),
    takeLaunchRoute: vi.fn(async () => ({ route: null })),
    pinStatus: vi.fn(async () => ({ ...status })),
    requestPin: vi.fn(async () => ({ result: opts.result ?? ('added' as const) })),
  } satisfies SunWidgetPluginApi;
  setWidgetPlugin(api);
  return { api, status };
}

async function openApp(signup = true, demoDone = true) {
  const id = `widget-offer-${++seq}`;
  const db = SunDatabase.forAccount(id);
  dbs.push(db);
  const store = new SunStore({ db, nativeBridge: null });
  await store.refresh();
  await store.saveSignupProgress('done');
  await store.savePrefs({ gestureDemoDone: demoDone });
  const user: AuthUser = {
    id,
    email: 'ana@example.com',
    name: 'Ana',
    ...(signup ? { signupOnboarding: true as const } : {}),
  };
  const auth = {
    configured: true,
    getUser: async () => user,
    watchCallbacks: () => () => {},
    isRecovering: () => false,
    subscribe: (cb: (next: AuthUser | null) => void) => {
      cb(user);
      return () => {};
    },
  } as unknown as AuthController;
  render(<SunApp initialRoute="calendario" store={store} auth={auth} remote={null} />);
  await act(async () => {});
  return store;
}

const addButton = () => screen.findByRole('button', { name: 'Agregar widget' });

describe('widget offer after the tutorial', () => {
  it('adds the widget with one tap and does not offer it again', async () => {
    const { api } = phone();
    const store = await openApp();
    fireEvent.click(await addButton());
    expect(await screen.findByText('¡Listo! Ya tenés el widget')).toBeInTheDocument();
    expect(api.requestPin).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    await waitFor(() => expect(store.getSnapshot().prefs.widgetOfferDone).toBe(true));
    expect(screen.queryByTestId('widget-preview')).not.toBeInTheDocument();
  });

  it('lets the person choose the calendar widget', async () => {
    const { api } = phone();
    await openApp();
    await addButton();
    fireEvent.click(screen.getByRole('button', { name: 'Calendario del mes' }));
    expect(screen.getByTestId('widget-calendar-preview')).toBeInTheDocument();
    fireEvent.click(await addButton());
    expect(await screen.findByText('¡Listo! Ya tenés el widget')).toBeInTheDocument();
    expect(api.requestPin).toHaveBeenCalledWith({ kind: 'calendar' });
  });

  it('remembers "Ahora no" without asking Android', async () => {
    const { api } = phone();
    const store = await openApp();
    await addButton();
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
    await waitFor(() => expect(store.getSnapshot().prefs.widgetOfferDone).toBe(true));
    expect(api.requestPin).not.toHaveBeenCalled();
  });

  it('lets the person try again after closing the Android window', async () => {
    phone({ result: 'dismissed' });
    await openApp();
    fireEvent.click(await addButton());
    expect(await screen.findByRole('button', { name: 'Probar de nuevo' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver cómo agregarlo a mano' }));
    expect(screen.getByText(/Mantené apretado un espacio vacío/)).toBeInTheDocument();
  });

  it('shows the steps by hand when the phone opens nothing, and notices the widget after', async () => {
    const { status } = phone({ result: 'notShown' });
    await openApp();
    fireEvent.click(await addButton());
    expect(await screen.findByText(/Mantené apretado un espacio vacío/)).toBeInTheDocument();
    status.count = 1;
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText('¡Listo! Ya tenés el widget')).toBeInTheDocument();
  });

  it('goes straight to the steps on a launcher without support', async () => {
    phone({ supported: false });
    await openApp();
    expect(await screen.findByText(/Mantené apretado un espacio vacío/)).toBeInTheDocument();
  });

  it.each([
    ['there is a widget already', { count: 1 }, true, true],
    ['the account is not new', {}, false, true],
    ['the tutorial is still open', {}, true, false],
  ])('stays away when %s', async (_name, opts, signup, demoDone) => {
    phone(opts);
    await openApp(signup, demoDone);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByRole('button', { name: 'Agregar widget' })).not.toBeInTheDocument();
  });

  it('never shows on the web', async () => {
    setWidgetPlugin(null);
    await openApp();
    expect(screen.queryByRole('button', { name: 'Agregar widget' })).not.toBeInTheDocument();
  });
});
