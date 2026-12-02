import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  buildBatches,
  canMoveGuardia,
  create24h,
  createGuardia,
  createRecord,
  findCobro,
  holidayLookup,
  isGuardiaLocked,
  preview,
  randomIds,
  rescheduleGuardia,
  setGuardiaAmount,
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
  type Guardia,
  type GuardiaInput,
  type Holiday,
  type IdSource,
  type Institution,
  type IsoDate,
  type Jornada,
  type Locale,
  type Period,
  type Profile,
  type RatingContext,
} from '@sun/core';
import { createTranslator, type Translator } from '@sun/i18n';
import { LocalRepository, LockedError, SunDatabase } from '@sun/data';

export class ValidationException extends Error {
  constructor(public readonly errors: string[]) {
    super(errors.join(', '));
    this.name = 'ValidationException';
  }
}

export interface SunState {
  ready: boolean;
  profile: Profile | null;
  country: CountryCode;
  locale: Locale;
  t: Translator;
  today: IsoDate;
  ratingContext: RatingContext;
  institutions: Institution[];
  guardias: Guardia[];
  cobros: Cobro[];
  holidays: Holiday[];
  batches: Batch[];
  pendingChanges: number;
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
    cobros: [],
    holidays: [],
    batches: [],
    pendingChanges: 0,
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
  private state: SunState;
  private listeners = new Set<() => void>();

  constructor(
    opts: {
      db?: SunDatabase;
      clock?: Clock;
      ids?: IdSource;
      nowDate?: () => Date;
    } = {},
  ) {
    this.db = opts.db ?? new SunDatabase();
    this.clock = opts.clock ?? systemClock;
    this.ids = opts.ids ?? randomIds;
    this.nowDate = opts.nowDate ?? (() => new Date());
    this.repo = new LocalRepository(this.db, this.clock);
    this.state = buildInitialState(this.nowDate);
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
    const [profiles, institutions, guardias, cobros, holidays, pendingChanges] = await Promise.all([
      this.repo.list('profiles'),
      this.repo.list('institutions'),
      this.repo.list('guardias'),
      this.repo.list('cobros'),
      this.repo.list('holidays'),
      this.repo.pendingChanges(),
    ]);

    const profile = profiles[0] ?? null;
    const country = profile?.countryCode ?? DEFAULT_COUNTRY;
    const cfg = COUNTRIES[country];
    const locale = profile?.locale ?? cfg.locale;
    const today = todayIn(cfg.timeZone, this.nowDate());
    const ratingContext: RatingContext = {
      holidays: holidayLookup(country, holidays),
      weekendDays: cfg.weekendDays,
    };

    const sortedInstitutions = [...institutions].sort((a, b) => a.name.localeCompare(b.name));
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
      country,
      locale,
      t: createTranslator(country, locale),
      today,
      ratingContext,
      institutions: sortedInstitutions,
      guardias: sortedGuardias,
      cobros,
      holidays,
      batches,
      pendingChanges,
    };
    this.emit();
    return this.state;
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
    await this.refresh();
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
    await this.refresh();
    return record;
  }

  async removeInstitution(id: string): Promise<void> {
    await this.repo.remove('institutions', id);
    await this.refresh();
  }

  async saveGuardia(
    institutionId: string,
    input: GuardiaInput,
    existingId?: string,
  ): Promise<Guardia> {
    const inst = this.state.institutions.find((i) => i.id === institutionId);
    if (!inst) throw new ValidationException(['error.guardia.institutionRequired']);

    const { ratingContext } = this.state;
    const previewAmount = input.amount ?? preview(inst.rates, input, ratingContext).suggestedAmount;
    const errors = validateGuardia({
      institutionId,
      date: input.date,
      start: input.start,
      end: input.end,
      amount: previewAmount,
    });
    if (errors.length) throw new ValidationException(errors);

    const existing = existingId ? this.state.guardias.find((g) => g.id === existingId) : undefined;
    let record: Guardia;
    if (existing) {
      let updated = touch(
        existing,
        { institutionId, note: input.note ?? existing.note },
        this.clock,
      );
      updated = rescheduleGuardia(updated, inst, input, ratingContext, this.clock);
      if (input.amount !== undefined) {
        updated = setGuardiaAmount(updated, input.amount, this.clock);
      }
      record = updated;
    } else {
      record = createGuardia(inst, input, ratingContext, this.clock, this.ids);
    }

    await this.repo.saveGuardia(record);
    await this.refresh();
    return record;
  }

  async save24hGuardia(
    institutionId: string,
    date: IsoDate,
    startWith: Jornada = 'diurna',
  ): Promise<[Guardia, Guardia]> {
    const inst = this.state.institutions.find((i) => i.id === institutionId);
    if (!inst) throw new ValidationException(['error.guardia.institutionRequired']);

    const pair = create24h(inst, date, this.state.ratingContext, startWith, this.clock, this.ids);
    const cobros = await this.repo.list('cobros');
    for (const g of pair) {
      if (isGuardiaLocked(g, cobros)) throw new LockedError(g.id);
    }
    await this.repo.saveGuardia(pair[0]);
    await this.repo.saveGuardia(pair[1]);
    await this.refresh();
    return pair;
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

    const after = rescheduleGuardia(
      guardia,
      inst,
      { date: targetDate, start: guardia.start, end: guardia.end },
      this.state.ratingContext,
      this.clock,
    );
    await this.repo.saveGuardia(after);
    await this.refresh();
    return { before: guardia, after };
  }

  /** Restores a previous guardia snapshot (e.g. Undo move) while bumping updatedAt for LWW sync. */
  async restoreGuardia(snapshot: Guardia): Promise<Guardia> {
    const restored = touch(
      snapshot,
      {
        institutionId: snapshot.institutionId,
        date: snapshot.date,
        start: snapshot.start,
        end: snapshot.end,
        jornada: snapshot.jornada,
        tipoDia: snapshot.tipoDia,
        holidayName: snapshot.holidayName,
        hours: snapshot.hours,
        rate: snapshot.rate,
        suggestedAmount: snapshot.suggestedAmount,
        amount: snapshot.amount,
        amountIsManual: snapshot.amountIsManual,
        note: snapshot.note,
      },
      this.clock,
    );
    await this.repo.saveGuardia(restored);
    await this.refresh();
    return restored;
  }

  async removeGuardia(id: string): Promise<void> {
    await this.repo.removeGuardia(id);
    await this.refresh();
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
    await this.repo.save('cobros', record);
    await this.refresh();
    return record;
  }

  async unmarkBatchPaid(cobro: Cobro): Promise<void> {
    await this.repo.unmarkPaid(cobro);
    await this.refresh();
  }
}
