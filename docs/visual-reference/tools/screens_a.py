"""Cuenta (16-18), onboarding 4-5 (19-20) y guardia existente (21-24)."""

from sol import *  # noqa: F403

S = {}


def google_btn(text: str = "Continuar con Google") -> str:
    return (
        f'<button style="height: 56px; border-radius: 20px; border: 1.5px solid {LINE}; background: {CELL}; color: {INK}; '
        'font: 800 15px Manrope, sans-serif; display: flex; align-items: center; justify-content: center; gap: 10px;">'
        f'<span style="width: 26px; height: 26px; border-radius: 50%; background: {INK}; color: #FFFFFF; display: flex; '
        f'align-items: center; justify-content: center; font: 800 14px Manrope, sans-serif;">G</span>{text}</button>'
    )


def divider(text: str) -> str:
    return (
        f'<div style="display: flex; align-items: center; gap: 10px; font-size: 12px; font-weight: 700; color: {MUTED};">'
        f'<span style="flex: 1 1 0%; height: 1.5px; background: {LINE};"></span>{text}'
        f'<span style="flex: 1 1 0%; height: 1.5px; background: {LINE};"></span></div>'
    )


# 16 Entrar ---------------------------------------------------------------------------
S["16-cuenta-entrar"] = (
    "Cuenta · Entrar",
    phone(
        header("", "13-onboarding-2-cuenta.html")
        + title_block("Hola de nuevo", "Entrá con tu cuenta y tus guardias aparecen en este dispositivo.")
        + '<section style="padding: 22px 22px 0px; display: flex; flex-direction: column; gap: 14px;">'
        + google_btn()
        + divider("o con tu correo")
        + field("CORREO", "laura.gimenez@correo.com")
        + field("CONTRASEÑA", "••••••••••", suffix=svg("eye", 20, 2, MUTED))
        + '<a href="17-cuenta-recuperar.html" style="align-self: flex-end; min-height: 32px; display: flex; align-items: center; '
        f'font-size: 13.5px; font-weight: 800; color: {SOL_INK};">¿Olvidaste tu contraseña?</a>'
        + "</section>"
        + bottom(btn("Entrar", "ink", "01-calendario.html") + link("¿Primera vez? · Crear cuenta", "13-onboarding-2-cuenta.html")),
    ),
)

# 17 Recuperar ------------------------------------------------------------------------
S["17-cuenta-recuperar"] = (
    "Cuenta · Recuperar contraseña",
    phone(
        header("", "16-cuenta-entrar.html")
        + '<section style="padding: 26px 22px 0px;">'
        f'<span style="width: 64px; height: 64px; border-radius: 22px; background: {SOFT}; display: flex; align-items: center; '
        f'justify-content: center; color: {INK};">{svg("key", 28, 2)}</span></section>'
        + title_block("Recuperá tu contraseña", "Te mandamos un enlace para crear una nueva. Revisá también la carpeta de spam.", "18px 22px 0px")
        + '<section style="padding: 22px 22px 0px; display: flex; flex-direction: column; gap: 14px;">'
        + field("CORREO DE TU CUENTA", "laura.gimenez@correo.com", focus=True)
        + "</section>"
        + note(
            "<b>¿Entraste con Google?</b> Entonces no tenés contraseña en Sun: volvé y tocá «Continuar con Google».",
            "info",
        )
        + bottom(btn("Enviar enlace", "ink", "18-cuenta-confirmar-correo.html") + link("Volver a entrar", "16-cuenta-entrar.html")),
    ),
)

# 18 Confirmar correo -----------------------------------------------------------------
S["18-cuenta-confirmar-correo"] = (
    "Cuenta · Confirmá tu correo",
    phone(
        header("", "13-onboarding-2-cuenta.html")
        + '<section style="padding: 40px 22px 0px; display: flex; justify-content: center;">'
        f'<span style="position: relative; width: 132px; height: 132px; border-radius: 50%; background: {CELL}; display: flex; '
        f'align-items: center; justify-content: center; color: {INK};">{svg("mail", 56, 1.8)}'
        f'<span style="position: absolute; right: 6px; top: 8px; width: 36px; height: 36px; border-radius: 50%; background: {SUN}; '
        f'color: {INK}; display: flex; align-items: center; justify-content: center; box-shadow: {BG} 0 0 0 5px;">{svg("check", 18, 2.8)}</span>'
        "</span></section>"
        + '<section style="padding: 28px 22px 0px; display: flex; flex-direction: column; gap: 10px; text-align: center;">'
        f'<h1 style="margin: 0px; {DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1.1px; line-height: 1.05;">Revisá tu correo</h1>'
        f'<p style="margin: 0px; font-size: 14.5px; font-weight: 600; line-height: 1.5; color: {INK2};">Te mandamos un enlace a '
        f'<b style="color: {INK};">laura.gimenez@correo.com</b>. Tocalo para confirmar tu cuenta y seguimos.</p></section>'
        + card(
            row("Abrir mi correo", "Gmail, Outlook o la app que uses", "mail", chevron=True)
            + row("Reenviar el enlace", "Podés pedirlo de nuevo en 0:42", "refresh", color=MUTED, last=True),
            "26px 16px 0px",
        )
        + bottom(btn("Ya lo confirmé", "ink", "14-onboarding-3-institucion.html") + link("Cambiar el correo", "13-onboarding-2-cuenta.html")),
    ),
)


# 19 Onboarding 4 · primera guardia ---------------------------------------------------
def day_pill(dow: str, num: str, on: bool = False, holiday: bool = False) -> str:
    bg, fg = (INK, BG) if on else (SOFT, INK)
    nc = SOL_INK if holiday and not on else fg
    return (
        f'<button style="flex: 1 1 0%; height: 52px; border-radius: 16px; border: none; background: {bg}; color: {fg}; display: flex; '
        f'flex-direction: column; align-items: center; justify-content: center; gap: 1px; font-family: Manrope, sans-serif;">'
        f'<span style="font-size: 10px; font-weight: 800; opacity: .75;">{dow}</span>'
        f'<span style="{DISPLAY} font-size: 18px; font-weight: 800; color: {nc};">{num}</span></button>'
    )


def jornada(icon: str, title: str, hours: str, on: bool) -> str:
    if on:
        st = f"background: {INK}; color: {BG}; border: 2px solid {INK};"
        ic = svg(icon, 24, 2, BG)
    else:
        st = f"background: transparent; color: {INK}; border: 2px solid {LINE};"
        ic = svg(icon, 24, 2, SOL_INK if icon == "sun" else INK)
    return (
        f'<button style="flex: 1 1 0%; height: 62px; border-radius: 20px; {st} display: flex; align-items: center; gap: 10px; '
        f'padding: 0px 14px; font-family: Manrope, sans-serif; text-align: left; box-sizing: border-box;">{ic}'
        f'<span style="display: flex; flex-direction: column;"><span style="font-size: 15px; font-weight: 800;">{title}</span>'
        f'<span style="font-size: 12px; font-weight: 700; opacity: .7;">{hours}</span></span></button>'
    )


S["19-onboarding-4-primera-guardia"] = (
    "Onboarding 4 · Primera guardia",
    phone(
        f'<header style="display: flex; align-items: center; justify-content: space-between; padding: 16px 16px 0px;">'
        f'{round_btn("back", "Volver", "14-onboarding-3-institucion.html")}{steps(4)}'
        f'<a href="20-onboarding-5-listo.html" style="width: 44px; font-size: 13px; font-weight: 800; color: {MUTED}; text-decoration: none; text-align: right;">Omitir</a></header>'
        + title_block("Cargá tu próxima guardia", "Mirá cuánto vas a cobrar antes de guardarla.", "22px 22px 0px", 32)
        # cálculo en vivo
        + f'<section style="margin: 18px 16px 0px; padding: 18px; border-radius: 28px; background: {INK}; color: {BG}; display: flex; align-items: center; gap: 16px;">'
        f'<span style="position: relative; width: 84px; height: 84px; flex-shrink: 0;">'
        f'<svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="34" fill="none" stroke="#3A3850" stroke-width="10"/>'
        f'<circle cx="42" cy="42" r="34" fill="none" stroke="{IPS}" stroke-width="10" stroke-dasharray="106.8 213.6" transform="rotate(-90 42 42)" stroke-linecap="round"/></svg>'
        f'<span style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; {DISPLAY} font-size: 20px; font-weight: 800;">12 h</span></span>'
        f'<div style="display: flex; flex-direction: column; gap: 4px; min-width: 0;">'
        f'<span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {SUN_SOFT};">VAS A GENERAR</span>'
        f'<span style="{DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1.2px; line-height: 1;">₲ 900.000</span>'
        f'<span style="font-size: 12.5px; font-weight: 700; color: #C9C3D6;">12 h × ₲ 75.000 · diurna, día hábil</span></div></section>'
        + '<section style="padding: 18px 16px 0px; display: flex; flex-direction: column; gap: 8px;">'
        + label("FECHA · DICIEMBRE")
        + '<div style="display: flex; gap: 6px;">'
        + day_pill("MI", "2") + day_pill("JU", "3", True) + day_pill("VI", "4") + day_pill("SÁ", "5") + day_pill("DO", "6")
        + day_pill("LU", "7") + day_pill("MA", "8", holiday=True)
        + "</div></section>"
        + '<section style="padding: 16px 16px 0px; display: flex; flex-direction: column; gap: 8px;">'
        + label("JORNADA")
        + '<div style="display: flex; gap: 10px;">'
        + jornada("sun", "Diurna", "07:00 → 19:00", True)
        + jornada("moon", "Nocturna", "19:00 → 07:00", False)
        + "</div>"
        + f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">En <b style="color: {INK};">IPS Ingavi</b>. Si cae en feriado o fin de semana, Sun usa esa tarifa sola.</span>'
        + "</section>"
        + bottom(btn("Guardar y seguir", "sun", "20-onboarding-5-listo.html", "arrow") + link("Lo hago después", "20-onboarding-5-listo.html")),
    ),
)


# 20 Onboarding 5 · listo -------------------------------------------------------------
def mini_cell(n: str, d: str | None = None, nn: str | None = None, today: bool = False) -> str:
    b = f"2px solid {INK}" if today else f"1.5px solid {LINE}"
    pill = (
        f'<span style="position: absolute; left: 4px; top: 4px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; '
        f'background: {INK if today else CELL}; color: {BG if today else INK}; font-size: 10px; font-weight: 800; display: flex; '
        f'align-items: center; justify-content: center; box-sizing: border-box;">{n}</span>'
    )
    return (
        f'<span style="position: relative; height: 54px; border-radius: 10px; border: {b}; background: {CELL}; overflow: hidden; '
        f'display: flex; flex-direction: column; box-sizing: border-box;"><span style="flex: 1; background: {d or CELL};"></span>'
        f'<span style="height: 1.5px; background: {LINE};"></span><span style="flex: 1; background: {nn or CELL};"></span>{pill}</span>'
    )


cells = (
    mini_cell("1")
    + mini_cell("2", today=True)
    + mini_cell("3", IPS)
    + mini_cell("4")
    + mini_cell("5")
    + mini_cell("6")
    + mini_cell("7")
)
S["20-onboarding-5-listo"] = (
    "Onboarding 5 · Listo",
    phone(
        f'<header style="display: flex; align-items: center; justify-content: center; padding: 30px 16px 0px;">{steps(5)}</header>'
        + '<section style="padding: 34px 22px 0px; display: flex; justify-content: center;">'
        '<svg width="148" height="148" viewBox="0 0 148 148" aria-hidden="true">'
        + "".join(
            f'<rect x="71" y="4" width="6" height="22" rx="3" fill="{SUN}" transform="rotate({a} 74 74)"/>' for a in range(0, 360, 30)
        )
        + f'<circle cx="74" cy="74" r="44" fill="{INK}"/><path d="M50 68 Q74 104 98 68 Q74 90 50 68 Z" fill="{SUN}"/></svg></section>'
        + '<section style="padding: 22px 22px 0px; display: flex; flex-direction: column; gap: 10px; text-align: center;">'
        f'<h1 style="margin: 0px; {DISPLAY} font-size: 36px; font-weight: 800; letter-spacing: -1.2px; line-height: 1.05;">¡Todo listo, Laura!</h1>'
        f'<p style="margin: 0px; font-size: 14.5px; font-weight: 600; line-height: 1.5; color: {INK2};">Tu primera guardia ya está en el calendario. '
        "Cuando IPS Ingavi te pague, marcá el lote como cobrado.</p></section>"
        + card(
            f'<div style="display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px;">{cells}</div>'
            f'<div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">'
            f'<span style="display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 800;">'
            f'<span style="width: 10px; height: 10px; border-radius: 50%; background: {IPS};"></span>IPS Ingavi · jue 3 dic</span>'
            f'<b style="{DISPLAY} font-size: 16px;">₲ 900.000</b></div>',
            "24px 16px 0px",
            "14px",
            24,
            12,
        )
        + bottom(btn("Ir al calendario", "sun", "01-calendario.html", "arrow")),
    ),
)


# 21 Guardia · detalle ----------------------------------------------------------------
def kv(k: str, v: str, last: bool = False) -> str:
    bb = "" if last else f"border-bottom: 1px solid {LINE_SOFT};"
    return (
        f'<div style="min-height: 46px; padding: 0px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; {bb}">'
        f'<span style="font-size: 13px; font-weight: 700; color: {MUTED};">{k}</span>'
        f'<span style="font-size: 14px; font-weight: 800; text-align: right;">{v}</span></div>'
    )


def action_tile(icon: str, text: str, href: str = "#", danger: bool = False) -> str:
    col = BAD_INK if danger else INK
    bg = BAD_BG if danger else CELL
    return (
        f'<a href="{href}" style="flex: 1 1 0%; height: 74px; border-radius: 20px; background: {bg}; color: {col}; display: flex; '
        f'flex-direction: column; align-items: center; justify-content: center; gap: 6px; text-decoration: none; font-size: 12.5px; '
        f'font-weight: 800;">{svg(icon, 22, 2)}{text}</a>'
    )


def guardia_hero(color: str, inst: str, chipv: str, amount: str, sub: str, night: bool = True) -> str:
    return (
        f'<section style="margin: 14px 16px 0px; padding: 18px; border-radius: 28px; background: {CELL}; display: flex; flex-direction: column; gap: 10px;">'
        f'<div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">'
        f'<span style="display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 800;">'
        f'<span style="width: 14px; height: 14px; border-radius: 50%; background: {color};"></span>{inst}</span>{chipv}</div>'
        f'<div style="display: flex; align-items: center; gap: 14px;">{split(None if night else color, color if night else None, 44, 54, 12)}'
        f'<div style="display: flex; flex-direction: column; gap: 2px;">'
        f'<span style="{DISPLAY} font-size: 40px; font-weight: 800; letter-spacing: -1.4px; line-height: 1;">{amount}</span>'
        f'<span style="font-size: 13px; font-weight: 700; color: {MUTED};">{sub}</span></div></div></section>'
    )


S["21-guardia-detalle"] = (
    "Guardia · Detalle",
    phone(
        header("Guardia", "01-calendario.html", round_btn("dots", "Más opciones"))
        + guardia_hero(MIG, "Sanatorio Migone", chip("pend"), "₲ 1.080.000", "jue 3 dic · 19:00 → 07:00 (+1 día)")
        + eyebrow("DETALLE")
        + card(
            kv("Jornada", "Nocturna · 12 h")
            + kv("Tipo de día", "Día hábil")
            + kv("Tarifa", "₲ 90.000/h")
            + kv("Valor", f'₲ 1.080.000 <span style="font-weight: 700; color: {MUTED};">· sugerido</span>')
            + kv("Lote", "Diciembre · vence el 25 ene", True)
        )
        + eyebrow("NOTA")
        + card(
            f'<div style="padding: 14px 16px; display: flex; gap: 10px; font-size: 14px; font-weight: 600; line-height: 1.45; color: {INK2};">'
            f'{svg("note", 18, 2, MUTED, "flex-shrink: 0; margin-top: 1px;")}Cubro a Dr. Benítez. Pedir planilla firmada en recepción.</div>'
        )
        + '<div style="display: flex; gap: 8px; padding: 16px 16px 0px;">'
        + action_tile("edit", "Editar", "22-guardia-editar.html")
        + action_tile("copy", "Duplicar", "03-registro-guardia.html")
        + action_tile("trash", "Eliminar", "29-confirmar-eliminar-guardia.html", True)
        + "</div>",
    ),
)


# 22 Guardia · editar (nota + valor manual) -------------------------------------------
S["22-guardia-editar"] = (
    "Guardia · Editar",
    phone(
        header("Editar guardia", "21-guardia-detalle.html", icon="close")
        + '<section style="padding: 16px 16px 0px; display: flex; flex-direction: column; gap: 8px;">'
        + label("INSTITUCIÓN")
        + '<div style="display: flex; gap: 8px;">'
        + f'<button style="height: 38px; padding: 0px 14px; border-radius: 19px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 7px;"><span style="width: 8px; height: 8px; border-radius: 50%; background: {IPS};"></span>IPS Ingavi</button>'
        + f'<button style="height: 38px; padding: 0px 14px; border-radius: 19px; border: none; background: {MIG}; color: #FFFFFF; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 7px;"><span style="width: 8px; height: 8px; border-radius: 50%; background: #FFFFFF;"></span>Migone</button>'
        + f'<button style="height: 38px; padding: 0px 14px; border-radius: 19px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 7px;"><span style="width: 8px; height: 8px; border-radius: 50%; background: {CLI};"></span>Clínicas</button>'
        + "</div></section>"
        + '<section style="padding: 14px 16px 0px; display: flex; gap: 10px;">'
        + '<div style="flex: 1.2;">' + field("FECHA", "jue 3 dic") + "</div>"
        + '<div style="flex: 1;">' + field("HORARIO", "19:00 → 07:00") + "</div></section>"
        + '<section style="padding: 14px 16px 0px; display: flex; flex-direction: column; gap: 6px;">'
        + label("VALOR")
        + f'<div style="height: 52px; border-radius: 16px; border: 2px solid {INK}; background: {CELL}; padding: 0px 8px 0px 14px; display: flex; align-items: center; gap: 8px; box-sizing: border-box;">'
        f'<span style="color: {MUTED}; font-weight: 800;">₲</span><span style="{DISPLAY} font-size: 20px; font-weight: 800;">1.200.000</span>'
        f'<span style="margin-left: auto; height: 26px; padding: 0 10px; border-radius: 13px; background: {PEND_BG}; color: {PEND_INK}; font-size: 11.5px; font-weight: 800; display: flex; align-items: center;">Manual</span></div>'
        + f'<span style="display: flex; align-items: center; justify-content: space-between; font-size: 12.5px; font-weight: 600; color: {MUTED};">'
        f'<span>Sugerido: 12 h × ₲ 90.000 = ₲ 1.080.000</span><a href="#" style="font-weight: 800; color: {SOL_INK};">Usar sugerido</a></span>'
        + "</section>"
        + '<section style="padding: 14px 16px 0px;">'
        + textarea("NOTA", "Cubro a Dr. Benítez. Pedir planilla firmada en recepción.")
        + "</section>"
        + note("La tarifa y el tipo de día quedan guardados como estaban. Cambiar la tarifa de Migone no cambia esta guardia.", "info", margin="14px 16px 0px")
        + f'<div style="position: absolute; left: 16px; right: 16px; bottom: 22px;">'
        f'<a href="21-guardia-detalle.html" style="height: 58px; border-radius: 22px; background: {INK}; color: {BG}; display: flex; align-items: center; justify-content: space-between; padding: 0px 22px; text-decoration: none; font-weight: 800; font-size: 16px;">'
        f'Guardar cambios<span style="{DISPLAY} color: {SUN_SOFT}; font-size: 17px;">₲ 1.200.000</span></a></div>',
    ),
)

# 23 Guardia bloqueada ----------------------------------------------------------------
S["23-guardia-bloqueada"] = (
    "Guardia · Bloqueada por lote cobrado",
    phone(
        header("Guardia", "06b-lote-detalle-cobrado.html")
        + guardia_hero(IPS, "IPS Ingavi", chip("cob"), "₲ 900.000", "mar 10 nov · 07:00 → 19:00", night=False)
        + banner(
            "ok",
            "Esta guardia está en un lote cobrado",
            "Para cuidar tus números, no se puede editar, mover ni eliminar. Si te equivocaste, desmarcá el cobro del lote de noviembre.",
            "Ver lote",
            "lock",
        )
        + eyebrow("DETALLE")
        + card(
            kv("Jornada", "Diurna · 12 h")
            + kv("Tipo de día", "Día hábil")
            + kv("Tarifa", "₲ 75.000/h")
            + kv("Cobrado", "el 9 dic · ₲ 5.760.000 el lote", True)
        )
        + '<div style="display: flex; gap: 8px; padding: 16px 16px 0px; opacity: .45;">'
        + action_tile("edit", "Editar")
        + action_tile("lock", "Mover")
        + action_tile("trash", "Eliminar", danger=True)
        + "</div>"
        + f'<div style="position: absolute; left: 16px; right: 16px; bottom: 22px;">{btn("Duplicar en otra fecha", "outline", "03-registro-guardia.html", "copy", 56)}</div>',
    ),
)


# 24 Toque en un día ------------------------------------------------------------------
def sheet_guard(color: str, inst: str, sub: str, amount: str, night: bool) -> str:
    return (
        f'<div style="padding: 12px 14px; border-radius: 20px; background: {CELL}; display: flex; align-items: center; gap: 12px;">'
        f'{split(None if night else color, color if night else None, 34, 42, 9)}'
        f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 14.5px; font-weight: 800;">{inst}</span>'
        f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">{sub}</span></div>'
        f'<b style="{DISPLAY} font-size: 15px;">{amount}</b>{svg("fwd", 18, 2, MUTED)}</div>'
    )


def mini_btn(text: str, icon: str, kind: str = "soft") -> str:
    st = {"soft": f"background: {SOFT}; color: {INK}; border: none;", "ink": f"background: {INK}; color: {BG}; border: none;"}[kind]
    return (
        f'<button style="flex: 1; height: 48px; border-radius: 18px; {st} font: 800 13.5px Manrope, sans-serif; display: flex; '
        f'align-items: center; justify-content: center; gap: 7px;">{svg(icon, 17, 2.2)}{text}</button>'
    )


S["24-calendario-dia"] = (
    "Calendario · Toque en un día",
    phone(
        behind("01-calendario.html", 0.38)
        + sheet(
            f'<div style="display: flex; align-items: flex-end; justify-content: space-between;">'
            f'<div><span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {SOL_INK};">FERIADO · INMACULADA CONCEPCIÓN</span>'
            f'<h2 style="margin: 2px 0 0; {DISPLAY} font-size: 28px; font-weight: 800; letter-spacing: -0.8px;">Martes 8 dic</h2></div>'
            f'<b style="{DISPLAY} font-size: 15px; color: {MUTED};">2 guardias</b></div>'
            + sheet_guard(CLI, "Hospital de Clínicas", "Diurna · 07–19 · feriado", "₲ 1.320.000", False)
            + sheet_guard(CLI, "Hospital de Clínicas", "Nocturna · 19–07 · feriado", "₲ 1.440.000", True)
            + f'<span style="display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 700; color: {MUTED};">'
            f'{svg("drag", 16, 2.6)}Mantené apretada una guardia para moverla a otro día.</span>'
            + '<div style="display: flex; gap: 8px;">'
            + mini_btn("Agregar otra", "plus", "ink")
            + mini_btn("Duplicar día", "copy")
            + "</div>",
            12,
        ),
    ),
)

S["24b-calendario-dia-libre"] = (
    "Calendario · Día libre",
    phone(
        behind("01-calendario.html", 0.38)
        + sheet(
            f'<div><span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">DÍA LIBRE</span>'
            f'<h2 style="margin: 2px 0 0; {DISPLAY} font-size: 28px; font-weight: 800; letter-spacing: -0.8px;">Miércoles 9 dic</h2></div>'
            f'<p style="margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; color: {INK2};">No tenés guardias este día. ¿Querés cargar una?</p>'
            + '<div style="display: flex; gap: 10px;">'
            + jornada("sun", "Diurna", "07:00 → 19:00", False)
            + jornada("moon", "Nocturna", "19:00 → 07:00", False)
            + "</div>"
            + f'<button style="height: 48px; border-radius: 18px; border: 1.5px dashed {LINE}; background: transparent; color: {INK}; font: 800 13.5px Manrope, sans-serif;">24 h · diurna + nocturna</button>'
            + f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Se abre «Nueva guardia» con la fecha y la jornada ya elegidas.</span>',
            12,
        ),
    ),
)
