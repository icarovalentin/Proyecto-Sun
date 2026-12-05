// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { render, fireEvent, cleanup, screen, waitFor } from '@testing-library/react';
import { SolSheet } from '../src/components/Overlays';

beforeEach(() => {
  Element.prototype.setPointerCapture = function () {};
  Element.prototype.releasePointerCapture = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
});

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

const labels = { expand: 'Expandir panel', collapse: 'Reducir panel', close: 'Cerrar' };

function openSheet(onClose = () => {}, label = 'Día 12') {
  const utils = render(
    <SolSheet label={label} draggableLabels={labels} onClose={onClose} manageFocus>
      <p>Guardia del día</p>
    </SolSheet>,
  );
  const dialog = utils.getByRole('dialog', { name: label });
  const header = dialog.querySelector('.sol-sheet-drag-header') as HTMLElement;
  return { ...utils, dialog, header, onClose };
}

function drag(header: HTMLElement, fromY: number, toY: number, id = 7) {
  fireEvent.pointerDown(header, { pointerId: id, clientY: fromY });
  fireEvent.pointerMove(header, { pointerId: id, clientY: fromY + (toY - fromY) / 2 });
  fireEvent.pointerUp(header, { pointerId: id, clientY: toY });
}

describe('calendar bottom sheet gestures (PR #40)', () => {
  it('drag up beyond the threshold expands the sheet', () => {
    const { dialog, header } = openSheet();
    expect(dialog.querySelector('button[aria-expanded]')).toHaveAttribute('aria-expanded', 'false');
    drag(header, 400, 400 - 120);
    expect(dialog.querySelector('button[aria-expanded]')).toHaveAttribute('aria-expanded', 'true');
  });

  it('drag down beyond the threshold dismisses an expanded sheet', () => {
    let closeCalls = 0;
    const { header } = openSheet(() => closeCalls++);
    drag(header, 400, 280);
    drag(header, 280, 400);
    expect(closeCalls).toBe(1);
  });

  it('drag down beyond the threshold on a collapsed sheet closes it', () => {
    let closeCalls = 0;
    const { header } = openSheet(() => closeCalls++);
    drag(header, 300, 300 + 90);
    expect(closeCalls).toBe(1);
  });

  it('a drag shorter than the threshold changes neither state nor calls onClose', () => {
    let closeCalls = 0;
    const { header } = openSheet(() => closeCalls++);
    drag(header, 300, 300 + 30);
    drag(header, 300, 300 - 30);
    expect(closeCalls).toBe(0);
    expect(screen.getByRole('dialog').querySelector('button[aria-expanded]')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('moves the collapsed sheet with a downward drag', () => {
    const { dialog, header } = openSheet();
    fireEvent.pointerDown(header, { pointerId: 9, clientY: 300 });
    fireEvent.pointerMove(header, { pointerId: 9, clientY: 340 });
    expect(dialog.style.transform).toBe('translateY(40px)');
  });

  it('starts an interrupted drag at the position currently painted on screen', () => {
    const { dialog, header } = openSheet();
    const getStyle = vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      transform: 'matrix(1, 0, 0, 1, 0, 120)',
    } as CSSStyleDeclaration);
    try {
      fireEvent.pointerDown(header, { pointerId: 4, clientY: 300 });
      expect(dialog.style.transform).toBe('matrix(1, 0, 0, 1, 0, 120)');
      fireEvent.pointerMove(header, { pointerId: 4, clientY: 320 });
      expect(dialog.style.transform).toBe('matrix(1, 0, 0, 1, 0, 120) translateY(20px)');
    } finally {
      getStyle.mockRestore();
    }
  });

  it('keeps the sheet mounted until the exit animation completes', async () => {
    const original = Element.prototype.animate;
    let finishExit = () => {};
    const animations: { finished: Promise<void>; cancel: () => void }[] = [];
    Element.prototype.animate = vi.fn(() => {
      const animation = {
        finished: new Promise<void>((resolve) => {
          finishExit = resolve;
        }),
        cancel: vi.fn(),
      };
      animations.push(animation);
      return animation as unknown as Animation;
    });
    try {
      const close = vi.fn();
      openSheet(close);
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
      expect(animations).toHaveLength(2);
      expect(close).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
      finishExit();
      await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    } finally {
      Element.prototype.animate = original;
    }
  });

  it('pointer cancel restores the transform without changing state or closing', () => {
    let closeCalls = 0;
    const { dialog, header } = openSheet(() => closeCalls++);
    fireEvent.pointerDown(header, { pointerId: 9, clientY: 300 });
    fireEvent.pointerMove(header, { pointerId: 9, clientY: 150 });
    expect(dialog.style.transform).toContain('translateY');
    fireEvent.pointerCancel(header, { pointerId: 9 });
    expect(dialog.style.transform).toBe('');
    expect(closeCalls).toBe(0);
    expect(dialog.querySelector('button[aria-expanded]')).toHaveAttribute('aria-expanded', 'false');
  });

  it('pointer move from a different pointer id is ignored', () => {
    const { dialog, header } = openSheet();
    fireEvent.pointerDown(header, { pointerId: 1, clientY: 300 });
    fireEvent.pointerMove(header, { pointerId: 2, clientY: 100 });
    expect(dialog.style.transform).toBe('');
  });

  it('dragging a button does not start a drag', () => {
    let closeCalls = 0;
    const { header } = openSheet(() => closeCalls++);
    const toggle = header.querySelector('button[aria-expanded]') as HTMLElement;
    fireEvent.pointerDown(toggle, { pointerId: 3, clientY: 300 });
    fireEvent.pointerUp(toggle, { pointerId: 3, clientY: 420 });
    expect(closeCalls).toBe(0);
  });

  it('toggle button flips aria-expanded and its own label', () => {
    const { header } = openSheet();
    const toggle = header.querySelector('button[aria-expanded]') as HTMLElement;
    expect(toggle).toHaveTextContent('Expandir panel');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveTextContent('Reducir panel');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('close button closes the sheet', () => {
    let closeCalls = 0;
    const { header } = openSheet(() => closeCalls++);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(closeCalls).toBe(1);
    void header;
  });

  it('Escape closes the sheet', () => {
    let closeCalls = 0;
    const { dialog } = openSheet(() => closeCalls++);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(closeCalls).toBe(1);
  });

  it('a draggable sheet blocks body scroll while open and restores it on unmount', () => {
    const { unmount } = openSheet();
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('restores the body scroll when two draggable sheets are open and both close', () => {
    const first = openSheet(() => {}, 'Día 12');
    const second = openSheet(() => {}, 'Día 13');
    expect(document.body.style.overflow).toBe('hidden');
    first.unmount();
    second.unmount();
    // Each instance saved the overflow it found at mount; the second saved 'hidden', so the
    // body is left blocked after both sheets are gone.
    expect(document.body.style.overflow).toBe('');
  });
});
