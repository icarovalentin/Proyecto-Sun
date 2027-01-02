import { matchesSavedGuardiaTariff } from '../guardias/registroModel';
import {
  detectRecurringConflicts,
  generateRecurringDates,
  RecurringSeriesConflictError,
  type RecurrenceRule,
  type RecurringBlockMode,
} from '../guardias/recurrenceModel';
import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  GUARDIA_TIPOS,
  addDays,
  batchKey,
  buildBatches,
  blockShift,
  canMoveGuardia,
  createRecord,
  findCobro,
  holidayLookupContract,
  isGuardiaLocked,
  isTariffBlocked,
  preview,
  periodOf,
  randomIds,
  rescheduleGuardiaV5,
  resetGuardiaAmount,
  setGuardiaAmount,
  shiftPricingKey,
  snapshotV5,
  split24,
  systemClock,
  todayIn,
  latestTimestamp,
  sameRecord,
  nextTimestamp,
  TariffBlockedError,
  touch,
  validateCobro,
  validatePago,
  sumAmounts,
  validateGuardia,
  validateInstitution,
  checkRateThreshold,
  collectBatchRateWarnings,
  findPricingInstitution,
  guardiaTipo,
  normalizeCoberturaDe,
  type Amount,
  type Batch,
  softDelete,
  type Clock,
  type Cobro,
  type Pago,
  type CountryCode,
  type Create24hOptions,
  type Guardia,
  type GuardiaInput,
  type GuardiaTipo,
  type HHMM,
  type Holiday,
  conflictsFor,
  type HolidayKind,
  type HolidayOverride,
  type IdSource,
  type Institution,
  type IsoDate,
  type Jornada,
  type Locale,
  type Period,
  type Profile,
  type RatingContext,
  type TipoDiaOuBloqueado,
  type ValidatedCalendar,
  type Rates,
  type ShiftTimes,
  type HolidayRow,
} from '@sun/core';
import { createTranslator, type Translator } from '@sun/i18n';
import {
  liveCobroConflicts,
  LocalRepository,
  pruneCobroConflicts,
  GuardiaConflictError,
  LockedError,
  sameContent,
  sameStoredValue,
  SunDatabase,
  syncOnce,
  withSyncLock,
  type CobroPhoto,
  type MetaItem,
  type RemoteStore,
  type SyncReport,
  type CobroConflict,
  type TrashItem,
} from '@sun/data';
import { clearRegistroSubmission } from '../guardias/registroRecovery';
import { PARTIAL_PAYMENTS_ENABLED } from '../features';
import type { ThemeMode } from '../theme';
import { InvalidBackupError, readBackup } from './backupImport';
import {
  getNativeSqliteBridge,
  persistToNative,
  restoreFromNativeIfNeeded,
  type NativeSqliteBridge,
} from './nativeSqlite';

/** Canonical holiday row for snapshot comparison. */
interface HolidaySnapshotRow {
  countryCode: CountryCode;
  date: IsoDate;
  name: string;
  kind: HolidayKind;
  deletedAt: string | null;
  previousDate: string | null;
}

/** Creates a canonical representation of the holidays table for exact comparison.
 * Includes all fields (countryCode, date, name, kind, deletedAt) to detect any change.
 * Must be synchronous to run inside Dexie transaction without yielding. */
function createHolidaysSnapshot(holidays: readonly HolidayRow[]): readonly HolidaySnapshotRow[] {
  // Sort by countryCode then date for deterministic order
  const sorted = [...holidays].sort((a, b) => {
    const countryCmp = a.countryCode.localeCompare(b.countryCode);
    if (countryCmp !== 0) return countryCmp;
    return a.date.localeCompare(b.date);
  });
  // Return array of canonical objects with all relevant fields
  return sorted.map((h) => ({
    countryCode: h.countryCode,
    date: h.date,
    name: h.name,
    kind: h.kind,
    deletedAt: h.deletedAt ?? null,
    previousDate: h.previousDate ?? null,
  }));
}

/** Compares two holidays snapshots for exact equality. */
function holidaysSnapshotsEqual(
  a: readonly HolidaySnapshotRow[],
  b: readonly HolidaySnapshotRow[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ha = a[i]!;
    const hb = b[i]!;
    if (
      ha.countryCode !== hb.countryCode ||
      ha.date !== hb.date ||
      ha.name !== hb.name ||
      ha.kind !== hb.kind ||
      ha.deletedAt !== hb.deletedAt ||
      ha.previousDate !== hb.previousDate
    ) {
      return false;
    }
  }
  return true;
}

export class ValidationException extends Error {
  constructor(public readonly errors: string[]) {
    super(errors.join(', '));
    this.name = 'ValidationException';
  }
}

/** Same place and same time: an edit that keeps both takes no new time. */
function sameSchedule(a: Guardia, b: Guardia): boolean {
  return (
    a.institutionId === b.institutionId &&
    a.date === b.date &&
    a.start === b.start &&
    a.end === b.end
  );
}

/** Canonical storage value without silently accepting an invalid external input. */
function canonicalGuardiaTipo(tipo: GuardiaTipo | null | undefined): GuardiaTipo {
  if (tipo !== undefined && tipo !== null && !GUARDIA_TIPOS.includes(tipo)) {
    throw new ValidationException(['error.guardia.tipoInvalid']);
  }
  return guardiaTipo({ tipo });
}

/** Optional institution data printed on the monthly PDF report (device-local until sync). */
export interface InstitutionReportInfo {
  legalName: string;
  sector: string;
  contactName: string;
  contactRole: string;
  contact: string;
  address: string;
  ruc: string;
}

export const EMPTY_REPORT_INFO: InstitutionReportInfo = {
  legalName: '',
  sector: '',
  contactName: '',
  contactRole: '',
  contact: '',
  address: '',
  ruc: '',
};

export type SyncedProfile = Profile & {
  profession?: string | null;
  city?: string | null;
  regProf?: string | null;
  ci?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type SyncedInstitution = Institution & {
  reportInfo?: InstitutionReportInfo | null;
};

const PROFILE_SYNC_KEYS = ['profession', 'city', 'regProf', 'ci', 'phone', 'email'] as const;

function hydratePrefsFromSynced(
  prefs: DevicePrefs,
  profile: SyncedProfile | null,
  institutions: readonly SyncedInstitution[],
): DevicePrefs {
  const next: DevicePrefs = {
    ...prefs,
    institutionInfo: { ...prefs.institutionInfo },
  };
  if (profile) {
    for (const key of PROFILE_SYNC_KEYS) {
      const value = profile[key];
      if (typeof value === 'string') next[key] = value;
    }
  }
  for (const inst of institutions) {
    if (inst.reportInfo && typeof inst.reportInfo === 'object') {
      next.institutionInfo[inst.id] = { ...EMPTY_REPORT_INFO, ...inst.reportInfo };
    }
  }
  return next;
}

export interface DevicePrefs {
  theme: ThemeMode;
  profession: string;
  city: string;
  /** Registro profesional, cédula, teléfono y correo: salen en el informe PDF. */
  regProf: string;
  ci: string;
  phone: string;
  email: string;
  institutionInfo: Record<string, InstitutionReportInfo>;
  installTipDismissed: boolean;
  /** Turns every guardia reminder on or off (24, 12 and 2 h); the name is from when it was one. */
  reminderBefore2h: boolean;
  /** The Android app already asked by itself for the notification permission. */
  reminderAsked?: boolean;
  /** The person does not want the team notices on this phone (Android). */
  teamPushOff?: boolean;
  reminderOverdue: boolean;
  equiposNotify: boolean;
  monthlyGoal: Amount | null;
  onboardingDone: boolean;
  gestureDemoDone: boolean;
  /** EX-43: the home-screen widget was already offered on this phone. */
  widgetOfferDone: boolean;
  gestureLongPressMs?: number;
}

const DEFAULT_PREFS: DevicePrefs = {
  theme: 'claro',
  profession: '',
  city: '',
  regProf: '',
  ci: '',
  phone: '',
  email: '',
  institutionInfo: {},
  installTipDismissed: false,
  reminderBefore2h: true,
  reminderOverdue: true,
  equiposNotify: false,
  monthlyGoal: null,
  onboardingDone: false,
  gestureDemoDone: false,
  widgetOfferDone: false,
};

/** Keeps persisted settings inside the three-value theme contract. */
export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === 'claro' || value === 'oscuro' || value === 'auto' ? value : 'claro';
}

/** Keeps the persisted monthly goal inside the Amount contract after JSON round-trips. */
export function normalizeMonthlyGoal(value: unknown): Amount | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

const PREFS_KEY = 'device:prefs';
const SIGNUP_PROGRESS_KEY = 'device:signup-progress';
type SignupProgress = 'guardia' | 'done';

export interface SunBackup {
  version: 1;
  exportedAt: string;
  profile: Profile | null;
  institutions: Institution[];
  guardias: Guardia[];
  cobros: Cobro[];
  /** V2-3 partial payments (optional; older backups have none). */
  pagos?: Pago[];
  prefs?: Partial<DevicePrefs>;
  /** V12-1: receipt photos of the cobros above (optional; older backups have none). */
  cobroPhotos?: CobroPhoto[];
}

/** About 3 MB of JPEG once decoded; the app saves far smaller photos (longest side 1600 px). */
export const COBRO_PHOTO_MAX_CHARS = 4_000_000;
const COBRO_PHOTO_DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function isValidCobroPhoto(value: unknown): value is CobroPhoto {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<CobroPhoto>;
  return (
    typeof p.cobroId === 'string' &&
    p.cobroId.length > 0 &&
    typeof p.dataUrl === 'string' &&
    p.dataUrl.length <= COBRO_PHOTO_MAX_CHARS &&
    COBRO_PHOTO_DATA_URL.test(p.dataUrl) &&
    typeof p.width === 'number' &&
    typeof p.height === 'number' &&
    p.width > 0 &&
    p.height > 0 &&
    typeof p.createdAt === 'string' &&
    Number.isFinite(Date.parse(p.createdAt))
  );
}

export interface SunState {
  ready: boolean;
  postCommitRefreshFailed: boolean;
  profile: Profile | null;
  prefs: DevicePrefs;
  signupProgress: SignupProgress | null;
  country: CountryCode;
  locale: Locale;
  t: Translator;
  today: IsoDate;
  ratingContext: RatingContext;
  institutions: Institution[];
  guardias: Guardia[];
  deletedGuardias: Guardia[];
  /** Names and colors of removed institutions, for the guardias of theirs in the trash. */
  deletedInstitutions: Pick<Institution, 'id' | 'name' | 'color'>[];
  cobros: Cobro[];
  /** V2-3: live partial payments (empty while the feature is off). */
  pagos: Pago[];
  holidays: Holiday[];
  validatedCalendar: ValidatedCalendar | null;
  validatedCalendars: ValidatedCalendar[];
  batches: Batch[];
  pendingChanges: number;
  /** Of those, the ones the server refused; they wait and do not start a sync by themselves. */
  rejectedChanges: number;
  conflicts: TrashItem[];
  /** F3-4: payments set aside because the batch was marked on two devices (see liveCobroConflicts). */
  cobroConflicts: CobroConflict[];
}

export type InstitutionDraft = Pick<Institution, 'name' | 'color' | 'rates' | 'times' | 'diaPago'>;

export interface CobroDraft {
  paidOn: IsoDate;
  amountReceived?: Amount | null;
  note?: string;
}

function buildInitialState(nowDate: () => Date): SunState {
  const country = DEFAULT_COUNTRY;
  const cfg = COUNTRIES[country];
  return {
    ready: false,
    postCommitRefreshFailed: false,
    profile: null,
    prefs: { ...DEFAULT_PREFS },
    signupProgress: null,
    country,
    locale: cfg.locale,
    t: createTranslator(country, cfg.locale),
    today: todayIn(cfg.timeZone, nowDate()),
    ratingContext: {
      holidays: holidayLookupContract(country, []),
      weekendDays: cfg.weekendDays,
    },
    institutions: [],
    guardias: [],
    deletedGuardias: [],
    deletedInstitutions: [],
    cobros: [],
    pagos: [],
    holidays: [],
    validatedCalendar: null,
    validatedCalendars: [],
    batches: [],
    pendingChanges: 0,
    rejectedChanges: 0,
    conflicts: [],
    cobroConflicts: [],
  };
}

/**
 * Reactive offline-first application store backed by @sun/data (Dexie + outbox).
 * Every mutation writes to IndexedDB before updating React state.
 */
/** What a bulk edit changes; whatever is left out stays as it is in each guardia. */
export interface GuardiasChange {
  jornada?: Jornada;
  institutionId?: string;
}

export interface GuardiaPair {
  before: Guardia;
  after: Guardia;
}

export interface GuardiasChangePlan {
  pairs: GuardiaPair[];
  /** Already as asked. */
  unchanged: Guardia[];
  /** In a paid batch, or going to one. */
  locked: Guardia[];
  /** On a date whose tariff is still blocked. */
  unpriced: Guardia[];
}

export class SunStore {
  readonly db: SunDatabase;
  readonly repo: LocalRepository;
  private readonly clock: Clock;
  private readonly ids: IdSource;
  private readonly nowDate: () => Date;
  private readonly nativeBridge: NativeSqliteBridge | null;
  private readonly refreshTimeoutMs: number;
  private state: SunState;
  private refreshTail: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();
  private readonly inFlightBatchKeys = new Map<string, Promise<Guardia[]>>();
  private batchPaymentTail: Promise<void> = Promise.resolve();

  constructor(
    opts: {
      db?: SunDatabase;
      clock?: Clock;
      ids?: IdSource;
      nowDate?: () => Date;
      nativeBridge?: NativeSqliteBridge | null;
      refreshTimeoutMs?: number;
    } = {},
  ) {
    this.db = opts.db ?? new SunDatabase();
    this.clock = opts.clock ?? systemClock;
    this.ids = opts.ids ?? randomIds;
    this.nowDate = opts.nowDate ?? (() => new Date());
    this.nativeBridge =
      opts.nativeBridge !== undefined ? opts.nativeBridge : getNativeSqliteBridge();
    this.refreshTimeoutMs = opts.refreshTimeoutMs ?? 10_000;
    this.repo = new LocalRepository(this.db, this.clock);
    this.state = buildInitialState(this.nowDate);
  }

  /** Restores from native Android SQLite if WebView storage was evicted, then loads state. */
  async init(): Promise<SunState> {
    if (this.nativeBridge) {
      try {
        await restoreFromNativeIfNeeded(this.db, this.nativeBridge);
      } catch {
        // Keep WebView store usable even if native bridge fails.
      }
    }
    return this.refresh();
  }

  private async persistNative(): Promise<void> {
    if (!this.nativeBridge) return;
    try {
      await persistToNative(this.db, this.nativeBridge);
    } catch {
      // Non-fatal: IndexedDB and outbox still hold the data.
    }
  }

  private async refreshAndPersist(): Promise<SunState> {
    try {
      await this.refresh();
    } catch {
      this.state = { ...this.state, postCommitRefreshFailed: true };
      this.emit();
    }
    await this.persistNative();
    return this.state;
  }

  getSnapshot(): SunState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  refresh(): Promise<SunState> {
    const refresh = this.refreshTail.then(() => this.readAndPublishWithTimeout());
    this.refreshTail = refresh.then(
      () => undefined,
      () => undefined,
    );
    return refresh;
  }

  /**
   * Reloads the state when the calendar day changed since the last read (the app stayed
   * open past midnight). Returns null when the day is the same, so callers can poll it cheaply.
   */
  refreshIfDayChanged(): Promise<SunState> | null {
    const { ready, country, today } = this.state;
    if (!ready) return null;
    if (todayIn(COUNTRIES[country].timeZone, this.nowDate()) === today) return null;
    return this.refresh();
  }

  private async readAndPublishWithTimeout(): Promise<SunState> {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.readAndPublishState(() => active),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            active = false;
            reject(new Error('Timed out while refreshing local data'));
          }, this.refreshTimeoutMs);
        }),
      ]);
    } finally {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async readAndPublishState(isActive: () => boolean): Promise<SunState> {
    const userId = this.db.accountId ?? 'local';
    const [
      profiles,
      allInstitutions,
      allGuardias,
      cobros,
      pagos,
      holidays,
      pendingChanges,
      rejectedChanges,
      prefsItem,
      signupProgress,
      conflicts,
      calendars,
      allCobros,
    ] = await Promise.all([
      this.repo.list('profiles'),
      this.repo.list('institutions', { includeDeleted: true }),
      this.repo.list('guardias', { includeDeleted: true }),
      this.repo.list('cobros'),
      this.repo.list('pagos'),
      this.repo.list('holidays', { includeDeleted: true }),
      this.repo.pendingChanges(),
      this.repo.rejectedChanges(),
      this.db.meta.get(PREFS_KEY),
      this.db.meta.get(SIGNUP_PROGRESS_KEY),
      this.db.trash.toArray(),
      this.db.validatedCalendars.where('userId').equals(userId).toArray(),
      this.repo.list('cobros', { includeDeleted: true }),
    ]);

    const profile = (profiles[0] ?? null) as SyncedProfile | null;
    const country = profile?.countryCode ?? DEFAULT_COUNTRY;
    const cfg = COUNTRIES[country];
    const today = todayIn(cfg.timeZone, this.nowDate());

    const validatedCalendar = await this.repo.getValidatedCalendar(
      userId,
      country,
      Number(today.slice(0, 4)),
    );

    const institutions = allInstitutions.filter((i) => !i.deletedAt);
    const deletedInstitutions = allInstitutions
      .filter((i) => Boolean(i.deletedAt))
      .map(({ id, name, color }) => ({ id, name, color }));
    const guardias = allGuardias.filter((g) => !g.deletedAt);
    const deletedGuardias = allGuardias
      .filter((g) => Boolean(g.deletedAt))
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''));

    let parsedPrefs: Partial<DevicePrefs> = {};
    if (prefsItem?.value) {
      try {
        parsedPrefs = JSON.parse(prefsItem.value) as Partial<DevicePrefs>;
      } catch {
        parsedPrefs = {};
      }
    }
    const prefs: DevicePrefs = { ...DEFAULT_PREFS, ...parsedPrefs };
    prefs.theme = normalizeThemeMode(prefs.theme);
    prefs.monthlyGoal = normalizeMonthlyGoal(prefs.monthlyGoal);

    const locale = profile?.locale ?? cfg.locale;
    const userCalendars = calendars
      .filter(
        (calendar) => calendar.country === country && calendar.isComplete && !calendar.deletedAt,
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const defaultLookup = holidayLookupContract(country, holidays);
    const ratingContext: RatingContext = {
      holidays: (date) => {
        const calendar = userCalendars.find((item) => item.year === Number(date.slice(0, 4)));
        return calendar
          ? (calendar.entries.find((entry) => entry.date === date)?.name ?? null)
          : defaultLookup(date);
      },
      weekendDays: cfg.weekendDays,
    };

    // Creation order, as in the reference (IPS Ingavi, Migone, Clínicas).
    const sortedInstitutions = [...institutions].sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name),
    );
    const syncedPrefs = hydratePrefsFromSynced(
      prefs,
      profile,
      sortedInstitutions as SyncedInstitution[],
    );
    const sortedGuardias = [...guardias].sort(
      (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start),
    );
    const batches = buildBatches({
      guardias: sortedGuardias,
      cobros,
      pagos,
      institutions: sortedInstitutions,
      today,
    });

    const next: SunState = {
      ready: true,
      postCommitRefreshFailed: false,
      profile,
      prefs: syncedPrefs,
      signupProgress:
        signupProgress?.value === 'done' || signupProgress?.value === 'guardia'
          ? signupProgress.value
          : null,
      country,
      locale,
      t: createTranslator(country, locale),
      today,
      ratingContext,
      institutions: sortedInstitutions,
      guardias: sortedGuardias,
      deletedGuardias,
      deletedInstitutions,
      cobros,
      pagos,
      holidays,
      validatedCalendar,
      validatedCalendars: userCalendars,
      batches,
      pendingChanges,
      rejectedChanges,
      conflicts,
      cobroConflicts: liveCobroConflicts(conflicts, allCobros),
    };
    if (!isActive()) return this.state;
    this.state = next;
    this.emit();
    return this.state;
  }

  /** Runs a full offline-first sync round (push outbox -> pull cursor) and refreshes state. */
  async syncWithRemote(remote: RemoteStore): Promise<SyncReport> {
    const report = await syncOnce(this.db, remote, this.clock, {
      enabled: PARTIAL_PAYMENTS_ENABLED ? ['pagos'] : [],
    });
    await this.refreshAndPersist();
    return report;
  }

  /** Resolves a LWW conflict item stored in trash: keep the discarded version or discard it. */
  async resolveConflict(seq: number, keepLost: boolean, acceptClash = false): Promise<void> {
    const item = await this.db.trash.get(seq);
    if (item && keepLost && item.entity === 'cobros') {
      // All or nothing: the batch is never left without a payment, nor with two.
      await this.db.transaction(
        'rw',
        [this.db.cobros, this.db.cobroPhotos, this.db.trash, this.db.outbox, this.db.meta],
        async () => {
          await this.useSetAsideCobro(item.record as Cobro);
          await this.db.trash.delete(seq);
        },
      );
      this.notifyCobroPhotos();
      await this.refreshAndPersist();
      return;
    }
    if (item && keepLost && item.entity === 'guardias') {
      const lost = item.record as Guardia;
      const stored = await this.repo.get('guardias', lost.id);
      if (!stored || stored.deletedAt || !sameSchedule(lost, stored))
        await this.refuseOverlap([{ ...lost, deletedAt: null }], acceptClash);
      await this.repo.save('guardias', {
        ...lost,
        deletedAt: null,
        updatedAt: nextTimestamp(this.clock, lost.updatedAt, stored?.updatedAt),
      });
    }
    if (item && !keepLost && item.entity === 'cobros') {
      // "Descartar": the set-aside payment is gone for good, and so is its receipt photo.
      await this.db.transaction('rw', [this.db.cobroPhotos, this.db.trash], async () => {
        await this.db.cobroPhotos.delete((item.record as Cobro).id);
        await this.db.trash.delete(seq);
      });
      this.notifyCobroPhotos();
      await this.refreshAndPersist();
      return;
    }
    await this.db.trash.delete(seq);
    await this.refreshAndPersist();
  }

  /**
   * F3-4 "Usar este cobro": the payment set aside comes back as a new payment of the batch (same
   * date, amount and note, and its receipt photo), and the active one goes to the Papelera, so a
   * batch never has two payments. A new payment, created after the removal, tells every device
   * that the person chose it (see liveCobroConflicts), so none warns again.
   */
  private async useSetAsideCobro(lost: Cobro): Promise<void> {
    const batch = (await this.repo.list('cobros', { includeDeleted: true })).filter(
      (c) => c.institutionId === lost.institutionId && c.period === lost.period,
    );
    const id = this.ids.newId();
    const now = this.clock.now();
    // Another device's clock can run ahead of this one. The removal must be newer than anything
    // stored for the batch, or the server keeps the active payment; the new payment must come
    // after the removal, or the server and the rule take it as replaced again.
    const removedAt = nextTimestamp(this.clock, ...batch.map((c) => c.updatedAt));
    for (const cobro of batch) {
      if (cobro.deletedAt) continue;
      await this.db.trash.add({
        entity: 'cobros',
        record: cobro,
        lostAt: now,
        source: 'swap',
        keptId: id,
      });
      await this.repo.save('cobros', { ...cobro, deletedAt: removedAt, updatedAt: removedAt });
    }
    const at = nextTimestamp(this.clock, removedAt);
    await this.repo.save('cobros', { ...lost, id, createdAt: at, updatedAt: at, deletedAt: null });
    // The receipt photo moves with the payment; the old link goes, so swaps never pile up copies.
    const photo = await this.db.cobroPhotos.get(lost.id);
    if (photo) {
      await this.db.cobroPhotos.put({ ...photo, cobroId: id });
      await this.db.cobroPhotos.delete(lost.id);
    }
  }

  async saveProfile(
    changes: Partial<Pick<Profile, 'displayName' | 'countryCode' | 'locale'>>,
  ): Promise<Profile> {
    const existing = this.state.profile;
    const next: Profile = existing
      ? touch(existing, changes, this.clock)
      : createRecord(
          {
            displayName: changes.displayName ?? null,
            countryCode: changes.countryCode ?? DEFAULT_COUNTRY,
            locale: changes.locale ?? COUNTRIES[changes.countryCode ?? DEFAULT_COUNTRY].locale,
          },
          this.clock,
          this.ids,
        );
    await this.repo.save('profiles', next);
    await this.refreshAndPersist();
    return next;
  }

  async saveInstitution(draft: InstitutionDraft, existingId?: string): Promise<Institution> {
    const errors = validateInstitution(draft);
    if (errors.length) throw new ValidationException(errors);

    const existing = existingId
      ? this.state.institutions.find((i) => i.id === existingId)
      : undefined;
    const record: Institution = existing
      ? touch(existing, draft, this.clock)
      : createRecord(draft, this.clock, this.ids);

    await this.repo.save('institutions', record);
    await this.refreshAndPersist();
    return record;
  }

  /**
   * Refuses a time that is already taken, against the saved guardias and among the new ones. At
   * the same institution always; at another one, unless the person was warned twice and accepted
   * (`acceptClash`). Call it inside the transaction that writes.
   */
  private async refuseOverlap(candidates: readonly Guardia[], acceptClash = false): Promise<void> {
    const ids = new Set(candidates.map((g) => g.id));
    // Changing several at once: each one counts where it is going, not where it was.
    const saved = (await this.db.guardias.toArray()).filter((g) => !ids.has(g.id));
    const others = [...saved, ...candidates];
    let elsewhere = false;
    for (const g of candidates) {
      const { overlaps } = conflictsFor(g, others);
      if (overlaps.some((o) => o.institutionId === g.institutionId))
        throw new ValidationException(['error.guardia.overlap']);
      elsewhere ||= overlaps.length > 0;
    }
    if (elsewhere && !acceptClash) throw new ValidationException(['error.guardia.overlapOther']);
  }

  /** Validates institution draft and returns rate warning if any (no persistence). */
  validateInstitutionDraft(draft: InstitutionDraft): {
    rateWarning: {
      key: string;
      tipoDia: string;
      jornada: string;
      rate: Amount;
      baseRate: Amount;
      ratio: number;
    } | null;
  } {
    const rateWarningResult = checkRateThreshold(draft.rates);
    return { rateWarning: rateWarningResult };
  }

  /** Deletes the institution and its guardias (ref 30). Refuses if any guardia is in a paid batch. */
  async removeInstitution(id: string): Promise<void> {
    // All or nothing: a paid batch found halfway must not leave part of the guardias removed.
    await this.db.transaction(
      'rw',
      [
        this.db.guardias,
        this.db.cobros,
        this.db.pagos,
        this.db.institutions,
        this.db.outbox,
        this.db.meta,
      ],
      async () => {
        const own = (await this.db.guardias.where('institutionId').equals(id).toArray()).filter(
          (g) => !g.deletedAt,
        );
        const cobros = await this.repo.list('cobros');
        const locked = own.find((g) => isGuardiaLocked(g, cobros));
        if (locked) throw new LockedError(locked.id);
        for (const g of own) await this.repo.remove('guardias', g.id);
        for (const pago of await this.repo.list('pagos')) {
          if (pago.institutionId === id) await this.repo.remove('pagos', pago.id);
        }
        await this.repo.remove('institutions', id);
      },
    );
    await this.refreshAndPersist();
  }

  async saveGuardia(
    institutionId: string,
    input: GuardiaInput & {
      resetAmount?: boolean;
      manualTipoDia?: TipoDiaOuBloqueado;
      tipo?: GuardiaTipo | null;
      coberturaDe?: string | null;
      institucionOriginalId?: string | null;
      /** The person saw both warnings about a guardia at another institution at that time. */
      acceptClash?: boolean;
    },
    existingId?: string,
    expectedGuardia?: Guardia,
  ): Promise<Guardia> {
    const record = await this.db.transaction(
      'rw',
      [
        this.db.holidays,
        this.db.institutions,
        this.db.validatedCalendars,
        this.db.guardias,
        this.db.cobros,
        this.db.outbox,
        this.db.meta,
      ],
      async () => {
        const stateInst = this.state.institutions.find((i) => i.id === institutionId);
        const inst = await this.repo.get('institutions', institutionId);
        if (!inst || inst.deletedAt || !stateInst)
          throw new ValidationException(['error.guardia.institutionRequired']);
        if (!sameStoredValue(inst, stateInst))
          throw new ValidationException(['reg.editDataChanged']);

        const existing = existingId ? await this.repo.get('guardias', existingId) : undefined;
        const expected = expectedGuardia ?? this.state.guardias.find((g) => g.id === existingId);
        if (
          existingId &&
          (!existing || existing.deletedAt || !expected || !sameStoredValue(existing, expected))
        ) {
          throw new ValidationException(['reg.editDataChanged']);
        }
        // Canonicalize creation and explicit type changes only; omitted edits preserve legacy null.
        const preserveStoredTipo = existing !== undefined && input.tipo === undefined;
        const tipo = preserveStoredTipo
          ? (existing?.tipo ?? null)
          : canonicalGuardiaTipo(input.tipo);
        const coberturaDe =
          tipo === 'cobertura' || (preserveStoredTipo && tipo == null)
            ? normalizeCoberturaDe(
                input.coberturaDe !== undefined ? input.coberturaDe : existing?.coberturaDe,
              )
            : null;
        const requestedOriginalId =
          input.institucionOriginalId !== undefined
            ? input.institucionOriginalId
            : existing?.institucionOriginalId;
        const institucionOriginalId = tipo === 'regular' ? null : (requestedOriginalId ?? null);
        // Non-regular shifts with an original institution use its rates; unknown ids are refused.
        const statePricingInstitution = findPricingInstitution(
          inst,
          this.state.institutions,
          institucionOriginalId,
        );
        const pricingInstitution = institucionOriginalId
          ? await this.repo.get('institutions', institucionOriginalId)
          : inst;
        if (institucionOriginalId && !statePricingInstitution && !pricingInstitution) {
          throw new ValidationException(['error.guardia.institucionOriginalInvalid']);
        }
        if (
          pricingInstitution?.deletedAt ||
          !sameStoredValue(pricingInstitution, statePricingInstitution)
        )
          throw new ValidationException(['reg.editDataChanged']);
        if (institucionOriginalId && !pricingInstitution) {
          throw new ValidationException(['error.guardia.institucionOriginalInvalid']);
        }

        if (
          input.bonificacion !== undefined &&
          input.bonificacion !== null &&
          (!Number.isSafeInteger(input.bonificacion) || input.bonificacion < 0)
        ) {
          throw new ValidationException(['error.guardia.bonificacionInvalid']);
        }

        const { ratingContext, country } = this.state;
        const holidays = await this.repo.list('holidays', { includeDeleted: true });
        const validatedCalendar = await this.repo.getValidatedCalendar(
          this.db.accountId ?? 'local',
          country,
          Number(input.date.slice(0, 4)),
        );
        const holidayTable = holidays as readonly HolidayRow[];
        const manualAmount = input.amount;

        let record: Guardia;
        if (existing) {
          // V5: Use rescheduleGuardiaV5 for existing guardias
          let updated = touch(
            existing,
            {
              institutionId,
              note: input.note ?? existing.note,
              tipo,
              coberturaDe,
              institucionOriginalId,
            },
            this.clock,
          );
          const editErrors = validateGuardia({
            institutionId,
            date: input.date,
            start: input.start,
            end: input.end,
            amount: input.amount ?? updated.amount,
            tipo,
            coberturaDe,
            institucionOriginalId,
          });
          if (editErrors.length) throw new ValidationException(editErrors);
          const bonificacion =
            input.bonificacion === undefined
              ? (existing.bonificacion ?? 0)
              : (input.bonificacion ?? 0);
          const holidayOverride =
            input.holidayOverride === undefined && input.date === existing.date
              ? (existing.holidayOverride ?? null)
              : (input.holidayOverride ?? null);
          const resetManualAmount = input.resetAmount && existing.amountIsManual;
          const needsRepricing =
            resetManualAmount ||
            !matchesSavedGuardiaTariff(existing, {
              institutionId,
              institucionOriginalId,
              date: input.date,
              start: input.start,
              end: input.end,
              bonificacion,
              holidayOverride,
            });
          if (needsRepricing) {
            if (resetManualAmount) updated = resetGuardiaAmount(updated, this.clock);
            updated = rescheduleGuardiaV5(
              updated,
              inst,
              {
                date: input.date,
                start: input.start,
                end: input.end,
                bonificacion,
                holidayOverride,
              },
              holidayTable,
              validatedCalendar,
              country,
              this.clock,
              { pricingInstitution: pricingInstitution ?? undefined },
            );
          }
          if (input.amount !== undefined) {
            updated = setGuardiaAmount(updated, input.amount, this.clock);
          }
          record = updated;
        } else {
          // An uncertain holiday transfer blocks the tariff even with a manual amount.
          const previewAmount =
            manualAmount ?? preview(inst.rates, input, ratingContext).suggestedAmount;
          const errors = validateGuardia({
            institutionId,
            date: input.date,
            start: input.start,
            end: input.end,
            amount: previewAmount,
            bonificacion: input.bonificacion,
            holidayOverride: input.holidayOverride,
            tipo,
            coberturaDe,
            institucionOriginalId,
          });
          if (errors.length) throw new ValidationException(errors);

          // Use V5 snapshot with full holiday table and validated calendar
          record = createRecord(
            {
              institutionId: inst.id,
              date: input.date,
              start: input.start,
              end: input.end,
              ...snapshotV5({
                institution: { id: inst.id, rates: inst.rates },
                shift: {
                  date: input.date,
                  start: input.start,
                  end: input.end,
                  bonificacion: input.bonificacion ?? 0,
                  holidayOverride: input.holidayOverride ?? null,
                },
                holidayTable,
                validatedCalendar,
                manualAmount,
                country,
                pricingInstitution: pricingInstitution ?? undefined,
              }),
              note: input.note ?? '',
              tipo,
              coberturaDe,
              institucionOriginalId,
            },
            this.clock,
            this.ids,
          );
        }

        // Saving an edit that changes nothing writes nothing: a new stamp alone would only send
        // the same guardia around again.
        if (existing && sameRecord({ ...record, updatedAt: existing.updatedAt }, existing)) {
          return existing;
        }
        // A pair saved by an older version can still be corrected; only a new time is checked.
        if (!existing || !sameSchedule(record, existing))
          await this.refuseOverlap([record], input.acceptClash);
        return this.repo.saveGuardia(record);
      },
    );
    await this.refreshAndPersist();
    return record;
  }

  async save24hGuardia(
    institutionId: string,
    date: IsoDate,
    startWith: Jornada = 'diurna',
    options?: Amount | Create24hOptions | null,
  ): Promise<[Guardia, Guardia]> {
    const inst = this.state.institutions.find((i) => i.id === institutionId);
    if (!inst) throw new ValidationException(['error.guardia.institutionRequired']);

    const bonus = typeof options === 'object' && options !== null ? options.bonificacion : options;
    if (bonus !== undefined && bonus !== null && (!Number.isSafeInteger(bonus) || bonus < 0)) {
      throw new ValidationException(['error.guardia.bonificacionInvalid']);
    }

    const shifts = split24(date, inst.times, startWith);
    const details = typeof options === 'object' && options !== null ? options : null;
    const tipo = canonicalGuardiaTipo(details?.tipo);
    const coberturaDe = tipo === 'cobertura' ? normalizeCoberturaDe(details?.coberturaDe) : null;
    const institucionOriginalId =
      tipo === 'regular' ? null : (details?.institucionOriginalId ?? null);
    const pricingInstitution = findPricingInstitution(
      inst,
      this.state.institutions,
      institucionOriginalId,
    );
    if (institucionOriginalId && !pricingInstitution) {
      throw new ValidationException(['error.guardia.institucionOriginalInvalid']);
    }
    const records: Guardia[] = [];
    for (const shift of shifts) {
      const year = Number(shift.date.slice(0, 4));
      const validatedCalendar = await this.repo.getValidatedCalendar(
        this.db.accountId ?? 'local',
        this.state.country,
        year,
      );
      records.push(
        createRecord(
          {
            institutionId: inst.id,
            date: shift.date,
            start: shift.start,
            end: shift.end,
            ...snapshotV5({
              institution: inst,
              shift: {
                ...shift,
                bonificacion: bonus ?? 0,
                holidayOverride: shift.date === date ? (details?.holidayOverride ?? null) : null,
              },
              holidayTable: this.state.holidays,
              validatedCalendar,
              manualAmount: details?.amount,
              country: this.state.country,
              pricingInstitution: pricingInstitution ?? undefined,
            }),
            note: details?.note ?? '',
            tipo,
            coberturaDe,
            institucionOriginalId,
          },
          this.clock,
          this.ids,
        ),
      );
    }
    const pair: [Guardia, Guardia] = [records[0]!, records[1]!];
    for (const g of pair) {
      const fieldErrors = validateGuardia(g);
      if (fieldErrors.length) throw new ValidationException(fieldErrors);
    }
    const cobros = await this.repo.list('cobros');
    for (const g of pair) {
      if (isGuardiaLocked(g, cobros)) throw new LockedError(g.id);
    }
    await this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.outbox, this.db.meta],
      async () => {
        await this.refuseOverlap(pair);
        await this.repo.saveGuardias(pair);
      },
    );
    await this.refreshAndPersist();
    return pair;
  }

  /**
   * Validates every selected date and returns batch rate warnings (when resolved rate >= 5x base week rate).
   * Does NOT persist anything - use for pre-confirmation.
   */
  async validateGuardiasBatch(draft: {
    institutionId: string;
    dates: readonly IsoDate[];
    blockMode: 'diurna' | 'nocturna' | '24h';
    start: HHMM;
    end: HHMM;
    startWith24?: Jornada;
    bonificacion?: Amount | null;
    amount?: Amount;
    note?: string;
    holidayOverride?: HolidayOverride | null;
    tipo?: GuardiaTipo | null;
    coberturaDe?: string | null;
    institucionOriginalId?: string | null;
  }): Promise<{
    batchRateWarnings: Array<{
      tipoDia: string;
      count: number;
      rate: Amount;
      baseRate: Amount;
      ratio: number;
    }>;
  }> {
    const uniqueDates = [...new Set(draft.dates)].sort();
    if (uniqueDates.length === 0) return { batchRateWarnings: [] };

    const [inst, profiles, holidays] = await Promise.all([
      this.repo.get('institutions', draft.institutionId),
      this.repo.list('profiles'),
      this.repo.list('holidays', { includeDeleted: true }),
    ]);
    if (!inst || inst.deletedAt)
      throw new ValidationException(['error.guardia.institutionRequired']);

    const tipo = canonicalGuardiaTipo(draft.tipo);
    const coberturaDe = tipo === 'cobertura' ? normalizeCoberturaDe(draft.coberturaDe) : null;
    const institucionOriginalId = tipo === 'regular' ? null : (draft.institucionOriginalId ?? null);
    const pricingInstitution = findPricingInstitution(
      inst,
      this.state.institutions,
      institucionOriginalId,
    );
    if (institucionOriginalId && !pricingInstitution) {
      throw new ValidationException(['error.guardia.institucionOriginalInvalid']);
    }

    if (
      draft.bonificacion !== undefined &&
      draft.bonificacion !== null &&
      (!Number.isSafeInteger(draft.bonificacion) || draft.bonificacion < 0)
    ) {
      throw new ValidationException(['error.guardia.bonificacionInvalid']);
    }
    if (draft.amount !== undefined && (!Number.isSafeInteger(draft.amount) || draft.amount < 0)) {
      throw new ValidationException(['error.guardia.amountInvalid']);
    }

    const bonus = draft.bonificacion ?? 0;
    const country = profiles[0]?.countryCode ?? DEFAULT_COUNTRY;
    const ratingContext: RatingContext = {
      holidays: holidayLookupContract(country, holidays),
      weekendDays: COUNTRIES[country].weekendDays,
    };
    const shiftsForWarning: ShiftTimes[] = [];
    const holidayOverride = uniqueDates.length === 1 ? draft.holidayOverride : null;
    for (const date of uniqueDates) {
      if (draft.blockMode === '24h') {
        // We need to create shifts to check warnings - just use blockShift for this
        const a = blockShift(date, inst.times, draft.startWith24 ?? 'diurna');
        const b = blockShift(
          draft.startWith24 === 'nocturna' ? addDays(date, 1) : date,
          inst.times,
          draft.startWith24 === 'nocturna' ? 'diurna' : 'nocturna',
        );
        shiftsForWarning.push({
          date,
          start: a.start,
          end: a.end,
          bonificacion: bonus,
          holidayOverride: a.holidayOverride ?? null,
        });
        shiftsForWarning.push({
          date: b.date,
          start: b.start,
          end: b.end,
          bonificacion: bonus,
          holidayOverride: b.holidayOverride ?? null,
        });
      } else {
        shiftsForWarning.push({
          date,
          start: draft.start,
          end: draft.end,
          bonificacion: bonus,
          holidayOverride,
        });
      }
    }

    const allErrors = new Set<string>();
    for (const shift of shiftsForWarning) {
      for (const error of validateGuardia({
        institutionId: draft.institutionId,
        date: shift.date,
        start: shift.start,
        end: shift.end,
        amount: draft.amount ?? 0,
        bonificacion: bonus,
        holidayOverride: shift.holidayOverride,
        tipo,
        coberturaDe,
        institucionOriginalId,
      })) {
        allErrors.add(error);
      }
    }
    if (allErrors.size > 0) throw new ValidationException([...allErrors]);

    // Warnings must use the same original-institution rates as the eventual write.
    const batchRateWarnings = collectBatchRateWarnings(
      (pricingInstitution ?? inst).rates,
      shiftsForWarning,
      ratingContext,
    );

    return { batchRateWarnings };
  }

  /**
   * Validates every selected date, creates one guardia per date (or 24h pair per date),
   * writes them atomically in a single transaction, and deduplicates retries via `idempotencyKey`.
   * Returns guardias only (preserves original contract). Batch rate warnings are available via validateGuardiasBatch.
   */
  async saveGuardiasBatch(
    draft: {
      institutionId: string;
      dates: readonly IsoDate[];
      blockMode: 'diurna' | 'nocturna' | '24h';
      start: HHMM;
      end: HHMM;
      startWith24?: Jornada;
      bonificacion?: Amount | null;
      amount?: Amount;
      note?: string;
      idempotencyKey?: string;
      expectedPricing?: readonly string[] | null;
      holidayOverride?: HolidayOverride | null;
      /** Guardias esporádicas for the whole batch. */
      tipo?: GuardiaTipo | null;
      /** Who is covered (required when tipo='cobertura'). */
      coberturaDe?: string | null;
      /** Original institution whose rates price the shifts. */
      institucionOriginalId?: string | null;
      /** Rejects overlap or same-day conflicts against persisted guardias. */
      rejectConflicts?: boolean;
      /** The person saw both warnings about guardias at another institution at that time. */
      acceptClash?: boolean;
    },
    stagedDraft?: MetaItem,
  ): Promise<Guardia[]> {
    const { idempotencyKey } = draft;
    if (idempotencyKey) {
      const inFlight = this.inFlightBatchKeys.get(idempotencyKey);
      if (inFlight) return inFlight;
    }

    const write = async () => {
      const uniqueDates = [...new Set(draft.dates)].sort();
      if (idempotencyKey) {
        const expectedCount = uniqueDates.length * (draft.blockMode === '24h' ? 2 : 1);
        const committedBefore = await this.repo.findCommittedGuardiasBatch(
          idempotencyKey,
          expectedCount,
        );
        if (committedBefore) {
          return [...committedBefore];
        }
      }

      const inst = await this.repo.get('institutions', draft.institutionId);
      const profiles = await this.repo.list('profiles');
      const holidays = await this.repo.list('holidays', { includeDeleted: true });
      if (!inst || inst.deletedAt)
        throw new ValidationException(['error.guardia.institutionRequired']);

      if (uniqueDates.length === 0) throw new ValidationException(['error.guardia.dateInvalid']);

      const tipo = canonicalGuardiaTipo(draft.tipo);
      const coberturaDe = tipo === 'cobertura' ? normalizeCoberturaDe(draft.coberturaDe) : null;
      const institucionOriginalId =
        tipo === 'regular' ? null : (draft.institucionOriginalId ?? null);
      // Any non-regular tipo with an original institution prices by that table.
      const pricingInstitution = findPricingInstitution(
        inst,
        this.state.institutions,
        institucionOriginalId,
      );
      if (institucionOriginalId && !pricingInstitution) {
        throw new ValidationException(['error.guardia.institucionOriginalInvalid']);
      }
      if (
        draft.bonificacion !== undefined &&
        draft.bonificacion !== null &&
        (!Number.isSafeInteger(draft.bonificacion) || draft.bonificacion < 0)
      ) {
        throw new ValidationException(['error.guardia.bonificacionInvalid']);
      }
      if (draft.amount !== undefined && (!Number.isSafeInteger(draft.amount) || draft.amount < 0)) {
        throw new ValidationException(['error.guardia.amountInvalid']);
      }

      const bonus = draft.bonificacion ?? 0;
      const country = profiles[0]?.countryCode ?? DEFAULT_COUNTRY;
      const holidayTable = holidays as readonly HolidayRow[];
      const records: Guardia[] = [];
      const holidayOverride = uniqueDates.length === 1 ? draft.holidayOverride : null;
      const calendarsByYear = new Map<number, ValidatedCalendar | null>();
      const calendarFor = async (date: IsoDate): Promise<ValidatedCalendar | null> => {
        const year = Number(date.slice(0, 4));
        if (!calendarsByYear.has(year)) {
          calendarsByYear.set(
            year,
            await this.repo.getValidatedCalendar(this.db.accountId ?? 'local', country, year),
          );
        }
        return calendarsByYear.get(year) ?? null;
      };
      for (const date of uniqueDates) {
        if (draft.blockMode === '24h') {
          // For 24h, create two guardias using V5 snapshot
          // Apply holidayOverride to the first shift only (matching evaluateRegistro behavior)
          // 24h batches don't use manual amount (two shifts with different rates)
          const [firstShift, secondShift] = split24(
            date,
            inst.times,
            draft.startWith24 ?? 'diurna',
          );
          const firstValidatedCalendar = await calendarFor(firstShift.date);
          const secondValidatedCalendar = await calendarFor(secondShift.date);

          const firstRecord = createRecord(
            {
              institutionId: inst.id,
              date: firstShift.date,
              start: firstShift.start,
              end: firstShift.end,
              ...snapshotV5({
                institution: { id: inst.id, rates: inst.rates },
                shift: {
                  date: firstShift.date,
                  start: firstShift.start,
                  end: firstShift.end,
                  bonificacion: bonus,
                  holidayOverride: uniqueDates.length === 1 ? draft.holidayOverride : null,
                },
                holidayTable,
                validatedCalendar: firstValidatedCalendar,
                manualAmount: undefined,
                country,
                pricingInstitution: pricingInstitution ?? undefined,
              }),
              note: draft.note ?? '',
              tipo,
              coberturaDe,
              institucionOriginalId,
            },
            this.clock,
            this.ids,
          );
          const secondRecord = createRecord(
            {
              institutionId: inst.id,
              date: secondShift.date,
              start: secondShift.start,
              end: secondShift.end,
              ...snapshotV5({
                institution: { id: inst.id, rates: inst.rates },
                shift: {
                  date: secondShift.date,
                  start: secondShift.start,
                  end: secondShift.end,
                  bonificacion: bonus,
                  holidayOverride: null,
                },
                holidayTable,
                validatedCalendar: secondValidatedCalendar,
                manualAmount: undefined,
                country,
                pricingInstitution: pricingInstitution ?? undefined,
              }),
              note: draft.note ?? '',
              tipo,
              coberturaDe,
              institucionOriginalId,
            },
            this.clock,
            this.ids,
          );
          records.push(firstRecord, secondRecord);
        } else {
          const validatedCalendar = await calendarFor(date);
          records.push(
            createRecord(
              {
                institutionId: inst.id,
                date,
                start: draft.start,
                end: draft.end,
                ...snapshotV5({
                  institution: { id: inst.id, rates: inst.rates },
                  shift: {
                    date,
                    start: draft.start,
                    end: draft.end,
                    bonificacion: bonus,
                    holidayOverride,
                  },
                  holidayTable,
                  validatedCalendar,
                  manualAmount: draft.amount,
                  country,
                  pricingInstitution: pricingInstitution ?? undefined,
                }),
                note: draft.note ?? '',
                tipo,
                coberturaDe,
                institucionOriginalId,
              },
              this.clock,
              this.ids,
            ),
          );
        }
      }

      if (draft.blockMode === '24h') {
        const cobros = await this.repo.list('cobros');
        for (const g of records) {
          if (isGuardiaLocked(g, cobros)) throw new LockedError(g.id);
        }
      }
      const allErrors = new Set<string>();
      for (const g of records) {
        for (const err of validateGuardia(g)) allErrors.add(err);
      }
      if (allErrors.size > 0) throw new ValidationException([...allErrors]);

      if (draft.rejectConflicts) {
        const existingGuardias = await this.repo.list('guardias');
        const conflicts = detectRecurringConflicts(
          records.map((record) => ({
            occurrenceDate: record.date,
            date: record.date,
            start: record.start,
            end: record.end,
          })),
          existingGuardias,
        );
        if (conflicts.length) throw new RecurringSeriesConflictError(conflicts);
      }
      await this.refuseOverlap(records, draft.acceptClash);

      if (
        draft.expectedPricing !== undefined &&
        (draft.expectedPricing?.length !== records.length ||
          records.some((g, index) => shiftPricingKey(g, g) !== draft.expectedPricing?.[index]))
      ) {
        throw new ValidationException(['reg.pendingPricingChanged']);
      }

      const saved = await this.repo.saveGuardias(records, idempotencyKey, stagedDraft);
      return saved;
    };

    const work = (async () => {
      let result: Guardia[];
      try {
        result = await this.db.transaction(
          'rw',
          [
            this.db.institutions,
            this.db.profiles,
            this.db.holidays,
            this.db.validatedCalendars,
            this.db.guardias,
            this.db.cobros,
            this.db.outbox,
            this.db.meta,
          ],
          async () => {
            const saved = await write();
            if (stagedDraft && idempotencyKey) {
              await clearRegistroSubmission(this.db, idempotencyKey);
            }
            return saved;
          },
        );
      } catch (err) {
        if (
          err instanceof ValidationException &&
          err.errors.includes('reg.pendingPricingChanged')
        ) {
          await this.refresh();
        }
        throw err;
      }
      await this.refreshAndPersist();
      return result;
    })();

    if (idempotencyKey) {
      this.inFlightBatchKeys.set(idempotencyKey, work);
    }
    try {
      return await work;
    } finally {
      if (idempotencyKey) this.inFlightBatchKeys.delete(idempotencyKey);
    }
  }

  async moveGuardia(
    guardiaId: string,
    targetDate: IsoDate,
    acceptClash = false,
  ): Promise<{ before: Guardia; after: Guardia }> {
    const guardia = this.state.guardias.find((g) => g.id === guardiaId);
    if (!guardia) throw new Error(`Guardia ${guardiaId} not found`);
    const inst = this.state.institutions.find((i) => i.id === guardia.institutionId);
    if (!inst) throw new Error(`Institution ${guardia.institutionId} not found`);

    if (!canMoveGuardia(guardia, { date: targetDate }, this.state.cobros)) {
      throw new LockedError(guardia.id);
    }

    const { holidays, country } = this.state;
    const holidayTable = holidays as readonly HolidayRow[];
    const validatedCalendar = await this.repo.getValidatedCalendar(
      this.db.accountId ?? 'local',
      country,
      Number(targetDate.slice(0, 4)),
    );

    const pricingInstitution = findPricingInstitution(
      inst,
      this.state.institutions,
      guardia.institucionOriginalId,
    );
    if (guardia.institucionOriginalId && !pricingInstitution) {
      throw new ValidationException(['error.guardia.institucionOriginalInvalid']);
    }
    const after = rescheduleGuardiaV5(
      guardia,
      inst,
      { date: targetDate, start: guardia.start, end: guardia.end },
      holidayTable,
      validatedCalendar,
      country,
      this.clock,
      { pricingInstitution: pricingInstitution ?? undefined },
    );
    const saved = await this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.outbox, this.db.meta],
      async () => {
        await this.refuseOverlap([after], acceptClash);
        return this.repo.saveGuardia(after);
      },
    );
    await this.refreshAndPersist();
    return { before: guardia, after: saved };
  }

  /**
   * V5: Check if a date is blocked for tariff calculation and get available tipoDia options.
   * Used by UI for bilateral confirmation flow when user tries to create a guardia on a blocked date.
   * Returns null if not blocked, or { isBlocked: true, suggestedTipoDia, fallbackTipoDia } if blocked.
   */
  async checkTariffBlocked(
    date: IsoDate,
    institutionId: string,
  ): Promise<{
    isBlocked: true;
    suggestedTipoDia: TipoDiaOuBloqueado;
    fallbackTipoDia: 'semana' | 'finde';
  } | null> {
    const inst = this.state.institutions.find((i) => i.id === institutionId);
    if (!inst) return null;

    const { holidays, country } = this.state;
    const holidayTable = holidays as readonly HolidayRow[];
    const year = Number(date.slice(0, 4));
    const validatedCalendar = await this.repo.getValidatedCalendar(
      this.db.accountId ?? 'local',
      country,
      year,
    );

    // Check if blocked using V5 contract
    const blocked = isTariffBlocked(country, year, holidayTable, date, validatedCalendar);

    if (!blocked) return null;

    // Date is blocked - get the fallback tipoDia based on day of week
    const { isWeekend } = await import('@sun/core');
    const fallbackTipoDia = isWeekend(date) ? 'finde' : 'semana';

    // The suggested tipoDia is 'bloqueado' - UI should present options to user
    return {
      isBlocked: true,
      suggestedTipoDia: 'bloqueado',
      fallbackTipoDia,
    };
  }

  /**
   * V5: Create a guardia with user-confirmed tipoDia (bilateral confirmation).
   * Use this when user has manually selected a tipoDia for a blocked date.
   */
  async saveGuardiaWithConfirmedTipoDia(
    institutionId: string,
    input: GuardiaInput & { manualTipoDia: TipoDiaOuBloqueado },
    existingId?: string,
  ): Promise<Guardia> {
    // Delegate to saveGuardia which now accepts manualTipoDia
    return this.saveGuardia(institutionId, input, existingId);
  }

  /** Restores a previous guardia snapshot (e.g. Undo move) while bumping updatedAt for LWW sync. */
  async restoreGuardia(
    snapshot: Guardia,
    expected?: Guardia,
    expiresAt?: number,
    acceptClash = false,
  ): Promise<Guardia> {
    // Stamp the restore after whatever is stored now (the move or the removal it undoes),
    // even when this device's clock runs behind.
    const stored = await this.repo.get('guardias', snapshot.id);
    const restored = touch(
      {
        ...snapshot,
        deletedAt: null,
        updatedAt: latestTimestamp(snapshot.updatedAt, expected?.updatedAt, stored?.updatedAt),
      },
      {
        institutionId: snapshot.institutionId,
        date: snapshot.date,
        start: snapshot.start,
        end: snapshot.end,
        jornada: snapshot.jornada,
        tipoDia: snapshot.tipoDia,
        holidayName: snapshot.holidayName,
        holidayOverride: snapshot.holidayOverride ?? null,
        hours: snapshot.hours,
        rate: snapshot.rate,
        suggestedAmount: snapshot.suggestedAmount,
        bonificacion: snapshot.bonificacion ?? 0,
        amount: snapshot.amount,
        amountIsManual: snapshot.amountIsManual,
        note: snapshot.note,
      },
      this.clock,
    );
    // A guardia never comes back without its institution: both are restored, or neither.
    const saved = await this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.institutions, this.db.outbox, this.db.meta],
      async () => {
        const live = await this.repo.get('guardias', restored.id);
        if (!live || live.deletedAt || !sameSchedule(restored, live))
          await this.refuseOverlap([restored], acceptClash);
        const guardia = expected
          ? await this.repo.restoreGuardiaIfUnchanged(restored, expected, expiresAt)
          : await this.repo.saveGuardia(restored);
        const inst = await this.repo.get('institutions', guardia.institutionId);
        if (inst?.deletedAt) {
          await this.repo.save('institutions', touch({ ...inst, deletedAt: null }, {}, this.clock));
        }
        return guardia;
      },
    );
    await this.refreshAndPersist();
    return saved;
  }

  async removeGuardia(id: string): Promise<void> {
    await this.repo.removeGuardia(id);
    await this.refreshAndPersist();
  }

  async removeGuardiaForUndo(
    expected: Guardia,
  ): Promise<{ before: Guardia; deleted: Guardia; expiresAt: number }> {
    const offer = await this.repo.removeGuardiaForUndo(expected);
    await this.refreshAndPersist();
    return offer;
  }

  /** The guardia as the change leaves it, at the institution's block times and current rates. */
  private async guardiaWithChange(g: Guardia, change: GuardiasChange): Promise<Guardia> {
    const inst = await this.repo.get('institutions', change.institutionId ?? g.institutionId);
    if (!inst || inst.deletedAt)
      throw new ValidationException(['error.guardia.institutionRequired']);
    const pricingInstitution = findPricingInstitution(
      inst,
      await this.repo.list('institutions'),
      g.institucionOriginalId,
    );
    if (!pricingInstitution)
      throw new ValidationException(['error.guardia.institucionOriginalInvalid']);
    const { country } = this.state;
    const shift =
      change.jornada && change.jornada !== g.jornada
        ? blockShift(g.date, inst.times, change.jornada)
        : { date: g.date, start: g.start, end: g.end };
    const target = { ...g, institutionId: inst.id };
    if (sameSchedule({ ...target, start: shift.start, end: shift.end }, g)) return g;
    return rescheduleGuardiaV5(
      target,
      inst,
      shift,
      (await this.repo.list('holidays', { includeDeleted: true })) as readonly HolidayRow[],
      await this.repo.getValidatedCalendar(
        this.db.accountId ?? 'local',
        country,
        Number(g.date.slice(0, 4)),
      ),
      country,
      this.clock,
      { pricingInstitution },
    );
  }

  /** What a bulk edit would do, without saving. Clashes are up to the caller. */
  async planGuardiasChange(
    guardias: readonly Guardia[],
    change: GuardiasChange,
  ): Promise<GuardiasChangePlan> {
    const plan: GuardiasChangePlan = { pairs: [], unchanged: [], locked: [], unpriced: [] };
    const { cobros } = this.state;
    for (const before of guardias) {
      if (isGuardiaLocked(before, cobros)) {
        plan.locked.push(before);
        continue;
      }
      try {
        const after = await this.guardiaWithChange(before, change);
        if (after === before) plan.unchanged.push(before);
        else if (isGuardiaLocked(after, cobros)) plan.locked.push(before);
        else plan.pairs.push({ before, after });
      } catch (err) {
        if (!(err instanceof TariffBlockedError)) throw err;
        plan.unpriced.push(before);
      }
    }
    return plan;
  }

  /** Saves a plan the person confirmed: all of it, or nothing if anything moved meanwhile. */
  async saveGuardiasChange(
    pairs: readonly GuardiaPair[],
    change: GuardiasChange,
    acceptClash = false,
  ): Promise<GuardiaPair[]> {
    const saved = await this.db.transaction(
      'rw',
      [
        this.db.institutions,
        this.db.holidays,
        this.db.validatedCalendars,
        this.db.guardias,
        this.db.cobros,
        this.db.outbox,
        this.db.meta,
      ],
      async () => {
        const next: Guardia[] = [];
        for (const { before, after } of pairs) {
          const stored = await this.repo.get('guardias', before.id);
          if (!stored || !sameStoredValue(stored, before))
            throw new ValidationException(['reg.editDataChanged']);
          const now = await this.guardiaWithChange(stored, change);
          // The amounts saved are the ones on screen, also if a rate changed since.
          if (!sameSchedule(now, after) || now.amount !== after.amount)
            throw new ValidationException(['reg.editDataChanged']);
          next.push(now);
        }
        await this.refuseOverlap(next, acceptClash);
        return this.repo.saveGuardias(next);
      },
    );
    await this.refreshAndPersist();
    return saved.map((after, i) => ({ before: pairs[i]!.before, after }));
  }

  /** Deletes several at once, all or nothing. They stay in the Papelera, like any other. */
  async removeGuardias(guardias: readonly Guardia[]): Promise<GuardiaPair[]> {
    const saved = await this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.outbox, this.db.meta],
      async () => {
        for (const g of guardias) {
          if (!sameStoredValue(await this.repo.get('guardias', g.id), g))
            throw new ValidationException(['reg.editDataChanged']);
        }
        return this.repo.saveGuardias(guardias.map((g) => softDelete(g, this.clock)));
      },
    );
    await this.refreshAndPersist();
    return saved.map((after, i) => ({ before: guardias[i]!, after }));
  }

  /** Takes back a bulk edit or a bulk delete, all or nothing, if nothing changed since. */
  async undoGuardias(pairs: readonly GuardiaPair[], acceptClash = false): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.institutions, this.db.outbox, this.db.meta],
      async () => {
        const restored: Guardia[] = [];
        for (const { before, after } of pairs) {
          if (!sameStoredValue(await this.repo.get('guardias', after.id), after))
            throw new GuardiaConflictError('guardia_changed');
          restored.push(
            touch(
              { ...before, updatedAt: latestTimestamp(before.updatedAt, after.updatedAt) },
              {},
              this.clock,
            ),
          );
        }
        await this.refuseOverlap(restored, acceptClash);
        await this.repo.saveGuardias(restored);
        for (const id of new Set(restored.map((g) => g.institutionId))) {
          const inst = await this.repo.get('institutions', id);
          if (inst?.deletedAt)
            await this.repo.save(
              'institutions',
              touch({ ...inst, deletedAt: null }, {}, this.clock),
            );
        }
      },
    );
    await this.refreshAndPersist();
  }

  async markBatchPaid(institutionId: string, period: Period, draft: CobroDraft): Promise<Cobro> {
    const existing = findCobro(this.state.cobros, institutionId, period);
    const amountReceived = draft.amountReceived ?? null;
    const errors = validateCobro({
      institutionId,
      period,
      paidOn: draft.paidOn,
      amountReceived,
    });
    if (errors.length) throw new ValidationException(errors);

    const record: Cobro = existing
      ? touch(
          existing,
          { paidOn: draft.paidOn, amountReceived, note: draft.note ?? existing.note },
          this.clock,
        )
      : createRecord(
          {
            institutionId,
            period,
            paidOn: draft.paidOn,
            amountReceived,
            note: draft.note ?? '',
          },
          this.clock,
          this.ids,
        );
    const saved = await this.repo.saveCobroWithHolidayCheck(record);
    await this.refreshAndPersist();
    return saved;
  }

  /**
   * V2-3: records a payment towards a batch. When the payments reach the total, or `close` is
   * set (paid less and no more will come), the batch is marked cobrado as before.
   *
   * Payment writes for batches run one at a time (a double tap queues, it never doubles), and
   * each one re-reads the batch's payments and cobro inside the same IndexedDB transaction that
   * writes, so two saves (two taps, two tabs) can never take a batch past its total.
   */
  async addBatchPayment(
    institutionId: string,
    period: Period,
    draft: { paidOn: IsoDate; amount: Amount; note?: string; requestId?: string },
    opts: { close?: boolean } = {},
  ): Promise<{ pago: Pago; cobro: Cobro | null }> {
    return this.inBatchPaymentQueue(() =>
      this.addBatchPaymentNow(institutionId, period, draft, opts),
    );
  }

  /** A fresh id for one save on the payment sheet (see `requestId` above). */
  newPaymentRequestId(): string {
    return this.ids.newId();
  }

  private inBatchPaymentQueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.batchPaymentTail.then(work, work);
    this.batchPaymentTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async addBatchPaymentNow(
    institutionId: string,
    period: Period,
    draft: { paidOn: IsoDate; amount: Amount; note?: string; requestId?: string },
    opts: { close?: boolean },
  ): Promise<{ pago: Pago; cobro: Cobro | null }> {
    const errors = validatePago({
      institutionId,
      period,
      paidOn: draft.paidOn,
      amount: draft.amount,
    });
    if (errors.length) throw new ValidationException(errors);
    const batch = this.state.batches.find(
      (b) => b.institutionId === institutionId && b.period === period,
    );
    if (!batch) throw new ValidationException(['error.cobro.amountOverRemaining']);
    const total = batch.total;
    // `requestId` names one save on the screen: the payment takes it as its id, so a retry after
    // an unclear failure (written, but the screen could not reload) finds it and adds nothing.
    const requestId = draft.requestId;
    const pago = createRecord(
      { institutionId, period, paidOn: draft.paidOn, amount: draft.amount, note: draft.note ?? '' },
      this.clock,
      requestId ? { newId: () => requestId } : this.ids,
    );
    const saved = await this.db.transaction(
      'rw',
      [
        this.db.pagos,
        this.db.cobros,
        this.db.guardias,
        this.db.holidays,
        this.db.profiles,
        this.db.validatedCalendars,
        this.db.outbox,
        this.db.meta,
      ],
      async () => {
        const cobros = await this.db.cobros
          .filter((c) => c.institutionId === institutionId && c.period === period)
          .toArray();
        const prior = requestId ? await this.db.pagos.get(requestId) : undefined;
        if (prior && !prior.deletedAt) {
          const priorCobro = findCobro(cobros, institutionId, period);
          // The same save sent again: hand back what was written. If the person changed the
          // amount, the date or chose to close after that first write, never drop the change
          // in silence and never add a second payment: say the first one is already saved.
          const changed =
            prior.amount !== draft.amount ||
            prior.paidOn !== draft.paidOn ||
            (opts.close === true && !priorCobro);
          if (changed) throw new ValidationException(['error.cobro.savedBefore']);
          return { pago: prior, cobro: priorCobro };
        }
        if (findCobro(cobros, institutionId, period)) {
          throw new ValidationException(['error.cobro.alreadyPaid']);
        }
        const before = await this.db.pagos
          .where('[institutionId+period]')
          .equals([institutionId, period])
          .toArray();
        const paidBefore = sumAmounts(before.filter((p) => !p.deletedAt).map((p) => p.amount));
        // A payment can never take the batch past its total: that is a typo, not a payment.
        if (draft.amount > Math.max(0, total - paidBefore)) {
          throw new ValidationException(['error.cobro.amountOverRemaining']);
        }
        await this.repo.save('pagos', pago);
        const paid = paidBefore + draft.amount;
        if (!opts.close && paid < total) return { pago, cobro: null };
        const amountReceived = paid === total ? null : paid;
        const cobroErrors = validateCobro({
          institutionId,
          period,
          paidOn: draft.paidOn,
          amountReceived,
        });
        if (cobroErrors.length) throw new ValidationException(cobroErrors);
        const record: Cobro = createRecord(
          { institutionId, period, paidOn: draft.paidOn, amountReceived, note: '' },
          this.clock,
          this.ids,
        );
        // Same transaction: if the cobro is refused (e.g. holidays not validated), the payment
        // is not left behind either.
        const cobro = await this.repo.saveCobroWithHolidayCheck(record);
        return { pago, cobro };
      },
    );
    await this.refreshAndPersist();
    return saved;
  }

  /** V2-3: removes a partial payment of a batch that is still open. */
  async removeBatchPayment(pago: Pago): Promise<void> {
    await this.inBatchPaymentQueue(async () => {
      await this.db.transaction(
        'rw',
        [this.db.pagos, this.db.cobros, this.db.outbox, this.db.meta],
        async () => {
          const cobros = await this.db.cobros
            .filter((c) => c.institutionId === pago.institutionId && c.period === pago.period)
            .toArray();
          if (findCobro(cobros, pago.institutionId, pago.period)) {
            throw new ValidationException(['error.cobro.alreadyPaid']);
          }
          await this.repo.remove('pagos', pago.id);
        },
      );
      await this.refreshAndPersist();
    });
  }

  /**
   * Unmarks a cobro. Its partial payments were folded into it, so they are soft-deleted in the
   * same transaction: the batch reopens whole and never shows as pending with nothing left.
   */
  async unmarkBatchPaid(cobro: Cobro): Promise<void> {
    await this.inBatchPaymentQueue(async () => {
      await this.db.transaction(
        'rw',
        [this.db.cobros, this.db.pagos, this.db.cobroPhotos, this.db.outbox, this.db.meta],
        async () => {
          await this.repo.unmarkPaid(cobro);
          // The receipt belongs to the cobro record that unmarking erases.
          await this.db.cobroPhotos.delete(cobro.id);
          const pagos = await this.db.pagos
            .where('[institutionId+period]')
            .equals([cobro.institutionId, cobro.period])
            .toArray();
          for (const pago of pagos) {
            if (!pago.deletedAt) await this.repo.remove('pagos', pago.id);
          }
        },
      );
      // F3-4: a payment set aside for this batch no longer has another payment to compete with.
      await pruneCobroConflicts(this.db);
      this.notifyCobroPhotos();
      await this.refreshAndPersist();
    });
  }

  private readonly cobroPhotoListeners = new Set<() => void>();

  /** V12-1: the receipt photo of a cobro, if one was saved on this device. */
  async getCobroPhoto(cobroId: string): Promise<CobroPhoto | null> {
    return (await this.db.cobroPhotos.get(cobroId)) ?? null;
  }

  async saveCobroPhoto(
    cobroId: string,
    photo: Pick<CobroPhoto, 'dataUrl' | 'width' | 'height'>,
  ): Promise<CobroPhoto> {
    const record: CobroPhoto = { cobroId, ...photo, createdAt: this.clock.now() };
    if (!isValidCobroPhoto(record)) throw new ValidationException(['cobro.photoError']);
    await this.db.cobroPhotos.put(record);
    this.notifyCobroPhotos();
    return record;
  }

  async removeCobroPhoto(cobroId: string): Promise<void> {
    await this.db.cobroPhotos.delete(cobroId);
    this.notifyCobroPhotos();
  }

  /** Called whenever a receipt photo is saved or removed; returns the unsubscribe. */
  subscribeCobroPhotos(listener: () => void): () => void {
    this.cobroPhotoListeners.add(listener);
    return () => this.cobroPhotoListeners.delete(listener);
  }

  private notifyCobroPhotos(): void {
    for (const listener of this.cobroPhotoListeners) listener();
  }

  async saveSignupProgress(progress: SignupProgress): Promise<void> {
    if (!this.db.accountId) return;
    await this.db.transaction('rw', this.db.meta, async () => {
      const current = await this.db.meta.get(SIGNUP_PROGRESS_KEY);
      if (current?.value === 'done' || current?.value === progress) return;
      await this.db.meta.put({ key: SIGNUP_PROGRESS_KEY, value: progress });
    });
    await this.refreshAndPersist();
  }

  async savePrefs(changes: Partial<DevicePrefs>): Promise<DevicePrefs> {
    const normalizedChanges = { ...changes };
    if ('theme' in normalizedChanges && normalizedChanges.theme !== undefined) {
      normalizedChanges.theme = normalizeThemeMode(normalizedChanges.theme);
    }
    if ('monthlyGoal' in normalizedChanges && normalizedChanges.monthlyGoal !== undefined) {
      normalizedChanges.monthlyGoal = normalizeMonthlyGoal(normalizedChanges.monthlyGoal);
    }
    const next = { ...this.state.prefs, ...normalizedChanges };
    await this.db.meta.put({ key: PREFS_KEY, value: JSON.stringify(next) });

    const profilePatch: Partial<SyncedProfile> = {};
    let hasProfilePatch = false;
    for (const key of PROFILE_SYNC_KEYS) {
      if (key in changes && changes[key] !== undefined) {
        profilePatch[key] = changes[key];
        hasProfilePatch = true;
      }
    }
    if (hasProfilePatch) {
      const existing = this.state.profile as SyncedProfile | null;
      const nextProfile: SyncedProfile = existing
        ? touch(existing, profilePatch, this.clock)
        : createRecord(
            {
              displayName: null,
              countryCode: DEFAULT_COUNTRY,
              locale: COUNTRIES[DEFAULT_COUNTRY].locale,
              ...profilePatch,
            },
            this.clock,
            this.ids,
          );
      await this.repo.save('profiles', nextProfile);
    }

    if (normalizedChanges.institutionInfo) {
      for (const [instId, info] of Object.entries(normalizedChanges.institutionInfo)) {
        const inst = this.state.institutions.find((i) => i.id === instId) as
          SyncedInstitution | undefined;
        if (!inst) continue;
        const prevJson = JSON.stringify(inst.reportInfo ?? null);
        const nextJson = JSON.stringify(info);
        if (prevJson !== nextJson) {
          await this.repo.save(
            'institutions',
            touch(inst, { reportInfo: info } as Partial<Institution>, this.clock),
          );
        }
      }
    }

    await this.refreshAndPersist();
    return next;
  }

  async exportBackupJson(): Promise<string> {
    const [profiles, institutions, guardias, cobros, pagos] = await Promise.all([
      this.repo.list('profiles'),
      this.repo.list('institutions', { includeDeleted: true }),
      this.repo.list('guardias', { includeDeleted: true }),
      this.repo.list('cobros', { includeDeleted: true }),
      this.repo.list('pagos', { includeDeleted: true }),
    ]);
    const liveCobros = new Set(cobros.filter((c) => !c.deletedAt).map((c) => c.id));
    const cobroPhotos = (await this.db.cobroPhotos.toArray()).filter((p) =>
      liveCobros.has(p.cobroId),
    );
    const payload: SunBackup = {
      version: 1,
      exportedAt: this.clock.now(),
      profile: profiles[0] ?? null,
      institutions,
      guardias,
      cobros,
      ...(pagos.length ? { pagos } : {}),
      prefs: this.state.prefs,
      ...(cobroPhotos.length ? { cobroPhotos } : {}),
    };
    return JSON.stringify(payload, null, 2);
  }

  async wipeLocalData(): Promise<void> {
    await this.db.transaction(
      'rw',
      [
        this.db.profiles,
        this.db.institutions,
        this.db.guardias,
        this.db.cobros,
        this.db.pagos,
        this.db.holidays,
        this.db.validatedCalendars,
        this.db.outbox,
        this.db.trash,
        this.db.meta,
        this.db.cobroPhotos,
      ],
      async () => {
        await Promise.all([
          this.db.cobroPhotos.clear(),
          this.db.profiles.clear(),
          this.db.institutions.clear(),
          this.db.guardias.clear(),
          this.db.cobros.clear(),
          this.db.pagos.clear(),
          this.db.holidays.clear(),
          this.db.validatedCalendars.clear(),
          this.db.outbox.clear(),
          this.db.trash.clear(),
          this.db.meta.clear(),
        ]);
      },
    );
    await this.nativeBridge?.wipeAll().catch(() => undefined);
    await this.refresh();
  }

  async importBackupJson(
    rawText: string,
    opts?: { replace?: boolean },
  ): Promise<{ institutions: number; guardias: number; cobros: number }> {
    let backup: SunBackup;
    try {
      backup = await readBackup(rawText, {
        accountId: this.db.accountId,
        now: this.clock.now(),
        storedIds: async (entity) =>
          new Set(await this.db.entityTable(entity).toCollection().primaryKeys()),
      });
      if (backup.cobroPhotos?.some((photo) => !isValidCobroPhoto(photo))) {
        throw new InvalidBackupError('invalid_photo');
      }
    } catch (err) {
      if (!(err instanceof InvalidBackupError)) throw err;
      throw new ValidationException(['ajustes.importError']);
    }
    const groups = [
      ['profiles', backup.profile ? [backup.profile] : []],
      ['institutions', backup.institutions],
      ['guardias', backup.guardias],
      ['cobros', backup.cobros],
      ['pagos', backup.pagos ?? []],
    ] as const;

    let stillDeleted = 0;
    await withSyncLock(this.db, () =>
      this.db.transaction('rw', this.db.tables, async () => {
        const institutionIds = new Set([
          ...(opts?.replace
            ? []
            : (await this.db.institutions.toArray()).map((record) => record.id)),
          ...backup.institutions.map((record) => record.id),
        ]);
        if (
          [...backup.guardias, ...backup.cobros, ...(backup.pagos ?? [])].some(
            (record) => !institutionIds.has(record.institutionId),
          )
        ) {
          throw new ValidationException(['ajustes.importError']);
        }
        // Adding an old backup never brings back a guardia deleted after that copy was edited: it
        // stays in the Papelera, where the person can restore it.
        const keepsDeletion = (previous: Guardia | undefined, record: Guardia) =>
          !opts?.replace &&
          !!previous?.deletedAt &&
          !record.deletedAt &&
          Date.parse(previous.deletedAt) >= Date.parse(record.updatedAt);
        for (const [entity, records] of groups) {
          const table = this.db.entityTable(entity);
          const incomingIds = new Set(
            records.map((record) =>
              entity === 'profiles' && this.db.accountId ? this.db.accountId : record.id,
            ),
          );
          if (opts?.replace) {
            for (const previous of await table.toArray()) {
              if (incomingIds.has(previous.id) || previous.deletedAt) continue;
              const now = this.clock.now();
              const updatedAt = new Date(
                Math.max(Date.parse(now), Date.parse(previous.updatedAt) + 1),
              ).toISOString();
              await this.db.trash.add({ entity, record: previous, lostAt: now, source: 'import' });
              await this.repo.save(entity, {
                ...previous,
                updatedAt,
                deletedAt: updatedAt,
              } as never);
            }
          }
          for (const record of records) {
            const id = entity === 'profiles' && this.db.accountId ? this.db.accountId : record.id;
            const previous = await table.get(id);
            // Importing one's own backup must not fill the trash with versions to choose between.
            if (previous && sameContent(previous, record)) continue;
            if (
              entity === 'guardias' &&
              keepsDeletion(previous as Guardia | undefined, record as Guardia)
            ) {
              stillDeleted++;
              continue;
            }
            let next = record;
            if (previous && JSON.stringify(previous) !== JSON.stringify(record)) {
              const now = this.clock.now();
              await this.db.trash.add({ entity, record: previous, lostAt: now, source: 'import' });
              next = {
                ...record,
                updatedAt: new Date(
                  Math.max(
                    Date.parse(now),
                    Date.parse(previous.updatedAt) + 1,
                    Date.parse(record.updatedAt),
                  ),
                ).toISOString(),
              };
            }
            await this.repo.save(entity, next as never);
          }
        }
        // A restore brings back the backup's own receipts: with replace, any photo the
        // backup does not carry goes, and in every mode a photo whose cobro is no longer
        // marked paid goes, so an older backup never leaves a stale receipt behind.
        const keptPhotoIds = new Set((backup.cobroPhotos ?? []).map((p) => p.cobroId));
        const activeCobroIds = new Set(
          (await this.db.cobros.toArray()).filter((c) => !c.deletedAt).map((c) => c.id),
        );
        const stalePhotoIds = (await this.db.cobroPhotos.toArray())
          .map((p) => p.cobroId)
          .filter(
            (id) => !activeCobroIds.has(id) || (opts?.replace === true && !keptPhotoIds.has(id)),
          );
        if (stalePhotoIds.length) await this.db.cobroPhotos.bulkDelete(stalePhotoIds);
        if (backup.cobroPhotos?.length) {
          await this.db.cobroPhotos.bulkPut(
            backup.cobroPhotos.filter((p) => activeCobroIds.has(p.cobroId)),
          );
        }
        if (backup.prefs) {
          const merged = { ...this.state.prefs, ...backup.prefs };
          merged.theme = normalizeThemeMode(merged.theme);
          merged.monthlyGoal = normalizeMonthlyGoal(merged.monthlyGoal);
          await this.db.meta.put({ key: PREFS_KEY, value: JSON.stringify(merged) });
        }
      }),
    );
    this.notifyCobroPhotos();
    await this.refreshAndPersist();
    return {
      institutions: backup.institutions.filter((i) => !i.deletedAt).length,
      guardias: backup.guardias.filter((g) => !g.deletedAt).length - stillDeleted,
      cobros: backup.cobros.filter((c) => !c.deletedAt).length,
    };
  }

  /** Saves a validated calendar for the current user/country/year. Pass null to clear. */
  async setValidatedCalendar(calendar: ValidatedCalendar | null): Promise<void> {
    const userId = this.db.accountId ?? 'local';
    const countryCode = this.state.profile?.countryCode ?? DEFAULT_COUNTRY;
    const year = new Date().getFullYear();
    if (calendar) {
      await this.repo.saveValidatedCalendar(calendar);
    } else {
      await this.repo.clearValidatedCalendar(userId, countryCode, year);
    }
    await this.refreshAndPersist();
  }

  /** Gets the current validated calendar. */
  getValidatedCalendar(): ValidatedCalendar | null {
    return this.state.validatedCalendar;
  }

  async getCalendarForYear(year: number): Promise<ValidatedCalendar | null> {
    return this.repo.getValidatedCalendar(this.db.accountId ?? 'local', this.state.country, year);
  }

  /**
   * Recalculates guardias with current institution rates (opt-in, never automatic).
   * Only affects guardias with amountIsManual=false and not locked by cobros.
   * Returns preview of changes before applying, and records in history after applying.
   * Transactional: includes guardias + cobros + outbox + meta for atomicity with rollback on failure.
   * Default previewOnly=true for opt-in; set previewOnly=false to apply after preview confirmation.
   */
  async recalculateGuardiasWithCurrentRates(opts: {
    institutionId: string;
    period: Period;
    previewOnly?: boolean;
    previewSnapshot?: RecalculatePreviewSnapshot; // For apply: pass the snapshot from preview call
  }): Promise<{
    preview: Array<{
      guardiaId: string;
      date: IsoDate;
      oldAmount: Amount;
      newAmount: Amount;
      oldRate: Amount;
      newRate: Amount;
      tipoDia: string;
      jornada: string;
    }>;
    applied?: number;
    previewSnapshot?: RecalculatePreviewSnapshot; // For preview: return snapshot for apply call
  }> {
    const { institutionId, period, previewOnly = true, previewSnapshot } = opts;

    const inst = this.state.institutions.find((i) => i.id === institutionId);
    if (!inst) throw new ValidationException(['error.guardia.institutionRequired']);

    // For preview: use in-memory state (fast, acceptable for preview)
    // For apply: will re-read fresh data inside transaction
    const [cobros, profiles, holidays] = await Promise.all([
      this.repo.list('cobros'),
      this.repo.list('profiles'),
      this.repo.list('holidays', { includeDeleted: true }),
    ]);
    const country = profiles[0]?.countryCode ?? DEFAULT_COUNTRY;
    const periodYear = Number(period.slice(0, 4));
    const validatedCalendar = await this.repo.getValidatedCalendar(
      this.db.accountId ?? 'local',
      country,
      periodYear,
    );
    // Build preview from in-memory state - filter for recalculable guardias only
    const recalculableGuardias = this.state.guardias.filter(
      (g) =>
        g.institutionId === institutionId &&
        periodOf(g.date) === period &&
        !g.deletedAt &&
        !g.amountIsManual &&
        !isGuardiaLocked(g, cobros),
    );

    const previewChanges = recalculableGuardias.flatMap((g) => {
      const next = repriceGuardia(
        g,
        inst,
        this.state.institutions,
        holidays,
        validatedCalendar,
        country,
      );
      return next && next.suggestedAmount !== g.amount ? [recalculatedChange(g, next)] : [];
    });

    // Build preview snapshot with ALL guardia versions and IDs in the period (including manual, locked)
    // This allows detecting: pre-existing manual guardias (not "new"), physical deletions, and edits
    // Also capture institution rates, countryCode, holidays table, and weekendDays to detect calculation input changes
    const allGuardiasInPeriod = this.state.guardias.filter(
      (g) => g.institutionId === institutionId && periodOf(g.date) === period && !g.deletedAt,
    );
    const guardiaVersions: Record<string, string> = {};
    const guardiaIds: string[] = [];
    for (const g of allGuardiasInPeriod) {
      guardiaVersions[g.id] = g.updatedAt;
      guardiaIds.push(g.id);
    }

    // Create canonical snapshot of holidays table for exact comparison (synchronous)
    const holidaysSnapshot = createHolidaysSnapshot(holidays);
    const weekendDays = COUNTRIES[country].weekendDays;

    const snapshot: RecalculatePreviewSnapshot = {
      guardiaVersions,
      guardiaIds,
      institutionRates: inst.rates,
      pricingRates: pricingRates(allGuardiasInPeriod, this.state.institutions),
      countryCode: country,
      holidaysSnapshot,
      weekendDays,
    };

    if (previewOnly) {
      return { preview: previewChanges, previewSnapshot: snapshot };
    }

    // If we have a previewSnapshot, we MUST proceed to the transaction to verify
    // concurrent edits (new guardias, deleted guardias, cobro locks, manual edits)
    // even if previewChanges is empty (guardia may have been made manual/locked after preview).
    // Only early-return if there's no previewSnapshot AND no previewChanges.
    if (previewChanges.length === 0 && !previewSnapshot) {
      return { preview: previewChanges, applied: 0 };
    }

    // Apply changes in a transaction with all necessary tables
    // Move all logic inside transaction to avoid race condition where cobro could be created between check and transaction
    // Use preview snapshot to determine affected batches (not recomputed previewChanges which may be empty)
    const expectedGuardiaIds = previewSnapshot?.guardiaIds ?? guardiaIds;
    const expectedVersions = previewSnapshot?.guardiaVersions ?? guardiaVersions;

    // Build affected batch keys from the expected guardia IDs by reading their dates from the database
    // This works even when previewChanges is empty (e.g., due to cobro lock)
    const expectedGuardiasFromDb = await this.repo.list('guardias', { includeDeleted: true });
    const expectedGuardiaMap = new Map(
      expectedGuardiasFromDb.filter((g) => expectedGuardiaIds.includes(g.id)).map((g) => [g.id, g]),
    );
    const affectedBatchKeys = [
      ...new Set(
        expectedGuardiaIds
          .map((id) => expectedGuardiaMap.get(id))
          .filter((g): g is (typeof expectedGuardiasFromDb)[0] => g !== undefined)
          .map((g) => batchKey(institutionId, periodOf(g.date))),
      ),
    ];

    let updatedGuardias: Guardia[] = [];
    try {
      await this.db.transaction(
        'rw',
        [
          this.db.guardias,
          this.db.cobros,
          this.db.outbox,
          this.db.meta,
          this.db.institutions,
          this.db.profiles,
          this.db.holidays,
        ],
        async () => {
          // Re-read cobros, guardias, institution, profiles AND holidays inside transaction
          // to ensure fresh data (avoid stale in-memory state)
          const currentCobros = await this.repo.list('cobros');
          const allGuardias = await this.repo.list('guardias', { includeDeleted: true });
          const currentInstitution = await this.repo.get('institutions', institutionId);
          const currentInstitutions = await this.repo.list('institutions');
          const currentProfiles = await this.repo.list('profiles');
          const currentHolidays = await this.repo.list('holidays', { includeDeleted: true });
          if (!currentInstitution) {
            throw new ValidationException(['error.recalculate.institutionNotFound']);
          }

          // Re-validate that no cobro exists for affected batches (atomic check + write)
          for (const batchKeyStr of affectedBatchKeys) {
            const [instId, periodStr] = batchKeyStr.split('|');
            const existingCobro = currentCobros.find(
              (c) => c.institutionId === instId && c.period === periodStr,
            );
            if (existingCobro) {
              // Format error with period already interpolated (ValidationException expects string[])
              throw new ValidationException([`error.recalculate.cobroExists: ${periodStr}`]);
            }
          }

          // 0. Detect INSTITUTION RATES CHANGED: compare current rates with snapshot rates
          // This prevents applying a preview based on old rates after rates were changed
          if (previewSnapshot?.institutionRates) {
            const snapshotRates = previewSnapshot.institutionRates;
            const currentRates = currentInstitution.rates;
            const ratesChanged =
              snapshotRates.diurna.semana !== currentRates.diurna.semana ||
              snapshotRates.diurna.finde !== currentRates.diurna.finde ||
              snapshotRates.diurna.feriado !== currentRates.diurna.feriado ||
              JSON.stringify(snapshotRates.nocturna) !== JSON.stringify(currentRates.nocturna);
            const shownRates = previewSnapshot.pricingRates;
            const originalRatesChanged =
              shownRates !== undefined &&
              !sameStoredValue(
                shownRates,
                pricingRates(
                  allGuardias.filter((g) => expectedGuardiaIds.includes(g.id) && !g.deletedAt),
                  currentInstitutions,
                ),
              );
            if (ratesChanged || originalRatesChanged) {
              throw new ValidationException(['error.recalculate.ratesChanged']);
            }
          }

          // 0b. Detect CALCULATION INPUTS CHANGED: countryCode, holidays table, weekendDays
          // These affect the ratingContext (tipoDia classification) and would produce different amounts
          // Must be synchronous to not yield inside transaction
          if (previewSnapshot) {
            const currentCountry = currentProfiles[0]?.countryCode ?? DEFAULT_COUNTRY;
            const currentHolidaysSnapshot = createHolidaysSnapshot(currentHolidays);
            const currentWeekendDays = COUNTRIES[currentCountry].weekendDays;

            if (previewSnapshot.countryCode !== currentCountry) {
              throw new ValidationException(['error.recalculate.calculationInputsChanged']);
            }
            if (
              !holidaysSnapshotsEqual(previewSnapshot.holidaysSnapshot, currentHolidaysSnapshot)
            ) {
              throw new ValidationException(['error.recalculate.calculationInputsChanged']);
            }
            // Compare weekendDays arrays
            const snapshotWeekendDays = previewSnapshot.weekendDays;
            const weekendDaysChanged =
              snapshotWeekendDays.length !== currentWeekendDays.length ||
              snapshotWeekendDays.some((d, i) => d !== currentWeekendDays[i]);
            if (weekendDaysChanged) {
              throw new ValidationException(['error.recalculate.calculationInputsChanged']);
            }
          }

          const expectedIdsSet = new Set(expectedGuardiaIds);

          // 1. Detect PHYSICAL DELETION: any guardia from snapshot that no longer exists in DB (even with includeDeleted=true)
          // This catches hard deletes that bypass soft-delete (deletedAt)
          for (const guardiaId of expectedGuardiaIds) {
            const currentG = allGuardias.find((g) => g.id === guardiaId);
            if (!currentG) {
              throw new ValidationException(['error.recalculate.concurrentEdit']);
            }
          }

          // 2. Detect VERSION MISMATCH: any guardia from snapshot with changed updatedAt
          // This catches edits including making a guardia manual, changing times, etc.
          for (const guardiaId of Object.keys(expectedVersions)) {
            const currentG = allGuardias.find((g) => g.id === guardiaId);
            const expectedUpdatedAt = expectedVersions[guardiaId];
            if (currentG && expectedUpdatedAt && currentG.updatedAt !== expectedUpdatedAt) {
              throw new ValidationException(['error.recalculate.concurrentEdit']);
            }
          }

          // 3. Detect TRULY NEW guardias created after preview (concurrent creation)
          // Any guardia in the period not in snapshot is new (created after preview)
          // Pre-existing manual guardias ARE in snapshot (with their version), so they won't be flagged here
          const newGuardiasInPeriod = allGuardias.filter(
            (g) =>
              g.institutionId === institutionId &&
              periodOf(g.date) === period &&
              !g.deletedAt &&
              !expectedIdsSet.has(g.id),
          );
          if (newGuardiasInPeriod.length > 0) {
            throw new ValidationException(['error.recalculate.concurrentEdit']);
          }

          // Re-filter guardias inside transaction with FRESH data from DB (not this.state.guardias)
          // Only include guardias that were in the original preview AND are still recalculable
          const currentGuardias = allGuardias.filter(
            (g) =>
              g.institutionId === institutionId &&
              periodOf(g.date) === period &&
              !g.deletedAt &&
              !g.amountIsManual &&
              !isGuardiaLocked(g, currentCobros) &&
              expectedIdsSet.has(g.id),
          );

          // Re-generate preview from FRESH data to ensure we apply to current state
          // Use currentInstitution.rates (from DB inside transaction) not stale inst.rates
          const repriced = currentGuardias.flatMap((g) => {
            const next = repriceGuardia(
              g,
              currentInstitution,
              currentInstitutions,
              currentHolidays,
              validatedCalendar,
              currentProfiles[0]?.countryCode ?? DEFAULT_COUNTRY,
            );
            return next && next.suggestedAmount !== g.amount ? [touch(g, next, this.clock)] : [];
          });

          // If fresh preview is empty but original preview had items, it means a concurrent edit
          // (e.g., someone made a guardia manual) - this should have been caught by the version check above,
          // but as a safety net, throw concurrent edit error
          if (repriced.length === 0 && previewChanges.length > 0) {
            throw new ValidationException(['error.recalculate.concurrentEdit']);
          }

          updatedGuardias = repriced;

          // Build history entries for audit trail
          const historyEntries = updatedGuardias.map((g) => {
            const original = currentGuardias.find((og) => og.id === g.id);
            return {
              id: this.ids.newId(),
              timestamp: this.clock.now(),
              type: 'recalculate' as const,
              entityType: 'guardia' as const,
              entityId: g.id,
              previousState: original,
              newState: g,
              userId: this.state.profile?.id ?? 'local',
            };
          });

          // Save guardias directly in transaction (not via saveGuardia to avoid duplicate outbox entries)
          for (const g of updatedGuardias) {
            await this.db.guardias.put(g);
            // Add one outbox entry per updated guardia (matching the record)
            await this.db.outbox.add({ entity: 'guardias', id: g.id, queuedAt: this.clock.now() });
          }

          // Record history entries in meta (for audit trail)
          for (const h of historyEntries) {
            await this.db.meta.put({ key: `history:${h.id}`, value: JSON.stringify(h) });
          }
        },
      );
    } catch (err) {
      // Transaction failed - rollback is automatic in Dexie
      if (err instanceof ValidationException) throw err;
      throw new Error(`Recalculation failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    await this.refreshAndPersist();
    // Return actual number of guardias that were updated (not original preview length)
    return { preview: previewChanges, applied: updatedGuardias.length };
  }

  /** Generates and atomically stores a recurring series of 12 h shifts or 24 h pairs. */
  async saveRecurringGuardias(draft: {
    institutionId: string;
    recurrence: RecurrenceRule;
    blockMode: RecurringBlockMode;
    start: HHMM;
    end: HHMM;
    startWith24?: Jornada;
    bonificacion?: Amount | null;
    amount?: Amount;
    note?: string;
    idempotencyKey?: string;
    holidayOverride?: HolidayOverride | null;
    tipo?: GuardiaTipo | null;
    coberturaDe?: string | null;
    institucionOriginalId?: string | null;
  }): Promise<Guardia[]> {
    const dates = generateRecurringDates(draft.recurrence);
    return this.saveGuardiasBatch({
      ...draft,
      dates,
      rejectConflicts: true,
    });
  }
}

/**
 * Snapshot of guardia versions and IDs at preview time for concurrent edit detection.
 * Captures the exact set of guardias that were in the preview to prevent
 * newly created guardias from being recalculated during apply.
 * Also captures institution rates, countryCode, holidays table snapshot, and weekendDays
 * to detect any calculation input changes after preview.
 */
export interface RecalculatePreviewSnapshot {
  guardiaVersions: Record<string, string>; // guardiaId -> updatedAt at preview time
  guardiaIds: string[]; // Exact set of guardia IDs that were in the preview
  institutionRates: Rates; // Institution rates at preview time to detect changes
  pricingRates?: Record<string, Rates>; // Rates of the original institutions that price coverages
  countryCode: CountryCode; // Profile country code at preview time
  holidaysSnapshot: readonly HolidaySnapshotRow[]; // Canonical snapshot of holidays table at preview time
  weekendDays: readonly number[]; // Weekend days at preview time
}

/**
 * What a guardia is worth with today's rates, priced like when it is saved: a coverage uses its
 * original institution's table. Null when it cannot be priced (unknown original institution or an
 * uncertain holiday date), so it is left as it is.
 */
function repriceGuardia(
  g: Guardia,
  institution: Institution,
  institutions: readonly Institution[],
  holidays: readonly Holiday[],
  validatedCalendar: ValidatedCalendar | null,
  country: CountryCode,
) {
  const pricingInstitution = findPricingInstitution(
    institution,
    institutions,
    g.institucionOriginalId,
  );
  const holidayTable = holidays as readonly HolidayRow[];
  const year = Number(g.date.slice(0, 4));
  if (
    !pricingInstitution ||
    isTariffBlocked(country, year, holidayTable, g.date, validatedCalendar)
  ) {
    return null;
  }
  return snapshotV5({
    institution,
    shift: {
      date: g.date,
      start: g.start,
      end: g.end,
      bonificacion: g.bonificacion ?? 0,
      holidayOverride: g.holidayOverride ?? null,
    },
    holidayTable,
    validatedCalendar,
    country,
    pricingInstitution,
  });
}

function recalculatedChange(g: Guardia, next: NonNullable<ReturnType<typeof repriceGuardia>>) {
  return {
    guardiaId: g.id,
    date: g.date,
    oldAmount: g.amount,
    newAmount: next.suggestedAmount,
    oldRate: g.rate,
    newRate: next.rate,
    tipoDia: next.tipoDia,
    jornada: next.jornada,
  };
}

/** The rate tables of the other institutions that price some of these guardias. */
function pricingRates(
  guardias: readonly Guardia[],
  institutions: readonly Institution[],
): Record<string, Rates> {
  const ids = new Set(guardias.map((g) => g.institucionOriginalId).filter(Boolean));
  return Object.fromEntries(institutions.filter((i) => ids.has(i.id)).map((i) => [i.id, i.rates]));
}
