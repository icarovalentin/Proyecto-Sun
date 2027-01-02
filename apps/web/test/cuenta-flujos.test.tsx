// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SunDatabase, type SupabaseClient } from '@sun/data';
import { SunProvider, useSun } from '../src/data/SunContext';
import type { AuthController, AuthResult, AuthUser } from '../src/data/auth';
import {
  CuentaCambiarClaveScreen,
  CuentaConfirmarScreen,
  CuentaEntrarScreen,
  CuentaErrorEnlaceScreen,
  CuentaNuevaClaveScreen,
  CuentaRecuperarScreen,
} from '../src/screens/CuentaScreens';
import { keyboardScrollDelta } from '../src/ui/keyboardScroll';

const android = vi.hoisted(() => ({ native: false, openMail: vi.fn() }));
vi.mock('../src/data/authCallback', async (original) => ({
  ...(await original<typeof import('../src/data/authCallback')>()),
  isAndroidApp: () => android.native,
  SunAuth: { openMail: android.openMail },
}));

/**
 * F3-2 / F3-5: fluxos das telas de conta (refs 16, 17, 18, nova senha e link inválido)
 * com um AuthController falso. Cobre o que os testes estáticos de cuenta.test.tsx
 * não cobrem: o que cada botão chama, as validações e as mensagens de erro.
 */

const ok: AuthResult = { ok: true };
const fail: AuthResult = { ok: false, message: 'recusado no teste' };
const needsConfirmation: AuthResult = { ok: true, needsConfirmation: true };

function createAuth(overrides: Partial<AuthController> = {}, configured = true) {
  let user: AuthUser | null = null;
  const controller: AuthController = {
    configured,
    client: configured ? ({} as SupabaseClient) : null,
    getUser: vi.fn(async () => user),
    subscribe: () => () => {},
    watchCallbacks: () => () => {},
    isRecovering: () => false,
    updatePassword: vi.fn(async () => ok),
    cancelRecovery: vi.fn(async () => ok),
    signInWithGoogle: vi.fn(async () => ok),
    signUpWithEmail: vi.fn(async () => ok),
    signInWithEmail: vi.fn(async () => ok),
    resetPassword: vi.fn(async () => ok),
    resendConfirmation: vi.fn(async () => ok),
    signOut: vi.fn(async () => ok),
    deleteAccount: vi.fn(async () => ok),
    ...overrides,
  };
  return {
    controller,
    setUser(next: AuthUser | null) {
      user = next;
    },
  };
}

function renderWith(controller: AuthController, ui: ReactNode) {
  return render(<SunProvider auth={controller}>{ui}</SunProvider>);
}

function typeInto(input: Element | null, value: string) {
  if (!input) throw new Error('campo não encontrado');
  fireEvent.change(input, { target: { value } });
}

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await new SunDatabase('sun:guest').delete();
});

describe('Continuar con Google', () => {
  const screenProps = { onBack: () => {}, onForgot: () => {}, onConfirmationRequired: () => {} };

  it('só aparece com o Google ligado no servidor', async () => {
    const googleAvailable = vi.fn(async () => false);
    renderWith(createAuth({ googleAvailable }).controller, <CuentaEntrarScreen {...screenProps} />);
    await waitFor(() => expect(googleAvailable).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Continuar con Google' })).toBeNull();
  });

  it('abre o Google e explica quando não consegue', async () => {
    const signInWithGoogle = vi.fn(async () => fail);
    renderWith(
      createAuth({ googleAvailable: async () => true, signInWithGoogle }).controller,
      <CuentaEntrarScreen {...screenProps} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar con Google' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/No pudimos abrir Google/);
    expect(signInWithGoogle).toHaveBeenCalledTimes(1);
  });
});

describe('CuentaEntrarScreen no celular (web móvel)', () => {
  it('a tecla Enter envia, como tocar em Entrar', async () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana@ejemplo.com');
    const password = container.querySelector('input[autocomplete=current-password]')!;
    typeInto(password, 'clave-1234');
    // Enter in a field submits its form; that is what the keyboard's Enter key does.
    fireEvent.submit(password.closest('form')!);
    await waitFor(() =>
      expect(auth.controller.signInWithEmail).toHaveBeenCalledWith('ana@ejemplo.com', 'clave-1234'),
    );
    expect(auth.controller.signInWithEmail).toHaveBeenCalledTimes(1);
  });

  describe('teclado do celular: o campo em foco sempre aparece', () => {
    function keyboardScreen(height: number) {
      const viewport = Object.assign(new EventTarget(), { height, offsetTop: 0 });
      vi.stubGlobal('visualViewport', viewport);
      vi.stubGlobal('innerHeight', height);
      const scrollBy = vi.fn();
      vi.stubGlobal('scrollBy', scrollBy);
      const auth = createAuth();
      const { container } = renderWith(
        auth.controller,
        <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
      );
      const email = container.querySelector<HTMLInputElement>('input[type=email]')!;
      const password = container.querySelector<HTMLInputElement>(
        'input[autocomplete=current-password]',
      )!;
      const button = screen.getByRole('button', { name: 'Entrar' });
      const place = (el: Element, top: number, bottom: number) =>
        vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, bottom } as DOMRect);
      const keyboard = (visible: number, shrinkPage = false) => {
        viewport.height = visible;
        if (shrinkPage) vi.stubGlobal('innerHeight', visible);
        act(() => {
          viewport.dispatchEvent(new Event('resize'));
        });
      };
      const frames = () => new Promise((resolve) => setTimeout(resolve, 60));
      return { viewport, scrollBy, email, password, button, place, keyboard, frames };
    }

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('tela comum: com o teclado aberto, sobe o campo e o Entrar juntos, e deixa espaço embaixo', async () => {
      const k = keyboardScreen(800);
      k.place(k.email, 300, 348);
      k.place(k.button, 652, 700);
      act(() => k.email.focus());
      k.keyboard(450);
      // What the keyboard covers, plus room to scroll Entrar above Chrome's password bar.
      expect(k.email.closest('form')!.style.paddingBottom).toBe('406px');
      // The button's bottom ends 8 px above the keyboard; the field stays in view above it.
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalledWith(0, 258));
      k.keyboard(800);
      expect(k.email.closest('form')!.style.paddingBottom).toBe('');
    });

    it('tela pequena: quando os dois não cabem, mostra o campo e deixa o botão para a rolagem', async () => {
      const k = keyboardScreen(568);
      k.place(k.email, 260, 310);
      k.place(k.button, 492, 540);
      act(() => k.email.focus());
      k.keyboard(250);
      // Only the field is brought up: its bottom 8 px above the keyboard.
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalledWith(0, 68));
    });

    it('no app Android (a tela encolhe com o teclado), traz o campo e o Entrar sem espaço extra', async () => {
      const k = keyboardScreen(800);
      k.place(k.email, 300, 348);
      k.place(k.button, 652, 700);
      act(() => k.email.focus());
      k.keyboard(450, true);
      expect(k.email.closest('form')!.style.paddingBottom).toBe('');
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalledWith(0, 258));
    });

    it.each([
      ['e-mail', 'email' as const, 950, 998],
      ['senha', 'password' as const, 1040, 1088],
    ])(
      'no Chrome, com a área visível deslocada, o campo de %s fica à vista e digitar não move a tela',
      async (_name, which, top, bottom) => {
        const k = keyboardScreen(1800);
        // Chrome has panned the visible area 300 px down, as on the 1080x1800 emulator.
        k.viewport.offsetTop = 300;
        const field = k[which];
        k.place(field, top, bottom);
        k.place(k.button, 1130, 1178);
        act(() => field.focus());
        k.keyboard(600);
        // Visible area: 300 to 900, and the field is under the keyboard. Field and button fit
        // together, so the button's bottom ends 8 px above the keyboard.
        const expected = 1178 - (900 - 8);
        await waitFor(() => expect(k.scrollBy).toHaveBeenCalledWith(0, expected));
        const after = top - expected;
        expect(after).toBeGreaterThanOrEqual(308);
        expect(after + (bottom - top)).toBeLessThanOrEqual(892);
        k.scrollBy.mockClear();

        // Typing: Chrome pans the visible area to the caret; the page must not answer each key.
        for (const key of ['a', 'n', 'a']) {
          k.viewport.offsetTop += 40;
          act(() => {
            k.viewport.dispatchEvent(new Event('scroll'));
            fireEvent.input(field, { target: { value: field.value + key } });
          });
        }
        // The person scrolls the page by hand: nothing pulls it back.
        act(() => {
          window.dispatchEvent(new Event('scroll'));
        });
        await k.frames();
        expect(k.scrollBy).not.toHaveBeenCalled();
      },
    );

    it('a barra de endereço do Chrome sumindo (mudança pequena) não move a tela', async () => {
      const k = keyboardScreen(800);
      k.place(k.email, 300, 348);
      k.place(k.button, 652, 700);
      act(() => k.email.focus());
      k.keyboard(450);
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalled());
      k.scrollBy.mockClear();
      k.keyboard(506);
      await k.frames();
      expect(k.scrollBy).not.toHaveBeenCalled();
    });

    it('Robin: se a área visível encolhe mais 68 px com o teclado aberto e esconde o campo, traz o campo de volta', async () => {
      const k = keyboardScreen(800);
      const rect = k.place(k.email, 300, 348);
      k.place(k.button, 652, 700);
      act(() => k.email.focus());
      k.keyboard(450);
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalledWith(0, 258));
      k.scrollBy.mockClear();
      // After that scroll the field sits at 42 to 90; a strip of 68 px then takes the top away.
      rect.mockReturnValue({ top: 42, bottom: 90 } as DOMRect);
      k.viewport.offsetTop = 68;
      k.keyboard(382);
      // Only the field comes back, its top 8 px under the visible area's top.
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalledWith(0, 42 - (68 + 8)));
    });

    it('a mesma mudança pequena não move a tela quando o campo continua à vista', async () => {
      const k = keyboardScreen(800);
      const rect = k.place(k.email, 300, 348);
      k.place(k.button, 652, 700);
      act(() => k.email.focus());
      k.keyboard(450);
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalled());
      k.scrollBy.mockClear();
      rect.mockReturnValue({ top: 200, bottom: 248 } as DOMRect);
      k.keyboard(382);
      await k.frames();
      expect(k.scrollBy).not.toHaveBeenCalled();
    });

    it('depois que a pessoa rola à mão, uma mudança pequena não puxa o campo de volta', async () => {
      const k = keyboardScreen(800);
      const rect = k.place(k.email, 300, 348);
      k.place(k.button, 652, 700);
      act(() => k.email.focus());
      k.keyboard(450);
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalled());
      k.scrollBy.mockClear();
      // The person drags the page and the field goes off the top; Chrome hides its address bar.
      act(() => {
        window.dispatchEvent(new Event('touchmove'));
      });
      rect.mockReturnValue({ top: -120, bottom: -72 } as DOMRect);
      k.keyboard(506);
      await k.frames();
      expect(k.scrollBy).not.toHaveBeenCalled();
    });

    it('passar do e-mail para a senha com o teclado aberto traz a senha para a vista', async () => {
      const k = keyboardScreen(800);
      k.place(k.email, 100, 148);
      k.place(k.password, 520, 568);
      k.place(k.button, 652, 700);
      act(() => k.email.focus());
      k.keyboard(450);
      await k.frames();
      k.scrollBy.mockClear();
      act(() => k.password.focus());
      // Password and button fit together: the button's bottom ends 8 px above the keyboard.
      await waitFor(() => expect(k.scrollBy).toHaveBeenCalledWith(0, 258));
    });
  });

  it('o cálculo nunca esconde o topo do campo e não mexe quando tudo já aparece', () => {
    const base = { visibleTop: 0, visibleBottom: 450 };
    expect(
      keyboardScrollDelta({ ...base, fieldTop: 100, fieldBottom: 148, buttonBottom: 300 }),
    ).toBe(0);
    expect(keyboardScrollDelta({ ...base, fieldTop: -40, fieldBottom: 8, buttonBottom: 200 })).toBe(
      -48,
    );
    expect(
      keyboardScrollDelta({ ...base, fieldTop: 460, fieldBottom: 508, buttonBottom: 900 }),
    ).toBe(66);
  });

  it('o primeiro toque em Entrar com o teclado aberto envia, sem só fechar o teclado', async () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana@ejemplo.com');
    const password = container.querySelector<HTMLInputElement>(
      'input[autocomplete=current-password]',
    )!;
    typeInto(password, 'clave-1234');
    act(() => password.focus());
    const entrar = screen.getByRole('button', { name: 'Entrar' });
    // false: the tap does not take focus off the field, so the keyboard stays and nothing shifts.
    expect(fireEvent.mouseDown(entrar)).toBe(false);
    expect(document.activeElement).toBe(password);
    fireEvent.click(entrar);
    await waitFor(() => expect(auth.controller.signInWithEmail).toHaveBeenCalledTimes(1));
  });

  it('o primeiro toque em Enviar enlace (recuperar) com o teclado aberto também envia', () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaRecuperarScreen onBack={vi.fn()} onSent={vi.fn()} />,
    );
    const email = container.querySelector<HTMLInputElement>('input[type=email]')!;
    act(() => email.focus());
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Enviar enlace' }))).toBe(false);
    expect(document.activeElement).toBe(email);
  });
});

describe('CuentaEntrarScreen (ref 16)', () => {
  it('"Mostrar contraseña" não tira o foco do campo de senha (o teclado não fecha no Chrome)', () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
    );
    const password = container.querySelector<HTMLInputElement>(
      'input[autocomplete=current-password]',
    )!;
    act(() => password.focus());
    const show = screen.getByRole('button', { name: 'Mostrar contraseña' });
    // Pressing the button is cancelled, so the browser keeps the focus in the field.
    expect(fireEvent.pointerDown(show)).toBe(false);
    expect(fireEvent.mouseDown(show)).toBe(false);
    fireEvent.click(show);
    expect(password).toHaveFocus();
    expect(password).toHaveAttribute('type', 'text');
  });

  it('entra com o correo sem espaços e a senha digitada', async () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
    );
    typeInto(container.querySelector('input[type=email]'), '  ana@ejemplo.com ');
    typeInto(container.querySelector('input[autocomplete=current-password]'), 'clave-1234');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() =>
      expect(auth.controller.signInWithEmail).toHaveBeenCalledWith('ana@ejemplo.com', 'clave-1234'),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('não chama o Supabase com correo inválido e avisa', async () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana-sin-arroba');
    typeInto(container.querySelector('input[autocomplete=current-password]'), 'clave-1234');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribí un correo válido.');
    expect(auth.controller.signInWithEmail).not.toHaveBeenCalled();
  });

  it('mostra o erro de login quando o Supabase recusa', async () => {
    const auth = createAuth({ signInWithEmail: vi.fn(async () => fail) });
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana@ejemplo.com');
    typeInto(container.querySelector('input[autocomplete=current-password]'), 'errada-123');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos iniciar sesión. Revisá tu correo y contraseña.',
    );
  });

  it('ao criar conta exige 8 caracteres e leva à confirmação do correo', async () => {
    const onConfirmationRequired = vi.fn();
    const auth = createAuth({
      signUpWithEmail: vi.fn(async () => needsConfirmation),
    });
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen
        initialCreateAccount
        onBack={vi.fn()}
        onForgot={vi.fn()}
        onConfirmationRequired={onConfirmationRequired}
      />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana@ejemplo.com');
    typeInto(container.querySelector('input[type=password]'), 'corta');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La contraseña debe tener al menos 8 caracteres.',
    );
    expect(auth.controller.signUpWithEmail).not.toHaveBeenCalled();

    typeInto(container.querySelector('input[type=password]'), 'larga-12345');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await waitFor(() => expect(onConfirmationRequired).toHaveBeenCalledWith('ana@ejemplo.com'));
    expect(auth.controller.signUpWithEmail).toHaveBeenCalledWith('ana@ejemplo.com', 'larga-12345');
  });

  it('sem Supabase configurado avisa e não tenta entrar', async () => {
    const auth = createAuth({}, false);
    const { container } = renderWith(
      auth.controller,
      <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana@ejemplo.com');
    typeInto(container.querySelector('input[autocomplete=current-password]'), 'clave-1234');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/El acceso por correo requiere conexión/)).toBeInTheDocument();
    expect(auth.controller.signInWithEmail).not.toHaveBeenCalled();
  });
});

describe('CuentaRecuperarScreen (ref 17)', () => {
  it('pede o enlace e segue para a confirmação com o correo limpo', async () => {
    const onSent = vi.fn();
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaRecuperarScreen onBack={vi.fn()} onSent={onSent} />,
    );
    typeInto(container.querySelector('input[type=email]'), ' ana@ejemplo.com ');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith('ana@ejemplo.com'));
    expect(auth.controller.resetPassword).toHaveBeenCalledWith('ana@ejemplo.com');
  });

  it('mostra erro quando o envio falha e não avança', async () => {
    const onSent = vi.fn();
    const auth = createAuth({ resetPassword: vi.fn(async () => fail) });
    const { container } = renderWith(
      auth.controller,
      <CuentaRecuperarScreen onBack={vi.fn()} onSent={onSent} />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana@ejemplo.com');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    expect(
      await screen.findByText('No pudimos enviar el enlace. Probá de nuevo.'),
    ).toBeInTheDocument();
    expect(onSent).not.toHaveBeenCalled();
  });

  it('não envia com correo inválido', async () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaRecuperarScreen onBack={vi.fn()} onSent={vi.fn()} />,
    );
    typeInto(container.querySelector('input[type=email]'), 'ana@');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    expect(await screen.findByText('Escribí un correo válido.')).toBeInTheDocument();
    expect(auth.controller.resetPassword).not.toHaveBeenCalled();
  });
});

describe('CuentaConfirmarScreen (ref 18)', () => {
  it('só deixa reenviar depois de 60 segundos e reenvia a confirmação', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const auth = createAuth();
    renderWith(
      auth.controller,
      <CuentaConfirmarScreen email="ana@ejemplo.com" onBack={vi.fn()} onChangeEmail={vi.fn()} />,
    );
    const resend = screen.getByRole('button', { name: /Reenviar el enlace/ });
    expect(resend).toBeDisabled();
    for (let i = 0; i < 60; i += 1) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    expect(resend).toBeEnabled();
    expect(resend).toHaveTextContent('Tocá para enviarlo otra vez');
    fireEvent.click(resend);
    await waitFor(() =>
      expect(auth.controller.resendConfirmation).toHaveBeenCalledWith('ana@ejemplo.com'),
    );
    // The advice about spam and the first password stays after asking for another link.
    expect(await screen.findByText('Listo, te mandamos otro enlace.')).toBeTruthy();
    expect(screen.getByText(/Mirá en spam/)).toBeTruthy();
    expect(auth.controller.resetPassword).not.toHaveBeenCalled();
    expect(resend).toBeDisabled();
  });

  it('no Android, "Abrir mi correo" abre o app do Gmail, e a página web só quando não há app', async () => {
    android.native = true;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      android.openMail.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
      renderWith(
        createAuth().controller,
        <CuentaConfirmarScreen
          email="ana@hospital.gov.py"
          onBack={vi.fn()}
          onChangeEmail={vi.fn()}
        />,
      );
      const link = screen.getByRole('link', { name: /Abrir mi correo/ });
      expect(fireEvent.click(link)).toBe(false);
      await waitFor(() => expect(android.openMail).toHaveBeenCalledTimes(1));
      expect(open).not.toHaveBeenCalled();
      fireEvent.click(link);
      await waitFor(() =>
        expect(open).toHaveBeenCalledWith('https://mail.google.com/', '_blank', 'noopener'),
      );
    } finally {
      android.native = false;
      open.mockRestore();
    }
  });

  it('na recuperação, reenviar pede outro enlace de senha', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const auth = createAuth();
    renderWith(
      auth.controller,
      <CuentaConfirmarScreen
        email="ana@ejemplo.com"
        recovery
        onBack={vi.fn()}
        onChangeEmail={vi.fn()}
      />,
    );
    for (let i = 0; i < 60; i += 1) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    fireEvent.click(screen.getByRole('button', { name: /Reenviar el enlace/ }));
    await waitFor(() =>
      expect(auth.controller.resetPassword).toHaveBeenCalledWith('ana@ejemplo.com'),
    );
    expect(auth.controller.resendConfirmation).not.toHaveBeenCalled();
  });

  it('"Ya lo confirmé" avisa quando a conta ainda não foi confirmada', async () => {
    const onBack = vi.fn();
    const auth = createAuth();
    renderWith(
      auth.controller,
      <CuentaConfirmarScreen email="ana@ejemplo.com" onBack={onBack} onChangeEmail={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ya lo confirmé' }));
    expect(
      await screen.findByText(/Todavía no vemos la confirmación en este dispositivo/),
    ).toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('"Ya lo confirmé" volta quando o Supabase já mostra o usuário', async () => {
    const onBack = vi.fn();
    const auth = createAuth();
    renderWith(
      auth.controller,
      <CuentaConfirmarScreen email="ana@ejemplo.com" onBack={onBack} onChangeEmail={vi.fn()} />,
    );
    await waitFor(() => expect(auth.controller.getUser).toHaveBeenCalled());
    auth.setUser({
      id: 'cccccccc-0000-4000-8000-000000000003',
      email: 'ana@ejemplo.com',
      name: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ya lo confirmé' }));
    await waitFor(() => expect(onBack).toHaveBeenCalled());
  });

  it('na recuperação, "Ya abrí el enlace" explica onde abrir o enlace', async () => {
    const auth = createAuth();
    renderWith(
      auth.controller,
      <CuentaConfirmarScreen
        email="ana@ejemplo.com"
        recovery
        onBack={vi.fn()}
        onChangeEmail={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ya abrí el enlace' }));
    expect(
      await screen.findByText('Abrí el enlace del correo en este dispositivo para continuar.'),
    ).toBeInTheDocument();
  });

  it('"Cambiar el correo" chama a troca de correo', () => {
    const onChangeEmail = vi.fn();
    renderWith(
      createAuth().controller,
      <CuentaConfirmarScreen
        email="ana@ejemplo.com"
        onBack={vi.fn()}
        onChangeEmail={onChangeEmail}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el correo' }));
    expect(onChangeEmail).toHaveBeenCalledTimes(1);
  });
});

describe('CuentaNuevaClaveScreen (nova senha depois do enlace)', () => {
  function passwords(container: HTMLElement) {
    const [first, second] = Array.from(container.querySelectorAll('input[type=password]'));
    return { first: first ?? null, second: second ?? null };
  }

  it('recusa senha curta e senhas diferentes sem chamar o Supabase', async () => {
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaNuevaClaveScreen onSaved={vi.fn()} onCanceled={vi.fn()} />,
    );
    const { first, second } = passwords(container);
    typeInto(first, 'corta');
    typeInto(second, 'corta');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La contraseña debe tener al menos 8 caracteres.',
    );
    typeInto(first, 'larga-12345');
    typeInto(second, 'larga-54321');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Las contraseñas deben ser iguales.',
    );
    expect(auth.controller.updatePassword).not.toHaveBeenCalled();
  });

  it('salva a senha nova e avisa a tela', async () => {
    const onSaved = vi.fn();
    const auth = createAuth();
    const { container } = renderWith(
      auth.controller,
      <CuentaNuevaClaveScreen onSaved={onSaved} onCanceled={vi.fn()} />,
    );
    const { first, second } = passwords(container);
    typeInto(first, 'larga-12345');
    typeInto(second, 'larga-12345');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(auth.controller.updatePassword).toHaveBeenCalledWith('larga-12345');
  });

  it('mostra erro quando o Supabase não salva', async () => {
    const onSaved = vi.fn();
    const auth = createAuth({ updatePassword: vi.fn(async () => fail) });
    const { container } = renderWith(
      auth.controller,
      <CuentaNuevaClaveScreen onSaved={onSaved} onCanceled={vi.fn()} />,
    );
    const { first, second } = passwords(container);
    typeInto(first, 'larga-12345');
    typeInto(second, 'larga-12345');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos guardar la contraseña.');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('voltar cancela a recuperação', async () => {
    const onCanceled = vi.fn();
    const auth = createAuth();
    renderWith(
      auth.controller,
      <CuentaNuevaClaveScreen onSaved={vi.fn()} onCanceled={onCanceled} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    await waitFor(() => expect(onCanceled).toHaveBeenCalledTimes(1));
    expect(auth.controller.cancelRecovery).toHaveBeenCalledTimes(1);
  });

  it('avisa quando não consegue sair da recuperação', async () => {
    const onCanceled = vi.fn();
    const auth = createAuth({ cancelRecovery: vi.fn(async () => fail) });
    renderWith(
      auth.controller,
      <CuentaNuevaClaveScreen onSaved={vi.fn()} onCanceled={onCanceled} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos salir de la recuperación. Probá de nuevo.',
    );
    expect(onCanceled).not.toHaveBeenCalled();
  });
});

describe('CuentaErrorEnlaceScreen (enlace inválido)', () => {
  it('mostra o aviso e oferece pedir outro enlace ou voltar', () => {
    const onBack = vi.fn();
    const onRecover = vi.fn();
    renderWith(
      createAuth().controller,
      <CuentaErrorEnlaceScreen onBack={onBack} onRecover={onRecover} />,
    );
    expect(screen.getByText('Revisá el enlace')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pedir otro enlace de recuperación' }));
    expect(onRecover).toHaveBeenCalledTimes(1);
    const back = screen.getAllByRole('button', { name: 'Volver' });
    fireEvent.click(back[back.length - 1]!);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('CuentaCambiarClaveScreen (EX-55)', () => {
  const user: AuthUser = { id: 'u-clave', email: 'ana@ejemplo.com', name: null };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
  const fields = (container: HTMLElement) => container.querySelectorAll('input[type=password]');

  function open(account: AuthUser, changePassword: AuthController['changePassword']) {
    const onBack = vi.fn();
    const { controller } = createAuth({ getUser: async () => account, changePassword });
    const Gate = () =>
      useSun().auth.user ? <CuentaCambiarClaveScreen onBack={onBack} onForgot={vi.fn()} /> : null;
    return { onBack, ...renderWith(controller, <Gate />) };
  }

  it('pede a senha atual, explica o erro e confirma a troca', async () => {
    const changePassword = vi
      .fn<NonNullable<AuthController['changePassword']>>()
      .mockResolvedValueOnce({ ok: false, message: 'current_password_wrong' })
      .mockResolvedValue(ok);
    const { container, onBack } = open(user, changePassword);
    await screen.findByText('Cambiar contraseña');
    save();
    expect(screen.getByRole('alert').textContent).toBe('Escribí tu contraseña actual.');
    const [current, next, repeat] = fields(container);
    typeInto(current!, 'clave-vieja');
    typeInto(next!, 'clave-nueva');
    typeInto(repeat!, 'clave-otra');
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/deben ser iguales/);
    expect(changePassword).not.toHaveBeenCalled();
    typeInto(repeat!, 'clave-nueva');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('La contraseña actual no es correcta.'),
    );
    save();
    await screen.findByText('Contraseña guardada');
    expect(changePassword).toHaveBeenLastCalledWith('clave-vieja', 'clave-nueva');
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('com conta só do Google cria a senha sem pedir a atual', async () => {
    const changePassword = vi.fn(async () => ok);
    const { container } = open({ ...user, googleOnly: true }, changePassword);
    await screen.findByText('Crear contraseña');
    const [next, repeat] = fields(container);
    expect(fields(container)).toHaveLength(2);
    typeInto(next!, 'clave-nueva');
    typeInto(repeat!, 'clave-nueva');
    save();
    await screen.findByText('Contraseña guardada');
    expect(changePassword).toHaveBeenCalledWith(null, 'clave-nueva');
  });
});
