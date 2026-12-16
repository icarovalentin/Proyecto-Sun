// @vitest-environment jsdom

import 'fake-indexeddb/auto';
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SunProvider } from '../src/data/SunContext';
import { CuentaEntrarScreen } from '../src/screens/CuentaScreens';

vi.mock('@capacitor/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@capacitor/core')>()),
  SystemBars: { setStyle: vi.fn(async () => {}) },
}));

const root = document.documentElement;
const originalTheme = root.dataset.theme;
const bar = SystemBarType.StatusBar;

afterEach(() => {
  cleanup();
  if (originalTheme === undefined) delete root.dataset.theme;
  else root.dataset.theme = originalTheme;
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

function renderAccount(initialCreateAccount = false) {
  return render(
    <SunProvider remote={null}>
      <CuentaEntrarScreen
        initialCreateAccount={initialCreateAccount}
        onBack={() => {}}
        onForgot={() => {}}
        onConfirmationRequired={() => {}}
      />
    </SunProvider>,
  );
}

describe('Account screen status bar', () => {
  it.each([
    {
      heading: 'Hola de nuevo',
      creatingAccount: false,
      theme: 'light',
      style: SystemBarsStyle.Light,
      nextTheme: 'dark',
      nextStyle: SystemBarsStyle.Dark,
    },
    {
      heading: 'Creá tu cuenta',
      creatingAccount: true,
      theme: 'dark',
      style: SystemBarsStyle.Dark,
      nextTheme: 'light',
      nextStyle: SystemBarsStyle.Light,
    },
  ])('follows the Android app theme on "$heading"', async (testCase) => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    root.dataset.theme = testCase.theme;

    const { unmount } = renderAccount(testCase.creatingAccount);
    expect(screen.getByRole('heading', { name: testCase.heading })).toBeInTheDocument();
    expect(SystemBars.setStyle).toHaveBeenCalledExactlyOnceWith({ bar, style: testCase.style });

    await act(async () => {
      root.dataset.theme = testCase.nextTheme;
    });
    expect(SystemBars.setStyle).toHaveBeenNthCalledWith(2, { bar, style: testCase.nextStyle });

    unmount();
    expect(SystemBars.setStyle).toHaveBeenNthCalledWith(3, {
      bar,
      style: SystemBarsStyle.Default,
    });

    await act(async () => {
      root.dataset.theme = testCase.theme;
    });
    expect(SystemBars.setStyle).toHaveBeenCalledTimes(3);
  });

  it.each(['web', 'ios'])('leaves the status bar unchanged on %s', async (platform) => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    root.dataset.theme = 'light';

    const { unmount } = renderAccount();
    await act(async () => {
      root.dataset.theme = 'dark';
    });
    unmount();

    expect(SystemBars.setStyle).not.toHaveBeenCalled();
  });
});
