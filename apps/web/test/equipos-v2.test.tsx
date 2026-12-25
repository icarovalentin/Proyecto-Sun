import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createTranslator } from '@sun/i18n';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';
import {
  buildInviteUrl,
  classifyEquiposError,
  createSupabaseEquiposApi,
  EquiposError,
  extractInviteToken,
  generateInviteToken,
  isValidInviteToken,
  PUBLIC_WEB_ORIGIN,
  type EquiposApi,
  type TeamSnapshot,
} from '../src/equipos/equiposClient';
import {
  asuncionDateOf,
  asuncionPeriodOf,
  buildTeamMonthGrid,
  equiposErrorMessageKey,
  equiposTabIndexForKey,
  isTeamAmount,
  memberLabel,
  shiftRangeIso,
} from '../src/equipos/equiposModel';
import {
  bindPendingInviteUser,
  clearPendingInvite,
  markInviteAuthReturn,
  readPendingInvite,
  rememberIncomingInvite,
} from '../src/equipos/inviteSession';
import {
  ClosingOrdersPanel,
  RequestSwapSheet,
  SwapsPanel,
  TeamManagementPanel,
} from '../src/equipos/EquiposPanels';
import { EquiposScreen } from '../src/screens/EquiposScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function makeStore() {
  const db = new SunDatabase(`sun-eq-v2-test-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, nowDate: () => new Date('2026-12-03T12:00:00Z') });
}

function makeAuth(user: AuthUser | null, configured = true): AuthController {
  return {
    configured,
    client: null,
    getUser: async () => user,
    subscribe: () => () => {},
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
}

const VALID_TOKEN = 'a'.repeat(64);
const ADMIN_USER: AuthUser = { id: 'user-admin-1', email: 'admin@sun.test', name: 'Dra. Admin' };
const MEMBER_USER: AuthUser = { id: 'user-member-2', email: 'member@sun.test', name: 'Dr. Member' };

function sampleSnapshot(role: 'admin' | 'member'): TeamSnapshot {
  const isAdmin = role === 'admin';
  return {
    teams: [{ id: 'team-1', name: 'Urgencias Ingavi', role }],
    team: { id: 'team-1', name: 'Urgencias Ingavi', createdAt: '2026-12-01T12:00:00Z' },
    members: [
      { id: 'mem-1', userId: ADMIN_USER.id, role: 'admin', createdAt: '2026-12-01T12:00:00Z' },
      { id: 'mem-2', userId: MEMBER_USER.id, role: 'member', createdAt: '2026-12-01T13:00:00Z' },
    ],
    invites: isAdmin
      ? [{ id: 'inv-1', expiresAt: '2026-12-10T12:00:00Z', createdAt: '2026-12-03T12:00:00Z' }]
      : [],
    shifts: [
      {
        id: 'sh-1',
        memberId: 'mem-1',
        role: 'Clínica Médica',
        startsAt: '2026-12-03T10:00:00Z',
        endsAt: '2026-12-03T22:00:00Z',
        amount: isAdmin ? 600_000 : null,
      },
      {
        id: 'sh-2',
        memberId: 'mem-2',
        role: 'Clínica Médica',
        startsAt: '2026-12-03T10:00:00Z',
        endsAt: '2026-12-03T22:00:00Z',
        amount: 600_000,
      },
    ],
    swaps: [
      {
        id: 'sw-1',
        shiftId: 'sh-1',
        fromMemberId: 'mem-1',
        targetMemberId: 'mem-2',
        status: 'pending',
        createdAt: '2026-12-03T12:00:00Z',
        resolvedAt: null,
      },
    ],
    closings: [{ id: 'cl-1', month: '2026-11', createdAt: '2026-12-01T12:00:00Z' }],
    paymentOrders: [
      {
        id: 'ord-1',
        closingId: 'cl-1',
        memberId: 'mem-2',
        amount: 1_200_000,
        createdAt: '2026-12-01T12:00:00Z',
      },
    ],
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

describe('Equipos v2 tokens, URLs, timezone and RPC errors', () => {
  it('navigates between tabs with plain arrows, Home and End and leaves shortcuts alone', () => {
    const event = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
    expect(equiposTabIndexForKey({ ...event, key: 'ArrowLeft' }, 0, 4)).toBe(3);
    expect(equiposTabIndexForKey({ ...event, key: 'ArrowRight' }, 3, 4)).toBe(0);
    expect(equiposTabIndexForKey({ ...event, key: 'Home' }, 2, 4)).toBe(0);
    expect(equiposTabIndexForKey({ ...event, key: 'End' }, 1, 4)).toBe(3);
    expect(equiposTabIndexForKey({ ...event, key: 'Tab' }, 2, 4)).toBeNull();
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) {
      expect(
        equiposTabIndexForKey({ ...event, key: 'ArrowLeft', [modifier]: true }, 0, 4),
      ).toBeNull();
    }
  });

  it('generates 64-hex CSPRNG invite tokens and validates invite inputs', () => {
    const t1 = generateInviteToken();
    const t2 = generateInviteToken();
    expect(isValidInviteToken(t1)).toBe(true);
    expect(t1).toMatch(/^[0-9a-f]{64}$/);
    expect(t1).not.toBe(t2);

    expect(isValidInviteToken('550e8400-e29b-41d4-a716-446655440000')).toBe(false);
    expect(extractInviteToken(`https://sunguardias.vercel.app/#/equipos?invite=${t1}`)).toBe(t1);
    expect(extractInviteToken(t1)).toBe(t1);
    expect(extractInviteToken('not-a-token')).toBeNull();
    expect(extractInviteToken('#/equipos?invite=' + t1 + 'a')).toBeNull();
  });

  it('builds canonical invite links for Android native and web origins', () => {
    expect(buildInviteUrl(VALID_TOKEN, { isNative: true })).toBe(
      `${PUBLIC_WEB_ORIGIN}/#/equipos?invite=${VALID_TOKEN}`,
    );
    expect(buildInviteUrl(VALID_TOKEN, { isNative: false, origin: 'http://localhost:5173/' })).toBe(
      `http://localhost:5173/#/equipos?invite=${VALID_TOKEN}`,
    );
    expect(buildInviteUrl(VALID_TOKEN, { isNative: false, origin: 'capacitor://localhost' })).toBe(
      `${PUBLIC_WEB_ORIGIN}/#/equipos?invite=${VALID_TOKEN}`,
    );
  });

  it('computes America/Asuncion month/date even across UTC midnight on Dec 31', () => {
    const { startsAt, endsAt } = shiftRangeIso('2026-12-31', '23:30', '07:00');
    expect(asuncionDateOf(startsAt)).toBe('2026-12-31');
    expect(asuncionPeriodOf(startsAt)).toBe('2026-12');
    expect(asuncionDateOf(endsAt)).toBe('2027-01-01');
    expect(startsAt.startsWith('2027-01-01T02:30')).toBe(true);
  });

  it('maps RPC calls and classifies every v2 error code + offline state', async () => {
    const calls: Array<{ fn: string; args: unknown }> = [];
    const fakeSupabase = {
      rpc: async (fn: string, args: unknown) => {
        calls.push({ fn, args });
        if (fn === 'sun_team_snapshot') return { data: sampleSnapshot('admin'), error: null };
        return { data: null, error: { message: 'SHIFT_CONFLICT' } };
      },
    } as unknown as SupabaseClient;

    const api = createSupabaseEquiposApi(fakeSupabase);
    const snap = await api.snapshot('team-1');
    expect(snap.team?.name).toBe('Urgencias Ingavi');
    expect(calls[0]).toEqual({ fn: 'sun_team_snapshot', args: { p_team_id: 'team-1' } });

    await expect(
      api.action('assign_shift', {
        requestId: '11111111-1111-4111-8111-111111111111',
        teamId: 'team-1',
        memberId: 'mem-1',
        role: 'ER',
        startsAt: '2026-12-03T10:00:00Z',
        endsAt: '2026-12-03T22:00:00Z',
        amount: 600_000,
      }),
    ).rejects.toMatchObject({ code: 'SHIFT_CONFLICT' });

    for (const code of [
      'UNAUTHENTICATED',
      'NOT_FOUND',
      'FORBIDDEN',
      'INVALID_INPUT',
      'INVALID_INVITE',
      'INVALID_STATE',
      'MONTH_CLOSED',
      'PENDING_SWAPS',
      'IDEMPOTENCY_KEY_REUSED',
    ] as const) {
      expect(classifyEquiposError(new Error(code))).toBeInstanceOf(EquiposError);
      expect(classifyEquiposError(new Error(code)).code).toBe(code);
    }
    expect(classifyEquiposError(new TypeError('Failed to fetch')).code).toBe('OFFLINE');
  });

  it('persists incoming invitations in the current tab with expiration and explicit cleanup', () => {
    const items = new Map<string, string>();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
    const firstIntent = rememberIncomingInvite(VALID_TOKEN);
    expect(readPendingInvite()).toMatchObject({
      token: VALID_TOKEN,
      returnFromAuth: false,
      userId: null,
    });
    markInviteAuthReturn(VALID_TOKEN);
    clearPendingInvite('b'.repeat(64));
    expect(readPendingInvite()).toMatchObject({ token: VALID_TOKEN, returnFromAuth: true });
    bindPendingInviteUser(VALID_TOKEN, ADMIN_USER.id);
    bindPendingInviteUser(VALID_TOKEN, MEMBER_USER.id);
    expect(readPendingInvite()).toMatchObject({
      userId: ADMIN_USER.id,
      discardAfter: 1000 + 30 * 60 * 1000,
    });
    clearPendingInvite(VALID_TOKEN);
    expect(items.size).toBe(0);
    now.mockReturnValue(2000);
    const reopened = rememberIncomingInvite(VALID_TOKEN);
    now.mockReturnValue(firstIntent.discardAfter);
    clearPendingInvite(VALID_TOKEN, firstIntent.discardAfter);
    expect(readPendingInvite()).toMatchObject(reopened);
    now.mockReturnValue(reopened.discardAfter);
    expect(readPendingInvite()).toBeNull();
    expect(items.size).toBe(0);
  });

  it('routes member and shift management to sun_team_manage and names members', async () => {
    const calls: Array<{ fn: string; args: unknown }> = [];
    const fakeSupabase = {
      rpc: async (fn: string, args: unknown) => {
        calls.push({ fn, args });
        if (fn === 'sun_team_manage')
          return { data: null, error: { message: 'MEMBER_HAS_SHIFTS' } };
        return { data: { teamId: 'team-1', memberId: 'mem-2' }, error: null };
      },
    } as unknown as SupabaseClient;
    const api = createSupabaseEquiposApi(fakeSupabase);
    const requestId = '22222222-2222-4222-8222-222222222222';
    await expect(api.action('leave_team', { requestId, teamId: 'team-1' })).rejects.toMatchObject({
      code: 'MEMBER_HAS_SHIFTS',
    });
    await api.action('transfer_admin', { requestId, teamId: 'team-1', memberId: 'mem-2' });
    expect(calls.map((c) => c.fn)).toEqual(['sun_team_manage', 'sun_team_action']);
    expect(classifyEquiposError(new Error('ADMIN_MUST_TRANSFER')).code).toBe('ADMIN_MUST_TRANSFER');

    const t = createTranslator('PY', 'es-PY');
    const members = [
      { id: 'mem-1', userId: 'u1', role: 'admin' as const, createdAt: '', displayName: 'Ana' },
      { id: 'mem-2', userId: 'u2', role: 'member' as const, createdAt: '', displayName: '  ' },
      {
        id: 'mem-3',
        userId: null,
        role: 'member' as const,
        createdAt: '',
        removedAt: '2026-12-18',
      },
    ];
    expect(memberLabel('mem-1', members, null, t)).toBe('Ana');
    expect(memberLabel('mem-1', members, 'u1', t)).toBe('Vos');
    expect(memberLabel('mem-2', members, null, t)).toBe('Profesional #2');
    expect(memberLabel('mem-3', members, null, t)).toBe('Ex miembro');
    expect(t.t(equiposErrorMessageKey('MEMBER_HAS_SHIFTS'))).toContain('guardias futuras');
  });

  it('maps exact backend details and SQL states, keeping ambiguous errors retryable', () => {
    expect(classifyEquiposError({ code: '22023', message: 'UNKNOWN_ACTION' }).code).toBe(
      'UNKNOWN_ACTION',
    );
    expect(classifyEquiposError({ code: 'P0001', details: 'INVALID_INVITE' }).code).toBe(
      'INVALID_INVITE',
    );
    expect(classifyEquiposError({ code: '42501' }).code).toBe('FORBIDDEN');
    expect(classifyEquiposError({ code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(classifyEquiposError({ code: 'P0002' }).code).toBe('NOT_FOUND');
    expect(classifyEquiposError({ code: 'P0001', message: 'NOT_FOUND elsewhere' }).code).toBe(
      'UNKNOWN',
    );
  });

  it('validates safe amounts from the backend', () => {
    expect([0, Number.MAX_SAFE_INTEGER].every(isTeamAmount)).toBe(true);
    expect([null, -1, 0.5, Number.MAX_SAFE_INTEGER + 1].some(isTeamAmount)).toBe(false);
  });

  it('builds team calendar grid with multi-member counts and closed-month lock', () => {
    const snap = sampleSnapshot('admin');
    const dec = buildTeamMonthGrid({
      period: '2026-12',
      shifts: snap.shifts,
      members: snap.members,
      closings: snap.closings,
      today: '2026-12-03',
    });
    const dec3 = dec.find((c) => c.date === '2026-12-03')!;
    expect(dec3.diurnas).toHaveLength(2);
    expect(dec3.topLabel).toBe('2');
    expect(dec3.locked).toBe(false);

    const nov = buildTeamMonthGrid({
      period: '2026-11',
      shifts: [],
      members: snap.members,
      closings: snap.closings,
      today: '2026-12-03',
    });
    expect(nov.find((c) => c.date === '2026-11-15')?.locked).toBe(true);
  });
});

describe('EquiposScreen v2 UI states (simulated Auth + RPC)', () => {
  it('shows pending invite gate without leaking token or auto-accepting when signed out', async () => {
    const store = makeStore();
    await store.refresh();
    const api: EquiposApi = {
      snapshot: vi.fn(),
      action: vi.fn(),
    };

    const html = renderToStaticMarkup(
      <SunProvider store={store} auth={makeAuth(null, true)}>
        <EquiposScreen
          inviteToken={VALID_TOKEN}
          onOpenAccount={() => {}}
          onInviteHandled={() => {}}
          api={api}
        />
      </SunProvider>,
    );
    expect(html).toContain('Tenés una invitación de equipo');
    expect(html).toContain('Entrar o crear cuenta');
    expect(html).toContain('Descartar invitación');
    expect(html).toContain('Copiar enlace');
    expect(html).toContain('Si confirmás tu correo en otra pestaña');
    expect(html).not.toContain(VALID_TOKEN);
    expect(api.action).not.toHaveBeenCalled();

    const unavailableHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={makeAuth(null, false)}>
        <EquiposScreen inviteToken={VALID_TOKEN} inviteUnavailable onOpenAccount={() => {}} />
      </SunProvider>,
    );
    expect(unavailableHtml).toContain('Los equipos no están disponibles');
    expect(unavailableHtml).not.toContain('Entrar o crear cuenta');
    expect(unavailableHtml).toContain('Copiar enlace');
    expect(unavailableHtml).toContain('Mantenelo en privado');
    expect(unavailableHtml).not.toContain('Si confirmás tu correo en otra pestaña');
    expect(unavailableHtml).not.toContain(VALID_TOKEN);

    const invalidHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={makeAuth(null, true)}>
        <EquiposScreen inviteToken="bad-token" onInviteHandled={() => {}} api={api} />
      </SunProvider>,
    );
    expect(invalidHtml).toContain('La invitación no tiene un formato válido.');
    expect(invalidHtml).not.toContain('Copiar enlace');
  });

  it('requires explicit confirmation before accepting invite when signed in', async () => {
    const store = makeStore();
    await store.refresh();
    const api: EquiposApi = {
      snapshot: vi.fn(),
      action: vi.fn(),
    };

    const html = renderToStaticMarkup(
      <SunProvider store={store} auth={makeAuth(MEMBER_USER, true)}>
        <EquiposScreen
          inviteToken={VALID_TOKEN}
          onInviteHandled={() => {}}
          api={api}
          initialUser={MEMBER_USER}
          initialSnapshot={{
            teams: [],
            team: null,
            members: [],
            invites: [],
            shifts: [],
            swaps: [],
            closings: [],
            paymentOrders: [],
          }}
        />
      </SunProvider>,
    );
    expect(html).toContain('Invitación pendiente');
    expect(html).toContain('Aceptar invitación');
    expect(html).toContain('Copiar enlace');
    expect(html).toContain('Todavía no estás en ningún equipo');
    expect(html).toContain('Crear equipo');
    expect(html).toContain('Ingresar con invitación');
    expect(html).not.toContain(VALID_TOKEN);
    expect(api.action).not.toHaveBeenCalled();
  });

  it('renders admin controls vs member privacy and swap/closing permissions', async () => {
    const store = makeStore();
    await store.refresh();
    const t = createTranslator('PY', 'es-PY');

    const adminSnap = sampleSnapshot('admin');
    const adminHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={makeAuth(ADMIN_USER, true)}>
        <EquiposScreen api={null} initialUser={ADMIN_USER} initialSnapshot={adminSnap} />
      </SunProvider>,
    );
    expect(adminHtml).toContain('Urgencias Ingavi');
    expect(adminHtml).toContain('Asignar guardia');
    expect(adminHtml).toContain('role="grid"');
    expect(adminHtml).toContain('role="gridcell" aria-selected="true"');
    expect(adminHtml.match(/role="tab"[^>]+tabindex="0"/g)).toHaveLength(1);
    expect(adminHtml.match(/role="tab"[^>]+tabindex="-1"/g)).toHaveLength(3);
    expect(adminHtml.match(/role="tabpanel"/g)).toHaveLength(4);
    expect(adminHtml.match(/role="tabpanel"[^>]+hidden=""/g)).toHaveLength(3);
    expect(adminHtml.match(/role="gridcell"[^>]*>\s*<button[^>]+tabindex="0"/g)).toHaveLength(1);
    expect(adminHtml).not.toContain('Monto privado');
    expect(adminHtml).toContain('Quitar guardia');

    const memberSnap = sampleSnapshot('member');
    const memberHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={makeAuth(MEMBER_USER, true)}>
        <EquiposScreen api={null} initialUser={MEMBER_USER} initialSnapshot={memberSnap} />
      </SunProvider>,
    );
    expect(memberHtml).toContain('Monto privado');
    expect(memberHtml).toContain('Pedir cambio');
    expect(memberHtml).toContain('Cambios (1)');
    expect(memberHtml).not.toContain('Asignar guardia');
    expect(memberHtml).not.toContain('Quitar guardia');

    // Swaps panel: incoming pending swap offers Accept / Reject
    const swapsHtml = renderToStaticMarkup(
      <SwapsPanel
        t={t}
        swaps={memberSnap.swaps}
        shifts={memberSnap.shifts}
        members={memberSnap.members}
        closings={memberSnap.closings}
        myMember={memberSnap.members[1]!}
        busy={false}
        onResolve={() => {}}
      />,
    );
    expect(swapsHtml).toContain('Aceptar cambio');
    expect(swapsHtml).toContain('Rechazar');

    // Team management: admin sees one-time invite link & transfer admin; member does not
    const mgmtAdminHtml = renderToStaticMarkup(
      <TeamManagementPanel
        t={t}
        members={adminSnap.members}
        invites={adminSnap.invites}
        myMember={adminSnap.members[0]!}
        isAdmin={true}
        busy={false}
        expiryDays={30}
        onExpiryDaysChange={() => {}}
        lastCreatedInvite={{
          inviteId: 'inv-1',
          token: VALID_TOKEN,
          expiresAt: '2026-12-10T12:00:00Z',
        }}
        onDismissInvite={() => {}}
        onCreateInvite={() => {}}
        onRevokeInvite={() => {}}
        onTransferAdmin={() => {}}
        teamName="Urgencias Ingavi"
        onRemoveMember={() => {}}
        onLeaveTeam={() => {}}
        onArchiveTeam={() => {}}
      />,
    );
    expect(mgmtAdminHtml).toContain('Pasar admin');
    expect(mgmtAdminHtml).toMatch(/role="radio" aria-checked="true"[^>]*>30 días<\/button>/);
    expect(mgmtAdminHtml).toContain('INVITACIONES ACTIVAS');
    expect(mgmtAdminHtml).toContain('Por seguridad no se vuelve a mostrar');
    expect(mgmtAdminHtml).toContain(`/#/equipos?invite=${VALID_TOKEN}`);
    expect(mgmtAdminHtml).toContain('>Quitar</button>');
    expect(mgmtAdminHtml).toContain('Archivar equipo');
    expect(mgmtAdminHtml).toContain('Pasá la administración a otro miembro antes de salir');
    expect(mgmtAdminHtml).not.toContain('Salir del equipo');

    const mgmtMemberHtml = renderToStaticMarkup(
      <TeamManagementPanel
        t={t}
        members={memberSnap.members}
        invites={memberSnap.invites}
        myMember={memberSnap.members[1]!}
        isAdmin={false}
        busy={false}
        expiryDays={7}
        onExpiryDaysChange={() => {}}
        lastCreatedInvite={null}
        onDismissInvite={() => {}}
        onCreateInvite={() => {}}
        onRevokeInvite={() => {}}
        onTransferAdmin={() => {}}
        teamName="Urgencias Ingavi"
        onRemoveMember={() => {}}
        onLeaveTeam={() => {}}
        onArchiveTeam={() => {}}
      />,
    );
    expect(mgmtMemberHtml).not.toContain('Pasar admin');
    expect(mgmtMemberHtml).not.toContain('INVITACIONES ACTIVAS');
    expect(mgmtMemberHtml).toContain('Salir del equipo');
    expect(mgmtMemberHtml).not.toContain('Archivar equipo');
    expect(mgmtMemberHtml).not.toContain('>Quitar</button>');

    // Closing panel: blocks closing while pending swap exists and displays payment orders
    const closingHtml = renderToStaticMarkup(
      <ClosingOrdersPanel
        t={t}
        period="2026-12"
        shifts={adminSnap.shifts}
        swaps={adminSnap.swaps}
        closings={adminSnap.closings}
        paymentOrders={adminSnap.paymentOrders}
        members={adminSnap.members}
        myMember={adminSnap.members[0]!}
        isAdmin={true}
        busy={false}
        onChangePeriod={() => {}}
        onCloseMonth={() => {}}
      />,
    );
    expect(closingHtml).toContain('Hay 1 cambio pendiente en este mes');
    expect(closingHtml).toContain(
      'Registro interno del equipo · no realiza transferencias automáticas.',
    );
    expect(closingHtml).toContain('₲\u00a01.200.000');

    const closingForMember = (amount: number | null) =>
      renderToStaticMarkup(
        <ClosingOrdersPanel
          t={t}
          period="2026-12"
          shifts={memberSnap.shifts.map((shift) =>
            shift.memberId === 'mem-2' ? { ...shift, amount } : shift,
          )}
          swaps={[]}
          closings={[]}
          paymentOrders={[]}
          members={memberSnap.members}
          myMember={memberSnap.members[1]!}
          isAdmin={false}
          busy={false}
          onChangePeriod={() => {}}
          onCloseMonth={() => {}}
        />,
      );
    expect(closingForMember(600_000)).toContain('Tus guardias: 1 · Tu monto: ₲\u00a0600.000');
    expect(closingForMember(600_000)).toContain('Guardias del equipo: 2');
    expect(closingForMember(null)).toContain('Monto no disponible');
    expect(closingForMember(Number.MAX_SAFE_INTEGER + 1)).toContain('Monto no disponible');

    const swapOnlyMember = renderToStaticMarkup(
      <RequestSwapSheet
        t={t}
        shift={memberSnap.shifts[1]!}
        members={[memberSnap.members[1]!]}
        myMemberId="mem-2"
        currentUserId={MEMBER_USER.id}
        busy={false}
        error={null}
        onSubmit={() => {}}
        onClose={() => {}}
      />,
    );
    expect(swapOnlyMember).toContain('No hay otro miembro activo');
    expect(swapOnlyMember).toContain('<select disabled=""');
  });
});
