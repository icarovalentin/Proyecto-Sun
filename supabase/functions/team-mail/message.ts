// The text of the mail with the team notices. Plain TypeScript, no Deno, so vitest can read it.

interface Turn {
  startsAt?: string;
  endsAt?: string;
}

export interface MailNotice {
  id: string;
  kind: string;
  /** The person already has a personal guardia at that time; only they get to read it. */
  clash?: boolean | null;
  data: Turn & {
    role?: string;
    date?: string;
    turn?: 'day' | 'night';
    from?: string | null;
    to?: string | null;
    label?: string | null;
    before?: Turn;
  };
}

export interface MailBatch {
  email: string;
  team: string;
  notices: MailNotice[];
}

const APP_URL = 'https://sunguardias.vercel.app/#/equipos';
const CLASH = 'Ojo: ya tenés otra guardia en ese horario en tu calendario.';
const SOMEONE = 'Alguien del equipo';
const SANS = "font-family:Manrope,'Segoe UI',Arial,sans-serif;";
const DISPLAY = "font-family:'Bricolage Grotesque','Trebuchet MS',Arial,sans-serif;";

const TITLES: Record<string, (d: MailNotice['data']) => string> = {
  shift_assigned: () => 'Te asignaron una guardia',
  shift_changed: () => 'Cambió tu guardia',
  shift_removed: () => 'Ya no tenés esta guardia',
  application_new: (d) => `${d.from || SOMEONE} pide una guardia`,
  application_accepted: () => 'Aceptaron tu pedido de guardia',
  application_rejected: () => 'No aceptaron tu pedido de guardia',
  swap_requested: (d) => `${d.from || SOMEONE} te propone un cambio`,
  swap_accepted: (d) => `${d.to || SOMEONE} aceptó tu cambio`,
  swap_rejected: (d) => `${d.to || SOMEONE} no aceptó tu cambio`,
  swap_done: (d) => `${d.from || SOMEONE} le pasó una guardia a ${d.to || SOMEONE}`,
  special_day: () => 'Hay un día especial en el equipo',
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function dayName(date: Date, timeZone: string): string {
  return capital(
    new Intl.DateTimeFormat('es', {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(date),
  );
}

function shiftText({ startsAt, endsAt }: Turn): string {
  if (!startsAt || !endsAt) return '';
  const timeZone = 'America/Asuncion';
  const time = new Intl.DateTimeFormat('es', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const start = new Date(startsAt);
  return `${dayName(start, timeZone)}, ${time.format(start)} a ${time.format(new Date(endsAt))}`;
}

function detail({ data }: MailNotice): string {
  const when = data.startsAt
    ? shiftText(data)
    : data.date
      ? dayName(new Date(`${data.date}T12:00:00Z`), 'UTC')
      : '';
  const turn = data.turn ? (data.turn === 'day' ? 'Diurna' : 'Nocturna') : '';
  const before =
    data.before && (data.before.startsAt !== data.startsAt || data.before.endsAt !== data.endsAt)
      ? `antes: ${shiftText(data.before)}`
      : '';
  return [when, turn, data.role, data.label, before].filter(Boolean).join(' · ');
}

/** What each notice says, for the mail and for the phone. */
export function noticeItems(notices: MailNotice[]) {
  const items = notices.map((n) => ({
    title: TITLES[n.kind]?.(n.data) ?? 'Hay un cambio en tu equipo',
    body: detail(n),
    clash: n.clash ? CLASH : '',
  }));
  return { items, heading: items.length === 1 ? items[0]!.title : `Tenés ${items.length} avisos` };
}

/** One mail per person. Amounts stay in the app: a mail can be read by anybody near the phone. */
export function buildMail({ team, notices }: MailBatch): {
  subject: string;
  text: string;
  html: string;
} {
  const { items, heading } = noticeItems(notices);
  const footer =
    'Recibís este correo porque sos parte del equipo. Podés apagarlo en Equipos, tocando la campana.';
  const rows = items
    .map(
      (i) =>
        `<tr><td style="padding:12px 0;border-bottom:1px solid #ece4d4;${SANS}font-size:15px;line-height:22px;color:#3e3a4d"><b style="color:#1d1b2c">${escapeHtml(i.title)}</b><br>${escapeHtml(i.body)}${i.clash && `<br><b style="color:#b42318">${i.clash}</b>`}</td></tr>`,
    )
    .join('');
  return {
    subject: `${team}: ${heading}`,
    text: [
      ...items.map((i) => [i.title, i.body, i.clash].filter(Boolean).join('\n')),
      `Ver en Sun: ${APP_URL}`,
      footer,
    ].join('\n\n'),
    html: `<!doctype html>
<html lang="es-PY"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:#f6f1e7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1e7"><tr><td align="center" style="padding:28px 16px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="padding:0 4px 18px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding:0 10px 0 0"><img src="https://sunguardias.vercel.app/icon-192.png" width="40" height="40" alt="Sun" style="display:block;border:0;border-radius:12px"></td><td style="${DISPLAY}font-size:22px;font-weight:800;color:#1d1b2c">Sun<span style="color:#ff7a1a">.</span></td></tr></table></td></tr>
<tr><td style="background:#1d1b2c;border-radius:28px 28px 0 0;padding:28px 28px 26px"><p style="margin:0 0 10px;${SANS}font-size:12px;font-weight:800;letter-spacing:1.2px;color:#ffb27a">${escapeHtml(team.toUpperCase())}</p><h1 style="margin:0;${DISPLAY}font-size:28px;line-height:32px;font-weight:800;color:#f6f1e7">${escapeHtml(heading)}<span style="color:#ff7a1a">.</span></h1></td></tr>
<tr><td style="background:#ffffff;border-radius:0 0 28px 28px;padding:16px 28px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 0"><tr><td style="border-radius:22px;background:#ff7a1a"><a href="${APP_URL}" style="display:inline-block;padding:16px 26px;${SANS}font-size:16px;font-weight:800;color:#1d1b2c;text-decoration:none">Ver en Sun</a></td></tr></table></td></tr>
<tr><td style="padding:18px 8px 0;${SANS}font-size:12.5px;line-height:19px;color:#6b6675">${footer}</td></tr>
</table></td></tr></table></body></html>`,
  };
}
