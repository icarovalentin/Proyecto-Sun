// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { act, render, fireEvent, cleanup, screen, waitFor } from '@testing-library/react';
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

  it('cancels an active sheet animation before measuring expand and collapse layout', () => {
    const original = Element.prototype.animate;
    const animations: {
      keyframes: Keyframe[];
      cancelled: boolean;
      cancel: ReturnType<typeof vi.fn>;
      finished: Promise<void>;
    }[] = [];
    Element.prototype.animate = vi.fn((keyframes) => {
      const entry = {
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        cancelled: false,
        cancel: vi.fn(() => {
          entry.cancelled = true;
        }),
        finished: Promise.resolve(),
      };
      animations.push(entry);
      return entry as unknown as Animation;
    });
    try {
      const { dialog, header } = openSheet();
      const toggle = header.querySelector('button[aria-expanded]') as HTMLButtonElement;
      Object.defineProperty(dialog, 'offsetWidth', { configurable: true, value: 375 });
      vi.spyOn(dialog, 'getBoundingClientRect').mockImplementation(() => {
        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        let top = expanded ? 0 : 240;
        if (animations[0] && !animations[0].cancelled) top += expanded ? 180 : 130;
        if (animations[1] && !animations[1].cancelled) top += 54;
        return { top, width: 375 } as DOMRect;
      });

      fireEvent.click(toggle);
      expect(animations[0]?.cancel).toHaveBeenCalledTimes(1);
      expect(animations[1]?.keyframes).toEqual([
        { transform: 'translateY(370px)' },
        { transform: 'translateY(0)' },
      ]);

      fireEvent.click(toggle);
      expect(animations[1]?.cancel).toHaveBeenCalledTimes(1);
      expect(animations[2]?.keyframes).toEqual([
        { transform: 'translateY(-186px)' },
        { transform: 'translateY(0)' },
      ]);
    } finally {
      Element.prototype.animate = original;
    }
  });

  it('divides expand, collapse, and upward-drag deltas by CSS visual scale', () => {
    const original = Element.prototype.animate;
    const animations: {
      keyframes: Keyframe[];
      cancel: ReturnType<typeof vi.fn>;
      finished: Promise<void>;
    }[] = [];
    Element.prototype.animate = vi.fn((keyframes) => {
      const entry = {
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        cancel: vi.fn(),
        finished: Promise.resolve(),
      };
      animations.push(entry);
      return entry as unknown as Animation;
    });
    try {
      const { dialog, header } = openSheet();
      const toggle = header.querySelector('button[aria-expanded]') as HTMLButtonElement;
      Object.defineProperty(dialog, 'offsetWidth', { configurable: true, value: 160 });
      vi.spyOn(dialog, 'getBoundingClientRect').mockImplementation(() => {
        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        const match = dialog.style.transform.match(/translateY\((-?\d+(?:\.\d+)?)px\)/);
        const inlineY = match ? Number(match[1]) : 0;
        const restingTop = expanded ? 2 : 172;
        return { top: restingTop + 2 * inlineY, width: 320 } as DOMRect;
      });

      fireEvent.click(toggle);
      expect(animations[1]?.keyframes).toEqual([
        { transform: 'translateY(85px)' },
        { transform: 'translateY(0)' },
      ]);

      fireEvent.click(toggle);
      expect(animations[2]?.keyframes).toEqual([
        { transform: 'translateY(-85px)' },
        { transform: 'translateY(0)' },
      ]);

      fireEvent.pointerDown(header, { pointerId: 7, clientY: 300 });
      fireEvent.pointerMove(header, { pointerId: 7, clientY: 240 });
      fireEvent.pointerUp(header, { pointerId: 7, clientY: 240 });
      expect(dialog.style.transform).toBe('');
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(animations[3]?.keyframes).toEqual([
        { transform: 'translateY(55px)' },
        { transform: 'translateY(0)' },
      ]);
    } finally {
      Element.prototype.animate = original;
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

class FakeTouch {
  identifier: number;
  clientX: number;
  clientY: number;
  constructor(identifier: number, clientX: number, clientY: number) {
    this.identifier = identifier;
    this.clientX = clientX;
    this.clientY = clientY;
  }
}

function touchEvent(type: string, touches: FakeTouch[], changed: FakeTouch[], time: number) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    touches: { value: touches },
    changedTouches: { value: changed },
    timeStamp: { value: time },
  });
  return event;
}

/** One finger from fromY to toY over the given element; returns whether the moves were claimed. */
function touchDrag(target: Element, fromY: number, toY: number, fromX = 100, toX = 100) {
  const start = new FakeTouch(1, fromX, fromY);
  const middle = new FakeTouch(1, (fromX + toX) / 2, (fromY + toY) / 2);
  const end = new FakeTouch(1, toX, toY);
  target.dispatchEvent(touchEvent('touchstart', [start], [start], 0));
  const firstMove = touchEvent('touchmove', [middle], [middle], 40);
  target.dispatchEvent(firstMove);
  const lastMove = touchEvent('touchmove', [end], [end], 80);
  target.dispatchEvent(lastMove);
  const lift = touchEvent('touchend', [], [end], 120);
  act(() => {
    target.dispatchEvent(lift);
  });
  return {
    claimed: firstMove.defaultPrevented && lastMove.defaultPrevented,
    liftPrevented: lift.defaultPrevented,
  };
}

describe('whole-sheet touch gesture', () => {
  const expandedState = (dialog: HTMLElement) =>
    dialog.querySelector('button[aria-expanded]')!.getAttribute('aria-expanded');

  it('flicking the content up expands the sheet', () => {
    const { dialog } = openSheet();
    const { claimed, liftPrevented } = touchDrag(screen.getByText('Guardia del día'), 400, 280);
    expect(claimed).toBe(true);
    expect(liftPrevented).toBe(true);
    expect(expandedState(dialog)).toBe('true');
  });

  it('flicking the content down closes the sheet', () => {
    let closeCalls = 0;
    openSheet(() => closeCalls++);
    touchDrag(screen.getByText('Guardia del día'), 300, 400);
    expect(closeCalls).toBe(1);
  });

  it('a short quick flick down closes the sheet, counting from when the finger came down', () => {
    let closeCalls = 0;
    openSheet(() => closeCalls++);
    const content = screen.getByText('Guardia del día');
    const start = new FakeTouch(1, 100, 300);
    const end = new FakeTouch(1, 100, 340);
    content.dispatchEvent(touchEvent('touchstart', [start], [start], 0));
    // One 40px move in 30ms: under the 50px drag, but fast enough to count as a flick.
    content.dispatchEvent(touchEvent('touchmove', [end], [end], 30));
    act(() => {
      content.dispatchEvent(touchEvent('touchend', [], [end], 40));
    });
    expect(closeCalls).toBe(1);
  });

  it('flicking down closes an expanded sheet too', () => {
    let closeCalls = 0;
    const { dialog } = openSheet(() => closeCalls++);
    const content = screen.getByText('Guardia del día');
    touchDrag(content, 400, 280);
    expect(expandedState(dialog)).toBe('true');
    touchDrag(content, 280, 400);
    expect(closeCalls).toBe(1);
  });

  it('follows the finger while it drags the content down', () => {
    const { dialog } = openSheet();
    const content = screen.getByText('Guardia del día');
    const start = new FakeTouch(1, 100, 300);
    const moved = new FakeTouch(1, 100, 360);
    content.dispatchEvent(touchEvent('touchstart', [start], [start], 0));
    content.dispatchEvent(touchEvent('touchmove', [moved], [moved], 30));
    expect(dialog.style.transform).toBe('translateY(60px)');
  });

  it('lets scrolled content scroll back up before the sheet moves down', () => {
    let closeCalls = 0;
    const { dialog } = openSheet(() => closeCalls++);
    dialog.scrollTop = 120;
    const { claimed } = touchDrag(screen.getByText('Guardia del día'), 300, 420);
    expect(claimed).toBe(false);
    expect(closeCalls).toBe(0);
  });

  it('lets an expanded sheet scroll its content up instead of moving', () => {
    const { dialog } = openSheet();
    const content = screen.getByText('Guardia del día');
    touchDrag(content, 400, 280);
    const { claimed } = touchDrag(content, 400, 280);
    expect(claimed).toBe(false);
    expect(expandedState(dialog)).toBe('true');
  });

  it('ignores a sideways drag', () => {
    let closeCalls = 0;
    const { dialog } = openSheet(() => closeCalls++);
    const { claimed } = touchDrag(screen.getByText('Guardia del día'), 300, 320, 40, 200);
    expect(claimed).toBe(false);
    expect(closeCalls).toBe(0);
    expect(expandedState(dialog)).toBe('false');
  });

  it('a tap without movement is left alone', () => {
    let closeCalls = 0;
    openSheet(() => closeCalls++);
    const { claimed, liftPrevented } = touchDrag(screen.getByText('Guardia del día'), 300, 303);
    expect(claimed).toBe(false);
    expect(liftPrevented).toBe(false);
    expect(closeCalls).toBe(0);
  });
});

describe('compact draggable sheet (the add guardia gestures with a plain sheet look)', () => {
  function openCompact(onClose?: () => void) {
    const sheet = (close?: () => void) => (
      <SolSheet label="Meta mensual" draggableLabels={labels} compactDrag onClose={close}>
        <p>Contenido corto</p>
      </SolSheet>
    );
    const utils = render(sheet(onClose));
    const dialog = utils.getByRole('dialog', { name: 'Meta mensual' });
    const header = dialog.querySelector('.sol-sheet-drag-header') as HTMLElement;
    return { dialog, header, setClose: (close?: () => void) => utils.rerender(sheet(close)) };
  }

  it('opens above the page, as tall as its content, and grows when dragged up', () => {
    const { dialog, header } = openCompact(() => {});
    expect(dialog.parentElement).toBe(document.body);
    expect(header).toHaveClass('is-compact');
    expect(dialog.style.height).toBe('');
    drag(header, 400, 280);
    expect(dialog.querySelector('button[aria-expanded]')).toHaveAttribute('aria-expanded', 'true');
  });

  it('closes on a drag down, like the add guardia sheet', () => {
    let closeCalls = 0;
    const { header } = openCompact(() => closeCalls++);
    drag(header, 300, 400);
    expect(closeCalls).toBe(1);
  });

  it('stays open and in place while it cannot close (for example while saving)', () => {
    const onClose = vi.fn();
    const { dialog, header, setClose } = openCompact(onClose);
    setClose(undefined);
    drag(header, 300, 400);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Meta mensual' })).toBe(dialog);
    expect(dialog.style.transform).toBe('');
  });
});

describe('close button when the sheet cannot close', () => {
  const sheet = (onClose?: () => void) => (
    <SolSheet label="Guardar" draggableLabels={labels} compactDrag manageFocus onClose={onClose}>
      <button type="button">Reintentar</button>
    </SolSheet>
  );

  it('a sheet that never closes has no close button', () => {
    render(sheet());
    expect(screen.getByRole('dialog', { name: 'Guardar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expandir panel' })).toBeInTheDocument();
  });

  it('shows the close button once the sheet can close', () => {
    const onClose = vi.fn();
    const { rerender } = render(sheet());
    rerender(sheet(onClose));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is unavailable while closing is blocked, keeps the focus, and works again after', () => {
    const onClose = vi.fn();
    const { rerender } = render(sheet(onClose));
    const close = screen.getByRole('button', { name: 'Cerrar' });
    expect(close).not.toHaveAttribute('aria-disabled');
    close.focus();

    rerender(sheet());
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBe(close);
    expect(close).toHaveAttribute('aria-disabled', 'true');
    // The `disabled` attribute would drop the focus out of the sheet in a real browser.
    expect(close).not.toHaveAttribute('disabled');
    expect(close).toHaveFocus();
    fireEvent.click(close);
    expect(onClose).not.toHaveBeenCalled();
    expect(close).toHaveFocus();

    rerender(sheet(onClose));
    expect(close).not.toHaveAttribute('aria-disabled');
    expect(close).toHaveFocus();
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('draggable sheet outside the browser', () => {
  it('renders in place when rendered on the server', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(
      <SolSheet label="Exportar" draggableLabels={labels} compactDrag onClose={() => {}}>
        <p>Contenido</p>
      </SolSheet>,
    );
    expect(html).toContain('Contenido');
    expect(html).toContain('sol-sheet-drag-header is-compact');
  });
});

describe('a list that scrolls inside a sheet (Repetir guardia with 12 dates)', () => {
  function openWithList(onClose: () => void) {
    render(
      <SolSheet label="Repetir guardia" draggableLabels={labels} compactDrag onClose={onClose}>
        <ul data-testid="dates" style={{ maxHeight: 132, overflowY: 'auto' }}>
          {Array.from({ length: 12 }, (_, index) => (
            <li key={index}>Fecha {index + 1}</li>
          ))}
        </ul>
      </SolSheet>,
    );
    const list = screen.getByTestId('dates');
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 400 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 132 });
    return list;
  }

  it('pulling a scrolled list back scrolls the list and keeps the sheet open', () => {
    let closeCalls = 0;
    const list = openWithList(() => closeCalls++);
    list.scrollTop = 120;
    const { claimed } = touchDrag(screen.getByText('Fecha 6'), 300, 400);
    expect(claimed).toBe(false);
    expect(closeCalls).toBe(0);
    expect(screen.getByRole('dialog', { name: 'Repetir guardia' })).toBeInTheDocument();
  });

  it('pushing the list up scrolls the list instead of growing the sheet', () => {
    const list = openWithList(() => {});
    list.scrollTop = 0;
    const { claimed } = touchDrag(screen.getByText('Fecha 2'), 400, 300);
    expect(claimed).toBe(false);
    expect(screen.getByRole('dialog').querySelector('button[aria-expanded]')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('a drag down from a list already at its top still closes the sheet', () => {
    let closeCalls = 0;
    const list = openWithList(() => closeCalls++);
    list.scrollTop = 0;
    touchDrag(screen.getByText('Fecha 1'), 300, 400);
    expect(closeCalls).toBe(1);
  });
});
