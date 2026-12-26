// The mail that tells Sun somebody ordered the Equipos plan. In Portuguese: only the owner reads it.
// Plain TypeScript, no Deno, so vitest can read it.

export interface PlanOrderMail {
  id: string;
  code: string;
  seats: number;
  /** 0 when the order only adds people to a plan that is already active. */
  days: number;
  amount: number;
  currency: string;
  createdAt: string;
  email: string;
  name: string | null;
}

function money(amount: number, currency: string): string {
  const digits = String(amount).replace(/\B(?=(\d{3})+$)/g, '.');
  return currency === 'PYG' ? `₲ ${digits}` : `${currency} ${digits}`;
}

export function buildOrderMail(order: PlanOrderMail): { subject: string; text: string } {
  const total = money(order.amount, order.currency);
  const when = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Asuncion',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(order.createdAt));
  const people = `${order.seats} ${order.seats === 1 ? 'pessoa' : 'pessoas'}`;
  return {
    subject: `Pedido do plano Equipos: ${order.code}, ${total}`,
    text: [
      [
        `Código: ${order.code}`,
        `Valor: ${total}`,
        `Plano: ${order.days > 0 ? `${people}, ${order.days} dias` : `aumento para ${people}, mesmo vencimento`}`,
        `Quem pediu: ${order.name ? `${order.name.replace(/\s+/g, ' ')} (${order.email})` : order.email}`,
        `Quando: ${when} (Paraguai)`,
      ].join('\n'),
      'O pedido ainda não está pago. O plano só é ativado depois que você confere no banco que a transferência com esse código entrou e manda o código ao Claude, no projeto Sun.',
    ].join('\n\n'),
  };
}
