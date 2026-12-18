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
import { SolBtn, SolIcon, SolSheet } from './Overlays';
import { useSun } from '../data/SunContext';
import { Capacitor } from '@capacitor/core';
import { registerPlugin } from '@capacitor/core';

const SunDownload = registerPlugin<{
  writeCsv(options: { filename: string; data: string }): Promise<void>;
}>('SunDownload');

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

function toBase64(content: string): string {
  const bytes = new TextEncoder().encode(content);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export async function downloadCsv({ content, filename }: CsvExportFile): Promise<void> {
  if (Capacitor.getPlatform() === 'android') {
    await SunDownload.writeCsv({ filename, data: toBase64(content) });
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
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
  const { state } = useSun();
  const { batches, country, guardias, institutions, t, today } = state;
  const [period] = useState(() =>
    options.period && options.period !== 'all' ? options.period : periodOf(today),
  );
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

  return (
    <SolSheet manageFocus label={title} onClose={onClose} className="sol-csv-sheet">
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
              <p>{t.t('exportCsv.previewHint', { file: file.filename })}</p>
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
      {failed && (
        <div className="sol-csv-error" role="alert">
          {t.t('exportCsv.error')}
        </div>
      )}
      <SolBtn
        kind="sun"
        h={52}
        icon="download"
        disabled={!file.rowCount}
        onClick={() => {
          try {
            void downloadCsv(file)
              .then(() => {
                onSuccess(t.t('exportCsv.success', { file: file.filename, count: file.rowCount }));
              })
              .catch(() => setFailed(true));
          } catch {
            setFailed(true);
          }
        }}
      >
        {t.t('exportCsv.cta')}
      </SolBtn>
      <SolBtn kind="ghost" onClick={onClose}>
        {t.t('common.cancel')}
      </SolBtn>
    </SolSheet>
  );
}
