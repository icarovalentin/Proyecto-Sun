import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { createSupabaseEquiposApi } from '../src/equipos/equiposClient';
import { buildMail } from '../../../supabase/functions/team-mail/message';
import { buildOrderMail } from '../../../supabase/functions/team-mail/order';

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

describe('plan order mail', () => {
  const order = {
    id: 'o1',
    code: 'SUN-ABCD1234',
    seats: 5,
    days: 365,
    amount: 1100000,
    currency: 'PYG',
    createdAt: '2026-12-26T17:03:00Z',
    email: 'ana@sun.test',
    name: 'Ana\nPérez',
  };

  it('says the code, the total and who ordered, and that it is not paid yet', () => {
    const mail = buildOrderMail(order);
    expect(mail.subject).toBe('Pedido do plano Equipos: SUN-ABCD1234, ₲ 1.100.000');
    expect(mail.text).toContain('Plano: 5 pessoas, 365 dias');
    expect(mail.text).toContain('Quem pediu: Ana Pérez (ana@sun.test)');
    expect(mail.text).toContain('14:03 (Paraguai)');
    expect(mail.text).toContain('ainda não está pago');
  });

  it('tells apart an order that only adds people', () => {
    expect(buildOrderMail({ ...order, seats: 1, days: 0, name: null }).text).toContain(
      'Plano: aumento para 1 pessoa, mesmo vencimento\nQuem pediu: ana@sun.test',
    );
  });

  it('goes out when the order is saved, and a mail failure never breaks the order', async () => {
    const saved = { code: order.code, amount: order.amount, seats: 5, method: 'transfer' };
    const invoke = vi.fn().mockRejectedValue(new Error('down'));
    const rpc = vi.fn().mockResolvedValue({ data: saved, error: null });
    const api = createSupabaseEquiposApi({
      rpc,
      functions: { invoke },
    } as unknown as SupabaseClient);
    await expect(api.orderPlan!(5, 'transfer')).resolves.toEqual(saved);
    expect(invoke).toHaveBeenCalledWith('team-mail', { body: {} });

    invoke.mockClear();
    rpc.mockResolvedValue({ data: null, error: { message: 'INVALID_INPUT' } });
    await expect(api.orderPlan!(5, 'transfer')).rejects.toBeDefined();
    expect(invoke).not.toHaveBeenCalled();
  });
});
