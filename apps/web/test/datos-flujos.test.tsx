// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider, useSun } from '../src/data/SunContext';
import type { AuthController, AuthResult } from '../src/data/auth';
import { openAccountStore } from '../src/data/accountStorage';
import {
  BorrarCuentaScreen,
  CopiaSeguridadScreen,
  InstitucionInformeScreen,
} from '../src/screens/DatosScreens';

/**
 * F3-5 e F3-7: o que as telas de cópia de segurança (ref 42) e de borrar cuenta (ref 43)
 * fazem quando a pessoa aperta os botões. datos-screens.test.tsx só desenha as telas paradas.
 */

const ok: AuthResult = { ok: true };
const SOURCE_ACCOUNT = 'dddddddd-0000-4000-8000-000000000004';

function guestAuth(): AuthController {
  return {
    configured: false,
    client: null,
    getUser: async () => null,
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
  };
}

function draft(name: string) {
  return {
    name,
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  };
}

async function seedGuest(...names: string[]): Promise<string[]> {
  const store = openAccountStore(null);
  await store.init();
  const ids: string[] = [];
  for (const name of names) ids.push((await store.saveInstitution(draft(name))).id);
  store.db.close();
  return ids;
}

async function guestInstitutionNames(): Promise<string[]> {
  const db = new SunDatabase('sun:guest');
  const rows = await db.institutions.toArray();
  db.close();
  return rows
    .filter((row) => !(row as { deletedAt?: string | null }).deletedAt)
    .map((row) => row.name)
    .sort();
}

async function backupWith(name: string): Promise<string> {
  const store = openAccountStore(SOURCE_ACCOUNT);
  await store.init();
  await store.saveInstitution(draft(name));
  const json = await store.exportBackupJson();
  store.db.close();
  return json;
}

function renderGuest(ui: ReactNode, auth = guestAuth()) {
  return { auth, ...render(<SunProvider auth={auth}>{ui}</SunProvider>) };
}

/** Captura o download que a tela dispara com um <a download> e um Blob. */
function captureDownloads() {
  const blobs: Blob[] = [];
  const names: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return 'blob:sun-test';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  return { blobs, names };
}

function pickFile(container: HTMLElement, text: string, name = 'copia.json') {
  const input = container.querySelector('input[type=file]');
  if (!input) throw new Error('campo de arquivo não encontrado');
  const file = new File([text], name, { type: 'application/json' });
  fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(() => {
  // URL.createObjectURL não existe no jsdom; o spy precisa de um alvo.
  if (!('createObjectURL' in URL)) Object.assign(URL, { createObjectURL: () => '' });
  if (!('revokeObjectURL' in URL)) Object.assign(URL, { revokeObjectURL: () => {} });
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await new SunDatabase('sun:guest').delete();
  await SunDatabase.forAccount(SOURCE_ACCOUNT).delete();
});

describe('CopiaSeguridadScreen (ref 42)', () => {
  it('baixa a cópia com o nome do dia e o conteúdo do aparelho', async () => {
    await seedGuest('Hospital Central');
    const downloads = captureDownloads();
    renderGuest(<CopiaSeguridadScreen onBack={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar copia' }));
    await waitFor(() => expect(downloads.names).toHaveLength(1));
    expect(downloads.names[0]).toMatch(/^sun-copia-\d{4}-\d{2}-\d{2}\.json$/);
    const parsed = JSON.parse(await downloads.blobs[0]!.text()) as {
      version: number;
      institutions: { name: string }[];
    };
    expect(parsed.version).toBe(1);
    expect(parsed.institutions.map((i) => i.name)).toContain('Hospital Central');
  });

  it('recusa um arquivo que não é cópia do Sun', async () => {
    const { container } = renderGuest(<CopiaSeguridadScreen onBack={vi.fn()} />);
    pickFile(container, JSON.stringify({ version: 2, cosas: [] }));
    expect(
      await screen.findByText('El archivo no tiene el formato válido de copia de Sun.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Importar \d/ })).not.toBeInTheDocument();
  });

  it('recusa um arquivo que nem é JSON', async () => {
    const { container } = renderGuest(<CopiaSeguridadScreen onBack={vi.fn()} />);
    pickFile(container, 'isto não é json');
    expect(
      await screen.findByText('El archivo no tiene el formato válido de copia de Sun.'),
    ).toBeInTheDocument();
  });

  it('no modo somar, importa sem apagar o que já existe', async () => {
    await seedGuest('Clínica Vieja');
    const backup = await backupWith('Sanatorio Nuevo');
    const { container } = renderGuest(<CopiaSeguridadScreen onBack={vi.fn()} />);
    pickFile(container, backup);
    fireEvent.click(await screen.findByRole('button', { name: /^Importar \d/ }));
    expect(await screen.findByText(/^Listo, se importaron 1 institución/)).toBeInTheDocument();
    expect(await guestInstitutionNames()).toEqual(['Clínica Vieja', 'Sanatorio Nuevo']);
  });

  it('no modo reemplazar, fica só o que veio na cópia', async () => {
    await seedGuest('Clínica Vieja');
    const backup = await backupWith('Sanatorio Nuevo');
    const { container } = renderGuest(<CopiaSeguridadScreen onBack={vi.fn()} />);
    pickFile(container, backup);
    const replace = await screen.findByRole('radio', { name: 'Reemplazar todo' });
    fireEvent.click(replace);
    expect(replace).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Reemplazar por \d/ }));
    // Nothing is deleted until the person says yes once more.
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('¿Reemplazar todo?');
    expect(await guestInstitutionNames()).toEqual(['Clínica Vieja']);
    fireEvent.click(screen.getByRole('button', { name: 'Sí, reemplazar' }));
    expect(await screen.findByText(/^Listo, se importaron 1 institución/)).toBeInTheDocument();
    expect(await guestInstitutionNames()).toEqual(['Sanatorio Nuevo']);
  });
});

describe('BorrarCuentaScreen (ref 43)', () => {
  it('só libera o botão quando a pessoa escreve BORRAR', async () => {
    const { container } = renderGuest(<BorrarCuentaScreen onBack={vi.fn()} onWiped={vi.fn()} />);
    const cta = screen.getByRole('button', { name: 'Borrar mi cuenta para siempre' });
    const field = container.querySelector('input[placeholder="BORRAR"]');
    if (!field) throw new Error('campo de confirmação não encontrado');
    expect(cta).toBeDisabled();
    fireEvent.change(field, { target: { value: 'BORRA' } });
    expect(cta).toBeDisabled();
    fireEvent.change(field, { target: { value: ' borrar ' } });
    expect(cta).toBeEnabled();
  });

  it('sem conta, apaga os dados do aparelho e avisa a tela', async () => {
    await seedGuest('Hospital Central');
    const onWiped = vi.fn();
    const { container, auth } = renderGuest(
      <BorrarCuentaScreen onBack={vi.fn()} onWiped={onWiped} />,
    );
    const field = container.querySelector('input[placeholder="BORRAR"]');
    if (!field) throw new Error('campo de confirmação não encontrado');
    fireEvent.change(field, { target: { value: 'BORRAR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta para siempre' }));
    await waitFor(() => expect(onWiped).toHaveBeenCalledTimes(1));
    expect(auth.deleteAccount).not.toHaveBeenCalled();
    expect(await guestInstitutionNames()).toEqual([]);
  });

  it('"Descargar mi copia antes" baixa a cópia sem apagar nada', async () => {
    await seedGuest('Hospital Central');
    const downloads = captureDownloads();
    const onWiped = vi.fn();
    renderGuest(<BorrarCuentaScreen onBack={vi.fn()} onWiped={onWiped} />);
    fireEvent.click(screen.getByRole('button', { name: /Descargar mi copia antes/ }));
    await waitFor(() => expect(downloads.names).toHaveLength(1));
    expect(downloads.names[0]).toMatch(/^sun-copia-\d{4}-\d{2}-\d{2}\.json$/);
    const parsed = JSON.parse(await downloads.blobs[0]!.text()) as {
      institutions: { name: string }[];
    };
    expect(parsed.institutions.map((i) => i.name)).toContain('Hospital Central');
    expect(onWiped).not.toHaveBeenCalled();
    expect(await guestInstitutionNames()).toEqual(['Hospital Central']);
  });
});

function InfoProbe() {
  const { state } = useSun();
  return <output data-testid="info">{JSON.stringify(state.prefs.institutionInfo)}</output>;
}

describe('InstitucionInformeScreen (ref 41b)', () => {
  it('guarda os dados do informe sem espaços sobrando, só na instituição aberta', async () => {
    const [viejaId, nuevoId] = await seedGuest('Clínica Vieja', 'Sanatorio Nuevo');
    const onBack = vi.fn();
    renderGuest(
      <>
        <InstitucionInformeScreen institutionId={nuevoId} onBack={onBack} />
        <InfoProbe />
      </>,
    );
    await screen.findByText(/Sanatorio Nuevo/);
    fireEvent.change(screen.getByLabelText('NOMBRE COMPLETO / RAZÓN SOCIAL'), {
      target: { value: '  Sanatorio Nuevo S.A.  ' },
    });
    fireEvent.change(screen.getByLabelText('RESPONSABLE DE PAGOS'), {
      target: { value: ' Lic. Gómez ' },
    });
    fireEvent.change(screen.getByLabelText('RUC (OPCIONAL)'), {
      target: { value: '80012345-6 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar datos' }));
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      const info = JSON.parse(screen.getByTestId('info').textContent ?? '{}') as Record<
        string,
        { legalName: string; contactName: string; ruc: string; sector: string }
      >;
      expect(info[nuevoId!]).toMatchObject({
        legalName: 'Sanatorio Nuevo S.A.',
        contactName: 'Lic. Gómez',
        ruc: '80012345-6',
        sector: '',
      });
      expect(info[viejaId!]).toBeUndefined();
    });
  });

  it('sem instituição, só volta sem gravar nada', async () => {
    const onBack = vi.fn();
    renderGuest(
      <>
        <InstitucionInformeScreen onBack={onBack} />
        <InfoProbe />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Guardar datos' }));
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('info')).toHaveTextContent('{}');
  });
});
