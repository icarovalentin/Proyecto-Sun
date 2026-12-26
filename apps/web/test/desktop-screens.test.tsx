import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildBatches, DEFAULT_TIMES, type Batch, type Guardia, type Institution } from '@sun/core';
import { createTranslator } from '@sun/i18n';
import type { DevicePrefs } from '../src/data/store';
import { BillingAlertBanner } from '../src/finanzas/BillingAlertBanner';
import { FinanzasDesktop } from '../src/finanzas/FinanzasDesktop';
import { LoteDesktop, summarizeBatchRates } from '../src/finanzas/LoteDesktop';
import { computeResumen } from '../src/resumen/resumenModel';
import { ResumenDesktop } from '../src/resumen/ResumenDesktop';
import { PerfilDesktop } from '../src/screens/PerfilDesktop';

const t = createTranslator('PY');

const inst: Institution = {
  id: 'ips',
  name: 'IPS Ingavi',
  color: '#0F9D8A',
  rates: {
    diurna: { semana: 75_000, finde: 85_000, feriado: 100_000 },
    nocturna: { semana: 90_000, finde: 100_000, feriado: 120_000 },
  },
  times: DEFAULT_TIMES,
  diaPago: 10,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  deletedAt: null,
};

const sampleGuardia: Guardia = {
  id: 'g1',
  institutionId: inst.id,
  date: '2026-11-10',
  start: '07:00',
  end: '19:00',
  jornada: 'diurna',
  tipoDia: 'semana',
  holidayName: null,
  hours: 12,
  rate: 75_000,
  suggestedAmount: 900_000,
  amount: 900_000,
  amountIsManual: false,
  note: '',
  createdAt: '2026-11-10T12:00:00Z',
  updatedAt: '2026-11-10T12:00:00Z',
  deletedAt: null,
};

const batches: Batch[] = buildBatches({
  guardias: [sampleGuardia],
  institutions: [inst],
  cobros: [],
  today: '2026-12-02',
});
const batch = batches[0]!;

const BASE_PREFS: DevicePrefs = {
  profession: '',
  city: '',
  regProf: '12.345',
  ci: '3.456.789',
  phone: '',
  email: '',
  institutionInfo: {},
  theme: 'claro',
  reminderBefore2h: true,
  reminderOverdue: true,
  reminderQuietEnabled: false,
  reminderQuietStart: '22:00',
  reminderQuietEnd: '07:00',
  equiposNotify: false,
  monthlyGoal: null,
  onboardingDone: true,
  gestureDemoDone: false,
  installTipDismissed: false,
};

describe('Solsticio desktop layouts 47–51', () => {
  it('renders FinanzasDesktop (ref 47) with KPI grid, upcoming card and PDF card', () => {
    const html = renderToStaticMarkup(
      <FinanzasDesktop
        t={t}
        activeLens="finanzas"
        periodFilter="2026-11"
        periodMenu={<span>Noviembre 2026</span>}
        kpi={{ total: 900_000, collected: 0, pending: 900_000, pct: 0 }}
        periodStats={{ count: 1, hours: 128.07999999999998, lotesCount: 1, overdueCount: 0 }}
        billingAlerts={
          <BillingAlertBanner
            t={t}
            desktop
            notices={[
              {
                batchKey: batch.key,
                institutionId: batch.institutionId,
                period: batch.period,
                dueDate: batch.dueDate,
                total: batch.total,
                kind: 'dueSoon',
                days: 2,
              },
            ]}
            institutionName={() => inst.name}
            onOpenBatch={() => {}}
            onViewBilling={() => {}}
          />
        }
        billingListHeading={null}
        batches={batches}
        visibleBatches={batches}
        upcomingBatches={batches}
        institutionsById={new Map([[inst.id, inst]])}
        formatBatchMeta={() => '1 guardia · vence el 10 dic'}
        monthOnlyLabel={() => 'Noviembre'}
        statusPillLabel={() => 'Pendiente'}
        onSwitchLens={() => {}}
        onOpenLote={() => {}}
        onMarkPaid={() => {}}
        onDownloadPdf={() => {}}
        onStartGuardia={() => {}}
        guardiasContent={null}
      />,
    );

    expect(html).toContain('Guardias &amp; Finanzas');
    expect(html).toContain('128,08 h</b>');
    expect(html).toContain('PRÓXIMOS COBROS');
    expect(html).toContain('INFORMES PDF');
    expect(html).toContain('Informe de IPS Ingavi');
    expect(html).toContain('Lotes por institución');
    expect(html).toContain('IPS Ingavi (noviembre)');
    expect(html.indexOf('1 lote vence en 2 días')).toBeLessThan(
      html.indexOf('Lotes por institución'),
    );
  });

  it('renders ResumenDesktop (ref 48) with 4 KPI cards, mejor mes and antigüedad', () => {
    const snap = computeResumen({
      scope: { kind: 'year', year: '2026' },
      guardias: [sampleGuardia],
      batches,
      institutions: [inst],
      today: '2026-12-02',
      locale: 'es-PY',
    });

    const html = renderToStaticMarkup(
      <ResumenDesktop
        t={t}
        subtitle="Enero a diciembre de 2026"
        scopeSelector={<span>2026</span>}
        sunFigure={<svg aria-label="Sol" />}
        emptyArt={<svg />}
        hasGuardias
        snap={snap}
        monthsCount={1}
        avgPerMonth={900_000}
        dayCount={1}
        nightCount={0}
        barDayWidth={92}
        bestMonth={{ name: 'Noviembre', count: 1, total: 900_000 }}
        aging={{ onTime: 900_000, days1to30: 0, over30: 0 }}
        onEmptyAction={() => {}}
      />,
    );

    expect(html).toContain('Resumen');
    expect(html).toContain('PROMEDIO');
    expect(html).toContain('MEJOR MES');
    expect(html).toContain('ANTIGÜEDAD DE COBROS');
    expect(html).toContain('1 a 30 días tarde');
  });

  it('renders PerfilDesktop (ref 49) with dark hero, institutions grid and aside cards', () => {
    const html = renderToStaticMarkup(
      <PerfilDesktop
        t={t}
        displayName="Dra. Laura Giménez"
        prefs={BASE_PREFS}
        institutions={[inst]}
        pendingChanges={0}
        onNavigate={() => {}}
        onSelectTheme={() => {}}
        onConfirmLogout={async () => {}}
      />,
    );

    expect(html).toContain('Dra. Laura Giménez');
    expect(html).toContain('Reg. Prof. 12.345');
    expect(html).toContain('Nueva institución');
    expect(html).toContain('APARIENCIA');
    expect(html).toContain('TUS DATOS');
    expect(html).toContain('Papelera y conflictos');
    expect(html).toContain('href="https://sunguardias.vercel.app/privacidad"');
    expect(html).toContain('Política de privacidad');
  });

  it.each([
    ['es-PY', 'Editar perfil'],
    ['es-AR', 'Editar perfil'],
    ['pt-BR', 'Editar perfil'],
    ['en', 'Edit profile'],
  ] as const)('renders the profile edit button in %s', (locale, label) => {
    const html = renderToStaticMarkup(
      <PerfilDesktop
        t={createTranslator('PY', locale)}
        displayName="QA"
        prefs={BASE_PREFS}
        institutions={[]}
        pendingChanges={0}
        onNavigate={() => {}}
        onSelectTheme={() => {}}
        onConfirmLogout={async () => {}}
      />,
    );

    expect(html).toContain(`>${label}</button>`);
    expect(html).not.toContain('perfil.editProfile');
  });

  it('renders LoteDesktop (ref 51) with actions, rate breakdown and month comparison', () => {
    const { rateLines, ratesSummary } = summarizeBatchRates(batch.guardias, t);
    const html = renderToStaticMarkup(
      <LoteDesktop
        t={t}
        batch={batch}
        instName={inst.name}
        instColor={inst.color}
        monthLabel="Noviembre"
        statusLabel="Pendiente"
        whenSubtitle="vence el 10 dic (faltan 8 días)"
        breakdown={{
          diurnaCount: 1,
          nocturnaCount: 0,
          diurnaAmount: 900_000,
          nocturnaAmount: 0,
          diurnaPct: 100,
        }}
        rateLines={rateLines}
        ratesSummary={ratesSummary}
        comparison={{
          prevMonthUpper: 'OCTUBRE',
          prevMonthLower: 'octubre',
          prevTotal: 750_000,
          diff: 150_000,
          pct: 20,
        }}
        pdfBusy={false}
        shiftRows={<div>row</div>}
        onBack={() => {}}
        onTogglePaid={() => {}}
        onDownloadPdf={() => {}}
        onShare={() => {}}
      />,
    );

    expect(html).toContain('ACCIONES');
    expect(html).toContain('Descargar informe PDF');
    expect(html).toContain('TOTAL POR TARIFA');
    expect(html).toContain('COMPARADO CON OCTUBRE');
  });
});
