import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  buildBatches,
  canMoveGuardia,
  createRecord,
  findCobro,
  holidayLookup,
  isGuardiaLocked,
  preview,
  randomIds,
  rescheduleGuardiaV5,
  resetGuardiaAmount,
  setGuardiaAmount,
  shiftPricingKey,
  snapshotV5,
  split24,
  systemClock,
  todayIn,
  touch,
  validateCobro,
  validateGuardia,
  validateInstitution,
  type Amount,
  type Batch,
  type Clock,
  type Cobro,
  type CountryCode,
  type Create24hOptions,
  type Guardia,
  type GuardiaInput,
  type HHMM,
  type Holiday,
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
  type HolidayRow,
} from '@sun/core';
import { createTranslator, type Translator } from '@sun/i18n';
import {
  LocalRepository,
  LockedError,
  SunDatabase,
  syncOnce,
  withSyncLock,
  type MetaItem,
  type RemoteStore,
  type SyncReport,
  type TrashItem,
} from '@sun/data';
import type { ThemeMode } from '../theme';
import {
  getNativeSqliteBridge,
  persistToNative,
  restoreFromNativeIfNeeded,
  type NativeSqliteBridge,
} from './nativeSqlite';

export class ValidationException extends Error {
  constructor(public readonly errors: string[]) {
    super(errors.join(', '));
    this.name = 'ValidationException';
  }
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
  reminderBefore2h: boolean;
  reminderOverdue: boolean;
  equiposNotify: boolean;
  monthlyGoal: Amount | null;
  onboardingDone: boolean;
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
};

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
  prefs?: Partial<DevicePrefs>;
}

export interface SunState {
  ready: boolean;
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
  cobros: Cobro[];
  holidays: Holiday[];
  validatedCalendar: ValidatedCalendar | null;
  batches: Batch[];
  pendingChanges: number;
  conflicts: TrashItem[];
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
    profile: null,
    prefs: { ...DEFAULT_PREFS },
    signupProgress: null,
    country,
    locale: cfg.locale,
    t: createTranslator(country, cfg.locale),
    today: todayIn(cfg.timeZone, nowDate()),
    ratingContext: {
      holidays: holidayLookup(country, []),
      weekendDays: cfg.weekendDays,
    },
    institutions: [],
    guardias: [],
    deletedGuardias: [],
    cobros: [],
    holidays: [],
    validatedCalendar: null,
    batches: [],
    pendingChanges: 0,
    conflicts: [],
  };
}

/**
 * Reactive offline-first application store backed by @sun/data (Dexie + outbox).
 * Every mutation writes to IndexedDB before updating React state.
 */
export class SunStore {
  readonly db: SunDatabase;
  readonly repo: LocalRepository;
  private readonly clock: Clock;
  private readonly ids: IdSource;
  private readonly nowDate: () => Date;
  private readonly nativeBridge: NativeSqliteBridge | null;
  private state: SunState;
  private listeners = new Set<() => void>();
  private readonly inFlightBatchKeys = new Map<string, Promise<Guardia[]>>();

  constructor(
    opts: {
      db?: SunDatabase;
      clock?: Clock;
      ids?: IdSource;
      nowDate?: () => Date;
      nativeBridge?: NativeSqliteBridge | null;
    } = {},
  ) {
    this.db = opts.db ?? new SunDatabase();
    this.clock = opts.clock ?? systemClock;
    this.ids = opts.ids ?? randomIds;
    this.nowDate = opts.nowDate ?? (() => new Date());
    this.nativeBridge =
      opts.nativeBridge !== undefined ? opts.nativeBridge : getNativeSqliteBridge();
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
    const next = await this.refresh();
    await this.persistNative();
    return next;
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

  async refresh(): Promise<SunState> {
    const userId = this.db.accountId ?? 'local';

    const [
      profiles,
      institutions,
      allGuardias,
      cobros,
      holidays,
      pendingChanges,
      prefsItem,
      signupProgress,
      conflicts,
      calendars,
    ] = await Promise.all([
      this.repo.list('profiles'),
      this.repo.list('institutions'),
      this.repo.list('guardias', { includeDeleted: true }),
      this.repo.list('cobros'),
      this.repo.list('holidays'),
      this.repo.pendingChanges(),
      this.db.meta.get(PREFS_KEY),
      this.db.meta.get(SIGNUP_PROGRESS_KEY),
      this.db.trash.toArray(),
      this.db.validatedCalendars.where('userId').equals(userId).toArray(),
    ]);

    const profile = (profiles[0] ?? null) as SyncedProfile | null;
    const country = profile?.countryCode ?? DEFAULT_COUNTRY;

    const validatedCalendar = await this.repo.getValidatedCalendar(
      userId,
      country,
      new Date().getFullYear(),
    );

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

    const cfg = COUNTRIES[country];
    const locale = profile?.locale ?? cfg.locale;
    const today = todayIn(cfg.timeZone, this.nowDate());
    const userCalendars = calendars
      .filter(
        (calendar) => calendar.country === country && calendar.isComplete && !calendar.deletedAt,
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const defaultLookup = holidayLookup(country, holidays);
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
      institutions: sortedInstitutions,
      today,
    });

    this.state = {
      ready: true,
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
      cobros,
      holidays,
      validatedCalendar,
      batches,
      pendingChanges,
      conflicts,
    };
    this.emit();
    return this.state;
  }

  /** Runs a full offline-first sync round (push outbox -> pull cursor) and refreshes state. */
  async syncWithRemote(remote: RemoteStore): Promise<SyncReport> {
    const report = await syncOnce(this.db, remote, this.clock);
    await this.refreshAndPersist();
    return report;
  }

  /** Resolves a LWW conflict item stored in trash: keep the discarded version or discard it. */
  async resolveConflict(seq: number, keepLost: boolean): Promise<void> {
    const item = await this.db.trash.get(seq);
    if (item && keepLost && item.entity === 'guardias') {
      const lost = item.record as Guardia;
      await this.repo.save('guardias', {
        ...lost,
        deletedAt: null,
        updatedAt: this.clock.now(),
      });
    }
    await this.db.trash.delete(seq);
    await this.refreshAndPersist();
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

  /** Deletes the institution and its guardias (ref 30). Refuses if any guardia is in a paid batch. */
  async removeInstitution(id: string): Promise<void> {
    const own = this.state.guardias.filter((g) => g.institutionId === id);
    for (const g of own) await this.repo.removeGuardia(g.id);
    await this.repo.remove('institutions', id);
    await this.refreshAndPersist();
  }

  async saveGuardia(
    institutionId: string,
    input: GuardiaInput & { resetAmount?: boolean; manualTipoDia?: TipoDiaOuBloqueado },
    existingId?: string,
  ): Promise<Guardia> {
    const inst = this.state.institutions.find((i) => i.id === institutionId);
    if (!inst) throw new ValidationException(['error.guardia.institutionRequired']);

    if (
      input.bonificacion !== undefined &&
      input.bonificacion !== null &&
      (!Number.isSafeInteger(input.bonificacion) || input.bonificacion < 0)
    ) {
      throw new ValidationException(['error.guardia.bonificacionInvalid']);
    }

    const { ratingContext, holidays, country } = this.state;
    const validatedCalendar = await this.repo.getValidatedCalendar(
      this.db.accountId ?? 'local',
      country,
      Number(input.date.slice(0, 4)),
    );
    const holidayTable = holidays as readonly HolidayRow[];
    const manualAmount = input.amount;

    const existing = existingId ? this.state.guardias.find((g) => g.id === existingId) : undefined;
    let record: Guardia;
    if (existing) {
      // V5: Use rescheduleGuardiaV5 for existing guardias
      let updated = touch(
        existing,
        { institutionId, note: input.note ?? existing.note },
        this.clock,
      );
      if (input.resetAmount) {
        updated = resetGuardiaAmount(updated, this.clock);
      }
      updated = rescheduleGuardiaV5(
        updated,
        inst,
        {
          date: input.date,
          start: input.start,
          end: input.end,
          bonificacion: input.bonificacion ?? 0,
          holidayOverride: input.holidayOverride,
        },
        holidayTable,
        validatedCalendar,
        country,
        this.clock,
      );
      if (input.amount !== undefined) {
        updated = setGuardiaAmount(updated, input.amount, this.clock);
      }
      record = updated;
    } else {
      // V5: Use snapshotV5 for new guardias - throws if blocked without manual amount
      // If manualTipoDia is provided, it means user confirmed the tipoDia (bilateral confirmation)

      // Validate using V5 contract - snapshotV5 will throw if blocked and no manual amount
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
          }),
          note: input.note ?? '',
        },
        this.clock,
        this.ids,
      );
    }

    await this.repo.saveGuardia(record);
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
            }),
            note: details?.note ?? '',
          },
          this.clock,
          this.ids,
        ),
      );
    }
    const pair: [Guardia, Guardia] = [records[0]!, records[1]!];
    const cobros = await this.repo.list('cobros');
    for (const g of pair) {
      if (isGuardiaLocked(g, cobros)) throw new LockedError(g.id);
    }
    await this.repo.saveGuardias(pair);
    await this.refreshAndPersist();
    return pair;
  }

  /**
   * Validates every selected date, creates one guardia per date (or 24h pair per date),
   * writes them atomically in a single transaction, and deduplicates retries via `idempotencyKey`.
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
      const holidays = await this.repo.list('holidays');
      const countryCode = profiles[0]?.countryCode ?? DEFAULT_COUNTRY;
      const validatedCalendar = await this.repo.getValidatedCalendar(
        this.db.accountId ?? 'local',
        countryCode,
        new Date().getFullYear(),
      );
      if (!inst || inst.deletedAt)
        throw new ValidationException(['error.guardia.institutionRequired']);

      if (uniqueDates.length === 0) throw new ValidationException(['error.guardia.dateInvalid']);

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
                validatedCalendar,
                manualAmount: undefined,
                country,
              }),
              note: draft.note ?? '',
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
                validatedCalendar,
                manualAmount: undefined,
                country,
              }),
              note: draft.note ?? '',
            },
            this.clock,
            this.ids,
          );
          records.push(firstRecord, secondRecord);
        } else {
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
                }),
                note: draft.note ?? '',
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

      if (
        draft.expectedPricing !== undefined &&
        (draft.expectedPricing?.length !== records.length ||
          records.some((g, index) => shiftPricingKey(g, g) !== draft.expectedPricing?.[index]))
      ) {
        throw new ValidationException(['reg.pendingPricingChanged']);
      }

      return this.repo.saveGuardias(records, idempotencyKey, stagedDraft);
    };

    const work = (async () => {
      let saved: Guardia[];
      try {
        saved = await this.db.transaction(
          'rw',
          [
            this.db.institutions,
            this.db.profiles,
            this.db.holidays,
            this.db.guardias,
            this.db.cobros,
            this.db.outbox,
            this.db.meta,
          ],
          write,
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
      return saved;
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
  ): Promise<{ before: Guardia; after: Guardia }> {
    const guardia = this.state.guardias.find((g) => g.id === guardiaId);
    if (!guardia) throw new Error(`Guardia ${guardiaId} not found`);
    const inst = this.state.institutions.find((i) => i.id === guardia.institutionId);
    if (!inst) throw new Error(`Institution ${guardia.institutionId} not found`);

    if (!canMoveGuardia(guardia, { date: targetDate }, this.state.cobros)) {
      throw new LockedError(guardia.id);
    }

    const { holidays, validatedCalendar, country } = this.state;
    const holidayTable = holidays as readonly HolidayRow[];

    const after = rescheduleGuardiaV5(
      guardia,
      inst,
      { date: targetDate, start: guardia.start, end: guardia.end },
      holidayTable,
      validatedCalendar,
      country,
      this.clock,
    );
    await this.repo.saveGuardia(after);
    await this.refreshAndPersist();
    return { before: guardia, after };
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

    const { holidays, validatedCalendar, country } = this.state;
    const holidayTable = holidays as readonly HolidayRow[];
    const year = Number(date.slice(0, 4));

    // Check if blocked using V5 contract
    const { isTariffBlocked } = await import('@sun/core');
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
  ): Promise<Guardia> {
    const restored = touch(
      { ...snapshot, deletedAt: null },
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
    if (expected) await this.repo.restoreGuardiaIfUnchanged(restored, expected, expiresAt);
    else await this.repo.saveGuardia(restored);
    await this.refreshAndPersist();
    return restored;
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
    await this.repo.saveCobroWithHolidayCheck(record);
    await this.refreshAndPersist();
    return record;
  }

  async unmarkBatchPaid(cobro: Cobro): Promise<void> {
    await this.repo.unmarkPaid(cobro);
    await this.refreshAndPersist();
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
    const next = { ...this.state.prefs, ...changes };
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

    if (changes.institutionInfo) {
      for (const [instId, info] of Object.entries(changes.institutionInfo)) {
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
    const [profiles, institutions, guardias, cobros] = await Promise.all([
      this.repo.list('profiles'),
      this.repo.list('institutions', { includeDeleted: true }),
      this.repo.list('guardias', { includeDeleted: true }),
      this.repo.list('cobros', { includeDeleted: true }),
    ]);
    const payload: SunBackup = {
      version: 1,
      exportedAt: this.clock.now(),
      profile: profiles[0] ?? null,
      institutions,
      guardias,
      cobros,
      prefs: this.state.prefs,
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
        this.db.outbox,
        this.db.trash,
        this.db.meta,
      ],
      async () => {
        await Promise.all([
          this.db.profiles.clear(),
          this.db.institutions.clear(),
          this.db.guardias.clear(),
          this.db.cobros.clear(),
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
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new ValidationException(['ajustes.importError']);
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as SunBackup).version !== 1 ||
      !Array.isArray((parsed as SunBackup).institutions) ||
      !Array.isArray((parsed as SunBackup).guardias) ||
      !Array.isArray((parsed as SunBackup).cobros)
    ) {
      throw new ValidationException(['ajustes.importError']);
    }
    const backup = parsed as SunBackup;
    for (const inst of backup.institutions) {
      if (validateInstitution(inst).length) throw new ValidationException(['ajustes.importError']);
    }
    for (const g of backup.guardias) {
      if (validateGuardia(g).length) throw new ValidationException(['ajustes.importError']);
    }
    for (const c of backup.cobros) {
      if (validateCobro(c).length) throw new ValidationException(['ajustes.importError']);
    }

    const validRecord = (record: { id: string; createdAt: string; updatedAt: string }) =>
      typeof record?.id === 'string' &&
      record.id.length > 0 &&
      Number.isFinite(Date.parse(record.createdAt)) &&
      Number.isFinite(Date.parse(record.updatedAt));
    const groups = [
      ['profiles', backup.profile ? [backup.profile] : []],
      ['institutions', backup.institutions],
      ['guardias', backup.guardias],
      ['cobros', backup.cobros],
    ] as const;
    for (const [, records] of groups) {
      if (records.some((record) => !validRecord(record))) {
        throw new ValidationException(['ajustes.importError']);
      }
      if (new Set(records.map((record) => record.id)).size !== records.length) {
        throw new ValidationException(['ajustes.importError']);
      }
    }

    await withSyncLock(this.db, () =>
      this.db.transaction('rw', this.db.tables, async () => {
        const institutionIds = new Set([
          ...(opts?.replace
            ? []
            : (await this.db.institutions.toArray()).map((record) => record.id)),
          ...backup.institutions.map((record) => record.id),
        ]);
        if (
          [...backup.guardias, ...backup.cobros].some(
            (record) => !institutionIds.has(record.institutionId),
          )
        ) {
          throw new ValidationException(['ajustes.importError']);
        }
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
              await this.db.trash.add({ entity, record: previous, lostAt: now });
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
            let next = record;
            if (previous && JSON.stringify(previous) !== JSON.stringify(record)) {
              const now = this.clock.now();
              await this.db.trash.add({ entity, record: previous, lostAt: now });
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
        if (backup.prefs) {
          const merged = { ...this.state.prefs, ...backup.prefs };
          await this.db.meta.put({ key: PREFS_KEY, value: JSON.stringify(merged) });
        }
      }),
    );
    await this.refreshAndPersist();
    return {
      institutions: backup.institutions.filter((i) => !i.deletedAt).length,
      guardias: backup.guardias.filter((g) => !g.deletedAt).length,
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
}
