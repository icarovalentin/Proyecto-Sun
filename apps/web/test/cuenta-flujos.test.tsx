// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SunDatabase, type SupabaseClient } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import type { AuthController, AuthResult, AuthUser } from '../src/data/auth';
import {
  CuentaConfirmarScreen,
  CuentaEntrarScreen,
  CuentaErrorEnlaceScreen,
  CuentaNuevaClaveScreen,
  CuentaRecuperarScreen,
} from '../src/screens/CuentaScreens';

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

  it.each([
    ['tela comum', 800, 450, 700],
    ['tela pequena', 568, 300, 540],
  ])(
    'com o teclado aberto (%s), deixa espaço embaixo e traz o botão Entrar para cima do teclado',
    async (_name, screenHeight, visibleHeight, buttonBottom) => {
      const viewport = Object.assign(new EventTarget(), { height: screenHeight, offsetTop: 0 });
      vi.stubGlobal('visualViewport', viewport);
      vi.stubGlobal('innerHeight', screenHeight);
      const scrolled = vi.fn();
      const originalScroll = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = scrolled;
      try {
        const auth = createAuth();
        const { container } = renderWith(
          auth.controller,
          <CuentaEntrarScreen
            onBack={vi.fn()}
            onForgot={vi.fn()}
            onConfirmationRequired={vi.fn()}
          />,
        );
        const footer = screen.getByRole('button', { name: 'Entrar' }).parentElement!;
        // The button sits under the keyboard until the page has room below it.
        vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue({
          bottom: buttonBottom,
        } as DOMRect);
        const email = container.querySelector<HTMLInputElement>('input[type=email]')!;
        act(() => email.focus());
        viewport.height = visibleHeight;
        act(() => {
          viewport.dispatchEvent(new Event('resize'));
        });
        const form = email.closest('form')!;
        expect(form.style.paddingBottom).toBe(`${screenHeight - visibleHeight}px`);
        await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'end' }));
        expect(scrolled.mock.contexts.at(-1)).toBe(footer);

        viewport.height = screenHeight;
        act(() => {
          viewport.dispatchEvent(new Event('resize'));
        });
        expect(form.style.paddingBottom).toBe('');
      } finally {
        Element.prototype.scrollIntoView = originalScroll;
        vi.unstubAllGlobals();
      }
    },
  );

  it('no app Android (a tela encolhe com o teclado), traz o Entrar para a vista sem espaço extra', async () => {
    // The WebView makes the page shorter: innerHeight and the visible area shrink together.
    const viewport = Object.assign(new EventTarget(), { height: 568, offsetTop: 0 });
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('innerHeight', 568);
    const scrolled = vi.fn();
    const originalScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    try {
      const auth = createAuth();
      const { container } = renderWith(
        auth.controller,
        <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
      );
      const footer = screen.getByRole('button', { name: 'Entrar' }).parentElement!;
      vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue({ bottom: 540 } as DOMRect);
      const email = container.querySelector<HTMLInputElement>('input[type=email]')!;
      act(() => email.focus());
      viewport.height = 300;
      vi.stubGlobal('innerHeight', 300);
      act(() => {
        viewport.dispatchEvent(new Event('resize'));
      });
      expect(email.closest('form')!.style.paddingBottom).toBe('');
      await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'end' }));
      expect(scrolled.mock.contexts.at(-1)).toBe(footer);
    } finally {
      Element.prototype.scrollIntoView = originalScroll;
      vi.unstubAllGlobals();
    }
  });

  it('no Chrome, quando a área visível se desloca sem mudar de altura, traz o Entrar de volta', async () => {
    const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 });
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('innerHeight', 800);
    const scrolled = vi.fn();
    const originalScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    try {
      const auth = createAuth();
      const { container } = renderWith(
        auth.controller,
        <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />,
      );
      const footer = screen.getByRole('button', { name: 'Entrar' }).parentElement!;
      const rect = vi.spyOn(footer, 'getBoundingClientRect');
      rect.mockReturnValue({ bottom: 400 } as DOMRect);
      const email = container.querySelector<HTMLInputElement>('input[type=email]')!;
      act(() => email.focus());
      viewport.height = 450;
      act(() => {
        viewport.dispatchEvent(new Event('resize'));
      });
      const form = email.closest('form')!;
      expect(form.style.paddingBottom).toBe('350px');
      await new Promise((resolve) => setTimeout(resolve, 50));
      scrolled.mockClear();

      // The visible area moves down by 100 px with the same height: the button falls under it.
      viewport.offsetTop = 100;
      rect.mockReturnValue({ bottom: 600 } as DOMRect);
      act(() => {
        viewport.dispatchEvent(new Event('scroll'));
      });
      expect(form.style.paddingBottom).toBe('250px');
      await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'end' }));
      expect(scrolled.mock.contexts.at(-1)).toBe(footer);
    } finally {
      Element.prototype.scrollIntoView = originalScroll;
      vi.unstubAllGlobals();
    }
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
  it('só deixa reenviar depois de 42 segundos e reenvia a confirmação', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const auth = createAuth();
    renderWith(
      auth.controller,
      <CuentaConfirmarScreen email="ana@ejemplo.com" onBack={vi.fn()} onChangeEmail={vi.fn()} />,
    );
    const resend = screen.getByRole('button', { name: /Reenviar el enlace/ });
    expect(resend).toBeDisabled();
    for (let i = 0; i < 42; i += 1) {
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
    expect(auth.controller.resetPassword).not.toHaveBeenCalled();
    expect(resend).toBeDisabled();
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
    for (let i = 0; i < 42; i += 1) {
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
      await screen.findByText('Todavía no recibimos la confirmación. Abrí el enlace en tu correo.'),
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
