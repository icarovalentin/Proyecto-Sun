import { useEffect, useId, useMemo, useState } from 'react';
import {
  COUNTRIES,
  exportCobrosCsv,
  exportGuardiasCsv,
  periodOf,
  type CsvExportFile,
  type CsvExportRange,
  type Period,
} from '@sun/core';
import { SolBtn, SolIcon, SolSheet, sheetDragLabels } from './Overlays';
import { useSun } from '../data/SunContext';
import { downloadFile } from '../data/fileDownload';
import { buildPersonalReport } from '../pdf/reportModel';
import { useInforme } from '../pdf/useInforme';

interface ExportOptions {
  dataset?: 'guardias' | 'cobros';
  period?: Period | 'all';
  institutionId?: string | null;
}

export function useCsvExport(options?: ExportOptions) {
  const [request, setRequest] = useState<ExportOptions | null>(null);
  const [success, setSuccess] = useState('');
  useEffect(() => {
    if (!success) return;
    const timeout = setTimeout(() => setSuccess(''), 5000);
    return () => clearTimeout(timeout);
  }, [success]);
  return {
    openCsv: () => {
      setSuccess('');
      setRequest(options ?? {});
    },
    csvSheet: request && (
      <ExportCsvSheet
        options={request}
        onClose={() => setRequest(null)}
        onSuccess={(message) => {
          setRequest(null);
          setSuccess(message);
        }}
      />
    ),
    csvFeedback: (
      <div className="sol-csv-feedback" role="status" aria-live="polite">
        {success}
      </div>
    ),
  };
}

export async function downloadCsv({ content, filename }: CsvExportFile): Promise<void> {
  await downloadFile(content, filename, 'text/csv;charset=utf-8');
}

function ExportCsvSheet({
  options,
  onClose,
  onSuccess,
}: {
  options: ExportOptions;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const id = useId();
  const { state, auth } = useSun();
  const { batches, country, guardias, institutions, t, today } = state;
  const [period] = useState(() =>
    options.period && options.period !== 'all' ? options.period : periodOf(today),
  );
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf');
  const [dataset, setDataset] = useState(options.dataset ?? 'guardias');
  const [range, setRange] = useState<CsvExportRange>(options.period === 'all' ? 'all' : 'month');
  const [institutionId, setInstitutionId] = useState(options.institutionId ?? null);
  const [failed, setFailed] = useState(false);
  const institution = institutions.find(({ id: instId }) => instId === institutionId);
  const file = useMemo(() => {
    const generate = dataset === 'guardias' ? exportGuardiasCsv : exportCobrosCsv;
    const data = { batches, guardias, institutions };
    const filters = { range, period, institutionId, currency: COUNTRIES[country].currency };
    const selected = generate(data, filters);
    const hasAll =
      selected.rowCount === 0 &&
      range !== 'all' &&
      generate(data, { ...filters, range: 'all' }).rowCount > 0;
    return { ...selected, hasAll };
  }, [batches, country, dataset, guardias, institutionId, institutions, period, range]);
  const periodLabels = {
    month: t.date(period + '-01', { month: 'long', year: 'numeric' }),
    year: t.t('exportCsv.year', { year: period.slice(0, 4) }),
    all: t.t('exportCsv.periodAll'),
  };
  const title = t.t('exportCsv.sheetTitle');
  const { status: pdf, generate: generateInforme, download } = useInforme();
  const busy = pdf.kind === 'busy';
  const isPdf = format === 'pdf';
  const filename = isPdf ? file.filename.replace(/csv$/, 'pdf') : file.filename;
  const downloadReport = () => {
    const { prefs, profile } = state;
    void download(
      buildPersonalReport({
        t,
        dataset,
        range,
        period,
        institutionId,
        guardias,
        batches,
        institutions,
        person: {
          name: profile?.displayName ?? '',
          details: [
            prefs.profession,
            prefs.regProf && `${t.t('pdf.regProfShort')} ${prefs.regProf}`,
            prefs.ci && `${t.t('pdf.ci')} ${prefs.ci}`,
            prefs.phone,
            auth.user?.email || prefs.email,
          ],
        },
      }),
    );
  };
  // The report made for the billing office is one per institution and month.
  const treasury =
    isPdf && range === 'month'
      ? batches.flatMap((batch) => {
          const inst = institutions.find((i) => i.id === batch.institutionId);
          const wanted = !institutionId || institutionId === batch.institutionId;
          return inst && wanted && batch.period === period ? [{ batch, inst }] : [];
        })
      : [];

  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      label={title}
      onClose={onClose}
      className="sol-csv-sheet"
    >
      <header className="sol-csv-heading">
        <div>
          <h2>{title}</h2>
          <p>{t.t('exportCsv.sheetSub')}</p>
        </div>
        <button
          type="button"
          className="sol-csv-trigger"
          aria-label={t.t('nav.close')}
          onClick={onClose}
        >
          <SolIcon name="close" size={18} />
        </button>
      </header>
      <fieldset className="sol-csv-options" role="radiogroup" aria-labelledby={id + '-format'}>
        <legend id={id + '-format'}>{t.t('exportCsv.format')}</legend>
        <div>
          {(['pdf', 'csv'] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={id + '-format'}
                checked={format === value}
                onChange={() => setFormat(value)}
              />
              <span>{t.t(value === 'pdf' ? 'exportCsv.formatPdf' : 'exportCsv.formatCsv')}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="sol-csv-options" role="radiogroup" aria-labelledby={id + '-dataset'}>
        <legend id={id + '-dataset'}>{t.t('exportCsv.whatLabel')}</legend>
        <div>
          {(['guardias', 'cobros'] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={id + '-dataset'}
                checked={dataset === value}
                onChange={() => {
                  setDataset(value);
                  setFailed(false);
                }}
              />
              <span>
                {t.t(value === 'guardias' ? 'exportCsv.kindGuardias' : 'exportCsv.kindCobros')}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="sol-csv-options" role="radiogroup" aria-labelledby={id + '-range'}>
        <legend id={id + '-range'}>{t.t('exportCsv.periodLabel')}</legend>
        <div>
          {(['month', 'year', 'all'] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={id + '-range'}
                checked={range === value}
                onChange={() => {
                  setRange(value);
                  setFailed(false);
                }}
              />
              <span>{periodLabels[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {institution && (
        <div className="sol-csv-institution">
          <span>{t.t('exportCsv.instFilterNote', { inst: institution.name })}</span>
          <button
            type="button"
            onClick={() => {
              setInstitutionId(null);
              setFailed(false);
            }}
          >
            {t.t('exportCsv.instFilterClear')}
          </button>
        </div>
      )}
      <div className={file.rowCount ? 'sol-csv-preview' : 'sol-csv-preview is-empty'}>
        <div role="status" aria-live="polite" aria-atomic="true">
          {file.rowCount > 0 ? (
            <>
              <strong>
                {t.t(
                  dataset === 'guardias' ? 'exportCsv.previewGuardias' : 'exportCsv.previewCobros',
                  { count: file.rowCount, period: periodLabels[range] },
                )}
              </strong>
              <p>
                {t.t(isPdf ? 'exportCsv.pdfPreview' : 'exportCsv.previewHint', { file: filename })}
              </p>
            </>
          ) : (
            <strong>{t.t('exportCsv.emptyTitle')}</strong>
          )}
        </div>
        {file.hasAll && (
          <button
            type="button"
            onClick={() => {
              setRange('all');
              setFailed(false);
            }}
          >
            {t.t('exportCsv.emptySwitchAll')}
          </button>
        )}
      </div>
      {failed && !isPdf && (
        <div className="sol-csv-error" role="alert">
          {t.t('exportCsv.error')}
        </div>
      )}
      {isPdf ? (
        <SolBtn
          kind="sun"
          h={52}
          icon="download"
          disabled={!file.rowCount || busy}
          onClick={downloadReport}
        >
          {t.t(busy ? 'pdf.generating' : 'exportCsv.pdfCta')}
        </SolBtn>
      ) : (
        <SolBtn
          kind="sun"
          h={52}
          icon="download"
          disabled={!file.rowCount}
          onClick={() => {
            try {
              void downloadCsv(file)
                .then(() => {
                  onSuccess(
                    t.t('exportCsv.success', { file: file.filename, count: file.rowCount }),
                  );
                })
                .catch(() => setFailed(true));
            } catch {
              setFailed(true);
            }
          }}
        >
          {t.t('exportCsv.cta')}
        </SolBtn>
      )}
      <div role="status" aria-live="polite">
        {pdf.kind === 'done' && (
          <div className="sol-csv-feedback">{t.t('pdf.ready', { name: pdf.name })}</div>
        )}
      </div>
      {(pdf.kind === 'error' || pdf.kind === 'update-required') && (
        <div className="sol-csv-error" role="alert">
          {t.t(pdf.kind === 'error' ? 'pdf.error' : 'pdf.updateRequired')}
        </div>
      )}
      {treasury.length > 0 && (
        <div className="sol-pdf-list" role="group" aria-labelledby={id + '-treasury'}>
          <span id={id + '-treasury'}>{t.t('exportCsv.pdfTreasury')}</span>
          <p>{t.t('exportCsv.pdfTreasuryBody')}</p>
          {treasury.map(({ batch, inst }) => (
            <button
              key={inst.id}
              type="button"
              disabled={busy}
              onClick={() => void generateInforme(inst.id, period)}
            >
              <i aria-hidden="true" style={{ background: inst.color }} />
              <span>
                <strong>{inst.name}</strong>
                <small>
                  {`${t.t('pdf.guardiasCount', { count: batch.count })} · ${t.money(batch.total)}`}
                </small>
              </span>
              <SolIcon name="download" size={18} sw={2.1} />
            </button>
          ))}
        </div>
      )}
      <SolBtn kind="ghost" onClick={onClose}>
        {t.t('common.cancel')}
      </SolBtn>
    </SolSheet>
  );
}
