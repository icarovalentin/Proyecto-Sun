/**
 * Monthly PDF per institution, a 1:1 port of docs/visual-reference/html/44-pdf-informe-institucion.html
 * to @react-pdf/renderer. Sizes are the design's CSS pixels (A4 = 794 × 1123 px) converted with `px()`.
 */
import { Document, Font, G, Line, Page, Path, Rect, Svg, Text, View } from '@react-pdf/renderer';
import type { Styles } from '@react-pdf/renderer';

type Style = Styles[string];
import type { ReactNode } from 'react';
import type { Translator } from '@sun/i18n';
import manrope500 from './fonts/manrope-500.ttf?url';
import manrope600 from './fonts/manrope-600.ttf?url';
import manrope700 from './fonts/manrope-700.ttf?url';
import manrope800 from './fonts/manrope-800.ttf?url';
import brico400 from './fonts/bricolage-grotesque-400.ttf?url';
import brico700 from './fonts/bricolage-grotesque-700.ttf?url';
import brico800 from './fonts/bricolage-grotesque-800.ttf?url';
import { changePct, shiftPeriod, type InformeData } from './informeModel';

let fontsReady = false;
export function registerPdfFonts(): void {
  if (fontsReady) return;
  Font.register({
    family: 'Manrope',
    fonts: [
      { src: manrope500, fontWeight: 500 },
      { src: manrope600, fontWeight: 600 },
      { src: manrope700, fontWeight: 700 },
      { src: manrope800, fontWeight: 800 },
    ],
  });
  Font.register({
    family: 'Bricolage',
    fonts: [
      { src: brico400, fontWeight: 400 },
      { src: brico700, fontWeight: 700 },
      { src: brico800, fontWeight: 800 },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

export const px = (n: number) => n * 0.75;

export const C = {
  bg: '#FBF8F2',
  paper: '#F6F1E7',
  cell: '#FFFFFF',
  soft: '#ECE4D4',
  ink: '#1D1B2C',
  ink2: '#3E3A4D',
  muted: '#665F73',
  line: '#DDD4C2',
  lineSoft: '#EFE8DA',
  sunSoft: '#FFB27A',
  sun: '#FF7A1A',
  green: '#0F8A5F',
  okInk: '#0B6B4A',
  okBg: '#DDF3E9',
  pendBg: '#FFE6D2',
  pendInk: '#8A3A00',
  badBg: '#FCE3EA',
  badInk: '#A3123F',
  lilac: '#DCD7EA',
  grey: '#A9A3B5',
};

export const PAD = 44;
const W = 794;
export const display: Style = { fontFamily: 'Bricolage', fontWeight: 800 };

/** "₲ 1.080.000" with the ₲ always in Bricolage (Manrope has no ₲ glyph). */
export function Money({ t, amount, style }: { t: Translator; amount: number; style?: Style }) {
  const text = t.money(amount);
  const m = /^(-?)(\D+?)(\s?)([\d.,]+)$/.exec(text);
  if (!m) return <Text style={style}>{text}</Text>;
  return (
    <Text style={style}>
      {m[1]}
      <Text style={{ fontFamily: 'Bricolage' }}>{m[2]}</Text>
      {m[3]}
      {m[4]}
    </Text>
  );
}

export function Eb({
  children,
  color = C.muted,
  mb = 0,
}: {
  children: ReactNode;
  color?: string;
  mb?: number;
}) {
  return (
    <Text
      style={{
        fontSize: px(8.5),
        fontWeight: 800,
        letterSpacing: px(1.1),
        color,
        marginBottom: px(mb),
      }}
    >
      {children}
    </Text>
  );
}

export function Box({
  children,
  flex = 1,
  pad = 16,
  style,
}: {
  children: ReactNode;
  flex?: number;
  pad?: number;
  style?: Style;
}) {
  return (
    <View
      style={{
        ...(flex ? { flex } : {}),
        padding: px(pad),
        borderRadius: px(16),
        backgroundColor: C.cell,
        flexDirection: 'column',
        gap: px(6),
        ...style,
      }}
    >
      {children}
    </View>
  );
}

function Kv({ k, children }: { k: string; children: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: px(10),
        paddingVertical: px(3),
        borderBottomWidth: 1,
        borderBottomColor: C.lineSoft,
        borderBottomStyle: 'solid',
        fontSize: px(10),
      }}
    >
      <Text style={{ fontWeight: 700, color: C.muted }}>{k}</Text>
      <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>
        {typeof children === 'string' ? (
          <Text style={{ fontWeight: 800, textAlign: 'right' }}>{children}</Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

function GuaraniText({ label, style }: { label: string; style: Style }) {
  const [prefix, suffix] = label.split('₲');
  return (
    <Text style={style}>
      {prefix}
      {suffix !== undefined && <Text style={{ fontFamily: 'Bricolage' }}>₲</Text>}
      {suffix}
    </Text>
  );
}

function ChartUnit({ label }: { label: string }) {
  return <GuaraniText label={label} style={{ fontSize: px(9), fontWeight: 700, color: C.muted }} />;
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <View style={{ flexDirection: 'row', gap: px(14), flexWrap: 'wrap' }}>
      {items.map(([c, label]) => (
        <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: px(5) }}>
          <View style={{ width: px(9), height: px(9), borderRadius: px(3), backgroundColor: c }} />
          <Text style={{ fontSize: px(9), fontWeight: 700, color: C.ink2 }}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

export function Logo({ size, bg = C.ink }: { size: number; bg?: string }) {
  return (
    <Svg width={px(size)} height={px(size)} viewBox="0 0 30 30">
      <Path d="M15 1a14 14 0 1 0 0.01 0Z" fill={bg} />
      <Path d="M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z" fill={C.sun} />
    </Svg>
  );
}

function millions(amount: number): string {
  const v = amount / 1_000_000;
  return (Math.round(v * 100) / 100).toString().replace('.', ',');
}

function WeeklyChart({ data }: { data: InformeData }) {
  const cw = 300;
  const ch = 150;
  const base = 128;
  const max = Math.max(1, ...data.weeks.map((w) => w.diurna + w.nocturna));
  const top = Math.max(1, Math.ceil(max / 1_000_000));
  const scale = 110 / (top * 1_000_000);
  const n = data.weeks.length;
  const bw = n > 5 ? 28 : 34;
  const gap = (cw - 30 - bw * n) / Math.max(1, n - 1);
  const grid = [0, top / 2, top];
  return (
    <Svg width={px(cw)} height={px(ch)} viewBox={`0 0 ${cw} ${ch}`}>
      {grid.map((g) => {
        const y = base - g * 1_000_000 * scale;
        return (
          <G key={g}>
            <Line x1={30} x2={cw} y1={y} y2={y} stroke={C.lineSoft} strokeWidth={1} />
            <Text
              x={24}
              y={y + 3}
              textAnchor="end"
              style={{ fontFamily: 'Manrope', fontSize: 7.5, fontWeight: 700, fill: C.muted }}
            >
              {g ? `${String(g).replace('.', ',')} M` : '0'}
            </Text>
          </G>
        );
      })}
      {data.weeks.map((w, i) => {
        const x = 30 + i * (bw + gap);
        const hd = w.diurna * scale;
        const hn = w.nocturna * scale;
        const tot = w.diurna + w.nocturna;
        return (
          <G key={w.from}>
            {hd > 0 && <Rect x={x} y={base - hd} width={bw} height={hd} rx={4} fill={C.sunSoft} />}
            {hn > 0 && (
              <Rect
                x={x}
                y={base - hd - hn - (hd > 0 ? 2 : 0)}
                width={bw}
                height={hn}
                rx={4}
                fill={C.ink}
              />
            )}
            {tot > 0 && (
              <Text
                x={x + bw / 2}
                y={base - hd - hn - 7}
                textAnchor="middle"
                style={{ fontFamily: 'Manrope', fontSize: 8, fontWeight: 800, fill: C.ink }}
              >
                {`${millions(tot)} M`}
              </Text>
            )}
            <Text
              x={x + bw / 2}
              y={base + 14}
              textAnchor="middle"
              style={{ fontFamily: 'Manrope', fontSize: 8, fontWeight: 700, fill: C.muted }}
            >
              {w.from === w.to ? String(w.from) : `${w.from}–${w.to}`}
            </Text>
          </G>
        );
      })}
    </Svg>
  );
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const x0 = cx + r * Math.sin(a0);
  const y0 = cy - r * Math.cos(a0);
  const x1 = cx + r * Math.sin(a1);
  const y1 = cy - r * Math.cos(a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function Donut({ data, t }: { data: InformeData; t: Translator }) {
  const total = data.total || 1;
  const p = data.diurnas.amount / total;
  const gap = data.diurnas.amount && data.nocturnas.amount ? 0.06 : 0;
  const full = 2 * Math.PI;
  return (
    <Svg width={px(120)} height={px(120)} viewBox="0 0 120 120">
      {data.total === 0 && (
        <Path d={arc(60, 60, 46, 0, full - 0.001)} stroke={C.soft} strokeWidth={18} fill="none" />
      )}
      {data.diurnas.amount > 0 && (
        <Path
          d={
            p >= 1 ? arc(60, 60, 46, 0, full - 0.001) : arc(60, 60, 46, gap / 2, full * p - gap / 2)
          }
          stroke={C.sunSoft}
          strokeWidth={18}
          fill="none"
        />
      )}
      {data.nocturnas.amount > 0 && (
        <Path
          d={
            p <= 0
              ? arc(60, 60, 46, 0, full - 0.001)
              : arc(60, 60, 46, full * p + gap / 2, full - gap / 2)
          }
          stroke={C.ink}
          strokeWidth={18}
          fill="none"
        />
      )}
      <Text
        x={60}
        y={60}
        textAnchor="middle"
        style={{
          fontFamily: 'Bricolage',
          fontSize: 22,
          fontWeight: 800,
          fill: C.ink,
        }}
      >
        {`${data.hours} h`}
      </Text>
      <Text
        x={60}
        y={74}
        textAnchor="middle"
        style={{ fontFamily: 'Manrope', fontSize: 8, fontWeight: 700, fill: C.muted }}
      >
        {t.t('pdf.guardiasCount', { count: data.guardias.length })}
      </Text>
    </Svg>
  );
}

function MonthsChart({ data, t }: { data: InformeData; t: Translator }) {
  const cw = 300;
  const ch = 140;
  const base = 116;
  const max = Math.max(1, ...data.months.map((m) => m.total));
  const scale = 92 / max;
  const bw = 30;
  const gap = (cw - 10 - bw * 6) / 5;
  return (
    <Svg width={px(cw)} height={px(ch)} viewBox={`0 0 ${cw} ${ch}`}>
      <Line x1={0} x2={cw} y1={base} y2={base} stroke={C.line} strokeWidth={1} />
      {data.months.map((m, i) => {
        const x = 5 + i * (bw + gap);
        const h = Math.max(m.total ? 2 : 0, m.total * scale);
        const col = m.status === 'cobrado' ? C.green : C.sun;
        const recent = i >= 4;
        const label = t.date(`${m.period}-01`, { month: 'short' }).replace('.', '');
        return (
          <G key={m.period}>
            {h > 0 && (
              <Rect
                x={x}
                y={base - h}
                width={bw}
                height={h}
                rx={4}
                fill={col}
                opacity={recent ? 1 : 0.55}
              />
            )}
            {m.total > 0 && (
              <Text
                x={x + bw / 2}
                y={base - h - 5}
                textAnchor="middle"
                style={{
                  fontFamily: 'Manrope',
                  fontSize: 7.5,
                  fontWeight: 800,
                  fill: recent ? C.ink : C.muted,
                }}
              >
                {millions(m.total)}
              </Text>
            )}
            <Text
              x={x + bw / 2}
              y={base + 13}
              textAnchor="middle"
              style={{
                fontFamily: 'Manrope',
                fontSize: 8,
                fontWeight: i === 5 ? 800 : 700,
                fill: i === 5 ? C.ink : C.muted,
              }}
            >
              {label}
            </Text>
          </G>
        );
      })}
    </Svg>
  );
}

function MonthGrid({ data, t }: { data: InformeData; t: Translator }) {
  const color = data.institution.color;
  const rows: InformeData['calendar'][] = [];
  for (let i = 0; i < data.calendar.length; i += 7) rows.push(data.calendar.slice(i, i + 7));
  const heads = t.t('pdf.weekdays').split(',');
  return (
    <View style={{ flexDirection: 'column', gap: px(3) }}>
      <View style={{ flexDirection: 'row', gap: px(3) }}>
        {heads.map((h) => (
          <Text
            key={h}
            style={{
              flex: 1,
              textAlign: 'center',
              fontSize: px(7.5),
              fontWeight: 800,
              color: C.muted,
            }}
          >
            {h}
          </Text>
        ))}
      </View>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: px(3) }}>
          {row.map((c, i) =>
            c ? (
              <View
                key={i}
                style={{
                  flex: 1,
                  height: px(30),
                  borderRadius: px(6),
                  borderWidth: 0.75,
                  borderColor: C.line,
                  borderStyle: 'solid',
                  overflow: 'hidden',
                  flexDirection: 'column',
                  position: 'relative',
                }}
              >
                <View style={{ flex: 1, backgroundColor: c.diurna ? color : C.cell }} />
                <View style={{ height: 0.75, backgroundColor: C.line }} />
                <View style={{ flex: 1, backgroundColor: c.nocturna ? color : C.cell }} />
                <Text
                  style={{
                    position: 'absolute',
                    left: px(3),
                    top: px(2),
                    fontSize: px(7),
                    fontWeight: 800,
                    color: c.diurna ? '#FFFFFF' : C.ink,
                  }}
                >
                  {c.day}
                </Text>
              </View>
            ) : (
              <View key={i} style={{ flex: 1, height: px(30) }} />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

function Footer({ t, data, generated }: { t: Translator; data: InformeData; generated: string }) {
  return (
    <View
      fixed
      style={{
        position: 'absolute',
        left: px(PAD),
        right: px(PAD),
        bottom: px(22),
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        fontSize: px(8.5),
        fontWeight: 700,
        color: C.muted,
        borderTopWidth: 0.75,
        borderTopColor: C.line,
        borderTopStyle: 'solid',
        paddingTop: px(8),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(6) }}>
        <Logo size={12} />
        <Text>{t.t('pdf.generated', { when: generated })}</Text>
      </View>
      <Text
        render={({ pageNumber, totalPages }) =>
          t.t('pdf.footerPage', {
            inst: data.institution.name,
            month: monthTitle(t, data.period),
            page: pageNumber,
            total: totalPages,
          })
        }
      />
    </View>
  );
}

function capitalize(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

export function monthTitle(t: Translator, period: string): string {
  return capitalize(
    t.date(`${period}-01`, { month: 'long', year: 'numeric' }).replace(' de ', ' '),
  );
}

function ddmm(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

function ddmmyyyy(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

export const th: Style = {
  fontSize: px(8.5),
  fontWeight: 800,
  letterSpacing: px(0.8),
  color: C.muted,
  paddingVertical: px(8),
  paddingHorizontal: px(6),
};

export function InformePdf({
  data,
  t,
  generated,
}: {
  data: InformeData;
  t: Translator;
  generated: string;
}) {
  const inst = data.institution;
  const p = data.person;
  const info = data.info;
  const month = monthTitle(t, data.period);
  const pct = changePct(data.total, data.previous?.total);
  const prevName = t.date(`${shiftPeriod(data.period, -1)}-01`, { month: 'long' });
  const statusChip =
    data.status === 'cobrado'
      ? {
          bg: C.okBg,
          fg: C.okInk,
          label: t.t('pdf.statusPaid', { date: data.paidOn ? ddmmyyyy(data.paidOn) : '' }),
        }
      : data.status === 'atrasado'
        ? { bg: C.badBg, fg: C.badInk, label: t.t('pdf.statusOverdue') }
        : { bg: C.pendBg, fg: C.pendInk, label: t.t('pdf.statusPending') };
  const avg = data.guardias.length ? Math.round(data.total / data.guardias.length) : 0;
  const hasBonus = data.guardias.some((guardia) => (guardia.bonificacion ?? 0) > 0);
  const pageStyle: Style = {
    backgroundColor: C.bg,
    color: C.ink,
    fontFamily: 'Manrope',
    fontWeight: 600,
    paddingBottom: px(60),
  };
  const meta = [p.profession, p.city].filter(Boolean).join(' · ');
  const tipo = (k: string) => t.t(`tipoDia.${k}` as never);

  return (
    <Document
      title={`${t.t('pdf.title')} · ${inst.name} · ${month}`}
      author={p.name || 'Sun'}
      creator="Sun"
      producer="Sun"
    >
      {/* Página 1 */}
      <Page size="A4" style={pageStyle}>
        <View
          style={{
            backgroundColor: C.ink,
            color: C.paper,
            paddingTop: px(30),
            paddingBottom: px(26),
            paddingHorizontal: px(PAD),
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
          }}
        >
          <View style={{ flexDirection: 'column', gap: px(14) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(8) }}>
              <Logo size={26} bg={C.paper} />
              <Text style={{ ...display, fontSize: px(20), letterSpacing: px(-0.4) }}>
                {t.t('app.name')}
              </Text>
            </View>
            <View style={{ flexDirection: 'column', gap: px(4) }}>
              <Eb color={C.sunSoft}>{t.t('pdf.eyebrow')}</Eb>
              <Text
                style={{ ...display, fontSize: px(40), letterSpacing: px(-1.4), lineHeight: 1 }}
              >
                {month}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(8) }}>
                <View
                  style={{
                    width: px(11),
                    height: px(11),
                    borderRadius: px(6),
                    backgroundColor: inst.color,
                  }}
                />
                <Text style={{ fontSize: px(13), fontWeight: 700, color: C.lilac }}>
                  {[inst.name, info.sector].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </View>
          </View>
          <View style={{ flexDirection: 'column', alignItems: 'flex-end', gap: px(6) }}>
            <Eb color={C.grey}>
              {data.status === 'cobrado' ? t.t('pdf.totalPaid') : t.t('pdf.totalDue')}
            </Eb>
            <Money
              t={t}
              amount={data.total}
              style={{ ...display, fontSize: px(38), letterSpacing: px(-1.2), lineHeight: 1 }}
            />
            <Text style={{ fontSize: px(10.5), fontWeight: 700, color: C.lilac }}>
              {t.t('pdf.heroMeta', {
                count: data.guardias.length,
                hours: data.hours,
                date: ddmmyyyy(data.dueDate),
              })}
            </Text>
            <View
              style={{
                height: px(22),
                paddingHorizontal: px(10),
                borderRadius: px(11),
                backgroundColor: statusChip.bg,
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: statusChip.fg, fontSize: px(9.5), fontWeight: 800 }}>
                {statusChip.label}
              </Text>
            </View>
          </View>
        </View>
        <View style={{ height: px(6), backgroundColor: inst.color }} />

        <View
          style={{
            paddingTop: px(20),
            paddingHorizontal: px(PAD),
            flexDirection: 'column',
            gap: px(14),
          }}
        >
          <View style={{ flexDirection: 'row', gap: px(14) }}>
            <Box>
              <Eb mb={2}>{t.t('pdf.professional')}</Eb>
              <Text style={{ ...display, fontSize: px(18), letterSpacing: px(-0.4) }}>
                {p.name || '—'}
              </Text>
              {meta ? (
                <Text
                  style={{
                    fontSize: px(10.5),
                    fontWeight: 700,
                    color: C.ink2,
                    marginBottom: px(4),
                  }}
                >
                  {meta}
                </Text>
              ) : null}
              {p.regProf ? <Kv k={t.t('pdf.regProf')}>{`N.º ${p.regProf}`}</Kv> : null}
              {p.ci ? <Kv k={t.t('pdf.ci')}>{p.ci}</Kv> : null}
              {p.phone ? <Kv k={t.t('pdf.phone')}>{p.phone}</Kv> : null}
              {p.email ? <Kv k={t.t('pdf.email')}>{p.email}</Kv> : null}
              {!p.regProf && !p.ci && !p.phone && !p.email ? (
                <Text style={{ fontSize: px(9.5), fontWeight: 600, color: C.muted }}>
                  {t.t('pdf.personHint')}
                </Text>
              ) : null}
            </Box>
            <Box>
              <Eb mb={2}>{t.t('pdf.institution')}</Eb>
              <Text style={{ ...display, fontSize: px(18), letterSpacing: px(-0.4) }}>
                {inst.name}
              </Text>
              {info.legalName ? (
                <Text
                  style={{
                    fontSize: px(10.5),
                    fontWeight: 700,
                    color: C.ink2,
                    marginBottom: px(4),
                  }}
                >
                  {info.legalName}
                </Text>
              ) : null}
              {info.contactName ? (
                <Kv k={t.t('pdf.payResponsible')}>
                  {[info.contactName, info.contactRole].filter(Boolean).join(' · ')}
                </Kv>
              ) : null}
              {info.contact ? <Kv k={t.t('pdf.contact')}>{info.contact}</Kv> : null}
              {info.address ? <Kv k={t.t('pdf.address')}>{info.address}</Kv> : null}
              {info.ruc ? <Kv k="RUC">{info.ruc}</Kv> : null}
              <Kv k={t.t('pdf.payDay')}>{t.t('pdf.payDayValue', { day: inst.diaPago })}</Kv>
            </Box>
          </View>

          <View style={{ flexDirection: 'row', gap: px(10) }}>
            <Box pad={12}>
              <Eb>{t.t('pdf.kGuardias')}</Eb>
              <Text style={{ ...display, fontSize: px(20) }}>{String(data.guardias.length)}</Text>
              <Text style={{ fontSize: px(9.5), fontWeight: 700, color: C.muted }}>
                {t.t('pdf.kGuardiasSub', { d: data.diurnas.count, n: data.nocturnas.count })}
              </Text>
            </Box>
            <Box pad={12}>
              <Eb>{t.t('pdf.kHours')}</Eb>
              <Text style={{ ...display, fontSize: px(20) }}>{`${data.hours} h`}</Text>
              <Text style={{ fontSize: px(9.5), fontWeight: 700, color: C.muted }}>
                {t.t('pdf.kHoursSub')}
              </Text>
            </Box>
            <Box pad={12}>
              <Eb>{t.t('pdf.kAvg')}</Eb>
              <Money t={t} amount={avg} style={{ ...display, fontSize: px(20) }} />
              <Text style={{ fontSize: px(9.5), fontWeight: 700, color: C.muted }}>
                {t.t('pdf.kAvgSub')}
              </Text>
            </Box>
            <Box pad={12}>
              <Eb>{t.t('pdf.kVs', { month: prevName.toUpperCase() })}</Eb>
              <Text
                style={{
                  ...display,
                  fontSize: px(20),
                  color: pct === null ? C.muted : pct >= 0 ? C.okInk : C.badInk,
                }}
              >
                {pct === null
                  ? '—'
                  : `${pct >= 0 ? '+' : '−'} ${String(Math.abs(pct)).replace('.', ',')} %`}
              </Text>
              {data.previous ? (
                <Money
                  t={t}
                  amount={data.total - data.previous.total}
                  style={{ fontSize: px(9.5), fontWeight: 700, color: C.muted }}
                />
              ) : (
                <Text style={{ fontSize: px(9.5), fontWeight: 700, color: C.muted }}>
                  {t.t('pdf.kVsNone')}
                </Text>
              )}
            </Box>
          </View>

          <View style={{ flexDirection: 'row', gap: px(14) }}>
            <Box flex={1.25}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Eb>{t.t('pdf.weekly')}</Eb>
                <ChartUnit label={t.t('pdf.inMillions')} />
              </View>
              <WeeklyChart data={data} />
              <Legend
                items={[
                  [C.sunSoft, t.t('pdf.diurnas')],
                  [C.ink, t.t('pdf.nocturnas')],
                ]}
              />
            </Box>
            <Box>
              <Eb>{t.t('pdf.dayNight')}</Eb>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: px(14),
                  marginTop: px(6),
                }}
              >
                <Donut data={data} t={t} />
                <View style={{ flexDirection: 'column', gap: px(10) }}>
                  {(
                    [
                      [C.sunSoft, t.t('pdf.diurnas'), data.diurnas],
                      [C.ink, t.t('pdf.nocturnas'), data.nocturnas],
                    ] as const
                  ).map(([c, label, v]) => (
                    <View key={label} style={{ flexDirection: 'column' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(5) }}>
                        <View
                          style={{
                            width: px(9),
                            height: px(9),
                            borderRadius: px(3),
                            backgroundColor: c,
                          }}
                        />
                        <Text style={{ fontSize: px(9.5), fontWeight: 800 }}>
                          {`${label} · ${String(data.total ? Math.round((v.amount / data.total) * 1000) / 10 : 0).replace('.', ',')} %`}
                        </Text>
                      </View>
                      <Money t={t} amount={v.amount} style={{ ...display, fontSize: px(15) }} />
                      <Text
                        style={{ fontSize: px(9), fontWeight: 700, color: C.muted }}
                      >{`${v.count} × 12 h`}</Text>
                    </View>
                  ))}
                </View>
              </View>
            </Box>
          </View>

          <View style={{ flexDirection: 'row', gap: px(14) }}>
            <Box>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Eb>{t.t('pdf.calendar')}</Eb>
                <Legend items={[[inst.color, t.t('pdf.calendarLegend')]]} />
              </View>
              <MonthGrid data={data} t={t} />
            </Box>
            <Box flex={1.25}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Eb>{t.t('pdf.lastMonths', { inst: inst.name.toUpperCase() })}</Eb>
                <ChartUnit label={t.t('pdf.millions')} />
              </View>
              <MonthsChart data={data} t={t} />
              <Legend
                items={[
                  [C.green, t.t('pdf.paid')],
                  [C.sun, t.t('pdf.pending')],
                ]}
              />
              <Text style={{ fontSize: px(9.5), fontWeight: 700, color: C.ink2 }}>
                {t.t('pdf.yearCollected', { year: data.period.slice(0, 4), inst: inst.name })}{' '}
                <Money
                  t={t}
                  amount={data.yearCollected}
                  style={{ fontWeight: 800, color: C.ink }}
                />
              </Text>
            </Box>
          </View>
        </View>
        <Footer t={t} data={data} generated={generated} />
      </Page>

      {/* Página 2 */}
      <Page size="A4" style={pageStyle}>
        <View
          style={{
            paddingTop: px(26),
            paddingBottom: px(14),
            paddingHorizontal: px(PAD),
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottomWidth: 0.75,
            borderBottomColor: C.line,
            borderBottomStyle: 'solid',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(8) }}>
            <Logo size={20} />
            <Text style={{ ...display, fontSize: px(15) }}>{`${t.t('pdf.title')} · ${month}`}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(6) }}>
            <View
              style={{
                width: px(9),
                height: px(9),
                borderRadius: px(5),
                backgroundColor: inst.color,
              }}
            />
            <Text style={{ fontSize: px(10.5), fontWeight: 800 }}>
              {[inst.name, p.name].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>

        <View
          style={{
            paddingTop: px(18),
            paddingHorizontal: px(PAD),
            flexDirection: 'column',
            gap: px(14),
          }}
        >
          <Box flex={0}>
            <Eb>{t.t('pdf.detail')}</Eb>
            <View
              style={{
                flexDirection: 'row',
                borderBottomWidth: 1.1,
                borderBottomColor: C.line,
                borderBottomStyle: 'solid',
              }}
            >
              <Text style={{ ...th, width: px(34) }}>N.º</Text>
              <Text style={{ ...th, width: px(80) }}>{t.t('pdf.colDate')}</Text>
              <Text style={{ ...th, width: px(92) }}>{t.t('pdf.colJornada')}</Text>
              <Text style={{ ...th, width: px(88) }}>{t.t('pdf.colHorario')}</Text>
              <Text style={{ ...th, flex: 1 }}>{t.t('pdf.colTipo')}</Text>
              <Text style={{ ...th, width: px(52), textAlign: 'right' }}>
                {t.t('pdf.colHours')}
              </Text>
              <Text style={{ ...th, width: px(78), textAlign: 'right' }}>{t.t('pdf.colRate')}</Text>
              <Text style={{ ...th, width: px(88), textAlign: 'right' }}>
                {t.t('pdf.colAmount')}
              </Text>
            </View>
            {data.guardias.map((g, i) => {
              const td: Style = {
                fontSize: px(10),
                fontWeight: 600,
                paddingVertical: px(7),
                paddingHorizontal: px(6),
              };
              return (
                <View
                  key={g.id}
                  wrap={false}
                  style={{
                    flexDirection: 'row',
                    borderBottomWidth: 0.75,
                    borderBottomColor: C.lineSoft,
                    borderBottomStyle: 'solid',
                  }}
                >
                  <Text style={{ ...td, width: px(34), fontWeight: 800 }}>{String(i + 1)}</Text>
                  <Text style={{ ...td, width: px(80), fontWeight: 800 }}>
                    {ddmm(g.date)}{' '}
                    <Text style={{ color: C.muted, fontWeight: 700 }}>
                      {t.date(g.date, { weekday: 'short' }).replace('.', '')}
                    </Text>
                  </Text>
                  <View
                    style={{
                      ...td,
                      width: px(92),
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: px(5),
                    }}
                  >
                    <View
                      style={{
                        width: px(10),
                        height: px(13),
                        borderRadius: px(3),
                        borderWidth: 0.75,
                        borderColor: C.line,
                        borderStyle: 'solid',
                        overflow: 'hidden',
                        flexDirection: 'column',
                      }}
                    >
                      <View
                        style={{
                          flex: 1,
                          backgroundColor: g.jornada === 'diurna' ? inst.color : C.cell,
                        }}
                      />
                      <View
                        style={{
                          flex: 1,
                          backgroundColor: g.jornada === 'nocturna' ? inst.color : C.cell,
                        }}
                      />
                    </View>
                    <Text>{t.t(`jornada.${g.jornada}` as never)}</Text>
                  </View>
                  <Text style={{ ...td, width: px(88) }}>{`${g.start}–${g.end}`}</Text>
                  <View style={{ ...td, flex: 1, flexDirection: 'column' }}>
                    <Text>
                      {g.holidayName ? `${tipo(g.tipoDia)} · ${g.holidayName}` : tipo(g.tipoDia)}
                    </Text>
                    {g.note.trim() ? (
                      <Text style={{ fontSize: px(8.5), color: C.muted, fontStyle: 'normal' }}>
                        {g.note.trim()}
                      </Text>
                    ) : null}
                    {g.amountIsManual ? (
                      <Text style={{ fontSize: px(8.5), color: C.pendInk }}>
                        {t.t('pdf.manual')}
                      </Text>
                    ) : null}
                    {(g.bonificacion ?? 0) > 0 ? (
                      <GuaraniText
                        label={t.t('pdf.bonificacionTag', { amount: t.money(g.bonificacion ?? 0) })}
                        style={{ fontSize: px(8.5), color: C.muted }}
                      />
                    ) : null}
                  </View>
                  <Text style={{ ...td, width: px(52), textAlign: 'right' }}>
                    {String(g.hours)}
                  </Text>
                  <Money
                    t={t}
                    amount={g.rate}
                    style={{ ...td, width: px(78), textAlign: 'right' }}
                  />
                  <Money
                    t={t}
                    amount={g.amount}
                    style={{ ...td, width: px(88), textAlign: 'right', fontWeight: 800 }}
                  />
                </View>
              );
            })}
            {data.guardias.length === 0 ? (
              <Text style={{ fontSize: px(10), color: C.muted, paddingVertical: px(10) }}>
                {t.t('pdf.noGuardias')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text
                style={{
                  flex: 1,
                  paddingVertical: px(10),
                  paddingHorizontal: px(6),
                  fontSize: px(10.5),
                  fontWeight: 800,
                }}
              >
                {t.t('pdf.totalRow', { count: data.guardias.length })}
              </Text>
              <Text
                style={{
                  width: px(52),
                  textAlign: 'right',
                  fontSize: px(10.5),
                  fontWeight: 800,
                  paddingHorizontal: px(6),
                }}
              >
                {String(data.hours)}
              </Text>
              <View style={{ width: px(78) }} />
              <Money
                t={t}
                amount={data.total}
                style={{
                  ...display,
                  width: px(88),
                  textAlign: 'right',
                  fontSize: px(13),
                  paddingHorizontal: px(6),
                }}
              />
            </View>
          </Box>

          <View style={{ flexDirection: 'row', gap: px(14) }} wrap={false}>
            <Box flex={1.35}>
              <Eb>{t.t('pdf.byRate')}</Eb>
              <View style={{ flexDirection: 'row', gap: px(8), paddingVertical: px(4) }}>
                <View style={{ width: px(8) }} />
                {(
                  [
                    [t.t('pdf.colJornadaDia'), 2.2, 'left'],
                    [t.t('pdf.colCount'), 0.6, 'right'],
                    [t.t('pdf.colHours'), 0.7, 'right'],
                    [t.t('pdf.colRate'), 1.4, 'right'],
                    [t.t('pdf.colSubtotal'), 1.2, 'right'],
                  ] as const
                ).map(([h, f, a]) => (
                  <Text
                    key={h}
                    style={{
                      flex: f,
                      textAlign: a,
                      fontSize: px(8),
                      fontWeight: 800,
                      color: C.muted,
                      letterSpacing: px(0.6),
                    }}
                  >
                    {h}
                  </Text>
                ))}
              </View>
              {data.rateGroups.map((r) => (
                <View
                  key={`${r.jornada}${r.tipoDia}${r.rate}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: px(8),
                    paddingVertical: px(6),
                    borderBottomWidth: 0.75,
                    borderBottomColor: C.lineSoft,
                    borderBottomStyle: 'solid',
                    fontSize: px(10),
                    fontWeight: 700,
                  }}
                >
                  <View
                    style={{
                      width: px(8),
                      height: px(8),
                      borderRadius: px(2),
                      backgroundColor: r.jornada === 'diurna' ? C.sunSoft : C.ink,
                    }}
                  />
                  <Text
                    style={{ flex: 2.2 }}
                  >{`${t.t(`jornada.${r.jornada}` as never)} · ${tipo(r.tipoDia)}`}</Text>
                  <Text style={{ flex: 0.6, textAlign: 'right' }}>{String(r.count)}</Text>
                  <Text style={{ flex: 0.7, textAlign: 'right' }}>{`${r.hours} h`}</Text>
                  <Money t={t} amount={r.rate} style={{ flex: 1.4, textAlign: 'right' }} />
                  <Money
                    t={t}
                    amount={r.subtotal}
                    style={{ flex: 1.2, textAlign: 'right', fontWeight: 800 }}
                  />
                </View>
              ))}
              <Text style={{ fontSize: px(9), fontWeight: 600, color: C.muted, marginTop: px(4) }}>
                {t.t('pdf.rateNote')}
              </Text>
            </Box>
            <Box>
              <Eb>{t.t('pdf.financial')}</Eb>
              <Kv k={t.t(hasBonus ? 'pdf.suggestedWithBonus' : 'pdf.suggested')}>
                <Money t={t} amount={data.suggested} style={{ fontWeight: 800 }} />
              </Kv>
              <Kv k={t.t('pdf.adjustments')}>
                <Money t={t} amount={data.total - data.suggested} style={{ fontWeight: 800 }} />
              </Kv>
              <Kv k={t.t('pdf.batchTotal')}>
                <Money t={t} amount={data.total} style={{ fontWeight: 800 }} />
              </Kv>
              <Kv k={t.t('pdf.collected')}>
                <Money t={t} amount={data.received} style={{ fontWeight: 800 }} />
              </Kv>
              <View
                style={{
                  marginTop: px(6),
                  paddingVertical: px(10),
                  paddingHorizontal: px(12),
                  borderRadius: px(12),
                  backgroundColor: C.ink,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: px(10), fontWeight: 800, color: C.paper }}>
                  {t.t('pdf.balance')}
                </Text>
                <Money
                  t={t}
                  amount={Math.max(0, data.total - data.received)}
                  style={{ ...display, fontSize: px(17), color: C.sunSoft }}
                />
              </View>
              <Text style={{ fontSize: px(9.5), fontWeight: 700, color: C.ink2, marginTop: px(4) }}>
                {data.status === 'cobrado'
                  ? t.t('pdf.paidOn', { date: data.paidOn ? ddmmyyyy(data.paidOn) : '' })
                  : t.t('pdf.dueOn', { date: ddmmyyyy(data.dueDate) })}
              </Text>
            </Box>
          </View>

          <Box flex={0}>
            <Eb>{t.t('pdf.payData')}</Eb>
            <View
              style={{
                flexDirection: 'row',
                gap: px(22),
                flexWrap: 'wrap',
                fontSize: px(10),
                fontWeight: 700,
                color: C.ink2,
              }}
            >
              {p.name ? (
                <Text>
                  {t.t('pdf.payTo')} <Text style={{ color: C.ink, fontWeight: 800 }}>{p.name}</Text>
                </Text>
              ) : null}
              {p.ci ? (
                <Text>
                  CI <Text style={{ color: C.ink, fontWeight: 800 }}>{p.ci}</Text>
                </Text>
              ) : null}
              {p.regProf ? (
                <Text>
                  {t.t('pdf.regProfShort')}{' '}
                  <Text style={{ color: C.ink, fontWeight: 800 }}>{`N.º ${p.regProf}`}</Text>
                </Text>
              ) : null}
              <Text>
                {t.t('pdf.periodLabel')}{' '}
                <Text style={{ color: C.ink, fontWeight: 800 }}>
                  {`${ddmm(`${data.period}-01`)} – ${ddmmyyyy(
                    `${data.period}-${String(data.calendar.filter(Boolean).length).padStart(2, '0')}`,
                  )}`}
                </Text>
              </Text>
            </View>
            {data.notes.length ? (
              <Text style={{ fontSize: px(9.5), fontWeight: 600, color: C.muted }}>
                {`${t.t('pdf.notes')}: ${data.notes.map((n) => `${ddmm(n.date)} ${n.note}`).join(' · ')}`}
              </Text>
            ) : null}
          </Box>

          <View
            style={{
              flexDirection: 'row',
              gap: px(40),
              paddingTop: px(14),
              paddingHorizontal: px(16),
            }}
            wrap={false}
          >
            {(
              [
                [p.name || t.t('pdf.professional'), t.t('pdf.signPro')],
                [t.t('pdf.received', { inst: inst.name }), t.t('pdf.signTreasury')],
              ] as const
            ).map(([a, b]) => (
              <View key={a} style={{ flex: 1, flexDirection: 'column', gap: px(4) }}>
                <View
                  style={{
                    height: px(46),
                    borderBottomWidth: 1.1,
                    borderBottomColor: C.ink,
                    borderBottomStyle: 'solid',
                  }}
                />
                <Text style={{ fontSize: px(10), fontWeight: 800 }}>{a}</Text>
                <Text style={{ fontSize: px(9), fontWeight: 600, color: C.muted }}>{b}</Text>
              </View>
            ))}
          </View>
        </View>
        <Footer t={t} data={data} generated={generated} />
      </Page>
    </Document>
  );
}

export { W as PDF_WIDTH_PX };
