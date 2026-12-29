// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { ReminderSwitches } from '../src/reminders/RemindersSettings';
import type { ReminderPermission, ReminderPlatform } from '../src/reminders/platform';

afterEach(() => cleanup());

function platformWith(permission: ReminderPermission): ReminderPlatform {
  return {
    permission: async () => permission,
    request: async () => permission,
    sync: async () => {},
    subscribe: () => () => {},
  };
}

async function setup(permission: ReminderPermission, custom?: ReminderPlatform) {
  const db = new SunDatabase(`avisos-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  render(
    <SunProvider store={store}>
      <ReminderSwitches platform={custom ?? platformWith(permission)} />
    </SunProvider>,
  );
  return { db, store };
}

it.each([
  ['default', 'Permitir avisos'],
  ['denied', 'Notificaciones bloqueadas en este navegador'],
  ['unsupported', 'Este navegador no admite notificaciones'],
  ['granted', 'No tenés guardias próximas'],
] as const)('shows the %s permission state inside the AVISOS block', async (permission, text) => {
  const { db } = await setup(permission);
  expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Recordatorio de guardia' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  cleanup();
  await db.delete();
});

it('only turns the reminders on or off: there is no hour to choose', async () => {
  const { db, store } = await setup('granted');
  // A device that had quiet hours on keeps no hidden silence.
  await store.savePrefs({ reminderQuietEnabled: true } as never);
  expect(screen.getByText('24, 12 y 2 horas antes de empezar cada guardia')).toBeInTheDocument();
  expect(screen.getAllByRole('switch').map((el) => el.getAttribute('aria-label'))).toEqual([
    'Recordatorio de guardia',
    'Lote vencido',
  ]);
  expect(document.querySelector('input, select')).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Recordatorio de guardia' }));
  await waitFor(() => expect(store.getSnapshot().prefs.reminderBefore2h).toBe(false));
  cleanup();
  await db.delete();
});

it('shows Android wording inside the app instead of browser instructions', async () => {
  const native = (permission: ReminderPermission): ReminderPlatform => ({
    native: true,
    permission: async () => permission,
    request: async () => permission,
    sync: async () => {},
    subscribe: () => () => {},
  });
  const denied = await setup('denied', native('denied'));
  expect(
    await screen.findByText(
      'Notificaciones bloqueadas. Habilitá los avisos de Sun en los ajustes del dispositivo.',
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/navegador/)).toBeNull();
  cleanup();
  await denied.db.delete();

  const unsupported = await setup('unsupported', native('unsupported'));
  expect(await screen.findByText(/Este dispositivo no admite avisos de Sun/)).toBeInTheDocument();
  cleanup();
  await unsupported.db.delete();

  const pending = await setup('default', native('default'));
  expect(
    await screen.findByText('Falta permitir los avisos en este dispositivo'),
  ).toBeInTheDocument();
  cleanup();
  await pending.db.delete();
});

it('asks through the Android plugin and keeps the button when the dialog is dismissed', async () => {
  let state: ReminderPermission = 'default';
  const request = vi.fn(async () => state);
  const platform: ReminderPlatform = {
    native: true,
    permission: async () => state,
    request,
    sync: async () => {},
    subscribe: () => () => {},
  };
  const { db } = await setup('default', platform);
  fireEvent.click(await screen.findByRole('button', { name: 'Permitir avisos' }));
  expect(request).toHaveBeenCalledTimes(1);
  // The dialog was dismissed without a choice: still "default", so the button stays.
  expect(await screen.findByRole('button', { name: 'Permitir avisos' })).toBeInTheDocument();

  state = 'denied';
  fireEvent.click(screen.getByRole('button', { name: 'Permitir avisos' }));
  expect(
    await screen.findByText(/Notificaciones bloqueadas.*ajustes del dispositivo/),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Permitir avisos' })).toBeNull();
  cleanup();
  await db.delete();
});
