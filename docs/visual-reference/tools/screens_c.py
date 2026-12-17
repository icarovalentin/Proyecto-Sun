"""Perfil y datos (40-43), instalación (45-46) y escritorio de las demás telas (47-51)."""

import pathlib
import re

from sol import *  # noqa: F403
from screens_a import kv, guard_row

S = {}
HTML = pathlib.Path(__file__).resolve().parent.parent / "html"

# 40 Editar perfil --------------------------------------------------------------------
S["40-editar-perfil"] = (
    "Perfil · Editar",
    phone(
        header("Tu perfil", "08-perfil.html", big=True)
        + f'<section style="padding: 16px 16px 0; display: flex; align-items: center; gap: 14px;">'
        f'<span style="width: 64px; height: 64px; border-radius: 50%; background: {SUN}; color: {INK}; display: flex; align-items: center; justify-content: center; {DISPLAY} font-weight: 800; font-size: 24px;">LG</span>'
        f'<span style="font-size: 13px; font-weight: 600; line-height: 1.45; color: {MUTED};">Estos datos salen en el encabezado de tus <b style="color: {INK};">informes PDF</b> para tesorería.</span></section>'
        + '<section style="padding: 14px 16px 0; display: flex; flex-direction: column; gap: 12px;">'
        + field("NOMBRE COMO QUERÉS FIGURAR", "Dra. Laura Giménez")
        + '<div style="display: flex; gap: 10px;"><div style="flex: 1.3;">'
        + field("PROFESIÓN O ESPECIALIDAD", "Clínica médica")
        + '</div><div style="flex: 1;">'
        + field("CIUDAD", "Asunción")
        + "</div></div>"
        + '<div style="display: flex; gap: 10px;"><div style="flex: 1;">'
        + field("REGISTRO PROF.", "12.345", prefix="N.º")
        + '</div><div style="flex: 1;">'
        + field("CÉDULA (CI)", "3.456.789")
        + "</div></div>"
        + field("TELÉFONO", "0981 234 567", prefix="+595")
        + field("CORREO", "laura.gimenez@correo.com", suffix=svg("lock", 16, 2.2, MUTED), hint="Es el de tu cuenta. Se cambia en Ajustes.")
        + "</section>"
        + f'<div style="position: absolute; left: 16px; right: 16px; bottom: 22px;">{btn("Guardar perfil", "ink", "08-perfil.html")}</div>',
    ),
)


# 41 Nueva institución (en blanco) ----------------------------------------------------
def color_dots(sel: int, used: tuple = ()) -> str:
    cols = [IPS, MIG, CLI, "#8A5CF5", "#C98A00", "#4E8F2A", "#E0532F", "#3E3A4D"]
    out = []
    for i, c in enumerate(cols):
        ring = f"box-shadow: {BG} 0 0 0 3px, {c} 0 0 0 5.5px;" if i == sel else ""
        op = "opacity: .35;" if i in used else ""
        out.append(f'<span style="width: 38px; height: 38px; border-radius: 50%; background: {c}; {ring} {op}"></span>')
    return f'<div style="display: flex; justify-content: space-between; padding: 4px 4px 0;">{"".join(out)}</div>'


def rate_cell(v: str, dashed: bool = False, focus: bool = False) -> str:
    if dashed:
        st = f"border: 1.5px dashed {DOT}; background: transparent; color: #A39DB0;"
    elif focus:
        st = f"border: 2px solid {INK}; background: {CELL}; color: {INK};"
    else:
        st = f"border: 1.5px solid transparent; background: {SOFT}; color: {INK};"
    return (
        f'<span style="flex: 1; height: 42px; border-radius: 14px; {st} display: flex; align-items: center; gap: 6px; padding: 0 10px; '
        f'box-sizing: border-box; font: 800 14.5px Manrope, sans-serif;"><span style="color: {MUTED};">₲</span>{v}</span>'
    )


def rate_grid(rows: list) -> str:
    head = (
        f'<div style="display: flex; gap: 8px; padding-left: 104px; font-size: 12.5px; font-weight: 800;">'
        f'<span style="flex: 1; display: flex; align-items: center; gap: 6px; color: {SOL_INK};">{svg("sun", 15, 2.2)}Diurna</span>'
        f'<span style="flex: 1; display: flex; align-items: center; gap: 6px;">{svg("moon", 15, 2.2)}Nocturna</span></div>'
    )
    body = "".join(
        f'<div style="display: flex; gap: 8px; align-items: center;"><span style="width: 96px; font-size: 13px; font-weight: 700;">{lab}</span>{a}{b}</div>'
        for lab, a, b in rows
    )
    return head + body


S["41-nueva-institucion"] = (
    "Perfil · Nueva institución",
    phone(
        header("Nueva institución", "08-perfil.html", big=True)
        + '<section style="padding: 14px 16px 0; display: flex; flex-direction: column; gap: 12px;">'
        + field("NOMBRE", "", "Ej.: Hospital Central", focus=True)
        + label("COLOR EN EL CALENDARIO")
        + color_dots(3, (0, 1, 2))
        + label("TARIFA POR HORA")
        + card(
            rate_grid(
                [
                    ("Día hábil", rate_cell("", focus=True), rate_cell("= diurna", True)),
                    ("Fin de semana", rate_cell("= hábil", True), rate_cell("= hábil", True)),
                    ("Feriado", rate_cell("= hábil", True), rate_cell("= hábil", True)),
                ]
            )
            + f'<span style="font-size: 12.5px; font-weight: 600; line-height: 1.45; color: {MUTED};">Solo la diurna de día hábil es obligatoria. Lo vacío usa la tarifa de día hábil de esa jornada.</span>',
            "0",
            "14px",
            24,
            10,
        )
        + f'<div style="padding: 12px 16px; border-radius: 22px; background: {CELL}; display: flex; align-items: center; gap: 12px;">'
        f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 15px; font-weight: 700;">Día de pago</span>'
        f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">del mes siguiente a la guardia</span></div>'
        f'<span style="width: 40px; height: 40px; border-radius: 50%; background: {SOFT}; display: flex; align-items: center; justify-content: center; font-weight: 800;">−</span>'
        f'<b style="{DISPLAY} font-size: 22px; width: 30px; text-align: center;">10</b>'
        f'<span style="width: 40px; height: 40px; border-radius: 50%; background: {SOFT}; display: flex; align-items: center; justify-content: center; font-weight: 800;">+</span></div>'
        + card(row("Datos para el informe PDF", "Responsable, contacto y dirección · opcional", "doc", chevron=True, last=True), "0")
        + "</section>"
        + f'<div style="position: absolute; left: 16px; right: 16px; bottom: 22px;">'
        f'<a href="#" style="height: 58px; border-radius: 22px; background: {INK}; color: {BG}; opacity: .35; display: flex; align-items: center; justify-content: center; gap: 10px; text-decoration: none; font-weight: 800; font-size: 16px;">'
        f'<span style="width: 12px; height: 12px; border-radius: 50%; background: #8A5CF5;"></span>Guardar institución</a></div>',
    ),
)

S["41b-institucion-datos-informe"] = (
    "Institución · Datos para el informe",
    phone(
        header("Datos del informe", "09-editar-institucion.html", big=True)
        + f'<p style="margin: 10px 20px 0; font-size: 13.5px; font-weight: 600; line-height: 1.5; color: {INK2};">Aparecen en el PDF mensual de <b style="color: {INK};">IPS Ingavi</b>, para que tesorería sepa a quién y por qué pagar.</p>'
        + '<section style="padding: 14px 16px 0; display: flex; flex-direction: column; gap: 12px;">'
        + field("NOMBRE COMPLETO / RAZÓN SOCIAL", "Instituto de Previsión Social · Hospital Ingavi")
        + field("SERVICIO O SECTOR", "Urgencias adultos")
        + '<div style="display: flex; gap: 10px;"><div style="flex: 1.2;">'
        + field("RESPONSABLE DE PAGOS", "Lic. Marta Benítez")
        + '</div><div style="flex: 1;">'
        + field("CARGO", "Tesorería")
        + "</div></div>"
        + field("TELÉFONO O CORREO", "tesoreria.ingavi@ips.gov.py")
        + field("DIRECCIÓN", "Av. Ingavi c/ Teniente Cusmanich, Fdo. de la Mora")
        + field("RUC (OPCIONAL)", "", "Ej.: 80012345-6")
        + "</section>"
        + f'<div style="position: absolute; left: 16px; right: 16px; bottom: 22px;">{btn("Guardar datos", "ink", "09-editar-institucion.html")}</div>',
    ),
)

# 42 Copia de seguridad ---------------------------------------------------------------
S["42-copia-de-seguridad"] = (
    "Ajustes · Copia de seguridad",
    phone(
        header("Copia de seguridad", "10-ajustes.html", big=True)
        + f'<p style="margin: 10px 20px 0; font-size: 13.5px; font-weight: 600; line-height: 1.5; color: {INK2};">Un archivo con todas tus instituciones, guardias y cobros. Guardalo en tu Drive o mandátelo por correo.</p>'
        + eyebrow("EXPORTAR", "18px 20px 8px")
        + card(
            f'<div style="padding: 16px; display: flex; flex-direction: column; gap: 12px;">'
            f'<div style="display: flex; gap: 12px; align-items: center;"><span style="width: 44px; height: 44px; border-radius: 14px; background: {SOFT}; display: flex; align-items: center; justify-content: center;">{svg("box", 22, 2)}</span>'
            f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 15px; font-weight: 800;">sun-copia-2026-12-02.json</span>'
            f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">3 instituciones · 142 guardias · 18 cobros</span></div></div>'
            + btn("Descargar copia", "ink", "#", "download", 50)
            + f'<span style="font-size: 12px; font-weight: 700; color: {MUTED};">Última copia: 15 nov · hace 17 días</span></div>'
        )
        + eyebrow("IMPORTAR")
        + card(
            f'<div style="padding: 16px; display: flex; flex-direction: column; gap: 12px;">'
            f'<div style="height: 84px; border-radius: 18px; border: 2px dashed {DOT}; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: {INK};">'
            f'{svg("upload", 22, 2)}<span style="font-size: 13.5px; font-weight: 800;">Elegí un archivo .json de Sun</span></div>'
            f'<div style="padding: 12px; border-radius: 16px; background: {OK_BG}; color: {OK_INK}; display: flex; gap: 10px; align-items: center; font-size: 12.5px; font-weight: 700;">'
            f'{svg("check", 18, 2.6)}<span style="flex: 1;">copia-octubre.json · 3 instituciones · 118 guardias</span></div>'
            f'<div style="display: flex; padding: 4px; border-radius: 18px; background: {SOFT};">'
            f'<span style="flex: 1; height: 36px; border-radius: 15px; background: {INK}; color: {BG}; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800;">Sumar a lo que tengo</span>'
            f'<span style="flex: 1; height: 36px; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800;">Reemplazar todo</span></div>'
            f'<span style="font-size: 12px; font-weight: 600; color: {MUTED};">Si una guardia ya existe, queda la versión más nueva.</span></div>'
        )
        + f'<div style="position: absolute; left: 16px; right: 16px; bottom: 22px;">{btn("Importar 118 guardias", "outline", "#", "upload", 56)}</div>',
    ),
)

# 43 Borrar cuenta --------------------------------------------------------------------
S["43-borrar-cuenta"] = (
    "Ajustes · Borrar cuenta",
    phone(
        header("Borrar cuenta", "10-ajustes.html", big=True)
        + f'<section style="margin: 14px 16px 0; padding: 18px; border-radius: 26px; background: {BAD_BG}; color: #7A1236; display: flex; flex-direction: column; gap: 8px;">'
        f'<span style="width: 44px; height: 44px; border-radius: 50%; background: {BAD_ICON}; color: #FFFFFF; display: flex; align-items: center; justify-content: center;">{svg("trash", 22, 2.2)}</span>'
        f'<h2 style="margin: 4px 0 0; {DISPLAY} font-size: 24px; font-weight: 800; letter-spacing: -0.6px;">Esto no se puede deshacer</h2>'
        f'<span style="font-size: 13.5px; font-weight: 600; line-height: 1.5;">Borramos tu cuenta y todos tus datos de la nube y de este dispositivo en un plazo de 30 días.</span></section>'
        + eyebrow("SE BORRA")
        + card(
            row("142 guardias y 18 cobros", "", "cal", minh=48)
            + row("3 instituciones con sus tarifas", "", "box", minh=48)
            + row("Tu perfil y tu acceso con Google", "", "user", last=True, minh=48)
        )
        + '<section style="padding: 14px 16px 0; display: flex; flex-direction: column; gap: 10px;">'
        + card(row("Descargar mi copia antes", "Un archivo .json con todo", "download", chevron=True, last=True), "0", extra=f"border: 1.5px solid {LINE};")
        + field("ESCRIBÍ BORRAR PARA CONFIRMAR", "BORRAR", focus=True)
        + "</section>"
        + bottom(btn("Borrar mi cuenta para siempre", "bad", "12-onboarding-1-bienvenida.html", h=56) + link("También podés pedirlo en sunguardias.vercel.app/borrar", "#", MUTED), 18),
    ),
)

# 45 Instalar en iPhone ---------------------------------------------------------------
S["45-instalar-iphone"] = (
    "Instalar · iPhone",
    phone(
        behind("01-calendario.html", 0.42)
        + sheet(
            f'<div style="display: flex; align-items: center; gap: 12px;">{logo(44)}'
            f'<div style="display: flex; flex-direction: column;"><span style="{DISPLAY} font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Instalá Sun en tu iPhone</span>'
            f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Abre como app, sin la barra de Safari</span></div></div>'
            + card(
                "".join(
                    f'<div style="display: flex; gap: 12px; align-items: center; padding: 12px 14px; {"" if i == 3 else f"border-bottom: 1px solid {LINE_SOFT};"}">'
                    f'<span style="width: 28px; height: 28px; border-radius: 50%; background: {INK}; color: {BG}; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800; flex-shrink: 0;">{i}</span>'
                    f'<span style="flex: 1; font-size: 14px; font-weight: 600; line-height: 1.4;">{t}</span>{ic}</div>'
                    for i, t, ic in (
                        (1, "Tocá <b>Compartir</b> en la barra de Safari", f'<span style="width: 36px; height: 36px; border-radius: 10px; background: {SOFT}; display: flex; align-items: center; justify-content: center; color: #2F6FED;">{svg("share", 20, 2.2)}</span>'),
                        (2, "Elegí <b>Agregar a inicio</b>", f'<span style="width: 36px; height: 36px; border-radius: 10px; background: {SOFT}; display: flex; align-items: center; justify-content: center;">{svg("square_plus", 20, 2.2)}</span>'),
                        (3, "Abrí Sun desde tu pantalla de inicio", f'<span style="width: 36px; height: 36px; border-radius: 10px; background: {INK}; display: flex; align-items: center; justify-content: center;">{logo(26, BG)}</span>'),
                    )
                ),
                "0",
            )
            + '<div style="display: flex; gap: 8px;">'
            + f'<a href="#" style="flex: 1; height: 50px; border-radius: 18px; background: {SOFT}; color: {INK}; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 14px; text-decoration: none;">Ahora no</a>'
            + f'<a href="#" style="flex: 1.4; height: 50px; border-radius: 18px; background: {INK}; color: {BG}; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 14px; text-decoration: none;">Entendido</a>'
            + "</div>"
            + f'<span style="align-self: center; display: flex; flex-direction: column; align-items: center; color: {SUN}; margin-bottom: -16px;">{svg("download", 26, 2.6)}</span>',
            12,
        ),
    ),
)


# 46 Ícono y splash Android -----------------------------------------------------------
def app_icon(size: int, shape: str = "squircle") -> str:
    r = {"squircle": size * 0.26, "circle": size / 2, "square": size * 0.12}[shape]
    return (
        f'<span style="width: {size}px; height: {size}px; border-radius: {r}px; background: {INK}; display: flex; align-items: center; justify-content: center; '
        f'box-shadow: 0 6px 18px rgba(29,27,44,.18); flex-shrink: 0;">'
        f'<svg width="{size * 0.72}" height="{size * 0.72}" viewBox="0 0 30 30" aria-hidden="true"><path d="M5.5 12.5 Q15 27 24.5 12.5 Q15 21 5.5 12.5 Z" fill="{SUN}"/></svg></span>'
    )


S["46-android-splash"] = (
    "Android · Splash",
    phone(
        f'<div style="position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;">'
        + app_icon(132, "circle")
        + f'<span style="{DISPLAY} font-size: 44px; font-weight: 800; letter-spacing: -1.4px; color: {BG};">Sun</span></div>'
        + f'<span style="position: absolute; left: 0; right: 0; bottom: 44px; text-align: center; font-size: 13px; font-weight: 700; color: #A9A3B5;">Gestor de guardias</span>',
        INK,
        BG,
    ),
)

S["46b-android-icono"] = (
    "Android · Ícono",
    f'<div style="width: 780px; height: 520px; box-sizing: border-box; padding: 34px; background: {BG}; color: {INK}; font-family: Manrope, sans-serif; display: flex; flex-direction: column; gap: 22px;">'
    f'<div><span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">ÍCONO ADAPTATIVO · COM.KODAAPPS.SUN</span>'
    f'<h1 style="margin: 4px 0 0; {DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1.1px;">El pecho del oso, en tinta</h1>'
    f'<p style="margin: 6px 0 0; font-size: 14px; font-weight: 600; line-height: 1.5; color: {INK2}; max-width: 620px;">Fondo tinta {INK}, medialuna sol {SUN}. Capa delantera dentro del círculo seguro de 66 dp; '
    "el sistema recorta la forma. Ícono monocromo (Android 13+) = solo la medialuna.</p></div>"
    '<div style="display: flex; gap: 26px; align-items: flex-end;">'
    + "".join(
        f'<div style="display: flex; flex-direction: column; align-items: center; gap: 10px;">{app_icon(s, sh)}<span style="font-size: 12px; font-weight: 800; color: {MUTED};">{t}</span></div>'
        for s, sh, t in ((132, "squircle", "Squircle · 512"), (132, "circle", "Círculo"), (96, "square", "Cuadrado"), (64, "squircle", "48 dp"), (40, "circle", "24 dp"))
    )
    + f'<div style="display: flex; flex-direction: column; align-items: center; gap: 10px;"><span style="width: 96px; height: 96px; border-radius: 50%; background: #DCD7EA; display: flex; align-items: center; justify-content: center;">'
    f'<svg width="70" height="70" viewBox="0 0 30 30" aria-hidden="true"><path d="M5.5 12.5 Q15 27 24.5 12.5 Q15 21 5.5 12.5 Z" fill="#3E3A4D"/></svg></span>'
    f'<span style="font-size: 12px; font-weight: 800; color: {MUTED};">Monocromo</span></div></div>'
    f'<div style="display: flex; gap: 14px; align-items: center; padding: 14px 16px; border-radius: 20px; background: {CELL};">{app_icon(52)}'
    f'<span style="font-size: 13.5px; font-weight: 600; color: {INK2}; line-height: 1.45;">Nombre bajo el ícono: <b style="color: {INK};">Sun</b>. Título en la tienda: «Sun - Gestor de guardias». '
    "La pantalla de inicio (splash) usa el mismo ícono sobre tinta.</span></div></div>",
    {"frame": True, "size": [780, 520], "css": ".frame{border-radius:24px}"},
)


# Escritorio --------------------------------------------------------------------------
def sidebar(active: str) -> str:
    def it(key: str, href: str, icon: str, text: str, locked: bool = False) -> str:
        on = key == active
        st = f"background: #2F2D45; color: #FFB27A; font-weight: 800;" if on else f"color: {'#A9A3B5' if locked else '#CFC9DB'}; font-weight: 700;"
        lk = svg("lock", 14, 2.4) if locked else ""
        return (
            f'<a href="{href}" style="height: 46px; border-radius: 14px; {st} display: flex; align-items: center; gap: 12px; padding: 0px 12px; '
            f'text-decoration: none; font-size: 14px;">{svg(icon, 20, 2)}<span style="flex: 1;">{text}</span>{lk}</a>'
        )

    return (
        f'<aside style="flex: 0 0 232px; box-sizing: border-box; background: {INK}; color: {BG}; padding: 24px 16px; display: flex; flex-direction: column; gap: 22px;">'
        f'<div style="display: flex; align-items: center; gap: 10px; padding: 0px 8px;">{logo(34, BG)}<span style="{DISPLAY} font-weight: 800; font-size: 24px; letter-spacing: -0.5px;">Sun</span></div>'
        f'<a href="50-escritorio-registro.html" style="height: 48px; border-radius: 16px; background: {SUN}; color: {INK}; display: flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none; font-weight: 800; font-size: 14.5px;">{svg("plus", 18, 2.6)}Nueva guardia</a>'
        '<nav aria-label="Navegación principal" style="display: flex; flex-direction: column; gap: 4px;">'
        + it("calendario", "15-escritorio.html", "cal", "Calendario")
        + it("resumen", "48-escritorio-resumen.html", "n_res", "Resumen")
        + it("finanzas", "47-escritorio-finanzas.html", "n_fin", "Guardias &amp; Finanzas")
        + it("equipos", "11-equipos-bloqueado.html", "n_eq", "Equipos", True)
        + it("perfil", "49-escritorio-perfil.html", "user", "Perfil")
        + "</nav>"
        f'<div style="margin-top: auto; padding: 12px; border-radius: 16px; background: #2A2840; display: flex; align-items: center; gap: 10px;">'
        f'<span style="width: 38px; height: 38px; border-radius: 50%; background: {SUN}; color: {INK}; display: flex; align-items: center; justify-content: center; {DISPLAY} font-weight: 800; font-size: 14px; flex-shrink: 0;">LG</span>'
        f'<span style="display: flex; flex-direction: column; min-width: 0px;"><b style="font-size: 13px;">Dra. Laura Giménez</b>'
        f'<span style="font-size: 11.5px; font-weight: 600; color: #B9B2C8;">En este dispositivo</span></span></div></aside>'
    )


def desk(active: str, main: str, aside: str = "") -> str:
    side = (
        f'<aside style="flex: 0 0 320px; display: flex; flex-direction: column; gap: 14px;">{aside}</aside>' if aside else ""
    )
    return (
        f'<div style="width: 1440px; height: 900px; box-sizing: border-box; background: {BG}; color: {INK}; font-family: Manrope, system-ui, sans-serif; display: flex; overflow: hidden; position: relative;">'
        + sidebar(active)
        + f'<main style="flex: 1; min-width: 0; box-sizing: border-box; padding: 28px 32px 32px; display: flex; gap: 28px; align-items: flex-start;">'
        f'<section style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 14px;">{main}</section>{side}</main></div>'
    )


DESK = {"size": [1440, 900], "css": ".frame{border-radius:18px}"}


def h1d(t: str, sub: str = "", right: str = "") -> str:
    s = f'<span style="font-size: 14px; font-weight: 600; color: {MUTED};">{sub}</span>' if sub else ""
    return (
        f'<div style="display: flex; align-items: flex-end; justify-content: space-between; gap: 12px;"><div style="display: flex; flex-direction: column; gap: 6px;">'
        f'<h1 style="margin: 0px; {DISPLAY} font-weight: 800; font-size: 44px; line-height: 1; letter-spacing: -1.6px; white-space: nowrap;">{t}</h1>{s}</div>{right}</div>'
    )


def lote_card(col: str, inst: str, mes: str, st: str, amount: str, meta: str, action: bool = True) -> str:
    act = (
        f'<button style="height: 40px; padding: 0 14px; border-radius: 20px; border: 1.5px solid {INK}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 6px;">{svg("check", 15, 2.6)}Marcar cobrado</button>'
        if action
        else f'<button style="height: 40px; padding: 0 14px; border-radius: 20px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 6px;">{svg("doc", 15, 2.2)}PDF</button>'
    )
    return (
        f'<article style="padding: 16px 16px 16px 18px; border-radius: 22px; background: {CELL}; display: flex; flex-direction: column; gap: 10px;">'
        f'<div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;"><span style="display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 800;">'
        f'<span style="width: 12px; height: 12px; border-radius: 50%; background: {col};"></span>{inst} <span style="font-weight: 600; color: {MUTED};">· {mes}</span></span>{chip(st)}</div>'
        f'<div style="display: flex; align-items: flex-end; justify-content: space-between; gap: 8px;"><div style="display: flex; flex-direction: column; gap: 2px;">'
        f'<span style="{DISPLAY} font-size: 28px; font-weight: 800; letter-spacing: -0.8px;">{amount}</span><span style="font-size: 12.5px; font-weight: 700; color: {MUTED};">{meta}</span></div>{act}</div></article>'
    )


def donut(pct: float, size: int = 150, sw: int = 22, a: str = "#0F8A5F", b: str = SUN, label_: str = "") -> str:
    r = (size - sw) / 2
    c = 2 * 3.14159 * r
    return (
        f'<svg width="{size}" height="{size}" viewBox="0 0 {size} {size}" aria-hidden="true"><circle cx="{size/2}" cy="{size/2}" r="{r}" fill="none" stroke="{b}" stroke-width="{sw}"/>'
        f'<circle cx="{size/2}" cy="{size/2}" r="{r}" fill="none" stroke="{a}" stroke-width="{sw}" stroke-dasharray="{c*pct:.1f} {c:.1f}" transform="rotate(-90 {size/2} {size/2})"/>'
        f'<text x="{size/2}" y="{size/2+6}" text-anchor="middle" font-family="Bricolage Grotesque" font-weight="800" font-size="{size*0.2:.0f}" fill="{INK}">{label_}</text></svg>'
    )


def panel(title: str, inner: str) -> str:
    return (
        f'<div style="padding: 18px; border-radius: 24px; background: {CELL}; display: flex; flex-direction: column; gap: 12px;">'
        f'<span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">{title}</span>{inner}</div>'
    )


def timeline(items: list) -> str:
    return "".join(
        f'<div style="display: flex; gap: 12px; align-items: center;"><span style="width: 46px; height: 46px; border-radius: 14px; background: {SOFT}; display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0;">'
        f'<b style="{DISPLAY} font-size: 17px; line-height: 1;">{d}</b><span style="font-size: 10px; font-weight: 800; color: {MUTED};">{m}</span></span>'
        f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="display: flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 800;"><span style="width: 9px; height: 9px; border-radius: 50%; background: {c};"></span>{t}</span>'
        f'<span style="font-size: 12px; font-weight: 600; color: {MUTED};">{s}</span></div><b style="{DISPLAY} font-size: 15px;">{a}</b></div>'
        for d, m, c, t, s, a in items
    )


seg = (
    f'<div style="display: flex; padding: 4px; border-radius: 22px; background: {SOFT};">'
    f'<span style="height: 36px; padding: 0 18px; border-radius: 18px; background: {INK}; color: {BG}; display: flex; align-items: center; font-size: 13.5px; font-weight: 800;">Finanzas</span>'
    f'<span style="height: 36px; padding: 0 18px; display: flex; align-items: center; font-size: 13.5px; font-weight: 800;">Guardias</span></div>'
)
monthsel = f'<span style="height: 42px; padding: 0 16px; border-radius: 21px; border: 1.5px solid {LINE}; display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 800; white-space: nowrap;">Noviembre 2026 {svg("fwd", 14, 2.4, INK, "transform: rotate(90deg);")}</span>'

S["47-escritorio-finanzas"] = (
    "Escritorio · Guardias & Finanzas",
    desk(
        "finanzas",
        h1d("Guardias &amp; Finanzas", "", f'<div style="display: flex; gap: 10px; align-items: center;">{seg}{monthsel}</div>')
        + f'<div style="padding: 22px; border-radius: 26px; background: {CELL}; display: flex; align-items: center; gap: 28px;">'
        + donut(0.28, 150, 22, "#0F8A5F", SUN, "28%")
        + f'<div style="display: flex; flex-direction: column; gap: 6px;"><span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">GENERADO EN NOVIEMBRE</span>'
        f'<span style="{DISPLAY} font-size: 46px; font-weight: 800; letter-spacing: -1.6px; line-height: 1;">₲ 11.640.000</span>'
        f'<span style="display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 700; white-space: nowrap;"><span style="display: flex; align-items: center; gap: 8px;"><span style="width: 10px; height: 10px; border-radius: 50%; background: #0F8A5F;"></span>Cobrado <b>₲ 3.240.000</b></span>'
        f'<span style="display: flex; align-items: center; gap: 8px;"><span style="width: 10px; height: 10px; border-radius: 50%; background: {SUN};"></span>Pendiente <b>₲ 8.400.000</b></span></span></div>'
        f'<div style="margin-left: auto; display: grid; grid-template-columns: repeat(2, 120px); gap: 10px;">'
        + "".join(
            f'<div style="padding: 12px; border-radius: 18px; background: {SOFT}; display: flex; flex-direction: column;"><b style="{DISPLAY} font-size: 22px;">{a}</b><span style="font-size: 12px; font-weight: 700; color: {MUTED};">{b}</span></div>'
            for a, b in (("12", "guardias"), ("144 h", "trabajadas"), ("4", "lotes"), ("1", "vencido"))
        )
        + "</div></div>"
        + banner("bad", "", "1 lote vencido hace 7 días · <b>₲ 1.980.000</b> de Hospital de Clínicas (octubre).", "Reclamar", "clock", "0")
        + f'<h2 style="margin: 6px 0 0; {DISPLAY} font-size: 22px; font-weight: 800;">Lotes por institución</h2>'
        + '<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;">'
        + lote_card(CLI, "H. de Clínicas", "Octubre", "venc", "₲ 1.980.000", "2 guardias · venció el 25 nov")
        + lote_card(IPS, "IPS Ingavi", "Noviembre", "pend", "₲ 5.760.000", "6 guardias · vence el 10 dic")
        + lote_card(CLI, "H. de Clínicas", "Noviembre", "pend", "₲ 2.640.000", "2 guardias · vence el 15 dic")
        + lote_card(MIG, "Sanatorio Migone", "Noviembre", "cob", "₲ 3.240.000", "3 guardias · cobrado el 25 nov", False)
        + "</div>",
        panel(
            "PRÓXIMOS COBROS",
            timeline(
                [
                    ("10", "DIC", IPS, "IPS Ingavi", "Noviembre · faltan 8 días", "₲ 5,76 M"),
                    ("15", "DIC", CLI, "H. de Clínicas", "Noviembre · faltan 13 días", "₲ 2,64 M"),
                    ("25", "DIC", MIG, "Sanatorio Migone", "Diciembre · previsto", "₲ 4,32 M"),
                ]
            ),
        )
        + panel(
            "INFORMES PDF",
            f'<span style="font-size: 13px; font-weight: 600; line-height: 1.45; color: {INK2};">Un informe por institución y mes, listo para tesorería.</span>'
            + btn("Informe de IPS Ingavi", "outline", "44-pdf-informe-institucion.html", "doc", 48),
        ),
    ),
    DESK,
)


def resumen_figure() -> str:
    s = (HTML / "07-resumen.html").read_text(encoding="utf-8")
    m = re.search(r"<figure.*?</figure>", s, re.S)
    return m.group(0) if m else ""


def bar_row(col: str, name: str, amount: str, pct: int, sub: str) -> str:
    return (
        f'<div style="display: flex; flex-direction: column; gap: 6px;"><div style="display: flex; justify-content: space-between; font-size: 14px; font-weight: 800;">'
        f'<span style="display: flex; align-items: center; gap: 8px;"><span style="width: 10px; height: 10px; border-radius: 50%; background: {col};"></span>{name}</span><span style="{DISPLAY}">{amount}</span></div>'
        f'<span style="height: 12px; border-radius: 6px; background: {SOFT}; overflow: hidden; display: flex;"><span style="width: {pct}%; background: {col}; border-radius: 6px;"></span></span>'
        f'<span style="font-size: 12px; font-weight: 600; color: {MUTED};">{sub}</span></div>'
    )


S["48-escritorio-resumen"] = (
    "Escritorio · Resumen",
    desk(
        "resumen",
        h1d("Resumen", "Enero a diciembre de 2026", f'<span style="height: 42px; padding: 0 16px; border-radius: 21px; border: 1.5px solid {LINE}; display: flex; align-items: center; font-size: 13.5px; font-weight: 800;">2026</span>')
        + '<div style="display: flex; gap: 14px; align-items: stretch;">'
        + f'<div style="flex: 1.25; padding: 12px; border-radius: 26px; background: {CELL}; display: flex; align-items: center; justify-content: center; zoom: 1.12;">{resumen_figure()}</div>'
        + '<div style="flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-content: start;">'
        + "".join(
            f'<div style="padding: 16px; border-radius: 22px; background: {CELL}; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">{k}</span><b style="{DISPLAY} font-size: 28px; letter-spacing: -0.8px;">{v}</b><span style="font-size: 12px; font-weight: 700; color: {MUTED};">{s}</span></div>'
            for k, v, s in (
                ("GENERADO", "₲ 152,4 M", "en 11 meses"),
                ("COBRADO", "₲ 134,2 M", "88% de lo generado"),
                ("GUARDIAS", "142", "1.704 h trabajadas"),
                ("PROMEDIO", "₲ 13,9 M", "por mes"),
            )
        )
        + "</div></div>"
        + panel(
            "POR INSTITUCIÓN",
            bar_row(IPS, "IPS Ingavi", "₲ 64,8 M", 100, "68 guardias · ₲ 952.900 por guardia")
            + bar_row(MIG, "Sanatorio Migone", "₲ 49,7 M", 77, "46 guardias · ₲ 1.080.400 por guardia · la que mejor paga")
            + bar_row(CLI, "Hospital de Clínicas", "₲ 37,9 M", 58, "28 guardias · ₲ 1.353.500 por guardia"),
        ),
        panel(
            "DIURNAS Y NOCTURNAS",
            f'<span style="display: flex; height: 26px; border-radius: 13px; overflow: hidden; gap: 3px;"><span style="width: 62%; background: {SUN_SOFT};"></span><span style="flex: 1; background: {INK};"></span></span>'
            f'<div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; color: {INK2};"><span>88 diurnas · 62%</span><span>54 nocturnas · 38%</span></div>',
        )
        + panel(
            "MEJOR MES",
            f'<b style="{DISPLAY} font-size: 30px; letter-spacing: -0.8px;">Septiembre</b><span style="font-size: 13px; font-weight: 600; color: {MUTED};">16 guardias · ₲ 17.640.000</span>',
        )
        + panel(
            "ANTIGÜEDAD DE COBROS",
            "".join(
                f'<div style="display: flex; justify-content: space-between; font-size: 13.5px; font-weight: 700;"><span>{a}</span><b>{b}</b></div>'
                for a, b in (("Al día", "₲ 8.400.000"), ("1 a 30 días tarde", "₲ 1.980.000"), ("Más de 30 días", "₲ 0"))
            ),
        ),
    ),
    DESK,
)


def inst_row(col: str, light: str, name: str, sub: str) -> str:
    return (
        f'<div style="padding: 14px 16px; border-radius: 22px; background: {CELL}; display: flex; align-items: center; gap: 14px;">'
        f'<span style="width: 42px; height: 46px; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column;"><span style="flex: 1; background: {col};"></span><span style="flex: 1; background: {light};"></span></span>'
        f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 15.5px; font-weight: 800;">{name}</span><span style="font-size: 13px; font-weight: 600; color: {MUTED};">{sub}</span></div>{svg("fwd", 18, 2, MUTED)}</div>'
    )


S["49-escritorio-perfil"] = (
    "Escritorio · Perfil y ajustes",
    desk(
        "perfil",
        h1d("Perfil")
        + f'<div style="padding: 22px; border-radius: 28px; background: {INK}; color: {BG}; display: flex; align-items: center; gap: 20px;">'
        f'<span style="width: 76px; height: 76px; border-radius: 50%; background: {SUN}; color: {INK}; display: flex; align-items: center; justify-content: center; {DISPLAY} font-weight: 800; font-size: 28px;">LG</span>'
        f'<div style="flex: 1; display: flex; flex-direction: column; gap: 4px;"><span style="{DISPLAY} font-size: 30px; font-weight: 800; letter-spacing: -0.8px;">Dra. Laura Giménez</span>'
        f'<span style="font-size: 14px; font-weight: 600; color: #C9C3D6;">Clínica médica · Asunción · Reg. Prof. N.º 12.345 · CI 3.456.789</span></div>'
        f'<a href="40-editar-perfil.html" style="height: 42px; padding: 0 16px; border-radius: 21px; background: #2F2D45; color: {BG}; display: flex; align-items: center; gap: 8px; text-decoration: none; font-size: 13.5px; font-weight: 800;">{svg("edit", 16, 2.2)}Editar perfil</a></div>'
        + f'<div style="display: flex; align-items: center; justify-content: space-between; margin-top: 4px;"><h2 style="margin: 0; {DISPLAY} font-size: 22px; font-weight: 800;">Mis instituciones</h2>'
        f'<a href="41-nueva-institucion.html" style="height: 40px; padding: 0 16px; border-radius: 20px; background: {SUN}; color: {INK}; display: flex; align-items: center; gap: 6px; text-decoration: none; font-size: 13.5px; font-weight: 800;">{svg("plus", 16, 2.6)}Agregar</a></div>'
        + '<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;">'
        + inst_row(IPS, "#7FCDC2", "IPS Ingavi", "Paga el día 10 · desde ₲ 75.000/h")
        + inst_row(MIG, "#EA92B1", "Sanatorio Migone", "Paga el día 25 · desde ₲ 80.000/h")
        + inst_row(CLI, "#8FB0F5", "Hospital de Clínicas", "Paga el día 15 · desde ₲ 82.500/h")
        + f'<div style="padding: 14px 16px; border-radius: 22px; border: 2px dashed {DOT}; display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 14px; font-weight: 800; color: {MUTED};">{svg("plus", 18, 2.4)}Nueva institución</div>'
        + "</div>",
        panel(
            "APARIENCIA",
            f'<div style="display: flex; padding: 4px; border-radius: 18px; background: {SOFT};">'
            f'<span style="flex: 1; height: 36px; border-radius: 15px; background: {INK}; color: {BG}; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800;">Claro</span>'
            f'<span style="flex: 1; height: 36px; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800;">Oscuro</span>'
            f'<span style="flex: 1; height: 36px; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800;">Auto</span></div>',
        )
        + panel(
            "TUS DATOS",
            "".join(
                f'<a href="{h}" style="display: flex; align-items: center; gap: 12px; text-decoration: none; color: {INK}; font-size: 14px; font-weight: 700;">{svg(i, 19, 2)}<span style="flex: 1;">{t}</span>{svg("fwd", 16, 2, MUTED)}</a>'
                for i, t, h in (
                    ("doc", "Informe PDF del mes", "44-pdf-informe-institucion.html"),
                    ("box", "Copia de seguridad (JSON)", "42-copia-de-seguridad.html"),
                    ("refresh", "Papelera y conflictos", "39-conflicto-papelera.html"),
                )
            ),
        )
        + panel(
            "CUENTA",
            f'<span style="font-size: 14px; font-weight: 700;">laura.gimenez@correo.com</span>'
            f'<div style="display: flex; gap: 8px;"><a href="31-confirmar-cerrar-sesion.html" style="flex: 1; height: 40px; border-radius: 20px; background: {BAD_BG}; color: {BAD_INK}; display: flex; align-items: center; justify-content: center; text-decoration: none; font-size: 13px; font-weight: 800;">Cerrar sesión</a>'
            f'<a href="43-borrar-cuenta.html" style="flex: 1; height: 40px; border-radius: 20px; border: 1.5px solid {LINE}; color: {MUTED}; display: flex; align-items: center; justify-content: center; text-decoration: none; font-size: 13px; font-weight: 800;">Borrar cuenta</a></div>',
        ),
    ),
    DESK,
)

# 50 Registro como diálogo sobre el calendario ---------------------------------------
reg = (HTML / "03-registro-guardia.html").read_text(encoding="utf-8")
reg_inner = re.search(r'<div class="frame">(.*)</div>\s*</body>', reg, re.S).group(1)
S["50-escritorio-registro"] = (
    "Escritorio · Nueva guardia",
    '<div style="width: 1440px; height: 900px; position: relative; overflow: hidden;">'
    '<iframe src="15-escritorio.html" title="" aria-hidden="true" tabindex="-1" scrolling="no" style="position: absolute; left: 0; top: -24px; width: 1440px; height: 960px; border: 0; pointer-events: none;"></iframe>'
    '<div style="position: absolute; inset: 0; background: rgba(29, 27, 44, 0.45);"></div>'
    f'<div style="position: absolute; left: 50%; top: 28px; transform: translateX(-50%); border-radius: 32px; overflow: hidden; box-shadow: 0 24px 60px rgba(29,27,44,.35);">{reg_inner}</div></div>',
    DESK,
)

# 51 Lote en escritorio ---------------------------------------------------------------
rows = [
    ("mar 3", IPS, None, "Diurna · día hábil", "₲ 900.000"),
    ("mar 10", IPS, None, "Diurna · día hábil", "₲ 900.000"),
    ("jue 12", None, IPS, "Nocturna · día hábil", "₲ 1.080.000"),
    ("mar 17", IPS, None, "Diurna · día hábil", "₲ 900.000"),
    ("mar 24", IPS, None, "Diurna · día hábil", "₲ 900.000"),
    ("jue 26", None, IPS, "Nocturna · día hábil", "₲ 1.080.000"),
]
S["51-escritorio-lote"] = (
    "Escritorio · Lote",
    desk(
        "finanzas",
        f'<a href="47-escritorio-finanzas.html" style="align-self: flex-start; display: flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 800; color: {MUTED}; text-decoration: none;">{svg("back", 16, 2.4)}Guardias &amp; Finanzas</a>'
        + f'<div style="padding: 24px; border-radius: 28px; background: {CELL}; display: flex; flex-direction: column; gap: 12px;">'
        f'<div style="display: flex; align-items: center; justify-content: space-between;"><span style="display: flex; align-items: center; gap: 10px; font-size: 17px; font-weight: 800;"><span style="width: 16px; height: 16px; border-radius: 50%; background: {IPS};"></span>IPS Ingavi <span style="font-weight: 600; color: {MUTED};">· Noviembre 2026</span></span>{chip("pend")}</div>'
        f'<span style="{DISPLAY} font-size: 56px; font-weight: 800; letter-spacing: -2px; line-height: 1;">₲ 5.760.000</span>'
        f'<span style="font-size: 14px; font-weight: 700; color: {MUTED};">6 guardias · 72 h · vence el 10 dic (faltan 8 días)</span>'
        f'<div style="display: flex; height: 12px; border-radius: 6px; overflow: hidden; gap: 3px;"><span style="width: 62.5%; background: {SUN_SOFT};"></span><span style="flex: 1; background: {INK};"></span></div>'
        f'<div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; color: {INK2};"><span>4 diurnas · ₲ 3.600.000</span><span>2 nocturnas · ₲ 2.160.000</span></div></div>'
        + f'<h2 style="margin: 6px 0 0; font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">GUARDIAS DEL LOTE</h2>'
        + card("".join(guard_row(d, a, b, t, v, i == len(rows) - 1) for i, (d, a, b, t, v) in enumerate(rows)), "0"),
        panel(
            "ACCIONES",
            btn("Marcar cobrado", "ink", "27-confirmar-marcar-cobrado.html", "check", 52)
            + btn("Descargar informe PDF", "outline", "44-pdf-informe-institucion.html", "doc", 52)
            + btn("Compartir", "ghost", "#", "share", 52),
        )
        + panel(
            "TOTAL POR TARIFA",
            "".join(
                f'<div style="display: flex; justify-content: space-between; font-size: 13.5px; font-weight: 700;"><span>{a}</span><b>{b}</b></div>'
                for a, b in (("Diurna hábil · 48 h", "₲ 3.600.000"), ("Nocturna hábil · 24 h", "₲ 2.160.000"), ("Tarifas", "₲ 75.000 / ₲ 90.000 por h"))
            ),
        )
        + panel("COMPARADO CON OCTUBRE", f'<b style="{DISPLAY} font-size: 28px; color: #0B6B4A;">+ 18,5 %</b><span style="font-size: 13px; font-weight: 600; color: {MUTED};">₲ 900.000 más que en octubre (₲ 4.860.000)</span>'),
    ),
    DESK,
)


def _recal_row(day: str, mon: str, title: str, rate: str, old: str, new: str, last: bool = False) -> str:
    border = "" if last else f"border-bottom: 1px solid {LINE_SOFT};"
    return (
        f'<div style="min-height: 64px; padding: 8px 14px; display: flex; align-items: center; gap: 12px; {border} box-sizing: border-box;">'
        f'<span style="width: 46px; height: 48px; border-radius: 14px; background: {SOFT}; display: flex; flex-direction: column; '
        f'align-items: center; justify-content: center; flex-shrink: 0;">'
        f'<span style="font-size: 10px; font-weight: 800; letter-spacing: 0.8px; color: {MUTED};">{mon}</span>'
        f'<span style="{DISPLAY} font-size: 19px; font-weight: 800; line-height: 1;">{day}</span></span>'
        f'<span style="flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0px;">'
        f'<span style="font-size: 14.5px; font-weight: 800;">{title}</span>'
        f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Tarifa {rate}</span></span>'
        f'<span style="display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex-shrink: 0;">'
        f'<s style="font-size: 12px; font-weight: 700; color: {MUTED};">{old}</s>'
        f'<span style="font-size: 14.5px; font-weight: 800;">{new}</span></span></div>'
    )


# 56 Recalcular con las tarifas actuales: previa automática (no graba nada) y un botón para aplicar.
S["56-recalcular"] = (
    "Finanzas · Recalcular",
    phone(
        header("Recalcular", "04-guardias-finanzas.html")
        + card(
            f'<div style="padding: 16px; display: flex; flex-direction: column; gap: 12px;">'
            f'<span style="display: flex; flex-direction: column; gap: 2px;">'
            f'<span style="font-size: 15px; font-weight: 800;">Sanatorio Migone</span>'
            f'<span style="font-size: 12.5px; font-weight: 700; color: {MUTED};">Diciembre 2026 · 3 guardias cambian</span></span>'
            f'<span style="display: flex; align-items: flex-end; gap: 10px;">'
            f'<span style="display: flex; flex-direction: column; gap: 2px;">'
            f'<span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">AHORA</span>'
            f'<s style="font-size: 16px; font-weight: 800; color: {MUTED};">1.350.000 ₲</s></span>'
            + svg("fwd", 18, 2.4, MUTED, "margin-bottom: 4px;")
            + f'<span style="display: flex; flex-direction: column; gap: 2px;">'
            f'<span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {SOL_INK};">CON TARIFAS ACTUALES</span>'
            f'<span style="{DISPLAY} font-size: 30px; font-weight: 800; letter-spacing: -0.8px; line-height: 1;">1.620.000 ₲</span></span></span></div>',
            margin="14px 16px 0px",
        )
        + note(
            "Es una previa: no se graba nada hasta que toques <b>Aplicar recálculo</b>. Las guardias con importe manual o bloqueadas no cambian.",
            icon="info",
            margin="12px 16px 0px",
        )
        + eyebrow("CAMBIOS")
        + card(
            _recal_row("4", "DIC", "Diurna · Hábil", "450.000 → 540.000 ₲", "450.000 ₲", "540.000 ₲")
            + _recal_row("11", "DIC", "Nocturna · Hábil", "450.000 → 540.000 ₲", "450.000 ₲", "540.000 ₲")
            + _recal_row("18", "DIC", "Diurna · Sábado", "450.000 → 540.000 ₲", "450.000 ₲", "540.000 ₲", last=True)
        )
        + bottom(
            f'<p style="margin: 0px; text-align: center; font-size: 12.5px; font-weight: 700; color: {MUTED};">'
            "Se graba la tarifa nueva en 3 guardias y queda el historial.</p>"
            + btn("Aplicar recálculo", icon="check", h=56)
            + link("Cancelar"),
            22,
        ),
    ),
)


def _legacy_copy(icon: str, name: str, last: bool = False) -> str:
    border = "" if last else f"border-bottom: 1px solid {LINE_SOFT};"
    small = (
        "flex: 1; height: 44px; border-radius: 16px; font: 800 13px Manrope, sans-serif; display: flex; "
        "align-items: center; justify-content: center; gap: 6px;"
    )
    return (
        f'<div style="padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; {border}">'
        f'<span style="display: flex; align-items: center; gap: 12px;">'
        f'<span style="width: 40px; height: 40px; border-radius: 14px; background: {SOFT}; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">'
        f'{svg(icon, 20, 2)}</span><span style="font-size: 14.5px; font-weight: 800;">{name}</span></span>'
        f'<span style="display: flex; gap: 8px;">'
        f'<button style="{small} border: none; background: {INK}; color: {BG};">{svg("eye", 16, 2.2)}Revisar esta copia</button>'
        f'<button style="{small} border: 1.5px solid {LINE}; background: transparent; color: {INK};">{svg("download", 16, 2.2)}Descargar</button>'
        "</span></div>"
    )


_LEGACY_HEAD = (
    f'<h2 style="margin: 0px; {DISPLAY} font-size: 28px; font-weight: 800; letter-spacing: -0.8px; line-height: 1.1;">Datos de una versión anterior</h2>'
    f'<p style="margin: 0px; font-size: 13.5px; font-weight: 600; line-height: 1.5; color: {INK2};">Encontramos datos anteriores sin un titular identificado. '
    "Elegí la copia que te pertenece. Descargala para guardar todos sus registros, incluidos cambios pendientes y conflictos.</p>"
)

# 57 Datos de una versión anterior: hoja sobre el calendario con las copias encontradas.
S["57-datos-anteriores"] = (
    "Datos de una versión anterior",
    phone(
        behind("01-calendario.html")
        + sheet(
            _LEGACY_HEAD
            + note("Se importará a la cuenta <b>ana@correo.com</b>.", icon="user", margin="0px")
            + card(
                _legacy_copy("cloud", "Copia del navegador") + _legacy_copy("phone", "Copia de Android", last=True),
                margin="0px",
            )
            + link("Más tarde"),
            gap=12,
        ),
    ),
)

# 57b La copia elegida: lo que trae y el botón para importarla.
S["57b-datos-anteriores-revisar"] = (
    "Datos de una versión anterior · Revisar copia",
    phone(
        behind("01-calendario.html")
        + sheet(
            _LEGACY_HEAD
            + card(
                f'<div style="padding: 14px; display: flex; flex-direction: column; gap: 6px;">'
                f'<span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">COPIA DEL NAVEGADOR</span>'
                f'<span style="font-size: 15px; font-weight: 800;">Ana · Sanatorio Migone, IPS</span>'
                f'<span style="font-size: 12.5px; font-weight: 700; color: {MUTED};">2 instituciones · 38 guardias · 6 cobros</span></div>',
                margin="0px",
            )
            + note(
                "Al confirmar, se combinan los registros. Si hay IDs repetidos, se reemplazan los registros actuales.",
                icon="info",
                margin="0px",
            )
            + btn("Confirmar importación", icon="check", h=56)
            + link("Más tarde"),
            gap=12,
        ),
    ),
)


# 58 Registro · tipo de guardia ----------------------------------------------------------
def _segmented(options: list[str], active: str) -> str:
    cells = "".join(
        f'<span style="min-height: 38px; border-radius: 14px; display: flex; align-items: center; justify-content: center; '
        f'font-size: 12.5px; font-weight: {800 if o == active else 700}; '
        f'background: {INK if o == active else "transparent"}; color: {BG if o == active else INK};">{o}</span>'
        for o in options
    )
    return (
        f'<div style="display: grid; grid-template-columns: repeat({len(options)}, minmax(0px, 1fr)); padding: 4px; gap: 4px; '
        f'border-radius: 18px; background: {SOFT};">{cells}</div>'
    )


S["58-registro-tipo-cobertura"] = (
    "Registro · Tipo de guardia (cobertura)",
    phone(
        '<header style="display: flex; align-items: center; justify-content: space-between; padding: 16px 16px 0px;">'
        f'{round_btn("close", "Cerrar", "01-calendario.html")}'
        f'<h1 style="margin: 0px; {DISPLAY} font-size: 20px; font-weight: 800; letter-spacing: -0.3px;">Nueva guardia</h1>'
        '<span style="width: 44px;"></span></header>'
        + eyebrow("INSTITUCIÓN", "18px 16px 8px")
        + '<div style="display: flex; gap: 8px; padding: 0px 16px;">'
        f'<span style="height: 38px; padding: 0px 14px; border-radius: 19px; background: {IPS}; color: #FFFFFF; display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 800;">'
        '<span style="width: 8px; height: 8px; border-radius: 50%; background: #FFFFFF;"></span>IPS Ingavi</span>'
        f'<span style="height: 38px; padding: 0px 14px; border-radius: 19px; border: 1.5px solid {LINE}; display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700;">'
        f'<span style="width: 8px; height: 8px; border-radius: 50%; background: {MIG};"></span>Migone</span></div>'
        + eyebrow("TIPO DE GUARDIA", "18px 16px 8px")
        + '<div style="padding: 0px 16px; display: flex; flex-direction: column; gap: 12px;">'
        + _segmented(["Regular", "Esporádica", "Cobertura"], "Cobertura")
        + field("A QUIÉN CUBRÍS", placeholder="Ej.: Dra. Vera", focus=True)
        + field("INSTITUCIÓN DE LA TARIFA", "Misma institución (IPS Ingavi)", suffix=svg("fwd", 16, 2.4, style="transform: rotate(90deg);"))
        + "</div>"
        + eyebrow("FERIADO", "18px 16px 8px")
        + f'<div style="padding: 0px 16px;">{_segmented(["Automático", "Feriado", "No es feriado"], "Automático")}</div>'
        + bottom(
            btn("Guardar guardia", "ink", "01-calendario.html", "check")
        ),
    ),
)
