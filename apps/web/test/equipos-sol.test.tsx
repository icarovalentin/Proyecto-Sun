import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from '@sun/i18n';
import { TeamHeroCard, TeamSunSeed, TeamSunTeaser, teamSunMembers } from '../src/equipos/TeamStage';
import { initialsOf, layoutTeamSun } from '../src/equipos/teamSunModel';
import { MemberRays, TeamAvatar } from '../src/equipos/TeamAvatar';
import { ClosingOrdersPanel, SwapsPanel, TeamManagementPanel } from '../src/equipos/EquiposPanels';
import type { TeamMember, TeamShift } from '../src/equipos/equiposClient';

const t = createTranslator('PY', 'es-PY');
const members: TeamMember[] = [
  {
    id: 'm1',
    userId: 'u1',
    role: 'admin',
    createdAt: '2026-12-01T00:00:00Z',
    displayName: 'Ana Ruiz',
  },
  {
    id: 'm2',
    userId: 'u2',
    role: 'member',
    createdAt: '2026-12-01T00:00:00Z',
    displayName: 'Beto',
  },
  {
    id: 'm3',
    userId: null,
    role: 'member',
    createdAt: '2026-12-01T00:00:00Z',
    removedAt: '2026-12-10T00:00:00Z',
  },
];
const shift = (id: string, memberId: string, startsAt: string, endsAt: string): TeamShift => ({
  id,
  memberId,
  role: 'guardia',
  startsAt,
  endsAt,
  amount: null,
});
const shifts: TeamShift[] = [
  shift('s1', 'm1', '2026-12-18T10:00:00Z', '2026-12-18T22:00:00Z'),
  shift('s2', 'm1', '2026-12-20T10:00:00Z', '2026-12-20T22:00:00Z'),
  shift('s3', 'm2', '2026-12-21T10:00:00Z', '2026-12-21T22:00:00Z'),
];
const now = Date.parse('2026-12-18T15:00:00Z');

describe('Sol del equipo', () => {
  it('gives each member an arc with one ray per guardia and an orbiting avatar', () => {
    const layout = layoutTeamSun([
      { id: 'a', initials: 'AR', color: '#0F9D8A', count: 3 },
      { id: 'b', initials: 'BE', color: '#2F6FED', count: 0 },
    ]);
    expect(layout.total).toBe(3);
    expect(layout.rays.filter((r) => r.memberId === 'a')).toHaveLength(3);
    expect(layout.rays.filter((r) => r.memberId === 'b').every((r) => r.ghost)).toBe(true);
    expect(layout.avatars.map((a) => a.angle)).toEqual([0, 180]);
    const longest = Math.max(...layout.rays.map((r) => r.outer));
    expect(longest).toBeLessThan(128);
  });

  it('caps the rays of a busy member', () => {
    const layout = layoutTeamSun([{ id: 'a', initials: 'AR', color: '#0F9D8A', count: 40 }]);
    expect(layout.rays).toHaveLength(14);
    expect(layout.total).toBe(40);
  });

  it('builds initials from labels', () => {
    expect(initialsOf('Ana Ruiz')).toBe('AR');
    expect(initialsOf('Vos')).toBe('VO');
    expect(initialsOf('  ')).toBe('·');
  });

  it('counts the month per member, marks who is on duty and hides removed members without guardias', () => {
    const sun = teamSunMembers({
      members,
      shifts,
      period: '2026-12',
      currentUserId: 'u2',
      t,
      nowMs: now,
    });
    expect(sun.map((m) => [m.id, m.count, Boolean(m.onDuty)])).toEqual([
      ['m1', 2, true],
      ['m2', 1, false],
    ]);
    expect(sun[0]?.initials).toBe('AR');
  });

  it('renders the hero with an accessible summary and the on-duty line', () => {
    const html = renderToStaticMarkup(
      <TeamHeroCard
        t={t}
        teamName="Urgencias Ingavi"
        role="admin"
        period="2026-12"
        members={members}
        shifts={shifts}
        currentUserId="u2"
        nowMs={now}
      />,
    );
    expect(html).toContain('Urgencias Ingavi');
    expect(html).toContain('SOL DEL EQUIPO · DICIEMBRE');
    expect(html).toContain('role="img"');
    expect(html).toContain('Sol del equipo de Diciembre: 3 guardias.');
    expect(html).toContain('De guardia ahora: Ana Ruiz');
    expect(html).toContain('sol-teamsun-spin');
  });

  it('says nobody is on duty when no shift is running', () => {
    const html = renderToStaticMarkup(
      <TeamHeroCard
        t={t}
        teamName="Urgencias"
        role="member"
        period="2026-12"
        members={members}
        shifts={shifts}
        currentUserId="u2"
        nowMs={Date.parse('2026-12-19T02:00:00Z')}
      />,
    );
    expect(html).toContain('Nadie del equipo está de guardia ahora');
  });

  it('teaser and seed are decorative suns', () => {
    expect(renderToStaticMarkup(<TeamSunTeaser />)).toContain('aria-hidden="true"');
    const seed = renderToStaticMarkup(<TeamSunSeed title="Sin equipo" body="Creá uno" />);
    expect(seed).toContain('Sin equipo');
    expect(seed).toContain('stroke-dasharray="1 5"');
  });
});

describe('Equipos tabs with the sun identity', () => {
  it('draws a member avatar with initials and a small sun with one ray per guardia', () => {
    const avatar = renderToStaticMarkup(
      <TeamAvatar memberId="m1" members={members} currentUserId="u2" t={t} />,
    );
    expect(avatar).toContain('sol-teamavatar');
    expect(avatar).toContain('>AR<');
    const rays = renderToStaticMarkup(<MemberRays count={5} color="#0F9D8A" />);
    expect(rays.match(/<line/g)).toHaveLength(5);
    const none = renderToStaticMarkup(<MemberRays count={0} color="#0F9D8A" />);
    expect(none).not.toContain('<line');
    expect(none).toContain('stroke-dasharray');
  });

  it('shows each member with their guardias of the month', () => {
    const html = renderToStaticMarkup(
      <TeamManagementPanel
        t={t}
        members={members}
        invites={[]}
        myMember={members[0]!}
        isAdmin
        busy={false}
        expiryDays={7}
        onExpiryDaysChange={() => {}}
        lastCreatedInvite={null}
        onDismissInvite={() => {}}
        onCreateInvite={() => {}}
        onRevokeInvite={() => {}}
        onTransferAdmin={() => {}}
        teamName="Urgencias"
        onRemoveMember={() => {}}
        onLeaveTeam={() => {}}
        onArchiveTeam={() => {}}
        shifts={shifts}
        period="2026-12"
      />,
    );
    expect(html).toContain('Guardias del mes: 2');
    expect(html).toContain('Guardias del mes: 1');
    expect(html).toContain('sol-teamavatar');
  });

  it('puts the month sun on the closing tab, locked once the month is closed', () => {
    const props = {
      t,
      period: '2026-12' as const,
      shifts,
      swaps: [],
      paymentOrders: [],
      members,
      myMember: members[0]!,
      isAdmin: true,
      busy: false,
      onChangePeriod: () => {},
      onCloseMonth: () => {},
    };
    const open = renderToStaticMarkup(<ClosingOrdersPanel {...props} closings={[]} />);
    expect(open).toContain('sol-teamsun');
    expect(open).not.toContain('sol-teamsun-spin');
    const closed = renderToStaticMarkup(
      <ClosingOrdersPanel
        {...props}
        closings={[{ id: 'c1', month: '2026-12', createdAt: '2026-12-31T00:00:00Z' }]}
      />,
    );
    expect(closed).toContain('rx="15"');
  });

  it('shows the empty swaps drawing', () => {
    const html = renderToStaticMarkup(
      <SwapsPanel
        t={t}
        swaps={[]}
        shifts={shifts}
        members={members}
        closings={[]}
        myMember={members[0]!}
        busy={false}
        onResolve={() => {}}
      />,
    );
    expect(html).toContain('<svg');
    expect(html).toContain(t.t('equipos.swapsEmpty'));
  });
});
