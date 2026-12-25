"""Bloques Solsticio para generar las telas extra de la referencia visual (16+).

Los valores (colores, medidas, fuentes) son los mismos de las telas 00-15 exportadas del lienzo.
Uso: python3 docs/visual-reference/tools/gen_extra.py  (escribe html/*.html)
"""

from __future__ import annotations

BG = "#F6F1E7"
SOFT = "#ECE4D4"
CELL = "#FFFFFF"
INK = "#1D1B2C"
INK2 = "#3E3A4D"
MUTED = "#665F73"
LINE = "#DDD4C2"
LINE_SOFT = "#EFE8DA"
DOT = "#C9BFAB"
SUN = "#FF7A1A"
SUN_SOFT = "#FFB27A"
SOL_INK = "#B54A00"
OK_BG, OK_INK = "#DDF3E9", "#0B6B4A"
BAD_BG, BAD_INK, BAD_STRONG, BAD_ICON = "#FCE3EA", "#A3123F", "#7A1236", "#D6336C"
PEND_BG, PEND_INK = "#FFE6D2", "#8A3A00"
AMB_BG, AMB_INK, AMB_ICON = "#FFF1D2", "#6B4400", "#C98A00"
IPS, MIG, CLI = "#0F9D8A", "#D6336C", "#2F6FED"
DISPLAY = "font-family: 'Bricolage Grotesque', sans-serif;"

FONTS = (
    '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
    '<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800'
    '&family=Manrope:wght@400..800&display=swap" rel="stylesheet">'
)

# Íconos de trazo (24x24), los mismos caminos de las telas 00-15.
P = {
    "back": '<path d="M15 6l-6 6 6 6"/>',
    "fwd": '<path d="M9 6l6 6-6 6"/>',
    "close": '<path d="M6 6l12 12M18 6 6 18"/>',
    "check": '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    "plus": '<path d="M12 5v14M5 12h14"/>',
    "share": '<path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
    "doc": '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    "download": '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    "print": '<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/>',
    "upload": '<path d="M12 15V4M7 9l5-5 5 5M5 20h14"/>',
    "alert": '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    "clock": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    "lock": '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    "cloud": '<path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 18z"/>',
    "cloud_off": '<path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 2-.2M11.5 6.2A6 6 0 0 1 17.8 10.5 3.8 3.8 0 0 1 19.6 17M3 3l18 18"/>',
    "refresh": '<path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4"/>',
    "trash": '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    "copy": '<rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    "edit": '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>',
    "note": '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M9 9h6M9 13h3"/>',
    "mail": '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
    "key": '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
    "logout": '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>',
    "user": '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    "phone": '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    "id": '<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="11" r="2"/><path d="M6 16a3 3 0 0 1 6 0M14 10h4M14 13h3"/>',
    "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    "moon": '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    "cal": '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    "drag": '<path d="M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01"/>',
    "wifi_off": '<path d="M2 8.5a15 15 0 0 1 5-2.8M10.5 5.1A15 15 0 0 1 22 8.5M5 12a10 10 0 0 1 4-2M14.5 10.2A10 10 0 0 1 19 12M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18"/>',
    "eye": '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    "box": '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    "square_plus": '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
    "dots": '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
    "arrow": '<path d="M5 12h14M13 6l6 6-6 6"/>',
    "gear": '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    # navegación
    "n_res": '<path d="M4 20V13M10 20V5M16 20v-9M21 20H3"/>',
    "n_fin": '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M15.5 15h2.5"/>',
    "n_eq": '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a5 5 0 0 1 3.5 6"/>',
}


def svg(name: str, size: int = 20, sw: float = 2.2, color: str = "currentColor", style: str = "") -> str:
    st = f' style="{style}"' if style else ""
    return (
        f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="{color}" '
        f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"{st}>{P[name]}</svg>'
    )


LOGO = (
    '<svg width="{s}" height="{s}" viewBox="0 0 30 30" role="img" aria-label="Sun">'
    '<circle cx="15" cy="15" r="14" fill="{bg}"/>'
    '<path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill="#FF7A1A"/></svg>'
)


def logo(size: int = 30, bg: str = INK) -> str:
    return LOGO.format(s=size, bg=bg)


def doc(title: str, body: str, frame: bool = True, extra_css: str = "") -> str:
    css = (
        "body{margin:0;min-height:100vh;display:flex;justify-content:center;align-items:flex-start;"
        "padding:24px 0;box-sizing:border-box;background:#E4DDCD}"
        ".frame{border-radius:36px;overflow:hidden;box-shadow:0 18px 50px rgba(29,27,44,.18)}" + extra_css
    )
    return (
        "<!doctype html>\n<html lang=\"es\">\n<head>\n<meta charset=\"utf-8\">\n"
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>Sun · {title}</title>\n{FONTS}\n<style>{css}</style>\n</head>\n<body>\n"
        "<!-- Referencia visual estática (Solsticio), telas extra 16+. Generada por tools/gen_extra.py; sin lógica. -->\n"
        + (f'<div class="frame">{body}</div>' if frame else body)
        + "\n</body>\n</html>\n"
    )


def phone(inner: str, bg: str = BG, color: str = INK) -> str:
    return (
        f'<div style="width: 390px; height: 844px; position: relative; overflow: hidden; box-sizing: border-box; '
        f'background: {bg}; color: {color}; font-family: Manrope, system-ui, sans-serif;">\n{inner}\n</div>'
    )


SPACER = '<span style="width: 44px;"></span>'


def round_btn(icon: str, label: str, href: str | None = None, size: int = 44, bg: str = SOFT, color: str = INK, isz: int = 20) -> str:
    st = (
        f"width: {size}px; height: {size}px; border-radius: 50%; background: {bg}; color: {color}; display: flex; "
        "align-items: center; justify-content: center; text-decoration: none; border: none; flex-shrink: 0;"
    )
    ic = svg(icon, isz)
    if href:
        return f'<a href="{href}" aria-label="{label}" style="{st}">{ic}</a>'
    return f'<button aria-label="{label}" style="{st}">{ic}</button>'


def header(title: str = "", back: str | None = None, right: str = "", icon: str = "back", big: bool = False) -> str:
    left = round_btn(icon, "Volver" if icon == "back" else "Cerrar", back) if back is not None else '<span style="width: 44px;"></span>'
    if big:
        return (
            f'<header style="display: flex; align-items: center; gap: 12px; padding: 16px 16px 0px;">{left}'
            f'<h1 style="margin: 0px; {DISPLAY} font-size: 32px; font-weight: 800; letter-spacing: -1px;">{title}</h1></header>'
        )
    return (
        f'<header style="display: flex; align-items: center; justify-content: space-between; padding: 16px 16px 0px;">{left}'
        f'<h1 style="margin: 0px; {DISPLAY} font-size: 20px; font-weight: 800;">{title}</h1>'
        + (right or SPACER) + "</header>"
    )


def steps(n: int, total: int = 5) -> str:
    dots = "".join(
        f'<span style="width: {22 if i == n else 6}px; height: 6px; border-radius: 3px; background: {SUN if i == n else DOT};"></span>'
        for i in range(1, total + 1)
    )
    return f'<div aria-label="Paso {n} de {total}" style="display: flex; gap: 6px;">{dots}</div>'


def title_block(h: str, p: str = "", pad: str = "26px 22px 0px", size: int = 34) -> str:
    para = f'<p style="margin: 0px; font-size: 14.5px; font-weight: 600; line-height: 1.5; color: {INK2};">{p}</p>' if p else ""
    return (
        f'<section style="padding: {pad}; display: flex; flex-direction: column; gap: 10px;">'
        f'<h1 style="margin: 0px; {DISPLAY} font-size: {size}px; font-weight: 800; letter-spacing: -1.1px; line-height: 1.05;">{h}</h1>{para}</section>'
    )


def eyebrow(text: str, margin: str = "16px 20px 8px") -> str:
    return f'<h2 style="margin: {margin}; font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">{text}</h2>'


def label(text: str) -> str:
    return f'<span style="font-size: 11px; font-weight: 800; letter-spacing: 1.2px; color: {MUTED};">{text}</span>'


def field(lab: str, value: str = "", placeholder: str = "", prefix: str = "", suffix: str = "", error: str = "", hint: str = "", focus: bool = False) -> str:
    border = BAD_ICON if error else (INK if focus else LINE)
    bw = "2px" if (focus and not error) else "1.5px"
    val = (
        f'<span style="color: {INK};">{value}</span>' if value else f'<span style="color: #A39DB0; font-weight: 600;">{placeholder}</span>'
    )
    pre = f'<span style="color: {MUTED}; font-weight: 800;">{prefix}</span>' if prefix else ""
    suf = f'<span style="margin-left: auto; color: {MUTED};">{suffix}</span>' if suffix else ""
    msg = ""
    if error:
        msg = f'<span style="font-size: 12px; font-weight: 700; color: {BAD_INK};">{error}</span>'
    elif hint:
        msg = f'<span style="font-size: 12px; font-weight: 600; color: {MUTED};">{hint}</span>'
    return (
        f'<div style="display: flex; flex-direction: column; gap: 6px;">{label(lab)}'
        f'<div style="height: 52px; border-radius: 16px; border: {bw} solid {border}; background: {CELL}; padding: 0px 14px; '
        f'font: 700 15px Manrope, sans-serif; display: flex; align-items: center; gap: 8px; box-sizing: border-box;">{pre}{val}{suf}</div>{msg}</div>'
    )


def textarea(lab: str, value: str, height: int = 84) -> str:
    return (
        f'<div style="display: flex; flex-direction: column; gap: 6px;">{label(lab)}'
        f'<div style="min-height: {height}px; border-radius: 16px; border: 1.5px solid {LINE}; background: {CELL}; padding: 13px 14px; '
        f'font: 600 14.5px/1.45 Manrope, sans-serif; color: {INK}; box-sizing: border-box;">{value}</div></div>'
    )


def btn(text: str, kind: str = "ink", href: str = "#", icon: str = "", h: int = 58, extra: str = "") -> str:
    styles = {
        "ink": f"background: {INK}; color: {BG}; border: none;",
        "sun": f"background: {SUN}; color: {INK}; border: none;",
        "ghost": f"background: transparent; color: {INK}; border: 1.5px solid {LINE};",
        "outline": f"background: transparent; color: {INK}; border: 1.5px solid {INK};",
        "bad": f"background: {BAD_STRONG}; color: #FFFFFF; border: none;",
        "badsoft": f"background: {BAD_BG}; color: {BAD_INK}; border: none;",
        "soft": f"background: {SOFT}; color: {INK}; border: none;",
    }[kind]
    ic = svg(icon, 18, 2.4) if icon else ""
    return (
        f'<a href="{href}" style="height: {h}px; border-radius: 22px; {styles} display: flex; align-items: center; justify-content: center; '
        f'gap: 8px; text-decoration: none; font-weight: 800; font-size: 16px; box-sizing: border-box; {extra}">{ic}{text}</a>'
    )


def link(text: str, href: str = "#", color: str = INK) -> str:
    return (
        f'<a href="{href}" style="align-self: center; min-height: 44px; display: flex; align-items: center; '
        f'font-size: 14px; font-weight: 700; color: {color};">{text}</a>'
    )


def bottom(inner: str, bottom_px: int = 30) -> str:
    return (
        f'<div style="position: absolute; left: 22px; right: 22px; bottom: {bottom_px}px; display: flex; flex-direction: column; '
        f'gap: 12px; align-items: stretch;">{inner}</div>'
    )


def note(text: str, icon: str = "cloud", bg: str = SOFT, color: str = INK2, icol: str = INK, margin: str = "18px 22px 0px") -> str:
    return (
        f'<section style="margin: {margin}; padding: 12px 14px; border-radius: 18px; background: {bg}; display: flex; gap: 10px; '
        f'align-items: flex-start; font-size: 12.5px; font-weight: 600; line-height: 1.45; color: {color};">'
        f'{svg(icon, 18, 2, icol, "flex-shrink: 0; margin-top: 1px;")}<span>{text}</span></section>'
    )


def banner(kind: str, title: str, text: str, action: str = "", icon: str = "alert", margin: str = "14px 16px 0px", action2: str = "") -> str:
    bg, fg, ic, abg = {
        "bad": (BAD_BG, "#7A1236", BAD_ICON, BAD_STRONG),
        "amb": (AMB_BG, AMB_INK, AMB_ICON, "#6B4400"),
        "ok": (OK_BG, OK_INK, "#0F8A5F", OK_INK),
        "info": (SOFT, INK, INK, INK),
    }[kind]
    btns = ""
    if action or action2:
        b1 = (
            f'<button style="height: 32px; padding: 0px 12px; border-radius: 16px; border: none; background: {abg}; color: #FFFFFF; '
            f'font: 800 12px Manrope, sans-serif;">{action}</button>' if action else ""
        )
        b2 = (
            f'<button style="height: 32px; padding: 0px 12px; border-radius: 16px; border: 1.5px solid {fg}; background: transparent; '
            f'color: {fg}; font: 800 12px Manrope, sans-serif;">{action2}</button>' if action2 else ""
        )
        btns = f'<div style="display: flex; gap: 8px; flex-wrap: wrap;">{b1}{b2}</div>'
    t = f'<strong style="font-size: 14px; font-weight: 800;">{title}</strong>' if title else ""
    return (
        f'<section role="alert" style="margin: {margin}; padding: 12px 14px; border-radius: 20px; background: {bg}; color: {fg}; '
        f'display: flex; gap: 12px; align-items: flex-start;">'
        f'<span style="width: 34px; height: 34px; border-radius: 50%; background: {ic}; color: #FFFFFF; display: flex; align-items: center; '
        f'justify-content: center; flex-shrink: 0;">{svg(icon, 18)}</span>'
        f'<div style="display: flex; flex-direction: column; gap: 6px; min-width: 0px;">{t}'
        f'<span style="font-size: 12.5px; line-height: 1.4; font-weight: 600;">{text}</span>{btns}</div></section>'
    )


def chip(status: str) -> str:
    bg, fg, txt = {
        "pend": (PEND_BG, PEND_INK, "Pendiente"),
        "venc": (BAD_BG, BAD_INK, "Vencido"),
        "cob": (OK_BG, OK_INK, "Cobrado"),
    }[status]
    lock = svg("lock", 12, 2.6) if status == "cob" else ""
    return (
        f'<span style="display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0px 10px; border-radius: 13px; '
        f'background: {bg}; color: {fg}; font-size: 11.5px; font-weight: 800; white-space: nowrap;">{lock}{txt}</span>'
    )


def split(day: str | None, night: str | None, w: int = 22, h: int = 26, r: int = 6) -> str:
    return (
        f'<span style="width: {w}px; height: {h}px; border-radius: {r}px; overflow: hidden; display: flex; flex-direction: column; '
        f'border: 1.5px solid {LINE}; box-sizing: border-box; flex-shrink: 0;">'
        f'<span style="flex: 1 1 0%; background: {day or "transparent"};"></span><span style="height: 1.5px; background: #FFFFFF;"></span>'
        f'<span style="flex: 1 1 0%; background: {night or "transparent"};"></span></span>'
    )


def card(inner: str, margin: str = "0px 16px", pad: str = "0px", r: int = 22, gap: int = 0, extra: str = "") -> str:
    g = f"display: flex; flex-direction: column; gap: {gap}px;" if gap else ""
    return f'<div style="margin: {margin}; padding: {pad}; border-radius: {r}px; background: {CELL}; overflow: hidden; {g} {extra}">{inner}</div>'


def row(title: str, sub: str = "", icon: str = "", right: str = "", last: bool = False, color: str = INK, chevron: bool = False, minh: int = 56) -> str:
    ic = svg(icon, 20, 2, color, "flex-shrink: 0;") if icon else ""
    s = f'<span style="font-size: 12.5px; font-weight: 600; color: {MUTED};">{sub}</span>' if sub else ""
    ch = svg("fwd", 18, 2, MUTED, "flex-shrink: 0;") if chevron else ""
    bb = "" if last else f"border-bottom: 1px solid {LINE_SOFT};"
    return (
        f'<div style="min-height: {minh}px; padding: 10px 16px; display: flex; align-items: center; gap: 14px; {bb} box-sizing: border-box;">{ic}'
        f'<div style="flex: 1 1 0%; display: flex; flex-direction: column; gap: 2px; min-width: 0px;">'
        f'<span style="font-size: 15px; font-weight: 700; color: {color};">{title}</span>{s}</div>{right}{ch}</div>'
    )


def guard_row(date: str, d: str | None, n: str | None, desc: str, amount: str, last: bool = False, extra: str = "") -> str:
    bb = "" if last else f"border-bottom: 1px solid {LINE_SOFT};"
    return (
        f'<div style="min-height: 50px; padding: 0px 14px 0px 12px; display: flex; align-items: center; gap: 12px; {bb}">'
        f'<span style="width: 46px; font-size: 12.5px; font-weight: 800;">{date}</span>{split(d, n)}'
        f'<span style="flex: 1 1 0%; font-size: 13px; font-weight: 600; color: {INK2};">{desc}</span>{extra}'
        f'<b style="{DISPLAY} font-size: 14.5px;">{amount}</b></div>'
    )


def nav(active: str = "") -> str:
    def item(key: str, href: str, icon: str, text: str) -> str:
        on = key == active
        col = "#FFB27A" if on else "#A9A3B5"
        cur = ' aria-current="page"' if on else ""
        return (
            f'<a href="{href}"{cur} style="flex: 1 1 0%; height: 56px; display: flex; flex-direction: column; align-items: center; '
            f'justify-content: center; gap: 4px; text-decoration: none; color: {col}; font-size: 10.5px; font-weight: {800 if on else 700};">'
            f'{svg(icon, 22, 2.2 if on else 1.9)}{text}</a>'
        )

    cal_col = "#FFB27A" if active == "calendario" else "#A9A3B5"
    return (
        '<nav aria-label="Navegación principal" style="position: absolute; left: 14px; right: 14px; bottom: 16px; height: 70px; '
        f'border-radius: 26px; background: {INK}; display: flex; align-items: center; padding: 0px 6px;">'
        + item("resumen", "07-resumen.html", "n_res", "Resumen")
        + item("finanzas", "04-guardias-finanzas.html", "n_fin", "Finanzas")
        + f'<a href="01-calendario.html" style="flex: 1 1 0%; display: flex; flex-direction: column; align-items: center; gap: 4px; '
        f'text-decoration: none; color: {cal_col}; font-size: 10.5px; font-weight: 700; margin-top: -34px;">'
        f'<span style="width: 64px; height: 64px; border-radius: 50%; background: {SUN}; color: {INK}; display: flex; align-items: center; '
        f'justify-content: center; box-shadow: {BG} 0px 0px 0px 6px;">{svg("cal", 26, 2.1)}</span>Calendario</a>'
        + f'<a href="11-equipos-bloqueado.html" style="flex: 1 1 0%; height: 56px; display: flex; flex-direction: column; align-items: center; '
        f'justify-content: center; gap: 4px; text-decoration: none; color: #6F6A80; font-size: 10.5px; font-weight: 700; position: relative;">'
        f'{svg("n_eq", 22, 1.9)}<span style="position: absolute; top: 4px; right: 14px; width: 16px; height: 16px; border-radius: 50%; '
        f'background: {SUN}; color: {INK}; display: flex; align-items: center; justify-content: center;">{svg("lock", 9, 3)}</span>Equipos</a>'
        + item("perfil", "08-perfil.html", "user", "Perfil")
        + "</nav>"
    )


def behind(src: str, dim: float = 0.42) -> str:
    """Fondo: otra tela de la referencia, atenuada, para hojas y diálogos."""
    return (
        f'<iframe src="{src}" title="" aria-hidden="true" tabindex="-1" scrolling="no" style="position: absolute; left: 0px; top: -24px; '
        'width: 390px; height: 900px; border: 0px; pointer-events: none;"></iframe>'
        f'<div style="position: absolute; inset: 0px; background: rgba(29, 27, 44, {dim});"></div>'
    )


def sheet(inner: str, gap: int = 14) -> str:
    return (
        f'<section role="dialog" style="position: absolute; left: 0px; right: 0px; bottom: 0px; padding: 10px 20px 28px; '
        f'border-radius: 30px 30px 0px 0px; background: {BG}; display: flex; flex-direction: column; gap: {gap}px; '
        'box-shadow: 0 -12px 40px rgba(29,27,44,.18);">'
        f'<span style="align-self: center; width: 40px; height: 5px; border-radius: 3px; background: {DOT};"></span>{inner}</section>'
    )


def dialog(icon: str, kind: str, title: str, text: str, actions: str, extra: str = "") -> str:
    bg, fg = {"bad": (BAD_BG, BAD_ICON), "ok": (OK_BG, "#0F8A5F"), "amb": (AMB_BG, AMB_ICON), "ink": (SOFT, INK)}[kind]
    return (
        '<section role="alertdialog" style="position: absolute; left: 20px; right: 20px; top: 50%; transform: translateY(-50%); '
        f'padding: 24px 20px 20px; border-radius: 28px; background: {BG}; display: flex; flex-direction: column; gap: 14px; '
        'box-shadow: 0 18px 50px rgba(29,27,44,.28);">'
        f'<span style="width: 52px; height: 52px; border-radius: 50%; background: {bg}; color: {fg}; display: flex; align-items: center; '
        f'justify-content: center;">{svg(icon, 24, 2.2)}</span>'
        f'<h2 style="margin: 0px; {DISPLAY} font-size: 24px; font-weight: 800; letter-spacing: -0.6px; line-height: 1.1;">{title}</h2>'
        f'<p style="margin: 0px; font-size: 14px; font-weight: 600; line-height: 1.5; color: {INK2};">{text}</p>{extra}'
        f'<div style="display: flex; flex-direction: column; gap: 8px; margin-top: 4px;">{actions}</div></section>'
    )


def toast(text: str, action: str = "", bottom_px: int = 104, icon: str = "check") -> str:
    a = (
        f'<button style="height: 34px; padding: 0px 14px; border-radius: 17px; border: none; background: {SUN}; color: {INK}; '
        f'font: 800 13px Manrope, sans-serif;">{action}</button>' if action else ""
    )
    return (
        f'<div role="status" style="position: absolute; left: 14px; right: 14px; bottom: {bottom_px}px; min-height: 52px; padding: 8px 8px 8px 16px; '
        f'border-radius: 20px; background: {INK}; color: {BG}; display: flex; align-items: center; gap: 10px; box-sizing: border-box; '
        f'box-shadow: 0 10px 30px rgba(29,27,44,.25);">{svg(icon, 18, 2.4, "#7FD8B4", "flex-shrink: 0;")}'
        f'<span style="flex: 1 1 0%; font-size: 13px; font-weight: 700; line-height: 1.35;">{text}</span>{a}</div>'
    )


def toggle(on: bool) -> str:
    bg = IPS if on else "#CFC6B4"
    pos = "left: 26px;" if on else "left: 4px;"
    return (
        f'<span style="width: 52px; height: 32px; border-radius: 16px; background: {bg}; position: relative; flex-shrink: 0;">'
        f'<span style="position: absolute; top: 4px; {pos} width: 24px; height: 24px; border-radius: 50%; background: #FFFFFF;"></span></span>'
    )
