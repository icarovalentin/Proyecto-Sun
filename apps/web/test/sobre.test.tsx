// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { Capacitor } from '@capacitor/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { SobreScreen } from '../src/screens/SobreScreen';
import { AjustesScreen } from '../src/screens/AjustesScreen';
import { parseHashRoute } from '../src/routes';

const { getInfo } = vi.hoisted(() => ({ getInfo: vi.fn() }));

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    registerPlugin: (name: string) =>
      name === 'SunAppInfo' ? { getInfo } : actual.registerPlugin(name),
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('shows build metadata and supports navigation from settings and back', async () => {
  vi.stubGlobal('__SUN_VERSION__', '1.2.3');
  vi.stubGlobal('__SUN_COMMIT__', 'abcdef0123456789');
  vi.stubGlobal('__SUN_BUILD__', '42');
  const db = new SunDatabase(`about-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  const navigate = vi.fn();
  const back = vi.fn();
  const { rerender } = render(
    <SunProvider store={store}>
      <AjustesScreen onNavigate={navigate} />
    </SunProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Acerca de Sun/ }));
  expect(navigate).toHaveBeenCalledWith('sobre');
  rerender(
    <SunProvider store={store}>
      <SobreScreen onBack={back} />
    </SunProvider>,
  );
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  expect(screen.getByText('abcdef0123456789')).toBeInTheDocument();
  expect(screen.getByText('42')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'ESTA INSTALACIÓN' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Volver/ }));
  expect(back).toHaveBeenCalledOnce();
  expect(parseHashRoute('#/sobre')).toBe('sobre');
  cleanup();
  await db.delete();
});

it('reports unavailable metadata and omits an unspecified build number', async () => {
  vi.stubGlobal('__SUN_VERSION__', '0.1.0');
  vi.stubGlobal('__SUN_COMMIT__', '');
  vi.stubGlobal('__SUN_BUILD__', '');
  const db = new SunDatabase(`about-empty-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  render(
    <SunProvider store={store}>
      <SobreScreen onBack={() => {}} />
    </SunProvider>,
  );
  expect(screen.getByText('No disponible')).toBeInTheDocument();
  expect(screen.queryByText('Compilación')).not.toBeInTheDocument();
  cleanup();
  await db.delete();
});

it('shows installed Android version and build while keeping the bundle commit', async () => {
  vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  getInfo.mockResolvedValueOnce({ version: '1.0', build: '3' });
  vi.stubGlobal('__SUN_VERSION__', '0.1.0');
  vi.stubGlobal('__SUN_COMMIT__', 'abcdef0123456789');
  vi.stubGlobal('__SUN_BUILD__', '');
  const db = new SunDatabase('about-android-' + crypto.randomUUID());
  const store = new SunStore({ db });
  await store.refresh();

  render(
    <SunProvider store={store}>
      <SobreScreen onBack={() => {}} />
    </SunProvider>,
  );

  expect(await screen.findByText('1.0')).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
  expect(screen.getByText('abcdef0123456789')).toBeInTheDocument();
  expect(screen.queryByText('0.1.0')).not.toBeInTheDocument();
  cleanup();
  await db.delete();
});

it('links to the public privacy policy from settings, opening outside the app', async () => {
  const db = new SunDatabase(`privacy-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  render(
    <SunProvider store={store}>
      <AjustesScreen onNavigate={vi.fn()} />
    </SunProvider>,
  );
  const link = screen.getByRole('link', { name: /Política de privacidad/ });
  expect(link).toHaveAttribute('href', 'https://sunguardias.vercel.app/privacidad');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByRole('link', { name: /Términos de uso/ })).toHaveAttribute(
    'href',
    'https://sunguardias.vercel.app/terminos',
  );
  cleanup();
  await db.delete();
});
