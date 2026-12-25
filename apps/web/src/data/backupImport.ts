import {
  COUNTRIES,
  JORNADAS,
  TIPOS_DIA,
  hoursBetween,
  isHHMM,
  isUuid,
  jornadaOf,
  validateCobro,
  validateGuardia,
  validateInstitution,
  validatePago,
  type Cobro,
  type CountryCode,
  type Guardia,
  type Institution,
  type InstitutionTimes,
  type Pago,
  type Profile,
  type Rates,
} from '@sun/core';
import type { CobroPhoto } from '@sun/data';
import type { DevicePrefs, InstitutionReportInfo, SunBackup } from './store';

/** The file is not a Sun backup, or something inside it cannot be stored. */
export class InvalidBackupError extends Error {}

type Raw = Record<string, unknown>;
type ReferencedEntity = 'institutions' | 'guardias' | 'cobros' | 'pagos';

/** Stamps further ahead than this come from a wrong clock and would beat every later change. */
const MAX_CLOCK_LEAD_MS = 24 * 60 * 60 * 1000;

function invalid(): never {
  throw new InvalidBackupError('invalid_backup');
}

function object(value: unknown): Raw {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Raw;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) invalid();
  return value as unknown[];
}

const optionalText = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function wholeAmount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalid();
  return value as number;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) invalid();
  return value as T;
}

/**
 * The same id for the same record of the same account every time, so importing a file twice never
 * duplicates it. It only has to spread well, not to be secret (cyrb128, laid out as a UUID).
 */
export function derivedUuid(seed: string): string {
  let [h1, h2, h3, h4] = [1779033703, 3144134277, 1013904242, 2773480762];
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const hex = [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1]
    .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
    .join('');
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
}

export interface BackupImportContext {
  /** The account that receives the backup; null on a device without one. */
  accountId: string | null;
  now: string;
  /** Ids already stored here for an entity: those records are this account's own. */
  storedIds(entity: ReferencedEntity): Promise<ReadonlySet<string>>;
}

/**
 * Reads a backup file into records that the device and the server can store: only known fields,
 * with the right types, UUIDs and believable stamps. Throws InvalidBackupError otherwise.
 *
 * A record of another account keeps that owner on the server, which refuses the same id here, so
 * records that come from another account get an id of their own, always the same one.
 */
export async function readBackup(rawText: string, ctx: BackupImportContext): Promise<SunBackup> {
  let file: Raw;
  try {
    file = object(JSON.parse(rawText));
  } catch {
    invalid();
  }
  if (file!.version !== 1) invalid();
  const raw = file!;

  const profileRow = raw.profile ? object(raw.profile) : null;
  const foreign = Boolean(ctx.accountId && profileRow && profileRow.id !== ctx.accountId);
  const ids = new Map<string, string>();
  const claimIds = async (entity: ReferencedEntity, rows: unknown[]): Promise<Raw[]> => {
    const stored = await ctx.storedIds(entity);
    const seen = new Set<string>();
    return rows.map((value) => {
      const row = object(value);
      const id = row.id;
      if (typeof id !== 'string' || !id || seen.has(id)) invalid();
      seen.add(id as string);
      const keep = stored.has(id as string) || (!foreign && isUuid(id as string));
      ids.set(
        `${entity}:${id as string}`,
        keep
          ? (id as string)
          : derivedUuid(`${ctx.accountId ?? 'local'}:${entity}:${id as string}`),
      );
      return row;
    });
  };
  const idOf = (entity: ReferencedEntity, id: unknown) => ids.get(`${entity}:${String(id)}`);

  const institutionRows = await claimIds('institutions', list(raw.institutions));
  const guardiaRows = await claimIds('guardias', list(raw.guardias));
  const cobroRows = await claimIds('cobros', list(raw.cobros));
  const pagoRows = await claimIds('pagos', raw.pagos === undefined ? [] : list(raw.pagos));
  const ownInstitutions = await ctx.storedIds('institutions');

  const nowMs = Date.parse(ctx.now);
  const stamp = (value: unknown): string => {
    const at = typeof value === 'string' ? Date.parse(value) : Number.NaN;
    if (!Number.isFinite(at)) invalid();
    return at > nowMs + MAX_CLOCK_LEAD_MS ? ctx.now : new Date(at).toISOString();
  };
  const meta = (row: Raw, id: string) => ({
    id,
    createdAt: stamp(row.createdAt),
    updatedAt: stamp(row.updatedAt),
    deletedAt: row.deletedAt == null ? null : stamp(row.deletedAt),
  });
  /** An institution of the file, or one already on this device that the file refers to. */
  const knownInstitution = (id: unknown): string | null =>
    idOf('institutions', id) ?? (ownInstitutions.has(String(id)) ? String(id) : null);
  const institutionRef = (id: unknown): string => {
    const known = knownInstitution(id);
    if (!known) invalid();
    return known as string;
  };

  const institutions = institutionRows.map((row): Institution => {
    const rates = object(row.rates);
    const times = object(row.times);
    const cleanRates = {} as Record<string, Record<string, unknown>>;
    const cleanTimes = {} as Record<string, unknown>;
    for (const jornada of JORNADAS) {
      const byDay = object(rates[jornada]);
      cleanRates[jornada] = Object.fromEntries(TIPOS_DIA.map((t) => [t, byDay[t] ?? null]));
      const block = object(times[jornada]);
      if (typeof block.start !== 'string' || typeof block.end !== 'string') invalid();
      cleanTimes[jornada] = { start: block.start, end: block.end };
    }
    if (typeof row.name !== 'string' || typeof row.color !== 'string') invalid();
    const institution = {
      ...meta(row, idOf('institutions', row.id)!),
      name: row.name as string,
      color: row.color as string,
      rates: cleanRates as unknown as Rates,
      times: cleanTimes as unknown as InstitutionTimes,
      diaPago: row.diaPago as number,
      ...(row.reportInfo && typeof row.reportInfo === 'object'
        ? { reportInfo: reportInfo(row.reportInfo) }
        : {}),
    };
    if (validateInstitution(institution).length) invalid();
    return institution;
  });

  const guardias = guardiaRows.map((row): Guardia => {
    if (typeof row.start !== 'string' || !isHHMM(row.start)) invalid();
    if (typeof row.end !== 'string' || !isHHMM(row.end)) invalid();
    const start = row.start as string;
    const end = row.end as string;
    const original = row.institucionOriginalId;
    const guardia: Guardia = {
      ...meta(row, idOf('guardias', row.id)!),
      institutionId: institutionRef(row.institutionId),
      date: row.date as string,
      start,
      end,
      jornada: row.jornada == null ? jornadaOf(start) : oneOf(row.jornada, JORNADAS),
      tipoDia: oneOf(row.tipoDia, TIPOS_DIA),
      holidayName: optionalText(row.holidayName),
      ...(row.holidayOverride === undefined
        ? {}
        : { holidayOverride: row.holidayOverride as Guardia['holidayOverride'] }),
      // Always what the times say; the server refuses anything outside 0–24.
      hours: hoursBetween(start, end),
      rate: wholeAmount(row.rate),
      suggestedAmount: wholeAmount(row.suggestedAmount),
      ...(row.bonificacion == null ? {} : { bonificacion: wholeAmount(row.bonificacion) }),
      amount: wholeAmount(row.amount),
      amountIsManual: row.amountIsManual === true,
      note: optionalText(row.note) ?? '',
      ...(row.tipo === undefined ? {} : { tipo: row.tipo as Guardia['tipo'] }),
      ...(row.coberturaDe === undefined ? {} : { coberturaDe: row.coberturaDe as string | null }),
      // The amount is already in the snapshot, so a lost reference must not lose the guardia.
      ...(original === undefined ? {} : { institucionOriginalId: knownInstitution(original) }),
    };
    if (typeof guardia.date !== 'string' || validateGuardia(guardia).length) invalid();
    return guardia;
  });

  const cobros = cobroRows.map((row): Cobro => {
    const cobro = {
      ...meta(row, idOf('cobros', row.id)!),
      institutionId: institutionRef(row.institutionId),
      period: String(row.period),
      paidOn: String(row.paidOn),
      amountReceived: row.amountReceived == null ? null : wholeAmount(row.amountReceived),
      note: optionalText(row.note) ?? '',
    };
    if (validateCobro(cobro).length) invalid();
    return cobro;
  });

  const pagos = pagoRows.map((row): Pago => {
    const pago = {
      ...meta(row, idOf('pagos', row.id)!),
      institutionId: institutionRef(row.institutionId),
      period: String(row.period),
      paidOn: String(row.paidOn),
      amount: wholeAmount(row.amount),
      note: optionalText(row.note) ?? '',
    };
    if (validatePago(pago).length) invalid();
    return pago;
  });

  return {
    version: 1,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : ctx.now,
    profile: profileRow ? profile(profileRow, meta(profileRow, String(profileRow.id))) : null,
    institutions,
    guardias,
    cobros,
    ...(raw.pagos === undefined ? {} : { pagos }),
    ...(raw.prefs
      ? { prefs: prefs(object(raw.prefs), (id) => idOf('institutions', id) ?? id) }
      : {}),
    ...(raw.cobroPhotos === undefined
      ? {}
      : {
          cobroPhotos: list(raw.cobroPhotos).map((value) => {
            const photo = object(value);
            const cobroId = idOf('cobros', photo.cobroId);
            if (!cobroId) invalid();
            return {
              cobroId,
              dataUrl: photo.dataUrl,
              width: photo.width,
              height: photo.height,
              createdAt: photo.createdAt,
            } as CobroPhoto;
          }),
        }),
  };
}

const PROFILE_TEXTS = ['profession', 'city', 'regProf', 'ci', 'phone', 'email'] as const;

function profile(row: Raw, meta: Pick<Profile, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>) {
  if (typeof row.id !== 'string' || !row.id) invalid();
  const countryCode = oneOf(row.countryCode, Object.keys(COUNTRIES) as CountryCode[]);
  const locales = [...new Set(Object.values(COUNTRIES).map((c) => c.locale)), 'en'];
  return {
    ...meta,
    displayName: optionalText(row.displayName),
    countryCode,
    locale: (locales as string[]).includes(row.locale as string)
      ? (row.locale as Profile['locale'])
      : COUNTRIES[countryCode].locale,
    ...Object.fromEntries(
      PROFILE_TEXTS.filter((key) => key in row).map((key) => [key, optionalText(row[key])]),
    ),
  } as Profile;
}

const REPORT_FIELDS = [
  'legalName',
  'sector',
  'contactName',
  'contactRole',
  'contact',
  'address',
  'ruc',
] as const satisfies readonly (keyof InstitutionReportInfo)[];

function reportInfo(value: unknown): InstitutionReportInfo {
  const row = object(value);
  return Object.fromEntries(
    REPORT_FIELDS.map((key) => [key, optionalText(row[key]) ?? '']),
  ) as unknown as InstitutionReportInfo;
}

const PREF_TYPES = {
  profession: 'string',
  city: 'string',
  regProf: 'string',
  ci: 'string',
  phone: 'string',
  email: 'string',
  installTipDismissed: 'boolean',
  reminderBefore2h: 'boolean',
  reminderOverdue: 'boolean',
  reminderQuietEnabled: 'boolean',
  equiposNotify: 'boolean',
  onboardingDone: 'boolean',
  gestureDemoDone: 'boolean',
} as const satisfies Partial<Record<keyof DevicePrefs, 'string' | 'boolean'>>;

/** Settings are a convenience: one with the wrong type is left out instead of failing the import. */
function prefs(row: Raw, institutionId: (id: string) => string): Partial<DevicePrefs> {
  const out: Raw = {};
  for (const [key, type] of Object.entries(PREF_TYPES)) {
    if (typeof row[key] === type) out[key] = row[key];
  }
  for (const key of ['reminderQuietStart', 'reminderQuietEnd']) {
    const time = row[key];
    if (typeof time === 'string' && isHHMM(time)) out[key] = time;
  }
  // The store brings these two back inside their contracts.
  if ('theme' in row) out.theme = row.theme;
  if ('monthlyGoal' in row) out.monthlyGoal = row.monthlyGoal;
  const press = row.gestureLongPressMs;
  if (typeof press === 'number' && press >= 100 && press <= 5000) out.gestureLongPressMs = press;
  const info = row.institutionInfo;
  if (info && typeof info === 'object' && !Array.isArray(info)) {
    out.institutionInfo = Object.fromEntries(
      Object.entries(info)
        .filter(([, value]) => value && typeof value === 'object' && !Array.isArray(value))
        .map(([id, value]) => [institutionId(id), reportInfo(value)]),
    );
  }
  return out as Partial<DevicePrefs>;
}
