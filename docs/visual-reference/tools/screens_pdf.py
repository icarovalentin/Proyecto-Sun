"""44 · Informe PDF mensual por institución (A4, 2 páginas).

Solo flexbox y SVG simples (rectángulos, arcos, texto) para que se pueda portar 1:1 a @react-pdf/renderer.
A4 = 794 × 1123 px a 96 dpi.
"""

from sol import *  # noqa: F403

S = {}
W, H = 794, 1123
PAD = 44
GREEN = "#0F8A5F"

GUARDIAS = [
    # fecha, día, jornada, horario, tipo, horas, tarifa, importe, nota
    ("03/11", "mar", "Diurna", "07:00–19:00", "Día hábil", 12, "75.000", "900.000", ""),
    ("10/11", "mar", "Diurna", "07:00–19:00", "Día hábil", 12, "75.000", "900.000", ""),
    ("12/11", "jue", "Nocturna", "19:00–07:00", "Día hábil", 12, "90.000", "1.080.000", ""),
    ("17/11", "mar", "Diurna", "07:00–19:00", "Día hábil", 12, "75.000", "900.000", "Reemplazo del Dr. Ortiz"),
    ("24/11", "mar", "Diurna", "07:00–19:00", "Día hábil", 12, "75.000", "900.000", ""),
    ("26/11", "jue", "Nocturna", "19:00–07:00", "Día hábil", 12, "90.000", "1.080.000", ""),
]


def eb(t: str, color: str = MUTED, mb: int = 0) -> str:
    return f'<span style="font-size: 8.5px; font-weight: 800; letter-spacing: 1.1px; color: {color}; margin-bottom: {mb}px;">{t}</span>'


def box(inner: str, flex: str = "1", pad: int = 16, bg: str = CELL, extra: str = "") -> str:
    return f'<div style="flex: {flex}; padding: {pad}px; border-radius: 16px; background: {bg}; display: flex; flex-direction: column; gap: 6px; {extra}">{inner}</div>'


def kvp(k: str, v: str) -> str:
    return (
        f'<div style="display: flex; justify-content: space-between; gap: 10px; font-size: 10px; padding: 3px 0; border-bottom: 1px solid {LINE_SOFT};">'
        f'<span style="font-weight: 700; color: {MUTED};">{k}</span><span style="font-weight: 800; text-align: right;">{v}</span></div>'
    )


def page(inner: str, n: int) -> str:
    foot = (
        f'<div style="position: absolute; left: {PAD}px; right: {PAD}px; bottom: 22px; display: flex; justify-content: space-between; align-items: center; '
        f'font-size: 8.5px; font-weight: 700; color: {MUTED}; border-top: 1px solid {LINE}; padding-top: 8px;">'
        f'<span style="display: flex; align-items: center; gap: 6px;">{logo(12)}Generado con Sun · sunguardias.vercel.app · 2 dic 2026, 22:50</span>'
        f'<span>IPS Ingavi · Noviembre 2026 · página {n} de 2</span></div>'
    )
    return (
        f'<section class="a4" style="width: {W}px; height: {H}px; position: relative; overflow: hidden; box-sizing: border-box; background: #FBF8F2; '
        f'color: {INK}; font-family: Manrope, sans-serif;">{inner}{foot}</section>'
    )


# Gráficos ----------------------------------------------------------------------------
def weekly_chart() -> str:
    weeks = [("2–8", 900, 0), ("9–15", 900, 1080), ("16–22", 900, 0), ("23–29", 900, 1080), ("30", 0, 0)]
    cw, ch, base = 300, 150, 128
    scale = 110 / 2000
    bw = 34
    gap = (cw - 30 - bw * 5) / 4
    out = []
    for g in (0, 1000, 2000):
        y = base - g * scale
        out.append(f'<line x1="30" x2="{cw}" y1="{y:.1f}" y2="{y:.1f}" stroke="{LINE_SOFT}" stroke-width="1"/>')
        out.append(f'<text x="24" y="{y + 3:.1f}" text-anchor="end" font-size="7.5" font-weight="700" fill="{MUTED}">{g // 1000 if g else 0}{" M" if g else ""}</text>')
    for i, (lab, d, n) in enumerate(weeks):
        x = 30 + i * (bw + gap)
        hd, hn = d * scale, n * scale
        if hd:
            out.append(f'<rect x="{x:.1f}" y="{base - hd:.1f}" width="{bw}" height="{hd:.1f}" rx="4" fill="{SUN_SOFT}"/>')
        if hn:
            out.append(f'<rect x="{x:.1f}" y="{base - hd - hn - 2:.1f}" width="{bw}" height="{hn:.1f}" rx="4" fill="{INK}"/>')
        tot = d + n
        if tot:
            v = f"{tot / 1000:.2f}".replace(".", ",").rstrip("0").rstrip(",")
            out.append(f'<text x="{x + bw / 2:.1f}" y="{base - hd - hn - 7:.1f}" text-anchor="middle" font-size="8" font-weight="800" fill="{INK}">₲ {v} M</text>')
        out.append(f'<text x="{x + bw / 2:.1f}" y="{base + 14}" text-anchor="middle" font-size="8" font-weight="700" fill="{MUTED}">{lab}</text>')
    return f'<svg width="{cw}" height="{ch}" viewBox="0 0 {cw} {ch}" font-family="Manrope">{"".join(out)}</svg>'


def legend(items: list) -> str:
    return (
        '<div style="display: flex; gap: 14px; flex-wrap: wrap;">'
        + "".join(
            f'<span style="display: flex; align-items: center; gap: 5px; font-size: 9px; font-weight: 700; color: {INK2};">'
            f'<span style="width: 9px; height: 9px; border-radius: 3px; background: {c};"></span>{t}</span>'
            for c, t in items
        )
        + "</div>"
    )


def arc(cx: float, cy: float, r: float, a0: float, a1: float) -> str:
    import math

    x0, y0 = cx + r * math.sin(a0), cy - r * math.cos(a0)
    x1, y1 = cx + r * math.sin(a1), cy - r * math.cos(a1)
    large = 1 if a1 - a0 > math.pi else 0
    return f"M{x0:.2f} {y0:.2f} A{r} {r} 0 {large} 1 {x1:.2f} {y1:.2f}"


def donut_dn() -> str:
    import math

    p = 3600 / 5760
    gap = 0.06
    d1 = arc(60, 60, 46, gap / 2, 2 * math.pi * p - gap / 2)
    d2 = arc(60, 60, 46, 2 * math.pi * p + gap / 2, 2 * math.pi - gap / 2)
    return (
        '<svg width="120" height="120" viewBox="0 0 120 120" font-family="Manrope">'
        f'<path d="{d1}" fill="none" stroke="{SUN_SOFT}" stroke-width="18" stroke-linecap="butt"/>'
        f'<path d="{d2}" fill="none" stroke="{INK}" stroke-width="18"/>'
        f'<text x="60" y="58" text-anchor="middle" font-family="Bricolage Grotesque" font-size="22" font-weight="800" fill="{INK}">72 h</text>'
        f'<text x="60" y="72" text-anchor="middle" font-size="8" font-weight="700" fill="{MUTED}">6 guardias</text></svg>'
    )


def months_chart() -> str:
    data = [("jun", 4.5, True), ("jul", 5.4, True), ("ago", 4.86, True), ("sep", 6.12, True), ("oct", 4.86, True), ("nov", 5.76, False)]
    cw, ch, base = 300, 140, 116
    scale = 92 / 6.5
    bw = 30
    gap = (cw - 10 - bw * 6) / 5
    out = [f'<line x1="0" x2="{cw}" y1="{base}" y2="{base}" stroke="{LINE}" stroke-width="1"/>']
    for i, (m, v, paid) in enumerate(data):
        x = 5 + i * (bw + gap)
        h = v * scale
        col = GREEN if paid else SUN
        out.append(f'<rect x="{x:.1f}" y="{base - h:.1f}" width="{bw}" height="{h:.1f}" rx="4" fill="{col}" opacity="{1 if i >= 4 else 0.55}"/>')
        out.append(
            f'<text x="{x + bw / 2:.1f}" y="{base - h - 5:.1f}" text-anchor="middle" font-size="7.5" font-weight="800" fill="{INK if i >= 4 else MUTED}">{str(v).replace(".", ",")}</text>'
        )
        out.append(f'<text x="{x + bw / 2:.1f}" y="{base + 13}" text-anchor="middle" font-size="8" font-weight="{800 if i == 5 else 700}" fill="{INK if i == 5 else MUTED}">{m}</text>')
    return f'<svg width="{cw}" height="{ch}" viewBox="0 0 {cw} {ch}" font-family="Manrope">{"".join(out)}</svg>'


def month_grid() -> str:
    # noviembre 2026: 1 = domingo. Semana desde el lunes.
    day = {3: "d", 10: "d", 12: "n", 17: "d", 24: "d", 26: "n"}
    cells = [None] * 6 + list(range(1, 31))
    while len(cells) % 7:
        cells.append(None)
    head = "".join(
        f'<span style="flex: 1; text-align: center; font-size: 7.5px; font-weight: 800; color: {MUTED};">{d}</span>' for d in ["LU", "MA", "MI", "JU", "VI", "SÁ", "DO"]
    )
    rows = []
    for w in range(0, len(cells), 7):
        rr = []
        for c in cells[w : w + 7]:
            if c is None:
                rr.append('<span style="flex: 1; height: 30px;"></span>')
                continue
            k = day.get(c)
            top = IPS if k == "d" else CELL
            bot = IPS if k == "n" else CELL
            rr.append(
                f'<span style="flex: 1; height: 30px; border-radius: 6px; border: 1px solid {LINE}; overflow: hidden; display: flex; flex-direction: column; position: relative; box-sizing: border-box;">'
                f'<span style="flex: 1; background: {top};"></span><span style="height: 1px; background: {LINE};"></span><span style="flex: 1; background: {bot};"></span>'
                f'<span style="position: absolute; left: 3px; top: 2px; font-size: 7px; font-weight: 800; color: {"#FFFFFF" if k == "d" else INK};">{c}</span></span>'
            )
        rows.append(f'<div style="display: flex; gap: 3px;">{"".join(rr)}</div>')
    return f'<div style="display: flex; flex-direction: column; gap: 3px;"><div style="display: flex; gap: 3px;">{head}</div>{"".join(rows)}</div>'


# Página 1 ----------------------------------------------------------------------------
p1 = (
    # Encabezado tinta
    f'<div style="background: {INK}; color: {BG}; padding: 30px {PAD}px 26px; display: flex; justify-content: space-between; align-items: flex-end;">'
    f'<div style="display: flex; flex-direction: column; gap: 14px;"><span style="display: flex; align-items: center; gap: 8px;">{logo(26, BG)}'
    f'<span style="{DISPLAY} font-size: 20px; font-weight: 800; letter-spacing: -0.4px;">Sun</span></span>'
    f'<div style="display: flex; flex-direction: column; gap: 4px;">{eb("INFORME DE GUARDIAS PARA COBRO", SUN_SOFT)}'
    f'<span style="{DISPLAY} font-size: 40px; font-weight: 800; letter-spacing: -1.4px; line-height: 1;">Noviembre 2026</span>'
    f'<span style="display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #DCD7EA;"><span style="width: 11px; height: 11px; border-radius: 50%; background: {IPS};"></span>IPS Ingavi · Urgencias adultos</span></div></div>'
    f'<div style="display: flex; flex-direction: column; align-items: flex-end; gap: 6px;">{eb("TOTAL A COBRAR", "#A9A3B5")}'
    f'<span style="{DISPLAY} font-size: 38px; font-weight: 800; letter-spacing: -1.2px; line-height: 1;">₲ 5.760.000</span>'
    f'<span style="font-size: 10.5px; font-weight: 700; color: #DCD7EA;">6 guardias · 72 h · vence el 10/12/2026</span>'
    f'<span style="height: 22px; padding: 0 10px; border-radius: 11px; background: {PEND_BG}; color: {PEND_INK}; font-size: 9.5px; font-weight: 800; display: flex; align-items: center;">Pendiente de pago</span></div></div>'
    f'<div style="height: 6px; background: {IPS};"></div>'
    f'<div style="padding: 20px {PAD}px 0; display: flex; flex-direction: column; gap: 14px;">'
    # Datos
    '<div style="display: flex; gap: 14px;">'
    + box(
        eb("PROFESIONAL", mb=2)
        + f'<span style="{DISPLAY} font-size: 18px; font-weight: 800; letter-spacing: -0.4px;">Dra. Laura Giménez</span>'
        + f'<span style="font-size: 10.5px; font-weight: 700; color: {INK2}; margin-bottom: 4px;">Clínica médica · Asunción</span>'
        + kvp("Registro profesional", "N.º 12.345")
        + kvp("Cédula de identidad", "3.456.789")
        + kvp("Teléfono", "+595 981 234 567")
        + kvp("Correo", "laura.gimenez@correo.com")
    )
    + box(
        eb("INSTITUCIÓN", mb=2)
        + f'<span style="{DISPLAY} font-size: 18px; font-weight: 800; letter-spacing: -0.4px;">IPS Ingavi</span>'
        + f'<span style="font-size: 10.5px; font-weight: 700; color: {INK2}; margin-bottom: 4px;">Instituto de Previsión Social · Hospital Ingavi</span>'
        + kvp("Responsable de pagos", "Lic. Marta Benítez · Tesorería")
        + kvp("Contacto", "tesoreria.ingavi@ips.gov.py")
        + kvp("Dirección", "Av. Ingavi c/ Tte. Cusmanich, Fdo. de la Mora")
        + kvp("Día de pago", "10 del mes siguiente")
    )
    + "</div>"
    # KPIs
    + '<div style="display: flex; gap: 10px;">'
    + "".join(
        box(eb(k) + f'<span style="{DISPLAY} font-size: 20px; font-weight: 800; letter-spacing: -0.5px; color: {c};">{v}</span><span style="font-size: 9.5px; font-weight: 700; color: {MUTED};">{s}</span>', pad=12)
        for k, v, s, c in (
            ("GUARDIAS", "6", "4 diurnas · 2 nocturnas", INK),
            ("HORAS", "72 h", "12 h por guardia", INK),
            ("PROMEDIO", "₲ 960.000", "por guardia", INK),
            ("VS. OCTUBRE", "+ 18,5 %", "₲ 900.000 más", OK_INK),
        )
    )
    + "</div>"
    # Gráficos fila 1
    + '<div style="display: flex; gap: 14px;">'
    + box(
        f'<div style="display: flex; justify-content: space-between; align-items: baseline;">{eb("GANANCIAS POR SEMANA")}<span style="font-size: 9px; font-weight: 700; color: {MUTED};">en millones de ₲</span></div>'
        + weekly_chart()
        + legend([(SUN_SOFT, "Diurnas"), (INK, "Nocturnas")]),
        "1.25",
    )
    + box(
        eb("DIURNAS Y NOCTURNAS")
        + '<div style="display: flex; align-items: center; gap: 14px; margin-top: 6px;">'
        + donut_dn()
        + '<div style="display: flex; flex-direction: column; gap: 10px;">'
        + f'<div style="display: flex; flex-direction: column;"><span style="display: flex; align-items: center; gap: 5px; font-size: 9.5px; font-weight: 800;"><span style="width: 9px; height: 9px; border-radius: 3px; background: {SUN_SOFT};"></span>Diurnas · 62,5 %</span>'
        f'<b style="{DISPLAY} font-size: 15px;">₲ 3.600.000</b><span style="font-size: 9px; font-weight: 700; color: {MUTED};">4 × 12 h</span></div>'
        + f'<div style="display: flex; flex-direction: column;"><span style="display: flex; align-items: center; gap: 5px; font-size: 9.5px; font-weight: 800;"><span style="width: 9px; height: 9px; border-radius: 3px; background: {INK};"></span>Nocturnas · 37,5 %</span>'
        f'<b style="{DISPLAY} font-size: 15px;">₲ 2.160.000</b><span style="font-size: 9px; font-weight: 700; color: {MUTED};">2 × 12 h</span></div>'
        + "</div></div>",
        "1",
    )
    + "</div>"
    # Gráficos fila 2
    + '<div style="display: flex; gap: 14px;">'
    + box(
        f'<div style="display: flex; justify-content: space-between; align-items: baseline;">{eb("CALENDARIO DEL MES")}{legend([(IPS, "arriba día · abajo noche")])}</div>'
        + month_grid(),
        "1",
    )
    + box(
        f'<div style="display: flex; justify-content: space-between; align-items: baseline;">{eb("ÚLTIMOS 6 MESES EN IPS INGAVI")}<span style="font-size: 9px; font-weight: 700; color: {MUTED};">millones de ₲</span></div>'
        + months_chart()
        + legend([(GREEN, "Cobrado"), (SUN, "Pendiente")])
        + f'<span style="font-size: 9.5px; font-weight: 700; color: {INK2};">Cobrado en 2026 en IPS Ingavi: <b>₲ 25.740.000</b> · sin atrasos</span>',
        "1.25",
    )
    + "</div></div>"
)

# Página 2 ----------------------------------------------------------------------------
th = f"font-size: 8.5px; font-weight: 800; letter-spacing: .8px; color: {MUTED}; text-align: left; padding: 8px 6px; border-bottom: 1.5px solid {LINE};"
td = f"font-size: 10px; font-weight: 600; padding: 7px 6px; border-bottom: 1px solid {LINE_SOFT}; vertical-align: top;"


def mini(j: str) -> str:
    d = IPS if j == "Diurna" else "transparent"
    n = IPS if j == "Nocturna" else "transparent"
    return (
        f'<span style="display: inline-flex; flex-direction: column; width: 10px; height: 13px; border-radius: 3px; border: 1px solid {LINE}; overflow: hidden; vertical-align: -2px; margin-right: 5px;">'
        f'<span style="flex: 1; background: {d};"></span><span style="flex: 1; background: {n};"></span></span>'
    )


rows = "".join(
    f'<tr><td style="{td} font-weight: 800;">{i + 1}</td><td style="{td} font-weight: 800;">{f} <span style="color: {MUTED}; font-weight: 700;">{d}</span></td>'
    f'<td style="{td}">{mini(j)}{j}</td><td style="{td}">{h}</td><td style="{td}">{t}{f"<br><span style=&quot;font-size: 8.5px; color: {MUTED}; font-style: italic;&quot;>{nt}</span>" if nt else ""}</td>'
    f'<td style="{td} text-align: right;">{hs}</td><td style="{td} text-align: right;">₲ {r}</td><td style="{td} text-align: right; font-weight: 800;">₲ {a}</td></tr>'
    for i, (f, d, j, h, t, hs, r, a, nt) in enumerate(GUARDIAS)
)
table = (
    '<table style="width: 100%; border-collapse: collapse;">'
    f'<thead><tr><th style="{th}">N.º</th><th style="{th}">FECHA</th><th style="{th}">JORNADA</th><th style="{th}">HORARIO</th><th style="{th}">TIPO DE DÍA</th>'
    f'<th style="{th} text-align: right;">HORAS</th><th style="{th} text-align: right;">TARIFA/H</th><th style="{th} text-align: right;">IMPORTE</th></tr></thead>'
    f"<tbody>{rows}</tbody>"
    f'<tfoot><tr><td colspan="5" style="padding: 10px 6px; font-size: 10.5px; font-weight: 800;">Total · 6 guardias</td>'
    f'<td style="padding: 10px 6px; text-align: right; font-size: 10.5px; font-weight: 800;">72</td><td></td>'
    f'<td style="padding: 10px 6px; text-align: right; {DISPLAY} font-size: 13px; font-weight: 800;">₲ 5.760.000</td></tr></tfoot></table>'
)

rate_rows = [
    ("Diurna · día hábil", "4", "48 h", "₲ 75.000", "₲ 3.600.000", SUN_SOFT),
    ("Nocturna · día hábil", "2", "24 h", "₲ 90.000", "₲ 2.160.000", INK),
]
rate_tbl = "".join(
    f'<div style="display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid {LINE_SOFT}; font-size: 10px; font-weight: 700; color: {INK if c else MUTED};">'
    f'<span style="width: 8px; height: 8px; border-radius: 2px; background: {c or LINE};"></span><span style="flex: 2.2;">{a}</span>'
    f'<span style="flex: .6; text-align: right;">{n}</span><span style="flex: .7; text-align: right;">{h}</span><span style="flex: 1.4; text-align: right;">{r}</span>'
    f'<span style="flex: 1.2; text-align: right; font-weight: 800;">{v}</span></div>'
    for a, n, h, r, v, c in rate_rows
) + (
    f'<div style="padding: 6px 0; font-size: 9.5px; font-weight: 700; color: {MUTED};">Fin de semana (₲ 110.000 / 120.000) y feriado (₲ 110.000 / 90.000): sin guardias este mes.</div>'
)


def sign(t: str, s: str) -> str:
    return (
        f'<div style="flex: 1; display: flex; flex-direction: column; gap: 4px;"><span style="height: 46px; border-bottom: 1.5px solid {INK};"></span>'
        f'<span style="font-size: 10px; font-weight: 800;">{t}</span><span style="font-size: 9px; font-weight: 600; color: {MUTED};">{s}</span></div>'
    )


p2 = (
    f'<div style="padding: 26px {PAD}px 14px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid {LINE};">'
    f'<span style="display: flex; align-items: center; gap: 8px;">{logo(20)}<span style="{DISPLAY} font-size: 15px; font-weight: 800;">Informe de guardias · Noviembre 2026</span></span>'
    f'<span style="display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 800;"><span style="width: 9px; height: 9px; border-radius: 50%; background: {IPS};"></span>IPS Ingavi · Dra. Laura Giménez</span></div>'
    f'<div style="padding: 18px {PAD}px 0; display: flex; flex-direction: column; gap: 14px;">'
    + box(eb("DETALLE DE GUARDIAS") + table, "0 0 auto", 16)
    + '<div style="display: flex; gap: 14px;">'
    + box(
        eb("TOTAL POR TARIFA")
        + f'<div style="display: flex; gap: 8px; font-size: 8px; font-weight: 800; color: {MUTED}; letter-spacing: .6px; padding: 4px 0;"><span style="width: 8px;"></span><span style="flex: 2.2;">JORNADA · DÍA</span>'
        '<span style="flex: .6; text-align: right;">CANT.</span><span style="flex: .7; text-align: right;">HORAS</span><span style="flex: 1.4; text-align: right;">TARIFA/H</span><span style="flex: 1.2; text-align: right;">SUBTOTAL</span></div>'
        + rate_tbl
        + f'<span style="font-size: 9px; font-weight: 600; color: {MUTED}; margin-top: 4px;">Cada guardia usa la tarifa vigente el día que se registró. Sin tarifa propia, el fin de semana y el feriado usan la de día hábil.</span>',
        "1.35",
    )
    + box(
        eb("RESUMEN FINANCIERO")
        + kvp("Valor sugerido (tarifa × horas)", "₲ 5.760.000")
        + kvp("Ajustes manuales", "₲ 0")
        + kvp("Total del lote", "₲ 5.760.000")
        + kvp("Cobrado", "₲ 0")
        + f'<div style="margin-top: 6px; padding: 10px 12px; border-radius: 12px; background: {INK}; color: {BG}; display: flex; justify-content: space-between; align-items: center;">'
        f'<span style="font-size: 10px; font-weight: 800;">Saldo a cobrar</span><span style="{DISPLAY} font-size: 17px; font-weight: 800; color: {SUN_SOFT};">₲ 5.760.000</span></div>'
        + f'<span style="font-size: 9.5px; font-weight: 700; color: {INK2}; margin-top: 4px;">Vence el <b>jueves 10/12/2026</b> (faltan 8 días).</span>',
        "1",
    )
    + "</div>"
    + box(
        eb("DATOS PARA EL PAGO")
        + f'<div style="display: flex; gap: 22px; font-size: 10px; font-weight: 700; color: {INK2};">'
        f'<span>A nombre de <b style="color: {INK};">Laura Giménez</b></span><span>CI <b style="color: {INK};">3.456.789</b></span>'
        f'<span>Reg. Prof. <b style="color: {INK};">N.º 12.345</b></span><span>Periodo <b style="color: {INK};">01/11 al 30/11/2026</b></span></div>'
        + f'<span style="font-size: 9.5px; font-weight: 600; color: {MUTED};">Observaciones: el 17/11 cubrí el turno del Dr. Ortiz por pedido de jefatura de Urgencias.</span>'
    )
    + f'<div style="display: flex; gap: 40px; padding: 14px 16px 0;">'
    + sign("Dra. Laura Giménez", "Firma del profesional · fecha ___/___/______")
    + sign("Recibido por Tesorería · IPS Ingavi", "Firma y sello · fecha ___/___/______")
    + "</div></div>"
)

S["44-pdf-informe-institucion"] = (
    "Informe PDF por institución",
    f'<div style="display: flex; flex-direction: column; gap: 24px; align-items: center;">{page(p1, 1)}{page(p2, 2)}</div>',
    {
        "frame": False,
        "size": [W + 40, 2 * H + 72],
        "full": True,
        "css": "body{padding:24px 20px;background:#E4DDCD}.a4{box-shadow:0 12px 36px rgba(29,27,44,.16)}@media print{body{padding:0;background:none;display:block}.a4{box-shadow:none;page-break-after:always}}@page{size:A4;margin:0}",
    },
)
