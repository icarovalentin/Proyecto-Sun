"""Avisos (25-26), confirmaciones (27-31), vacíos (32-35) y errores/conexión (36-39)."""

from sol import *  # noqa: F403
from screens_a import day_pill, jornada, mini_cell, kv

S = {}


def registro_top(amount: str, sub: str, ring: str = IPS) -> str:
    """Encabezado compacto de Nueva guardia (mismo relojito de 03, en chico)."""
    return (
        header("Nueva guardia", "01-calendario.html", icon="close")
        + f'<section style="margin: 14px 16px 0px; padding: 16px 18px; border-radius: 28px; background: {CELL}; display: flex; align-items: center; gap: 16px;">'
        f'<svg width="76" height="76" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="34" fill="none" stroke="{SOFT}" stroke-width="10"/>'
        f'<circle cx="42" cy="42" r="34" fill="none" stroke="{ring}" stroke-width="10" stroke-dasharray="106.8 213.6" transform="rotate(90 42 42)" stroke-linecap="round"/>'
        f'<text x="42" y="48" text-anchor="middle" font-family="Bricolage Grotesque" font-weight="800" font-size="18" fill="{INK}">12 h</text></svg>'
        f'<div style="display: flex; flex-direction: column; gap: 3px;"><span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">VAS A GENERAR</span>'
        f'<span style="{DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1.2px; line-height: 1;">{amount}</span>'
        f'<span style="font-size: 12.5px; font-weight: 700; color: {MUTED};">{sub}</span></div></section>'
    )


def inst_chips(active: str) -> str:
    out = []
    for name, col in (("IPS Ingavi", IPS), ("Migone", MIG), ("Clínicas", CLI)):
        if name == active:
            out.append(
                f'<button style="height: 38px; padding: 0px 14px; border-radius: 19px; border: none; background: {col}; color: #FFFFFF; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 7px;"><span style="width: 8px; height: 8px; border-radius: 50%; background: #FFFFFF;"></span>{name}</button>'
            )
        else:
            out.append(
                f'<button style="height: 38px; padding: 0px 14px; border-radius: 19px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 7px;"><span style="width: 8px; height: 8px; border-radius: 50%; background: {col};"></span>{name}</button>'
            )
    return (
        '<section style="padding: 16px 16px 0px; display: flex; flex-direction: column; gap: 8px;">'
        + label("INSTITUCIÓN")
        + f'<div style="display: flex; gap: 8px;">{"".join(out)}</div></section>'
    )


# 25 Aviso suave (ámbar): mismo día sin superposición ----------------------------------
S["25-registro-aviso-mismo-dia"] = (
    "Registro · Aviso del mismo día",
    phone(
        registro_top("₲ 1.320.000", "12 h × ₲ 110.000 · nocturna, sábado")
        + banner(
            "amb",
            "Ya tenés una guardia ese día",
            "Diurna en <b>IPS Ingavi</b> el sáb 5 dic, de 07:00 a 19:00. No se superponen: si encadenás 24 h, está bien.",
            icon="info",
        )
        + inst_chips("Clínicas")
        + '<section style="padding: 16px 16px 0px; display: flex; flex-direction: column; gap: 8px;">'
        + label("FECHA · DICIEMBRE")
        + '<div style="display: flex; gap: 6px;">'
        + day_pill("LU", "30") + day_pill("MA", "1") + day_pill("MI", "2") + day_pill("JU", "3") + day_pill("VI", "4")
        + day_pill("SÁ", "5", True) + day_pill("DO", "6")
        + "</div></section>"
        + '<section style="padding: 16px 16px 0px; display: flex; flex-direction: column; gap: 8px;">'
        + label("JORNADA")
        + '<div style="display: flex; gap: 10px;">'
        + jornada("sun", "Diurna", "07:00 → 19:00", False)
        + jornada("moon", "Nocturna", "19:00 → 07:00", True)
        + "</div>"
        + f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Tarifa automática: sábado, fin de semana · Hospital de Clínicas</span></section>'
        + f'<div style="position: absolute; left: 16px; right: 16px; bottom: 22px;">'
        f'<a href="01-calendario.html" style="height: 58px; border-radius: 22px; background: {INK}; color: {BG}; display: flex; align-items: center; justify-content: space-between; padding: 0px 22px; text-decoration: none; font-weight: 800; font-size: 16px;">'
        f'Guardar guardia<span style="{DISPLAY} color: {SUN_SOFT}; font-size: 17px;">₲ 1.320.000</span></a></div>',
    ),
)


# 26 Deshacer al mover ----------------------------------------------------------------
S["26-calendario-deshacer-mover"] = (
    "Calendario · Deshacer al mover",
    phone(
        '<iframe src="01-calendario.html" title="" aria-hidden="true" tabindex="-1" scrolling="no" style="position: absolute; left: 0px; top: -24px; width: 390px; height: 900px; border: 0px; pointer-events: none;"></iframe>'
        # guardia "levantada" mientras se arrastra (del jue 3 al vie 4)
        + f'<div style="position: absolute; left: 228px; top: 318px; width: 52px; height: 70px; border-radius: 12px; border: 2px dashed {MIG}; background: rgba(214,51,108,.08); box-sizing: border-box;"></div>'
        + toast("Nocturna de Migone movida al <b>vie 4 dic</b> · ₲ 1.080.000", "Deshacer", 168, "check"),
    ),
)


# 27 Marcar cobrado -------------------------------------------------------------------
S["27-confirmar-marcar-cobrado"] = (
    "Confirmar · Marcar cobrado",
    phone(
        behind("06-lote-detalle.html")
        + sheet(
            f'<div style="display: flex; align-items: center; gap: 10px;"><span style="width: 14px; height: 14px; border-radius: 50%; background: {IPS};"></span>'
            f'<span style="font-size: 15px; font-weight: 800;">IPS Ingavi <span style="font-weight: 600; color: {MUTED};">· Noviembre</span></span></div>'
            f'<h2 style="margin: 0; {DISPLAY} font-size: 28px; font-weight: 800; letter-spacing: -0.8px; line-height: 1.1;">¿Te pagaron este lote?</h2>'
            + '<div style="display: flex; gap: 10px;">'
            + '<div style="flex: 1;">' + field("FECHA DE COBRO", "hoy, 2 dic") + "</div>"
            + '<div style="flex: 1.2;">' + field("MONTO RECIBIDO", "5.760.000", prefix="₲") + "</div></div>"
            + f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Si te pagaron otro monto, cambialo: la diferencia queda anotada.</span>'
            + note("Las 6 guardias de este lote quedan <b>bloqueadas</b> para que no cambien tus números. Podés desmarcarlo después.", "lock", margin="0px")
            + btn("Marcar cobrado", "ink", "06b-lote-detalle-cobrado.html", "check")
            + link("Cancelar", "06-lote-detalle.html"),
            12,
        ),
    ),
)

# 28 Desmarcar cobro ------------------------------------------------------------------
S["28-confirmar-desmarcar-cobro"] = (
    "Confirmar · Desmarcar cobro",
    phone(
        behind("06b-lote-detalle-cobrado.html")
        + dialog(
            "lock",
            "amb",
            "¿Desmarcar el cobro?",
            "El lote de <b>IPS Ingavi · noviembre</b> vuelve a pendiente y sus 6 guardias se pueden editar otra vez. "
            "Se borra el registro del cobro del 9 dic.",
            btn("Desmarcar cobro", "ink", "06-lote-detalle.html", h=54) + btn("Mantener cobrado", "ghost", "06b-lote-detalle-cobrado.html", h=54),
        ),
    ),
)

# 29 Eliminar guardia -----------------------------------------------------------------
S["29-confirmar-eliminar-guardia"] = (
    "Confirmar · Eliminar guardia",
    phone(
        behind("21-guardia-detalle.html")
        + dialog(
            "trash",
            "bad",
            "¿Eliminar esta guardia?",
            "Nocturna en <b>Sanatorio Migone</b> el jue 3 dic · ₲ 1.080.000. Sale del calendario y de los totales.",
            btn("Eliminar guardia", "bad", "01-calendario.html", h=54) + btn("Cancelar", "ghost", "21-guardia-detalle.html", h=54),
            f'<span style="font-size: 12.5px; font-weight: 700; color: {MUTED};">Después vas a tener unos segundos para deshacer.</span>',
        ),
    ),
)

# 30 Eliminar institución -------------------------------------------------------------
S["30-confirmar-eliminar-institucion"] = (
    "Confirmar · Eliminar institución",
    phone(
        behind("09-editar-institucion.html")
        + dialog(
            "trash",
            "bad",
            "¿Eliminar IPS Ingavi?",
            "Tiene <b>48 guardias</b> registradas (₲ 41.400.000). Si la eliminás, esas guardias también se borran de tu calendario, "
            "tus lotes y tu resumen.",
            btn("Eliminar con sus 48 guardias", "bad", "08-perfil.html", h=54) + btn("Cancelar", "ghost", "09-editar-institucion.html", h=54),
            card(
                f'<div style="padding: 12px 14px; display: flex; gap: 10px; align-items: center; font-size: 13px; font-weight: 700;">'
                f'{svg("download", 18, 2, INK)}<span style="flex: 1;">Antes, guardá una copia de seguridad</span>{svg("fwd", 16, 2, MUTED)}</div>',
                "0px",
                r=16,
                extra=f"border: 1.5px solid {LINE};",
            ),
        ),
    ),
)

# 31 Cerrar sesión --------------------------------------------------------------------
S["31-confirmar-cerrar-sesion"] = (
    "Confirmar · Cerrar sesión",
    phone(
        behind("10-ajustes.html")
        + sheet(
            f'<h2 style="margin: 4px 0 0; {DISPLAY} font-size: 28px; font-weight: 800; letter-spacing: -0.8px;">¿Cerrar sesión?</h2>'
            f'<p style="margin: 0; font-size: 14px; font-weight: 600; line-height: 1.5; color: {INK2};">Tus guardias están en la nube: '
            "las vas a ver de nuevo cuando entres con <b>laura.gimenez@correo.com</b>. En este dispositivo se borran.</p>"
            + banner("amb", "", "Hay <b>2 cambios</b> sin subir. Esperá a tener conexión o se pierden.", icon="cloud_off", margin="0px")
            + btn("Cerrar sesión", "badsoft", "16-cuenta-entrar.html", "logout")
            + link("Cancelar", "10-ajustes.html"),
            12,
        ),
    ),
)


# Vacíos ------------------------------------------------------------------------------
def empty_art(kind: str) -> str:
    if kind == "cal":
        cells = "".join(mini_cell(str(i), today=(i == 2)) for i in range(1, 8))
        return (
            f'<div style="width: 250px; padding: 14px; border-radius: 24px; background: {CELL}; display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; transform: rotate(-3deg);">{cells}</div>'
        )
    if kind == "fin":
        return (
            f'<svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true"><circle cx="75" cy="75" r="56" fill="none" stroke="{SOFT}" stroke-width="22"/>'
            f'<circle cx="75" cy="75" r="56" fill="none" stroke="{LINE}" stroke-width="22" stroke-dasharray="4 10"/>'
            f'<text x="75" y="84" text-anchor="middle" font-family="Bricolage Grotesque" font-weight="800" font-size="30" fill="{DOT}">₲ 0</text></svg>'
        )
    if kind == "res":
        rays = "".join(
            f'<rect x="73" y="6" width="4" height="{10 + (i % 3) * 6}" rx="2" fill="{LINE}" transform="rotate({i * 30} 75 75)"/>' for i in range(12)
        )
        return f'<svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">{rays}<circle cx="75" cy="75" r="36" fill="{SOFT}"/><path d="M55 70 Q75 98 95 70 Q75 88 55 70 Z" fill="{DOT}"/></svg>'
    return (
        f'<div style="display: flex; gap: 8px;">{split(SOFT, None, 52, 64, 14)}{split(None, SOFT, 52, 64, 14)}'
        f'<span style="width: 52px; height: 64px; border-radius: 14px; border: 2px dashed {DOT}; display: flex; align-items: center; justify-content: center; color: {MUTED};">{svg("plus", 22, 2.4)}</span></div>'
    )


def empty(art: str, h: str, p: str, cta: str, href: str, top: int = 0) -> str:
    return (
        f'<section style="padding: {top}px 30px 0px; display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center;">'
        f'<div style="height: 170px; display: flex; align-items: center; justify-content: center;">{empty_art(art)}</div>'
        f'<h2 style="margin: 0; {DISPLAY} font-size: 26px; font-weight: 800; letter-spacing: -0.8px; line-height: 1.1;">{h}</h2>'
        f'<p style="margin: 0; font-size: 14px; font-weight: 600; line-height: 1.5; color: {INK2};">{p}</p>'
        f'<div style="width: 100%; margin-top: 6px;">{cta and btn(cta, "sun", href, "plus", 56)}</div></section>'
    )


cal_head = (
    f'<header style="display: flex; align-items: center; justify-content: space-between; padding: 18px 20px 0px;">'
    f'<div style="display: flex; align-items: center; gap: 10px;">{logo()}<span style="{DISPLAY} font-weight: 800; font-size: 22px; letter-spacing: -0.5px;">Sun</span></div>'
    f'<button style="height: 36px; padding: 0px 14px; border-radius: 18px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 700 13px Manrope, sans-serif;">Hoy</button></header>'
    f'<section style="padding: 14px 20px 0px;"><h1 style="margin: 0px; {DISPLAY} font-weight: 800; font-size: 38px; line-height: 1; letter-spacing: -1.2px;">Diciembre <span style="font-weight: 400; color: {MUTED};">2026</span></h1>'
    f'<p style="margin: 8px 0px 0px; font-size: 13.5px; color: {MUTED}; font-weight: 600;">Sin guardias este mes</p></section>'
)

S["32-vacio-calendario"] = (
    "Vacío · Calendario",
    phone(
        cal_head
        + empty(
            "cal",
            "Tu mes está libre",
            "Tocá un día del calendario para cargar tu primera guardia. Sun calcula cuánto vas a cobrar.",
            "Cargar guardia",
            "03-registro-guardia.html",
            40,
        )
        + nav("calendario"),
    ),
)

fin_head = (
    f'<header style="padding: 22px 20px 0px;"><h1 style="margin: 0; {DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1.1px;">Guardias &amp; Finanzas</h1></header>'
    f'<div style="display: flex; justify-content: space-between; align-items: center; padding: 14px 20px 0px;">'
    f'<div style="display: flex; padding: 4px; border-radius: 22px; background: {SOFT};">'
    f'<span style="height: 34px; padding: 0 16px; border-radius: 17px; background: {INK}; color: {BG}; display: flex; align-items: center; font-size: 13px; font-weight: 800;">Finanzas</span>'
    f'<span style="height: 34px; padding: 0 16px; display: flex; align-items: center; font-size: 13px; font-weight: 800;">Guardias</span></div>'
    f'<span style="height: 40px; padding: 0 14px; border-radius: 20px; border: 1.5px solid {LINE}; display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 800;">Noviembre {svg("fwd", 14, 2.4, INK, "transform: rotate(90deg);")}</span></div>'
)
S["33-vacio-finanzas"] = (
    "Vacío · Finanzas",
    phone(
        fin_head
        + empty(
            "fin",
            "Todavía no hay nada que cobrar",
            "Cuando cargues guardias, acá vas a ver cuánto te debe cada institución, cuándo vence y qué ya cobraste.",
            "Cargar guardia",
            "03-registro-guardia.html",
            40,
        )
        + nav("finanzas"),
    ),
)

S["34-vacio-resumen"] = (
    "Vacío · Resumen",
    phone(
        f'<header style="padding: 22px 20px 0px; display: flex; justify-content: space-between; align-items: center;"><h1 style="margin: 0; {DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1.1px;">Resumen</h1>'
        f'<span style="height: 40px; padding: 0 14px; border-radius: 20px; border: 1.5px solid {LINE}; display: flex; align-items: center; font-size: 13px; font-weight: 800;">2026</span></header>'
        + empty(
            "res",
            "Tu sol del año se arma solo",
            "Cada mes con guardias suma un rayo. Con tu primer mes ya vas a ver lo generado, lo cobrado y qué institución paga mejor.",
            "Cargar guardia",
            "03-registro-guardia.html",
            50,
        )
        + nav("resumen"),
    ),
)

S["35-vacio-perfil"] = (
    "Vacío · Perfil sin instituciones",
    phone(
        f'<header style="padding: 18px 20px 0px; display: flex; justify-content: space-between; align-items: center;"><h1 style="margin: 0; {DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1.1px;">Perfil</h1>'
        f'{round_btn("gear", "Ajustes", "10-ajustes.html")}</header>'
        + f'<section style="margin: 14px 16px 0; padding: 18px; border-radius: 28px; background: {INK}; color: {BG}; display: flex; align-items: center; gap: 14px;">'
        f'<span style="width: 60px; height: 60px; border-radius: 50%; background: {SUN}; color: {INK}; display: flex; align-items: center; justify-content: center; {DISPLAY} font-weight: 800; font-size: 22px;">LG</span>'
        f'<div style="display: flex; flex-direction: column; gap: 2px;"><span style="{DISPLAY} font-size: 22px; font-weight: 800;">Dra. Laura Giménez</span>'
        f'<span style="font-size: 13px; font-weight: 600; color: #C9C3D6;">Paraguay · ₲ PYG</span></div></section>'
        + empty(
            "perfil",
            "Sumá dónde trabajás",
            "Cargá cada institución con su color, sus tarifas y su día de pago. Así Sun sabe cuánto vale cada guardia.",
            "Agregar institución",
            "41-nueva-institucion.html",
            10,
        )
        + nav("perfil"),
    ),
)


# Errores y conexión ------------------------------------------------------------------
def cal_frame_with(top_banner: str) -> str:
    """Calendario de referencia con una franja arriba (sin internet / sync)."""
    return (
        '<iframe src="01-calendario.html" title="" aria-hidden="true" tabindex="-1" scrolling="no" style="position: absolute; left: 0px; top: 30px; width: 390px; height: 900px; border: 0px; pointer-events: none;"></iframe>'
        + top_banner
    )


S["36-sin-conexion"] = (
    "Conexión · Sin internet",
    phone(
        '<iframe src="01-calendario.html" title="" aria-hidden="true" tabindex="-1" scrolling="no" style="position: absolute; left: 0px; top: -24px; width: 390px; height: 900px; border: 0px; pointer-events: none;"></iframe>'
        + f'<span style="position: absolute; left: 112px; top: 22px; height: 28px; padding: 0 10px; border-radius: 14px; background: {INK}; color: {SUN_SOFT}; display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 800;">{svg("wifi_off", 14, 2.4)}Sin conexión</span>'
        + toast("Sin internet. Seguís trabajando: <b>3 cambios</b> se suben solos cuando vuelva la conexión.", "", 168, "cloud_off"),
    ),
)

S["37-error-sincronizacion"] = (
    "Conexión · Falla de sincronización",
    phone(
        header("Ajustes", "08-perfil.html", big=True)
        + eyebrow("TUS DATOS", "18px 20px 8px")
        + card(
            f'<div style="padding: 14px 16px; display: flex; gap: 14px; align-items: center; border-bottom: 1px solid {LINE_SOFT};">'
            f'<span style="width: 34px; height: 34px; border-radius: 50%; background: {BAD_BG}; color: {BAD_ICON}; display: flex; align-items: center; justify-content: center;">{svg("cloud_off", 18, 2.2)}</span>'
            f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 15px; font-weight: 700;">No se pudo sincronizar</span>'
            f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Último intento hace 5 min · 3 cambios sin subir</span></div></div>'
            f'<div style="padding: 12px 16px 14px; display: flex; flex-direction: column; gap: 10px;">'
            f'<span style="font-size: 13px; font-weight: 600; line-height: 1.45; color: {INK2};">Tus guardias están a salvo en este dispositivo. Sun vuelve a intentar solo cada vez que hay conexión.</span>'
            f'<div style="display: flex; gap: 8px;"><button style="height: 40px; padding: 0 16px; border-radius: 20px; border: none; background: {INK}; color: {BG}; font: 800 13px Manrope, sans-serif; display: flex; align-items: center; gap: 6px;">{svg("refresh", 16, 2.4)}Reintentar ahora</button>'
            f'<button style="height: 40px; padding: 0 16px; border-radius: 20px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif;">Ver detalle</button></div></div>',
        )
        + eyebrow("CAMBIOS SIN SUBIR")
        + card(
            row("Nocturna · Migone · jue 3 dic", "Nueva · hace 12 min", minh=58)
            + row("Diurna · IPS Ingavi · sáb 5 dic", "Editada · hace 8 min", minh=58)
            + row("IPS Ingavi · tarifas", "Editada · hace 6 min", last=True, minh=58)
        )
        + note("Si el error sigue, revisá que la fecha y la hora del celular estén bien.", "info", margin="14px 16px 0px"),
    ),
)


def skel(w: str, h: int, r: int = 10, mt: int = 0) -> str:
    return f'<span style="display: block; width: {w}; height: {h}px; border-radius: {r}px; background: {SOFT}; margin-top: {mt}px;"></span>'


skel_cells = "".join(
    f'<span style="height: 64px; border-radius: 12px; background: {CELL if i % 3 else SOFT}; border: 1.5px solid {LINE_SOFT}; box-sizing: border-box;"></span>'
    for i in range(35)
)
S["38-cargando"] = (
    "Conexión · Cargando",
    phone(
        f'<header style="display: flex; align-items: center; justify-content: space-between; padding: 18px 20px 0px;">'
        f'<div style="display: flex; align-items: center; gap: 10px;">{logo()}<span style="{DISPLAY} font-weight: 800; font-size: 22px; letter-spacing: -0.5px;">Sun</span></div>'
        f'<span style="display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; color: {MUTED};">{svg("refresh", 14, 2.4)}Cargando tus guardias…</span></header>'
        + '<section style="padding: 18px 20px 0px;">'
        + skel("62%", 36)
        + skel("40%", 14, 7, 12)
        + "</section>"
        + f'<div style="margin: 16px 10px 0; height: 88px; border-radius: 26px; background: {SOFT};"></div>'
        + f'<div style="margin: 18px 4px 0; display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px;">{skel_cells}</div>'
        + nav("calendario"),
    ),
)

S["39-conflicto-papelera"] = (
    "Conexión · Conflicto y papelera",
    phone(
        header("Papelera", "10-ajustes.html")
        + banner(
            "amb",
            "Editaste esta guardia en dos dispositivos",
            "Quedó la versión más nueva (de la compu, hace 3 min). La otra está guardada abajo por si la necesitás.",
            icon="refresh",
        )
        + eyebrow("QUEDÓ ESTA")
        + card(
            f'<div style="padding: 14px; display: flex; gap: 12px; align-items: center;">{split(None, MIG, 34, 42, 9)}'
            f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 14.5px; font-weight: 800;">Migone · jue 3 dic</span>'
            f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Nocturna · valor manual · compu, 22:41</span></div>'
            f'<b style="{DISPLAY} font-size: 15px;">₲ 1.200.000</b></div>'
        )
        + eyebrow("VERSIÓN GUARDADA EN LA PAPELERA")
        + card(
            f'<div style="padding: 14px; display: flex; gap: 12px; align-items: center; border-bottom: 1px solid {LINE_SOFT};">{split(None, MIG, 34, 42, 9)}'
            f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 14.5px; font-weight: 800;">Migone · jue 3 dic</span>'
            f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Nocturna · sugerido · celular, 22:38</span></div>'
            f'<b style="{DISPLAY} font-size: 15px; color: {MUTED};">₲ 1.080.000</b></div>'
            f'<div style="padding: 10px 14px; display: flex; gap: 8px;"><button style="flex: 1; height: 42px; border-radius: 18px; border: none; background: {INK}; color: {BG}; font: 800 13px Manrope, sans-serif;">Usar esta versión</button>'
            f'<button style="flex: 1; height: 42px; border-radius: 18px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif;">Descartar</button></div>'
        )
        + eyebrow("ELIMINADAS (30 DÍAS)")
        + card(
            f'<div style="padding: 12px 14px; display: flex; gap: 12px; align-items: center;">{split(IPS, None, 34, 42, 9)}'
            f'<div style="flex: 1; display: flex; flex-direction: column; gap: 2px;"><span style="font-size: 14.5px; font-weight: 800;">IPS Ingavi · mar 1 dic</span>'
            f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Diurna · eliminada hace 2 días</span></div>'
            f'<button style="height: 36px; padding: 0 14px; border-radius: 18px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 12.5px Manrope, sans-serif;">Restaurar</button></div>'
        ),
    ),
)

# 52 Aviso de conflicto -----------------------------------------------------------------
# Cuando la sincronización guarda una versión en la Papelera, el calendario lo avisa con
# el mismo toast de 26/36; "Ver" abre la Papelera (39).
S["52-calendario-aviso-conflicto"] = (
    "Conexión · Aviso de conflicto",
    phone(
        '<iframe src="01-calendario.html" title="" aria-hidden="true" tabindex="-1" scrolling="no" style="position: absolute; left: 0px; top: -24px; width: 390px; height: 900px; border: 0px; pointer-events: none;"></iframe>'
        + toast(
            "Editaste la nocturna de Migone del <b>jue 3 dic</b> en dos dispositivos. Quedó la más nueva; la otra está en la Papelera.",
            "Ver",
            168,
            "refresh",
        ),
    ),
)


def _diff(text: str) -> str:
    """Campo que cambió entre las dos versiones: fondo ámbar suave."""
    return f'<span style="padding: 1px 6px; border-radius: 7px; background: {AMB_BG}; color: {AMB_INK}; font-weight: 800;">{text}</span>'


def _version(time_range: str, amount_kind: str, who: str, amount: str, muted: bool) -> str:
    color = MUTED if muted else INK
    return (
        f'<div style="padding: 14px; display: flex; gap: 12px; align-items: center;">{split(None, MIG, 34, 42, 9)}'
        f'<div style="flex: 1; display: flex; flex-direction: column; gap: 3px;"><span style="font-size: 14.5px; font-weight: 800;">Migone · jue 3 dic</span>'
        f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">Nocturna · {time_range}</span>'
        f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">{amount_kind} · {who}</span></div>'
        f'<b style="{DISPLAY} font-size: 15px; color: {color};">{amount}</b></div>'
    )


S["53-conflicto-cambios"] = (
    "Conexión · Conflicto: qué cambió",
    phone(
        header("Papelera", "10-ajustes.html")
        + banner(
            "amb",
            "Editaste esta guardia en dos dispositivos",
            "Cambiaron el horario y el valor. Quedó la versión de la compu (hace 3 min); la otra está abajo por si la necesitás.",
            icon="refresh",
        )
        + eyebrow("QUEDÓ ESTA")
        + card(_version(_diff("19:00 – 07:00"), _diff("valor manual"), "compu, 22:41", "₲ 1.200.000", False))
        + eyebrow("VERSIÓN GUARDADA EN LA PAPELERA")
        + card(
            _version(_diff("18:00 – 06:00"), _diff("sugerido"), "celular, 22:38", "₲ 1.080.000", True).replace(
                'align-items: center;">', f'align-items: center; border-bottom: 1px solid {LINE_SOFT};">', 1
            )
            + f'<div style="padding: 10px 14px; display: flex; gap: 8px;"><button style="flex: 1; height: 42px; border-radius: 18px; border: none; background: {INK}; color: {BG}; font: 800 13px Manrope, sans-serif;">Usar esta versión</button>'
            f'<button style="flex: 1; height: 42px; border-radius: 18px; border: 1.5px solid {LINE}; background: transparent; color: {INK}; font: 800 13px Manrope, sans-serif;">Descartar</button></div>'
        )
        + f'<p style="margin: 10px 24px 0px; font-size: 12px; font-weight: 600; color: {MUTED};">Marcado en ámbar: lo que es distinto entre las dos versiones.</p>',
    ),
)


# 54 Feriados -----------------------------------------------------------------------------
# Tela propia, desde Ajustes (fila "Feriados" en PAÍS Y MONEDA). La lista del año marca
# las guardias nuevas como Feriado; las ya guardadas no cambian. Tocar una fila abre 54b.
def _hol_row(day: str, mon: str, name: str, kind: str, nxt: bool = False, last: bool = False) -> str:
    tile_bg, tile_fg, mon_fg = (SUN, "#FFFFFF", "#FFFFFF") if nxt else (SOFT, INK, MUTED)
    sub = f'<b style="color: {SOL_INK};">Próximo</b> · {kind}' if nxt else kind
    border = "" if last else f"border-bottom: 1px solid {LINE_SOFT};"
    return (
        f'<div style="min-height: 64px; padding: 8px 14px; display: flex; align-items: center; gap: 12px; {border} box-sizing: border-box;">'
        f'<span style="width: 46px; height: 48px; border-radius: 14px; background: {tile_bg}; color: {tile_fg}; display: flex; '
        f'flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0;">'
        f'<span style="font-size: 10px; font-weight: 800; letter-spacing: 0.8px; color: {mon_fg};">{mon}</span>'
        f'<span style="{DISPLAY} font-size: 19px; font-weight: 800; line-height: 1;">{day}</span></span>'
        f'<span style="flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0px;">'
        f'<span style="font-size: 14.5px; font-weight: 800;">{name}</span>'
        f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">{sub}</span></span>'
        f'{svg("fwd", 18, 2, MUTED, "flex-shrink: 0;")}</div>'
    )


S["54-ajustes-feriados"] = (
    "Ajustes · Feriados",
    phone(
        header("Feriados", "10-ajustes.html")
        + card(
            f'<div style="padding: 12px; display: flex; align-items: center; gap: 10px;">'
            + round_btn("back", "Año anterior")
            + f'<div style="flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px;">'
            f'<span style="{DISPLAY} font-size: 38px; font-weight: 800; letter-spacing: -1.2px; line-height: 1;">2026</span>'
            f'<span style="font-size: 12.5px; font-weight: 700; color: {MUTED};">Paraguay · 12 feriados</span></div>'
            + round_btn("fwd", "Año siguiente")
            + "</div>",
            margin="14px 16px 0px",
        )
        + note(
            "Las guardias nuevas en estos días se pagan como <b>Feriado</b>. Las que ya guardaste mantienen su importe.",
            icon="info",
            margin="12px 16px 0px",
        )
        + eyebrow("LISTA DEL AÑO")
        + card(
            _hol_row("12", "JUN", "Paz del Chaco", "Fijo")
            + _hol_row("15", "AGO", "Fundación de Asunción", "Fijo")
            + _hol_row("29", "SEP", "Victoria de Boquerón", "Fijo")
            + _hol_row("8", "DIC", "Virgen de Caacupé", "Fijo")
            + _hol_row("25", "DIC", "Navidad", "Fijo", nxt=True, last=True),
        )
        + f'<button style="margin: 10px 16px 0px; width: calc(100% - 32px); height: 52px; border-radius: 18px; border: 2px dashed {DOT}; '
        f'background: transparent; color: {INK}; font: 800 14px Manrope, sans-serif; display: flex; align-items: center; justify-content: center; gap: 8px;">'
        f'{svg("plus", 18, 2.4)}Agregar feriado</button>'
        + bottom(btn("Guardar feriados", icon="check", h=56), 26),
    ),
)

# 54b Editar un feriado: hoja sobre 54. "Listo" cambia la lista; se guarda con el botón de 54.
S["54b-feriado-editar"] = (
    "Ajustes · Editar feriado",
    phone(
        behind("54-ajustes-feriados.html")
        + sheet(
            f'<h2 style="margin: 0px; {DISPLAY} font-size: 28px; font-weight: 800; letter-spacing: -0.8px; line-height: 1.1;">Editar feriado</h2>'
            + field("FECHA", "mar 8 dic")
            + field("NOMBRE", "Virgen de Caacupé", focus=True)
            + btn("Listo", icon="check", h=56)
            + link("Quitar feriado", color=BAD_INK),
            gap=12,
        ),
    ),
)


def _info_row(label: str, value: str, mono: bool = False, last: bool = False) -> str:
    font = "font-family: ui-monospace, Menlo, monospace; font-size: 13px;" if mono else "font-size: 14.5px;"
    border = "" if last else f"border-bottom: 1px solid {LINE_SOFT};"
    return (
        f'<div style="min-height: 52px; padding: 10px 16px; display: flex; align-items: center; gap: 12px; {border} box-sizing: border-box;">'
        f'<span style="flex: 1; font-size: 14.5px; font-weight: 700; color: {MUTED};">{label}</span>'
        f'<span style="{font} font-weight: 800; text-align: right; overflow-wrap: anywhere;">{value}</span></div>'
    )


# 55 Acerca de Sun: logo, nombre y los datos de la versión instalada (para soporte).
S["55-sobre"] = (
    "Ajustes · Acerca de Sun",
    phone(
        header("Acerca de Sun", "10-ajustes.html")
        + card(
            f'<div style="padding: 26px 16px 22px; display: flex; flex-direction: column; align-items: center; gap: 10px;">'
            + logo(64)
            + f'<span style="{DISPLAY} font-size: 34px; font-weight: 800; letter-spacing: -1px; line-height: 1;">Sun</span>'
            f'<span style="font-size: 13px; font-weight: 700; color: {MUTED};">Versión 0.1.0</span></div>',
            margin="14px 16px 0px",
        )
        + eyebrow("ESTA INSTALACIÓN")
        + card(
            _info_row("Versión", "0.1.0")
            + _info_row("Compilación", "42")
            + _info_row("Commit", "1a2b3c4", mono=True, last=True)
        ),
    ),
)
