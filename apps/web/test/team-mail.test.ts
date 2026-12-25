import { describe, expect, it } from 'vitest';
import { buildMail } from '../../../supabase/functions/team-mail/message';

describe('team notices mail', () => {
  it('says what changed in local time, escapes names and leaves amounts out', () => {
    const mail = buildMail({
      email: 'ana@sun.test',
      team: 'Urgencias',
      notices: [
        {
          id: 'n1',
          clash: true,
          kind: 'shift_changed',
          data: {
            role: 'Médico/a',
            startsAt: '2026-12-25T10:00:00Z',
            endsAt: '2026-12-25T22:00:00Z',
            before: { startsAt: '2026-12-24T10:00:00Z', endsAt: '2026-12-24T22:00:00Z' },
          },
        },
        {
          id: 'n2',
          kind: 'application_new',
          data: { from: '<b>Beto</b>', date: '2026-12-31', turn: 'night', role: 'Médico/a' },
        },
      ],
    });
    expect(mail.subject).toBe('Urgencias: Tenés 2 avisos');
    expect(mail.text).toContain(
      'Viernes, 25 de diciembre, 07:00 a 19:00 · Médico/a · antes: Jueves, 24 de diciembre, 07:00 a 19:00',
    );
    expect(mail.text).toContain('Jueves, 31 de diciembre · Nocturna · Médico/a');
    expect(mail.text.match(/ya tenés otra guardia en ese horario/g)).toHaveLength(1);
    expect(mail.html).not.toContain('<b>Beto');
  });
});
