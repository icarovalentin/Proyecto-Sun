// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import { SunApp } from '../src/App';
import { hasExistingGuestData } from '../src/data/accessGate';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';
import { GestureDemoOverlay } from '../src/demo/GestureDemoOverlay';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function makeStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-demo-test-${++seq}`);
  dbs.push(db);
  return new SunStore({
    db,
    clock: fakeClock(nowIso),
    nativeBridge: null,
    nowDate: () => new Date(nowIso),
  });
}

function createFakeAuth(initialUser: AuthUser | null) {
  let user = initialUser;
  const listeners = new Set<
    (u: AuthUser | null, event: 'INITIAL_SESSION' | 'SIGNED_IN' | 'SIGNED_OUT') => void
  >();
  const controller: AuthController = {
    configured: true,
    client: null,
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
    emitUser(next: AuthUser | null) {
      user = next;
      for (const listener of listeners) {
        listener(next, next ? 'SIGNED_IN' : 'SIGNED_OUT');
      }
    },
  };
}

beforeEach(() => {
  Element.prototype.setPointerCapture = function () {};
  Element.prototype.releasePointerCapture = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  // jsdom returns empty client rects unless mocked; focus trap queries getClientRects().
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
    this: HTMLElement,
  ) {
    return [new DOMRect(0, 0, 100, 44)] as unknown as DOMRectList;
  });
});

afterEach(async () => {
  cleanup();
  document.body.style.overflow = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

describe('GestureDemoOverlay standalone (no SunProvider / no SunDatabase)', () => {
  it('walks all 6 steps, enforces single focus trap, restores focus on Escape, and isolates history', () => {
    const t = createTranslator('PY');
    const historyLengthBefore = window.history.length;
    const hashBefore = window.location.hash;

    const trigger = document.createElement('button');
    trigger.textContent = 'Abrir';
    document.body.appendChild(trigger);
    trigger.focus();

    try {
      const onClose = vi.fn();
      const onComplete = vi.fn();
      render(<GestureDemoOverlay t={t} onClose={onClose} onComplete={onComplete} />);

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Paso 1 de 6');
      expect(dialog).toHaveTextContent('Datos ficticios');
      expect(document.body.style.overflow).toBe('hidden');

      // Focus stays trapped inside dialog on Tab/Shift+Tab
      const buttons = dialog.querySelectorAll('button:not([disabled])');
      const firstBtn = buttons[0] as HTMLElement;
      const lastBtn = buttons[buttons.length - 1] as HTMLElement;
      lastBtn.focus();
      fireEvent.keyDown(dialog, { key: 'Tab' });
      expect(document.activeElement).toBe(firstBtn);
      firstBtn.focus();
      fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(lastBtn);

      // Step 1 -> Step 2 (Calendar)
      fireEvent.click(screen.getByRole('button', { name: 'Conocer Sun' }));
      expect(screen.getByTestId('demo-step-calendar')).toBeInTheDocument();
      expect(dialog).toHaveTextContent('Paso 2 de 6');
      fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
      expect(dialog).toHaveTextContent(/Noviembre.*2026/);

      // Step 2 -> Step 3 (Register preview)
      fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
      expect(screen.getByTestId('demo-step-register')).toBeInTheDocument();
      expect(dialog).toHaveTextContent('Paso 3 de 6');
      expect(dialog).toHaveTextContent('Solo vista previa');

      // Step 3 -> Step 4 (Summary & filter)
      fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
      expect(screen.getByTestId('demo-step-summary')).toBeInTheDocument();
      expect(dialog).toHaveTextContent('Paso 4 de 6');

      // Step 4 -> Step 5 (6-card gesture lab)
      fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
      expect(screen.getByTestId('demo-step-practice')).toBeInTheDocument();
      expect(screen.getByTestId('demo-practice-progress')).toHaveTextContent('0 de 6 practicados');

      // Practice 1: month button
      const monthCard = screen.getByTestId('practice-card-month');
      fireEvent.click(monthCard.querySelectorAll('button')[1]!);

      // Practice 2: move + undo (exposes aria-disabled cleanly)
      const moveDemoBtn = screen.getByRole('button', { name: 'Mover al día 14' });
      expect(moveDemoBtn).toHaveAttribute('aria-disabled', 'false');
      fireEvent.click(moveDemoBtn);
      expect(moveDemoBtn).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
      expect(moveDemoBtn).toHaveAttribute('aria-disabled', 'false');

      // Practice 3: double-tap empty day 15 (accessible full date label)
      const doubleTapCell = screen.getByTestId('demo-double-tap-cell');
      expect(doubleTapCell.getAttribute('aria-label')).toContain('15');
      fireEvent.dblClick(doubleTapCell);
      expect(screen.getByText(/Previa abierta/)).toBeInTheDocument();

      // Practice 4: paint stroke across days 14 -> 15 -> 16 -> 14 (no double-toggle)
      const day14 = document.querySelector<HTMLElement>('[data-demo-paint-date="2026-12-14"]')!;
      const day15 = document.querySelector<HTMLElement>('[data-demo-paint-date="2026-12-15"]')!;
      const day16 = document.querySelector<HTMLElement>('[data-demo-paint-date="2026-12-16"]')!;
      expect(day14.getAttribute('aria-label')).toContain('14');
      fireEvent.pointerDown(day14, { pointerId: 3 });
      fireEvent.pointerEnter(day15);
      fireEvent.pointerEnter(day16);
      fireEvent.pointerEnter(day14);
      fireEvent.pointerUp(day16, { pointerId: 3 });
      expect(screen.getByTestId('practice-card-paint')).toHaveTextContent('3 días');

      // Practice 5: sheet expand & close without creating any nested aria-modal dialog
      fireEvent.click(screen.getByRole('button', { name: 'Expandir' }));
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar panel' }));
      expect(screen.getByText('Panel cerrado')).toBeInTheDocument();

      // Practice 6: back swipe & keyboard support without modifying browser history
      expect(screen.getByTestId('demo-thresholds-note')).toHaveTextContent(/400 ms.*28 px/);
      const backSurface = screen.getByTestId('demo-back-surface');
      expect(backSurface).toHaveAttribute('role', 'button');
      expect(backSurface).toHaveAttribute('tabindex', '0');
      expect(backSurface.getAttribute('aria-label')).toContain('volver');
      fireEvent.pointerDown(backSurface, { pointerId: 9, clientX: 20, clientY: 50 });
      fireEvent.pointerUp(backSurface, { pointerId: 9, clientX: 110, clientY: 55 });
      expect(screen.getByText('Calendario (muestra)')).toBeInTheDocument();
      // Keyboard reopen + back via focusable back surface
      fireEvent.keyDown(backSurface, { key: 'Enter' });
      expect(screen.getByText('Detalle de guardia (muestra)')).toBeInTheDocument();
      fireEvent.keyDown(backSurface, { key: 'ArrowRight' });
      expect(screen.getByText('Calendario (muestra)')).toBeInTheDocument();
      expect(window.history.length).toBe(historyLengthBefore);
      expect(window.location.hash).toBe(hashBefore);
      expect(screen.getByTestId('demo-practice-progress')).toHaveTextContent('6 de 6 practicados');

      // Step 5 -> Step 6 (Ready), then Replay resets practice back to Step 5
      fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
      expect(screen.getByTestId('demo-step-ready')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Repetir práctica' }));
      expect(screen.getByTestId('demo-practice-progress')).toHaveTextContent('0 de 6 practicados');

      // Escape closes and restores focus to trigger
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
      cleanup();
      expect(document.body.style.overflow).toBe('');
      expect(trigger).toHaveFocus();
    } finally {
      trigger.remove();
    }
  });

  it('works cleanly under prefers-reduced-motion', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const t = createTranslator('PY');
    render(<GestureDemoOverlay t={t} initialStep={4} onClose={() => {}} onComplete={() => {}} />);
    const handle = screen.getByTestId('demo-sheet-handle');
    fireEvent.pointerDown(handle, { pointerId: 4, clientY: 200 });
    fireEvent.pointerMove(handle, { pointerId: 4, clientY: 140 });
    fireEvent.pointerUp(handle, { pointerId: 4, clientY: 140 });
    expect(screen.getByText('Panel expandido')).toBeInTheDocument();
  });
});

describe('SunApp demo integration, local-only pref, autostart, owner reset & Perfil replay', () => {
  it('saves gestureDemoDone locally without sync/outbox or flipping hasExistingGuestData', async () => {
    const store = makeStore();
    await store.refresh();
    await store.savePrefs({ gestureDemoDone: true });
    const snap = store.getSnapshot();
    expect(snap.prefs.gestureDemoDone).toBe(true);
    expect(snap.prefs.onboardingDone).toBe(false);
    expect(snap.pendingChanges).toBe(0);
    expect(hasExistingGuestData(snap)).toBe(false);
  });

  it('autostarts ONLY for signupOnboarding after signup completion, persists dismissal, and resets on owner switch', async () => {
    const signupId = `user-signup-${++seq}`;
    const db = SunDatabase.forAccount(signupId);
    dbs.push(db);
    const store = new SunStore({
      db,
      clock: fakeClock('2026-12-02T12:00:00Z'),
      nativeBridge: null,
      nowDate: () => new Date('2026-12-02T12:00:00Z'),
    });
    await store.refresh();
    await store.saveSignupProgress('done');
    await store.saveProfile({ displayName: 'Dra. Ana' });
    await store.savePrefs({ email: 'ana@example.com' });
    await store.saveInstitution({
      name: 'Hospital Real',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(store.getSnapshot().institutions[0]!.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });
    const fakeAuth = createFakeAuth({
      id: signupId,
      email: 'ana@example.com',
      name: 'Ana',
      signupOnboarding: true,
    });

    const guardiasBefore = store.getSnapshot().guardias.length;

    render(
      <SunApp initialRoute="calendario" store={store} auth={fakeAuth.controller} remote={null} />,
    );

    const demo = await screen.findByTestId('gesture-demo-overlay');
    expect(demo).toHaveTextContent('Paso 1 de 6');
    const settledPending = store.getSnapshot().pendingChanges;

    // Run through step 5 practice inside SunApp to verify zero mutation to real store
    fireEvent.click(screen.getByRole('button', { name: 'Conocer Sun' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mover al día 14' }));
    expect(store.getSnapshot().guardias).toHaveLength(guardiasBefore);
    expect(store.getSnapshot().guardias[0]!.date).toBe('2026-12-03');
    expect(store.getSnapshot().pendingChanges).toBe(settledPending);

    // Finish demo -> persists gestureDemoDone locally without adding outbox changes
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Empezar a usar Sun' }));
    await waitFor(() => {
      expect(screen.queryByTestId('gesture-demo-overlay')).not.toBeInTheDocument();
      expect(store.getSnapshot().prefs.gestureDemoDone).toBe(true);
    });
    expect(store.getSnapshot().pendingChanges).toBe(settledPending);

    // Open replay from Perfil -> switching owner resets the open overlay
    fireEvent.click(screen.getAllByRole('link', { name: 'Perfil' })[0]!);
    fireEvent.click(await screen.findByRole('button', { name: /Ver demostración de gestos/ }));
    expect(await screen.findByTestId('gesture-demo-overlay')).toBeInTheDocument();

    act(() => {
      fakeAuth.emitUser({
        id: 'user-regular-2',
        email: 'other@example.com',
        name: 'Otro',
      });
    });
    await waitFor(() => {
      expect(screen.queryByTestId('gesture-demo-overlay')).not.toBeInTheDocument();
    });
  });

  it('does NOT autostart demo for existing guest or regular non-signup account even with gestureDemoDone=false', async () => {
    const store = makeStore();
    await store.refresh();
    await store.savePrefs({ onboardingDone: true, gestureDemoDone: false });
    const fakeAuth = createFakeAuth({
      id: 'user-regular-no-auto',
      email: 'reg@example.com',
      name: 'Lucas',
    });

    render(
      <SunApp initialRoute="calendario" store={store} auth={fakeAuth.controller} remote={null} />,
    );
    await act(async () => {});
    expect(screen.queryByTestId('gesture-demo-overlay')).not.toBeInTheDocument();
  });

  it('shows gesture demo replay in Perfil (mobile & desktop) even with zero institutions', async () => {
    const store = makeStore();
    await store.refresh();
    await store.savePrefs({ onboardingDone: true, gestureDemoDone: true });
    const fakeAuth = createFakeAuth({
      id: 'user-regular-1',
      email: 'user@example.com',
      name: 'Carlos',
    });

    // Mobile width
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const mobileView = render(
      <SunApp initialRoute="perfil" store={store} auth={fakeAuth.controller} remote={null} />,
    );
    await act(async () => {});
    const mobileReplay = await screen.findByRole('button', { name: /Ver demostración de gestos/ });
    expect(mobileReplay).toBeInTheDocument();
    fireEvent.click(mobileReplay);
    expect(await screen.findByTestId('gesture-demo-overlay')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar demostración' }));
    mobileView.unmount();

    // Desktop width (>= 960px)
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('960px'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    render(<SunApp initialRoute="perfil" store={store} auth={fakeAuth.controller} remote={null} />);
    await act(async () => {});
    const desktopReplay = await screen.findByRole('button', { name: /Ver demostración de gestos/ });
    expect(desktopReplay).toBeInTheDocument();
    fireEvent.click(desktopReplay);
    expect(await screen.findByTestId('gesture-demo-overlay')).toBeInTheDocument();
  });
});
