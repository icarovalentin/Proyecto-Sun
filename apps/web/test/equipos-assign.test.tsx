import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from '@sun/i18n';
import type { TeamMember, TeamProfession, TeamShift } from '../src/equipos/equiposClient';
import { ShiftSheet, type ShiftSheetStart } from '../src/equipos/EquiposPanels';

const week = [1, 1, 1, 1, 1, 1, 1];
const profession = (id: string, name: string): TeamProfession => ({
  id,
  name,
  archived: false,
  needDay: week,
  needNight: week,
  rateDay: [1, 1, 1],
  rateNight: [1, 1, 1],
});
const member = (id: string, displayName: string, roleId: string | null): TeamMember => ({
  id,
  userId: `u-${id}`,
  role: 'member',
  createdAt: '2026-12-01T00:00:00Z',
  displayName,
  roleId,
});
const members = [
  member('m1', 'Ana', 'med'),
  member('m2', 'Beto', 'med'),
  member('m3', 'Caro', 'enf'),
  member('m4', 'Dani', null),
];
const onDuty: TeamShift = {
  id: 's1',
  memberId: 'm1',
  role: 'Médico/a',
  roleId: 'med',
  startsAt: '2026-12-30T10:00:00Z',
  endsAt: '2026-12-30T22:00:00Z',
  amount: 1,
};

function offered(start: Partial<ShiftSheetStart>, shifts: TeamShift[] = [onDuty]) {
  const html = renderToStaticMarkup(
    <ShiftSheet
      t={createTranslator('PY')}
      start={{ date: '2026-12-30', turn: 'day', ...start }}
      members={members}
      rules={{
        roles: [profession('med', 'Médico/a'), profession('enf', 'Enfermero/a')],
        days: [],
        shifts,
        holidays: () => null,
      }}
      currentUserId={null}
      busy={false}
      error={null}
      taken={[]}
      onSubmit={() => {}}
      onClose={() => {}}
    />,
  );
  return ['Ana', 'Beto', 'Caro', 'Dani'].filter((n) => new RegExp(`<option[^>]*>${n}`).test(html));
}

describe('who can be assigned', () => {
  it('offers only free people of the profession', () => {
    expect(offered({ roleId: 'med' })).toEqual(['Beto']);
    expect(offered({ roleId: 'med', extra: true })).toEqual(['Beto']);
    expect(offered({ roleId: 'med', turn: 'night' })).toEqual(['Ana', 'Beto']);
    expect(offered({ roleId: 'enf' })).toEqual(['Caro']);
  });

  it('keeps whoever already has the guardia being edited, and anybody for another function', () => {
    const odd = { ...onDuty, memberId: 'm3' };
    expect(offered({ shift: odd }, [odd])).toEqual(['Ana', 'Beto', 'Caro']);
    const other = { ...onDuty, roleId: null, role: 'Traslado' };
    expect(offered({ shift: other }, [other])).toEqual(['Ana', 'Beto', 'Caro', 'Dani']);
  });
});
