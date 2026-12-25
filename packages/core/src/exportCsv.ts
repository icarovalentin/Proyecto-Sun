import { COUNTRIES } from './countries';
import { formatMoney } from './money';
import { guardiaTipo } from './guardias';
import { periodOf, isPeriod } from './time';
import type { Batch } from './batches';
import type { CurrencyFormat } from './countries';
import type { Guardia, Institution } from './schema';
import type { Period } from './types';

export type CsvExportRange = 'month' | 'year' | 'all';

export interface CsvExportData {
  guardias: readonly Guardia[];
  batches: readonly Batch[];
  institutions: readonly Pick<Institution, 'id' | 'name'>[];
}

export interface CsvExportFilters {
  range: CsvExportRange;
  /** Required for `month`, and used to derive the year when `year` is omitted. */
  period?: Period;
  /** Required for `year` unless it can be derived from `period`. */
  year?: string;
  institutionId?: string | null;
  /** PYG/₲ by default, matching the es-PY export contract. */
  currency?: CurrencyFormat;
}

export interface CsvExportFile {
  filename: string;
  content: string;
  /** Data rows, excluding the header row. */
  rowCount: number;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const GUARDIA_HEADERS = [
  'Fecha',
  'Institución',
  'Jornada',
  'Tipo',
  'Inicio',
  'Fin',
  'Horas',
  'Feriado',
  'Monto (₲)',
  'Estado cobro',
  'Notas',
] as const;
const COBRO_HEADERS = [
  'Período',
  'Institución',
  'Guardias',
  'Horas',
  'Monto total (₲)',
  'Vencimiento',
  'Estado',
  'Fecha de cobro',
] as const;

/** Escapes one CSV cell and neutralizes spreadsheet formulas in textual content. */
export function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r\n?|\n/g, '\r\n');
  const safe = FORMULA_PREFIX.test(normalized) ? `'${normalized}` : normalized;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function row(cells: readonly (string | number)[]): string {
  return cells.map((cell) => escapeCsvCell(String(cell))).join(';');
}

/** Hours with a decimal comma: es-PY spreadsheets turn "7.5" into a date or into 75. */
function hoursCell(hours: number): string {
  return String(Math.round(hours * 100) / 100).replace('.', ',');
}

function scopeFor(filters: CsvExportFilters): { key: string; filename: string } {
  if (filters.range === 'all') return { key: 'all', filename: 'todo' };
  if (filters.range === 'month') {
    if (!filters.period || !isPeriod(filters.period)) {
      throw new Error('A valid period (YYYY-MM) is required for a month export');
    }
    return { key: filters.period, filename: filters.period };
  }
  const year = filters.year ?? filters.period?.slice(0, 4);
  if (!year || !/^\d{4}$/.test(year)) {
    throw new Error('A valid year (YYYY) is required for a year export');
  }
  return { key: year, filename: year };
}

function matchesScope(value: string, filters: CsvExportFilters, scope: string): boolean {
  if (filters.range === 'all') return true;
  if (filters.range === 'month') return value === scope || value.startsWith(`${scope}-`);
  return value.startsWith(`${scope}-`);
}

function matchesInstitution(institutionId: string, filters: CsvExportFilters): boolean {
  return filters.institutionId === undefined || filters.institutionId === null
    ? true
    : institutionId === filters.institutionId;
}

function institutionNames(data: CsvExportData): Map<string, string> {
  return new Map(data.institutions.map((institution) => [institution.id, institution.name]));
}

function makeFile(
  dataset: 'guardias' | 'cobros',
  filenameScope: string,
  headers: readonly string[],
  rows: readonly string[],
): CsvExportFile {
  return {
    filename: `sun-${dataset}-${filenameScope}.csv`,
    content: `\uFEFF${[row(headers), ...rows].join('\r\n')}`,
    rowCount: rows.length,
  };
}

/** Generates the es-PY spreadsheet for active guardias. */
export function exportGuardiasCsv(data: CsvExportData, filters: CsvExportFilters): CsvExportFile {
  const scope = scopeFor(filters);
  const names = institutionNames(data);
  const currency = filters.currency ?? COUNTRIES.PY.currency;
  const batches = new Map(
    data.batches.map((batch) => [`${batch.institutionId}|${batch.period}`, batch]),
  );
  const guardias = data.guardias
    .filter(
      (guardia) =>
        !guardia.deletedAt &&
        matchesScope(guardia.date, filters, scope.key) &&
        matchesInstitution(guardia.institutionId, filters),
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.start.localeCompare(b.start) ||
        a.end.localeCompare(b.end) ||
        a.id.localeCompare(b.id),
    );
  const rows = guardias.map((guardia) => {
    const batch = batches.get(`${guardia.institutionId}|${periodOf(guardia.date)}`);
    return row([
      guardia.date,
      names.get(guardia.institutionId) ?? guardia.institutionId,
      guardia.jornada,
      guardiaTipo(guardia),
      guardia.start,
      guardia.end,
      hoursCell(guardia.hours),
      guardia.holidayName ?? (guardia.tipoDia === 'feriado' ? 'feriado' : ''),
      formatMoney(guardia.amount, currency),
      batch?.status ?? '',
      guardia.note,
    ]);
  });
  return makeFile('guardias', scope.filename, GUARDIA_HEADERS, rows);
}

/** Generates the es-PY spreadsheet with one row per computed Cobro batch. */
export function exportCobrosCsv(data: CsvExportData, filters: CsvExportFilters): CsvExportFile {
  const scope = scopeFor(filters);
  const names = institutionNames(data);
  const currency = filters.currency ?? COUNTRIES.PY.currency;
  const batches = data.batches
    .filter(
      (batch) =>
        matchesScope(batch.period, filters, scope.key) &&
        matchesInstitution(batch.institutionId, filters),
    )
    .sort(
      (a, b) =>
        a.period.localeCompare(b.period) ||
        (names.get(a.institutionId) ?? a.institutionId).localeCompare(
          names.get(b.institutionId) ?? b.institutionId,
        ) ||
        a.institutionId.localeCompare(b.institutionId),
    );
  const rows = batches.map((batch) =>
    row([
      batch.period,
      names.get(batch.institutionId) ?? batch.institutionId,
      batch.count,
      hoursCell(batch.hours),
      formatMoney(batch.total, currency),
      batch.dueDate,
      batch.status,
      batch.cobro && !batch.cobro.deletedAt ? batch.cobro.paidOn : '',
    ]),
  );
  return makeFile('cobros', scope.filename, COBRO_HEADERS, rows);
}
