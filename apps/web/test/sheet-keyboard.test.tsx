// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { SolBtn, SolSheet } from '../src/components/Overlays';
import { keyboardScrollDelta } from '../src/ui/keyboardScroll';

// Phone keyboard over a sheet (found by Questão on 24/12 in Chrome on the emulator: the "Marcar
// cobrado" button of the paid sheet stayed under the keyboard). The sheet now sits on the
// keyboard, shows the field being typed in and the main button when both fit, and leaves the
// person's own scrolling alone.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openSheet(height: number) {
  const viewport = Object.assign(new EventTarget(), { height, offsetTop: 0 });
  vi.stubGlobal('visualViewport', viewport);
  vi.stubGlobal('innerHeight', height);
  render(
    <SolSheet label="Cobro" onClose={() => {}}>
      <input aria-label="Monto" />
      <SolBtn kind="ghost">Agregar foto</SolBtn>
      <SolBtn kind="ink">Marcar cobrado</SolBtn>
    </SolSheet>,
  );
  const sheet = screen.getByRole('dialog', { name: 'Cobro' });
  const field = screen.getByLabelText('Monto');
  const button = screen.getByRole('button', { name: 'Marcar cobrado' });
  let scrollTop = 0;
  const scrolls: number[] = [];
  Object.defineProperty(sheet, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrolls.push(value - scrollTop);
      scrollTop = value;
    },
  });
  const place = (el: Element, top: number, bottom: number) =>
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, bottom } as DOMRect);
  const keyboard = (visible: number, offsetTop = 0) => {
    viewport.height = visible;
    viewport.offsetTop = offsetTop;
    act(() => {
      viewport.dispatchEvent(new Event('resize'));
    });
  };
  const frames = () => new Promise((resolve) => setTimeout(resolve, 60));
  return { viewport, sheet, field, button, scrolls, place, keyboard, frames };
}

describe('folha com o teclado do celular aberto (Chrome)', () => {
  it('sobe a folha para cima do teclado e a deixa só da altura que sobra', () => {
    const s = openSheet(800);
    act(() => s.field.focus());
    s.keyboard(450);
    expect(s.sheet.style.bottom).toBe('350px');
    expect(s.sheet.style.maxHeight).toBe('450px');
    s.keyboard(800);
    expect(s.sheet.style.bottom).toBe('0px');
    expect(s.sheet.style.maxHeight).toBe('92vh');
  });

  it('quando o Chrome desloca a área visível sem mudar o tamanho, a folha acompanha sem rolar', async () => {
    const s = openSheet(800);
    s.place(s.sheet, 60, 450);
    s.place(s.field, 200, 248);
    s.place(s.button, 300, 358);
    act(() => s.field.focus());
    s.keyboard(450);
    expect(s.sheet.style.bottom).toBe('350px');
    await s.frames();
    s.viewport.offsetTop = 3;
    act(() => {
      s.viewport.dispatchEvent(new Event('scroll'));
    });
    expect(s.sheet.style.bottom).toBe('347px');
    await s.frames();
    expect(s.scrolls).toEqual([]);
  });

  it('com o teclado aberto e a área visível 300 px abaixo, a folha sobe só o que fica coberto', () => {
    const s = openSheet(800);
    act(() => s.field.focus());
    s.keyboard(453, 300);
    expect(s.sheet.style.bottom).toBe('47px');
    expect(s.sheet.style.maxHeight).toBe('453px');
  });

  it('não conta como teclado a barra de baixo do Chrome que some quando ele abre', () => {
    const s = openSheet(800);
    // The page sits 144 px above innerHeight: Chrome's bottom bar, gone once the keyboard opens.
    const base = document.querySelector('[data-sheet-base]')!;
    vi.spyOn(base, 'getBoundingClientRect').mockReturnValue({ top: 656, bottom: 656 } as DOMRect);
    act(() => s.field.focus());
    s.keyboard(400);
    expect(s.sheet.style.bottom).toBe('256px');
    expect(s.sheet.style.maxHeight).toBe('400px');
    // The visible area shifted 133 px: the sheet still ends where the keyboard starts.
    s.keyboard(400, 133);
    expect(s.sheet.style.bottom).toBe('123px');
    s.keyboard(800);
    expect(s.sheet.style.bottom).toBe('0px');
  });

  it('devolve à folha a faixa da barra de baixo do Chrome, que 100lvh mostra ao abrir o teclado', () => {
    const s = openSheet(800);
    const base = document.querySelector('[data-sheet-base]')!;
    vi.spyOn(base, 'getBoundingClientRect').mockReturnValue({ top: 550, bottom: 550 } as DOMRect);
    // 100lvh is read on an element made for each reading (Chrome keeps the old height on one
    // already in the page).
    let large = 800;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const height = this.hasAttribute('data-sheet-large') ? large : 0;
      return { top: 0, bottom: height, height } as DOMRect;
    });
    s.keyboard(550);
    expect(s.sheet.style.bottom).toBe('0px');
    act(() => s.field.focus());
    // While the keyboard opens, 100lvh drops before the keyboard counts as open: the largest
    // value seen with it closed is kept.
    large = 744;
    s.keyboard(520);
    expect(s.sheet.style.bottom).toBe('0px');
    // Open (Questão's numbers): Chrome reports 201.5 px visible, 100lvh is 56 px lower.
    s.keyboard(201.5);
    expect(s.sheet.style.bottom).toBe('293px');
    expect(s.sheet.style.maxHeight).toBe('258px');
    // A browser without that bar: 100lvh stays, nothing is added.
    large = 800;
    s.keyboard(256);
    expect(s.sheet.style.bottom).toBe('294px');
    expect(s.sheet.style.maxHeight).toBe('256px');
  });

  it('ao girar o celular, começa de novo a medida de 100lvh', () => {
    const s = openSheet(800);
    const base = document.querySelector('[data-sheet-base]')!;
    vi.spyOn(base, 'getBoundingClientRect').mockReturnValue({ top: 550, bottom: 550 } as DOMRect);
    let large = 800;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const height = this.hasAttribute('data-sheet-large') ? large : 0;
      return { top: 0, bottom: height, height } as DOMRect;
    });
    s.keyboard(550);
    act(() => s.field.focus());
    // Turned sideways: the old 800 no longer counts.
    vi.stubGlobal('innerWidth', window.innerWidth + 400);
    large = 400;
    s.keyboard(550);
    s.keyboard(300);
    expect(s.sheet.style.bottom).toBe('250px');
    expect(s.sheet.style.maxHeight).toBe('300px');
  });

  it('o botão principal não achata quando a folha fica baixa', () => {
    const s = openSheet(800);
    expect(s.button.style.minHeight).toBe('58px');
  });

  it('com o campo e o Marcar cobrado cabendo juntos, rola a folha até o botão', async () => {
    const s = openSheet(800);
    // After moving up, the sheet spans 60 to 450; the button sits below what shows.
    s.place(s.sheet, 60, 450);
    s.place(s.field, 200, 248);
    s.place(s.button, 520, 560);
    act(() => s.field.focus());
    s.keyboard(450);
    await waitFor(() => expect(s.scrolls).toEqual([560 - (450 - 8)]));
  });

  it('quando não cabem juntos, mostra só o campo', async () => {
    const s = openSheet(800);
    s.place(s.sheet, 60, 450);
    s.place(s.field, 470, 518);
    s.place(s.button, 900, 958);
    act(() => s.field.focus());
    s.keyboard(450);
    await waitFor(() => expect(s.scrolls).toEqual([518 - (450 - 8)]));
  });

  it('digitar e rolar a folha à mão não a puxam de volta', async () => {
    const s = openSheet(800);
    const rect = s.place(s.sheet, 60, 450);
    s.place(s.field, 200, 248);
    s.place(s.button, 300, 358);
    act(() => s.field.focus());
    s.keyboard(450);
    await s.frames();
    expect(s.scrolls).toEqual([]);
    // The person drags the sheet's content; then Chrome's address bar moves a little.
    act(() => {
      window.dispatchEvent(new Event('touchmove'));
    });
    rect.mockReturnValue({ top: 60, bottom: 450 } as DOMRect);
    s.place(s.field, -100, -52);
    s.keyboard(506);
    await s.frames();
    expect(s.scrolls).toEqual([]);
  });

  it('se a área visível encolhe um pouco e esconde o campo, traz só o campo de volta', async () => {
    const s = openSheet(800);
    s.place(s.sheet, 60, 450);
    const fieldRect = s.place(s.field, 200, 248);
    s.place(s.button, 300, 358);
    act(() => s.field.focus());
    s.keyboard(450);
    await s.frames();
    // A suggestions strip takes 68 px and the field ends under it.
    fieldRect.mockReturnValue({ top: 360, bottom: 408 } as DOMRect);
    s.keyboard(382);
    await waitFor(() => expect(s.scrolls).toEqual([408 - (382 - 8)]));
  });

  it('o cálculo move o mínimo e nunca esconde o topo do campo', () => {
    const base = { visibleTop: 0, visibleBottom: 450 };
    expect(
      keyboardScrollDelta({ ...base, fieldTop: 100, fieldBottom: 148, buttonBottom: 300 }),
    ).toBe(0);
    expect(
      keyboardScrollDelta({ ...base, fieldTop: 460, fieldBottom: 508, buttonBottom: 900 }),
    ).toBe(66);
    expect(keyboardScrollDelta({ ...base, fieldTop: -40, fieldBottom: 8, buttonBottom: 200 })).toBe(
      -48,
    );
  });
});
