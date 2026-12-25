/**
 * List reports (guardias or cobros of a period, month of a team), built with the pieces of the
 * institution report.
 */
import { Document, Page, Text, View } from '@react-pdf/renderer';
import type { Styles } from '@react-pdf/renderer';
import type { Translator } from '@sun/i18n';
import { Box, C, display, Eb, Logo, Money, PAD, px, th } from './InformePdf';
import { hoursText, type ReportCell, type ReportColumn, type ReportData } from './reportModel';

type Style = Styles[string];

const td: Style = {
  fontSize: px(10),
  fontWeight: 600,
  paddingVertical: px(6),
  paddingHorizontal: px(6),
};
const row: Style = {
  flexDirection: 'row',
  borderBottomWidth: 0.75,
  borderBottomColor: C.lineSoft,
  borderBottomStyle: 'solid',
};
const small: Style = { fontSize: px(8.5), color: C.muted };

const size = (c: ReportColumn): Style => ({
  ...(c.width ? { width: px(c.width) } : { flex: 1 }),
  textAlign: c.right ? 'right' : 'left',
});

function Amount({ t, amount, style }: { t: Translator; amount: number | null; style?: Style }) {
  if (amount !== null) return <Money t={t} amount={amount} style={style} />;
  return <Text style={{ ...style, fontSize: px(9) }}>{t.t('equipos.amountUnavailable')}</Text>;
}

function Cell({ t, cell, column }: { t: Translator; cell: ReportCell; column: ReportColumn }) {
  const style = { ...td, ...size(column) };
  if (cell.amount !== undefined) {
    return <Amount t={t} amount={cell.amount} style={{ ...style, fontWeight: 800 }} />;
  }
  return (
    <View style={style}>
      <Text>{cell.text}</Text>
      {cell.sub ? (
        <Text style={small}>
          {cell.sub}
          {cell.subAmount ? <Money t={t} amount={cell.subAmount} /> : null}
        </Text>
      ) : null}
    </View>
  );
}

export function ReportPdf({
  data,
  t,
  generated,
}: {
  data: ReportData;
  t: Translator;
  generated: string;
}) {
  const maxBar = Math.max(1, ...data.groups.map((g) => g.bar));
  return (
    <Document
      title={[data.eyebrow, data.title, data.subtitle].filter(Boolean).join(' · ')}
      author={data.subtitle || 'Sun'}
      creator="Sun"
      producer="Sun"
    >
      <Page
        size="A4"
        style={{
          backgroundColor: C.bg,
          color: C.ink,
          fontFamily: 'Manrope',
          fontWeight: 600,
          // Every page keeps a margin above; on the first one the header covers it.
          paddingTop: px(30),
          paddingBottom: px(60),
        }}
      >
        <View
          style={{
            backgroundColor: C.ink,
            color: C.paper,
            marginTop: px(-30),
            paddingTop: px(30),
            paddingBottom: px(26),
            paddingHorizontal: px(PAD),
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            gap: px(20),
          }}
        >
          <View style={{ flexShrink: 1, flexDirection: 'column', gap: px(14) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(8) }}>
              <Logo size={26} bg={C.paper} />
              <Text style={{ ...display, fontSize: px(20), letterSpacing: px(-0.4) }}>
                {t.t('app.name')}
              </Text>
            </View>
            <View style={{ flexDirection: 'column', gap: px(4) }}>
              <Eb color={C.sunSoft}>{data.eyebrow}</Eb>
              <Text
                style={{ ...display, fontSize: px(36), letterSpacing: px(-1.2), lineHeight: 1 }}
              >
                {data.title}
              </Text>
              {data.subtitle ? (
                <Text style={{ fontSize: px(13), fontWeight: 700, color: C.lilac }}>
                  {data.subtitle}
                </Text>
              ) : null}
              {data.person ? (
                <Text style={{ fontSize: px(9.5), fontWeight: 600, color: C.grey }}>
                  {data.person}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={{ flexShrink: 0, alignItems: 'flex-end', gap: px(6) }}>
            <Eb color={C.grey}>{data.totalLabel}</Eb>
            <Amount
              t={t}
              amount={data.total}
              style={{ ...display, fontSize: px(34), letterSpacing: px(-1), lineHeight: 1 }}
            />
          </View>
        </View>
        <View style={{ height: px(6), backgroundColor: data.accent }} />

        <View style={{ paddingTop: px(18), paddingHorizontal: px(PAD), gap: px(14) }}>
          <View style={{ flexDirection: 'row', gap: px(12) }}>
            {data.kpis.map((k) => (
              <Box key={k.label}>
                <Eb>{k.label}</Eb>
                <Text style={{ ...display, fontSize: px(22), lineHeight: 1.1 }}>{k.value}</Text>
              </Box>
            ))}
          </View>

          <Box flex={0}>
            <Eb mb={4}>{data.barsTitle}</Eb>
            {data.groups.map((g) => (
              <View
                key={g.id}
                wrap={false}
                style={{ flexDirection: 'row', alignItems: 'center', gap: px(10) }}
              >
                <Text style={{ width: px(170), fontSize: px(10), fontWeight: 800 }}>{g.name}</Text>
                <View
                  style={{
                    flex: 1,
                    height: px(12),
                    borderRadius: px(6),
                    backgroundColor: C.soft,
                  }}
                >
                  {g.bar > 0 && (
                    <View
                      style={{
                        width: `${Math.max(4, (g.bar / maxBar) * 100)}%`,
                        height: px(12),
                        borderRadius: px(6),
                        backgroundColor: g.color,
                      }}
                    />
                  )}
                </View>
                <Text
                  style={{
                    width: px(52),
                    fontSize: px(10),
                    fontWeight: 700,
                    color: C.muted,
                    textAlign: 'right',
                  }}
                >
                  {hoursText(t, g.hours)}
                </Text>
                <Amount
                  t={t}
                  amount={g.total}
                  style={{
                    width: px(100),
                    fontSize: px(10),
                    fontWeight: 800,
                    textAlign: 'right',
                  }}
                />
              </View>
            ))}
          </Box>

          <Box flex={0}>
            <Eb>{data.summaryTitle}</Eb>
            {data.summary.map((s) => (
              <View key={s.name} wrap={false} style={row}>
                <Text style={{ ...td, flex: 1, fontWeight: 800 }}>{s.name}</Text>
                <Text style={{ ...td, width: px(100), textAlign: 'right' }}>{s.count}</Text>
                <Text style={{ ...td, width: px(70), textAlign: 'right' }}>
                  {hoursText(t, s.hours)}
                </Text>
                <Amount
                  t={t}
                  amount={s.total}
                  style={{ ...td, width: px(110), textAlign: 'right', fontWeight: 800 }}
                />
              </View>
            ))}
          </Box>

          {data.groups.map((g) => (
            // No padding below: alone, it could spill over and leave a blank page at the end.
            <Box key={g.id} flex={0} style={{ paddingBottom: 0 }}>
              {/* The name never stays alone at the foot of a page. */}
              <View
                minPresenceAhead={60}
                wrap={false}
                style={{ flexDirection: 'row', alignItems: 'center', gap: px(8) }}
              >
                <View
                  style={{
                    width: px(11),
                    height: px(11),
                    borderRadius: px(6),
                    backgroundColor: g.color,
                  }}
                />
                <Text style={{ ...display, flex: 1, fontSize: px(14) }}>{g.name}</Text>
                <Text style={{ fontSize: px(10), fontWeight: 700, color: C.muted }}>
                  {`${g.count} · ${hoursText(t, g.hours)}`}
                </Text>
                <Amount t={t} amount={g.total} style={{ ...display, fontSize: px(14) }} />
              </View>
              <View minPresenceAhead={30} wrap={false} style={row}>
                {data.columns.map((c) => (
                  <Text key={c.label} style={{ ...th, ...size(c) }}>
                    {c.label}
                  </Text>
                ))}
              </View>
              {g.rows.map((r) => (
                <View key={r.id} wrap={false} style={row}>
                  {r.cells.map((cell, i) => (
                    <Cell
                      key={data.columns[i]!.label}
                      t={t}
                      cell={cell}
                      column={data.columns[i]!}
                    />
                  ))}
                </View>
              ))}
            </Box>
          ))}
        </View>

        <View
          fixed
          style={{
            position: 'absolute',
            left: px(PAD),
            right: px(PAD),
            bottom: px(22),
            flexDirection: 'row',
            justifyContent: 'space-between',
            fontSize: px(8.5),
            fontWeight: 700,
            color: C.muted,
            borderTopWidth: 0.75,
            borderTopColor: C.line,
            borderTopStyle: 'solid',
            paddingTop: px(8),
          }}
        >
          <Text>{t.t('pdf.generated', { when: generated })}</Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              t.t('report.page', { title: data.title, page: pageNumber, total: totalPages })
            }
          />
        </View>
      </Page>
    </Document>
  );
}
