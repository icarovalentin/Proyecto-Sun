// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { createAuthController, SESSION_NOT_SAVED, type AuthController } from '../src/data/auth';
import { SunProvider } from '../src/data/SunContext';
import { OnboardingScreen } from '../src/screens/OnboardingScreen';

afterEach(cleanup);

function signUpAnswering(message: string): AuthController {
  return {
    ...createAuthController(null),
    configured: true,
    signUpWithEmail: async () => ({ ok: false, message }),
  };
}

async function signUp(auth: AuthController) {
  render(
    <SunProvider auth={auth} remote={null}>
      <OnboardingScreen initialStep={2} onDone={() => {}} onOpenAccount={() => {}} />
    </SunProvider>,
  );
  fireEvent.change(screen.getByLabelText('CORREO'), {
    target: { value: 'ficticio@example.test' },
  });
  fireEvent.change(screen.getByLabelText('CONTRASEÑA'), {
    target: { value: 'clave-ficticia-1' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
}

it('says the account is fine when only this device could not keep the session', async () => {
  await signUp(signUpAnswering(SESSION_NOT_SAVED));
  expect(
    await screen.findByText(
      'Tu cuenta está bien, pero no pudimos guardar la sesión en este dispositivo. Probá de nuevo.',
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText('No pudimos crear tu cuenta. Probá de nuevo.')).not.toBeInTheDocument();
});

it('keeps the sign-up error for any other failure', async () => {
  await signUp(signUpAnswering('otro error'));
  expect(
    await screen.findByText('No pudimos crear tu cuenta. Probá de nuevo.'),
  ).toBeInTheDocument();
});
