import { RestAlertBanner } from '../components/RestAlertBanner';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  COUNTRIES,
  addDays,
  dayOfWeek,
  isLocked as isBatchLocked,
  periodOf,
  dayTypeOf,
  findPricingInstitution,
  formatNumber,
  guardiaTipo,
  isGuardiaLocked,
  isManualHolidayDate,
  isTariffBlocked,
  jornadaOf,
  randomIds,
  shiftPricingKey,
  split24,
  TariffBlockedError,
  type Guardia,
  type GuardiaTipo,
  type HHMM,
  type HolidayOverride,
  type IsoDate,
  type Jornada,
} from '@sun/core';
import { IncompleteGuardiasReceiptError, LockedError } from '@sun/data';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import {
  arrowStepInWeek,
  dialGradient,
  evaluateRegistro,
  holidayResetNoticeForSelection,
  matchesSavedGuardiaTariff,
  parseWholeAmount,
  registroManualAmount,
  resolveWeekSwipe,
  shiftWeek,
  toggleDateSelection,
  weekHeadingFor,
  weekStripFor,
  type BlockMode,
} from '../guardias/registroModel';
import {
  recurrenceSummary,
  RecurrenceSheet,
  type RecurrenceDraft,
} from '../guardias/RecurrenceSheet';
import {
  detectRecurringConflicts,
  generateRecurringDates,
  recurringShiftRanges,
  validateRecurringRule,
  type RecurrenceRule,
} from '../guardias/recurrenceModel';
import { beginPaintStroke, extendPaintStroke } from '../guardias/datePaint';
import { useDatePaintStroke } from '../guardias/useDatePaintStroke';
import {
  loadRegistroSubmission,
  markRegistroForReview,
  registroSubmissionClaim,
  stageRegistroSubmission,
  type PendingRegistroSubmission,
} from '../guardias/registroRecovery';
import type { AppRoute } from '../routes';
import { calendarTeamShifts } from '../equipos/calendarTeamShifts';
import { ClashBanner, ClashDialog } from '../equipos/ClashNotice';
import {
  blockingClashes,
  clashesWith,
  personalSlots,
  rangeOfTimes,
  teamSlots,
} from '../equipos/clashes';
import { useMyTeamShifts } from '../equipos/useMyTeamShifts';
import { shortName } from '../ui/names';
import { circleBtn, DISPLAY, eyebrow, field, PATH, Svg } from '../ui/sol';
import { offerUndoDelete } from '../ui/undo';
import { useDesktop } from '../ui/useDesktop';
import { Rich, SolBanner, SolBtn, SolDialog, useManagedOverlayFocus } from '../components/Overlays';
import { useDirtyForm } from '../pwa/swUpdate';
import {
  pickerDateLabel,
  selectFieldStyle,
  SolDateField,
  SolSelectBox,
  SolTimeField,
} from '../ui/pickerFields';

function initialRegistroTipo(guardia: Guardia | undefined): GuardiaTipo | undefined {
  if (guardia && guardia.tipo == null) {
    return guardia.coberturaDe ? 'cobertura' : undefined;
  }
  return guardiaTipo(guardia ?? { tipo: null });
}

export interface RegistroScreenProps {
  isSessionCurrent?: () => boolean;
  initialDate?: IsoDate;
  /** The day was suggested by the app, not picked by the person. */
  automaticDate?: boolean;
  initialDates?: IsoDate[];
  editGuardiaId?: string | null;
  duplicateFromId?: string | null;
  initialBlockMode?: BlockMode;
  active?: boolean;
  onComplete?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onNavigate: (route: AppRoute) => void;
}

/**
 * Full-screen Solsticio shift registration & editing (ARegistro.dc.html).
 * Institution -> Dates & week swipe -> 12h/24h block -> Auto times & preview -> Conflicts (a taken time is never saved) -> Save.
 */
export function RegistroScreen(props: RegistroScreenProps) {
  return (
    <RegistroForm
      key={JSON.stringify([props.editGuardiaId ?? null, props.duplicateFromId ?? null])}
      {...props}
    />
  );
}

function RegistroForm({
  initialDate,
  automaticDate = !initialDate,
  initialDates,
  editGuardiaId,
  duplicateFromId,
  initialBlockMode,
  active = true,
  onNavigate,
  isSessionCurrent,
  onComplete,
  onDirtyChange,
}: RegistroScreenProps) {
  const { store, state, auth } = useSun();
  const { t, today, country, institutions, guardias, cobros, ratingContext } = state;
  const currency = COUNTRIES[country].currency;
  const desktop = useDesktop();
  const pageStyle: CSSProperties = desktop
    ? { ...page, minHeight: 'auto', paddingBottom: 16 }
    : page;
  const { overlayRef: desktopDialog, onKeyDown: desktopDialogKeys } =
    useManagedOverlayFocus<HTMLDivElement>(desktop && active, 'container', () =>
      onNavigate('calendario'),
    );
  const wrapDesktop = (content: ReactNode) =>
    desktop ? (
      <div
        ref={desktopDialog}
        tabIndex={-1}
        onKeyDown={desktopDialogKeys}
        role="dialog"
        aria-modal="true"
        aria-label={editingGuardia ? t.t('reg.titleEdit') : t.t('reg.titleNew')}
        onClick={() => onNavigate('calendario')}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 40,
          background: 'var(--scrim)',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          padding: '28px 16px',
          overflowY: 'auto',
        }}
      >
        <div
          className="sol-overlay-surface"
          onClick={(e) => e.stopPropagation()}
          style={{
            width: 390,
            maxWidth: '100%',
            maxHeight: 'calc(100vh - 56px)',
            overflowY: 'auto',
            borderRadius: 32,
            boxShadow: 'var(--dialog-shadow)',
            background: 'var(--bg)',
          }}
        >
          {content}
        </div>
      </div>
    ) : (
      content
    );

  const editingGuardia = useMemo(
    () => (editGuardiaId ? guardias.find((g) => g.id === editGuardiaId) : undefined),
    [editGuardiaId, guardias],
  );
  const editingOriginal = useRef<Guardia | undefined>(editingGuardia);
  if (editingOriginal.current && editingOriginal.current.id !== editGuardiaId)
    editingOriginal.current = editingGuardia;
  if (!editingOriginal.current && editingGuardia) editingOriginal.current = editingGuardia;
  const templateGuardia = useMemo(() => {
    if (editingGuardia) return editingGuardia;
    if (duplicateFromId) return guardias.find((g) => g.id === duplicateFromId);
    return undefined;
  }, [editingGuardia, duplicateFromId, guardias]);

  const [institutionId, setInstitutionId] = useState<string>(
    () => templateGuardia?.institutionId ?? institutions[0]?.id ?? '',
  );
  const [tipo, setTipo] = useState<GuardiaTipo | undefined>(() =>
    initialRegistroTipo(templateGuardia),
  );
  const [coberturaDe, setCoberturaDe] = useState(() => templateGuardia?.coberturaDe ?? '');
  const [institucionOriginalId, setInstitucionOriginalId] = useState(
    () => templateGuardia?.institucionOriginalId ?? '',
  );
  const [coberturaAttempted, setCoberturaAttempted] = useState(false);
  const coberturaErrorId = useId();
  // A copy starts with no day chosen: the original's own day would only clash with it.
  const duplicating = !editingGuardia && Boolean(templateGuardia);
  const resolvedInitialDates = editingGuardia
    ? [editingGuardia.date]
    : duplicating
      ? initialDate
        ? [initialDate]
        : []
      : initialDates && initialDates.length > 0
        ? [...new Set(initialDates)].sort()
        : [initialDate ?? today];
  const initialSelectedDate =
    resolvedInitialDates[0] ??
    (templateGuardia && templateGuardia.date > today ? templateGuardia.date : today);
  const [selectedDates, setSelectedDates] = useState<IsoDate[]>(() => resolvedInitialDates);
  const [anchorDate, setAnchorDate] = useState<IsoDate>(() => initialSelectedDate);
  const [dateTouched, setDateTouched] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [repeatDraft, setRepeatDraft] = useState<RecurrenceDraft | null>(null);
  const [appliedRepeat, setAppliedRepeat] = useState<{
    startDate: IsoDate;
    draft: RecurrenceDraft;
  } | null>(null);
  const [repeatStart, setRepeatStart] = useState<IsoDate>(anchorDate);
  const primaryDate = selectedDates[0] ?? anchorDate;
  const [paintMode, setPaintMode] = useState(false);
  const latestSelectedDatesRef = useRef(selectedDates);
  latestSelectedDatesRef.current = selectedDates;
  // Copying a whole 24 h day asks for '24h'; any other copy or edit keeps the guardia's own half.
  const firstBlockMode: BlockMode =
    duplicating && initialBlockMode === '24h'
      ? '24h'
      : (templateGuardia?.jornada ?? initialBlockMode ?? 'diurna');
  const [blockMode, setBlockMode] = useState<BlockMode>(() => firstBlockMode);
  const [startWith24, setStartWith24] = useState<Jornada>('diurna');
  const [start, setStart] = useState<HHMM>(() => {
    if (templateGuardia) return templateGuardia.start;
    const inst = institutions[0];
    if (initialBlockMode === 'nocturna') return inst?.times.nocturna.start ?? '19:00';
    return inst?.times.diurna.start ?? '07:00';
  });
  const [end, setEnd] = useState<HHMM>(() => {
    if (templateGuardia) return templateGuardia.end;
    const inst = institutions[0];
    if (initialBlockMode === 'nocturna') return inst?.times.nocturna.end ?? '07:00';
    return inst?.times.diurna.end ?? '19:00';
  });
  const [manualAmountText, setManualAmountText] = useState<string | null>(() =>
    editingGuardia?.amountIsManual ? formatNumber(editingGuardia.amount, currency) : null,
  );
  const manualAmountErrorId = useId();
  const initialBonificacion = templateGuardia?.bonificacion ?? 0;
  const [bonificacionEnabled, setBonificacionEnabled] = useState<boolean>(
    () => initialBonificacion > 0,
  );
  const [bonificacionText, setBonificacionText] = useState<string>(() =>
    initialBonificacion > 0 ? formatNumber(initialBonificacion, currency) : '',
  );
  const [note, setNote] = useState<string>(() => templateGuardia?.note ?? '');
  const [holidayOverride, setHolidayOverride] = useState<HolidayOverride | null>(
    () => editingGuardia?.holidayOverride ?? null,
  );
  const holidayAmountBeforeChoice = useRef<number | null>(null);
  const holidayAmountStatus = useRef<HTMLSpanElement>(null);
  const blockedTariffStatus = useRef<HTMLSpanElement>(null);
  const [holidayResetForMultipleDates, setHolidayResetForMultipleDates] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [batchRateWarnings, setBatchRateWarnings] = useState<
    Array<{ tipoDia: string; ratio: number; rate: number; baseRate: number }>
  >([]);
  const [showBatchRateConfirm, setShowBatchRateConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingSubmission, setPendingSubmission] = useState<PendingRegistroSubmission>();
  const [revisingKey, setRevisingKey] = useState<string>();
  const recoveryHeading = useRef<HTMLHeadingElement>(null);
  const manualAmountInput = useRef<HTMLInputElement>(null);
  const bonusInput = useRef<HTMLInputElement>(null);
  const bonusAddButton = useRef<HTMLButtonElement>(null);
  const restoreBonusFocus = useRef(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [stripAnnouncement, setStripAnnouncement] = useState('');
  const [focusDatePending, setFocusDatePending] = useState<IsoDate | null>(null);
  const savingRef = useRef(false);
  // Each visible interval owns its validations, even if the same entry is reopened.
  const formStatus = useRef<{ active: boolean; validating: boolean } | null>(null);
  useLayoutEffect(() => {
    formStatus.current = { active, validating: false };
    return () => {
      formStatus.current = null;
    };
  }, [active]);

  const finishCommittedAction = () => {
    if (!formStatus.current) return;
    onComplete?.();
    if (formStatus.current?.active) onNavigate('calendario');
  };
  const dayRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lastFocusedDate = useRef<IsoDate | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    horizontal: boolean;
    swiped: boolean;
  } | null>(null);
  // Extra controls (24 h, other date, times, bonificación, final amount and note) live below the reference's first screen.
  const [showMore, setShowMore] = useState<boolean>(() =>
    Boolean(editingGuardia?.amountIsManual || templateGuardia?.note || initialBonificacion > 0),
  );
  const [initialSnapshot, setInitialSnapshot] = useState(() => ({
    institutionId: templateGuardia?.institutionId ?? institutions[0]?.id ?? '',
    tipo: initialRegistroTipo(templateGuardia),
    coberturaDe: templateGuardia?.coberturaDe ?? '',
    institucionOriginalId: templateGuardia?.institucionOriginalId ?? '',
    dates: resolvedInitialDates,
    blockMode: firstBlockMode,
    start: templateGuardia
      ? templateGuardia.start
      : initialBlockMode === 'nocturna'
        ? (institutions[0]?.times.nocturna.start ?? '19:00')
        : (institutions[0]?.times.diurna.start ?? '07:00'),
    end: templateGuardia
      ? templateGuardia.end
      : initialBlockMode === 'nocturna'
        ? (institutions[0]?.times.nocturna.end ?? '07:00')
        : (institutions[0]?.times.diurna.end ?? '19:00'),
    manualAmountText: editingGuardia?.amountIsManual
      ? formatNumber(editingGuardia.amount, currency)
      : null,
    note: templateGuardia?.note ?? '',
    holidayOverride: editingGuardia?.holidayOverride ?? null,
    bonificacionEnabled: initialBonificacion > 0,
    bonificacionText: initialBonificacion > 0 ? formatNumber(initialBonificacion, currency) : '',
  }));

  // Sync default institution once IndexedDB finishes loading on cold start
  useEffect(() => {
    if (!institutionId && institutions[0]) {
      const first = institutions[0];
      setInstitutionId(first.id);
      if (!templateGuardia) {
        setStart(first.times.diurna.start);
        setEnd(first.times.diurna.end);
        setInitialSnapshot((prev) => ({
          ...prev,
          institutionId: first.id,
          start: first.times.diurna.start,
          end: first.times.diurna.end,
        }));
      }
    }
  }, [institutionId, institutions, templateGuardia]);

  const dirty =
    institutionId !== initialSnapshot.institutionId ||
    tipo !== initialSnapshot.tipo ||
    coberturaDe !== initialSnapshot.coberturaDe ||
    institucionOriginalId !== initialSnapshot.institucionOriginalId ||
    selectedDates.length !== initialSnapshot.dates.length ||
    selectedDates.some((d, idx) => d !== initialSnapshot.dates[idx]) ||
    startWith24 !== 'diurna' ||
    holidayOverride !== initialSnapshot.holidayOverride ||
    bonificacionEnabled !== initialSnapshot.bonificacionEnabled ||
    bonificacionText !== initialSnapshot.bonificacionText ||
    isSaving ||
    pendingSubmission !== undefined ||
    revisingKey !== undefined ||
    blockMode !== initialSnapshot.blockMode ||
    start !== initialSnapshot.start ||
    end !== initialSnapshot.end ||
    manualAmountText !== initialSnapshot.manualAmountText ||
    note !== initialSnapshot.note;
  useDirtyForm(dirty, active);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const institution = useMemo(
    () => institutions.find((i) => i.id === institutionId) ?? institutions[0],
    [institutions, institutionId],
  );

  const institutionsById = useMemo(
    () => new Map(institutions.map((i) => [i.id, i])),
    [institutions],
  );

  const pricingInstitution = institution
    ? (findPricingInstitution(
        institution,
        institutions,
        tipo === 'cobertura' || tipo === undefined ? institucionOriginalId : null,
      ) ?? institution)
    : undefined;
  const showCoberturaError = tipo === 'cobertura' && coberturaAttempted && !coberturaDe.trim();

  const isLocked = editingGuardia ? isGuardiaLocked(editingGuardia, cobros) : false;

  const parsedBonificacion = useMemo(() => {
    if (!bonificacionEnabled) return 0;
    if (!bonificacionText.trim()) return 0;
    return parseWholeAmount(bonificacionText, currency);
  }, [bonificacionEnabled, bonificacionText, currency]);

  const effectiveBonificacion = parsedBonificacion ?? 0;

  const usesManualHoliday = isManualHolidayDate(primaryDate);
  const manualHolidayNeedsSeparateEntry =
    usesManualHoliday &&
    blockMode === '24h' &&
    institution !== undefined &&
    split24(primaryDate, institution.times, startWith24).some(
      (shift) => shift.date !== primaryDate,
    );
  const effectiveHolidayOverride =
    !usesManualHoliday || editingGuardia
      ? holidayOverride
      : selectedDates.length !== 1 || manualHolidayNeedsSeparateEntry
        ? null
        : (holidayOverride ?? 'no_feriado');
  const myTeamShifts = useMyTeamShifts();
  // Tells why it was not saved: that time is already taken.
  const [clashOpen, setClashOpen] = useState(false);
  // Both warnings about another institution were accepted, for the save under way.
  const clashAccepted = useRef(false);
  const evaluation = useMemo(() => {
    if (!institution) return null;
    return evaluateRegistro({
      institution,
      institutions,
      institucionOriginalId:
        tipo === 'cobertura' || tipo === undefined ? institucionOriginalId : null,
      date: primaryDate,
      dates: selectedDates,
      blockMode,
      start,
      end,
      startWith24,
      bonificacion: effectiveBonificacion,
      holidayOverride: effectiveHolidayOverride,
      ctx: ratingContext,
      existingGuardias: guardias,
      editingId: editingGuardia?.id,
    });
  }, [
    institution,
    institutions,
    institucionOriginalId,
    tipo,
    primaryDate,
    selectedDates,
    blockMode,
    start,
    end,
    startWith24,
    effectiveBonificacion,
    effectiveHolidayOverride,
    ratingContext,
    guardias,
    editingGuardia?.id,
  ]);

  // Check every actual shift date, including the second half of a 24-hour shift.
  const shiftRanges = (evaluation?.shifts ?? []).map((s) => rangeOfTimes(s.date, s.start, s.end));
  const teamClashes = clashesWith(shiftRanges, teamSlots(myTeamShifts));
  const allClashes = [
    ...clashesWith(shiftRanges, personalSlots(guardias, state.institutions), editingGuardia?.id),
    ...teamClashes,
  ];
  // A pair saved by an older version can still be corrected while its time stays the same.
  const timeTaken =
    allClashes.length > 0 &&
    !(
      editingGuardia &&
      editingGuardia.institutionId === institution?.id &&
      editingGuardia.date === primaryDate &&
      editingGuardia.start === start &&
      editingGuardia.end === end
    );
  // The same institution and a team stop it; another institution only warns, twice.
  const clashBlocks = blockingClashes(allClashes, institution?.id ?? '');
  const tariffDates = [...new Set(evaluation?.shifts.map((shift) => shift.date) ?? [])].sort();
  const blockedTariffDates = tariffDates.filter((date) => {
    const year = Number(date.slice(0, 4));
    const calendar = state.validatedCalendars.find((item) => item.year === year);
    return isTariffBlocked(country, year, state.holidays, date, calendar);
  });
  const tariffReady = state.ready && blockedTariffDates.length === 0;
  const blockedTariffMessage =
    state.ready && !tariffReady
      ? t.t('reg.tariffBlocked', {
          dates: blockedTariffDates.map((date) => pickerDateLabel(t, date, today)).join(', '),
        })
      : '';

  useEffect(() => {
    const status = blockedTariffStatus.current;
    if (!active || !status || !blockedTariffMessage) return;

    // Let TalkBack finish the date control's checked-state feedback first.
    const announcement = window.setTimeout(() => {
      status.textContent = blockedTariffMessage;
    }, 250);
    return () => {
      window.clearTimeout(announcement);
      status.textContent = '';
    };
  }, [active, blockedTariffMessage]);

  const manualAmountNoticeId = useId();
  const showManualAmountNotice = blockMode === '24h' && Boolean(manualAmountText?.trim());
  const blockOptionsRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const options = blockOptionsRef.current;
    if (options?.contains(document.activeElement)) {
      options.scrollIntoView({ block: 'nearest' });
    }
  }, [blockMode]);

  const manualAmountNotice = (
    <div
      id={manualAmountNoticeId}
      role="status"
      style={
        showManualAmountNotice
          ? {
              padding: showMore ? '8px 0 0' : '8px 16px 0',
              fontSize: 13,
              color: 'var(--ink)',
              lineHeight: 1.4,
            }
          : undefined
      }
    >
      {showManualAmountNotice && t.t('reg.manualAmountHeldFor12h')}
    </div>
  );

  const { status: manualAmountStatus, amount: parsedManualAmount } = registroManualAmount(
    blockMode,
    manualAmountText,
    currency,
  );
  const bonusRateLabel =
    effectiveBonificacion > 0
      ? t.t(
          manualAmountStatus === 'automatic'
            ? 'reg.bonificacionPerGuardia'
            : 'reg.bonificacionSuggestedOnly',
          { amount: t.money(effectiveBonificacion) },
        )
      : '';

  const shiftCount =
    selectedDates.length === 0
      ? 0
      : blockMode === '24h' && !editingGuardia
        ? selectedDates.length * 2
        : selectedDates.length;

  const usesSavedTariff = Boolean(
    editingGuardia &&
    blockMode !== '24h' &&
    !(editingGuardia.amountIsManual && manualAmountText === null) &&
    matchesSavedGuardiaTariff(editingGuardia, {
      institutionId,
      institucionOriginalId: tipo === 'regular' ? null : institucionOriginalId || null,
      date: primaryDate,
      start,
      end,
      bonificacion: effectiveBonificacion,
      holidayOverride,
    }),
  );
  const suggestedAmount =
    usesSavedTariff && editingGuardia
      ? editingGuardia.suggestedAmount
      : (evaluation?.totalSuggested ?? 0);
  const effectiveAmount =
    blockMode !== '24h' && manualAmountText !== null && parsedManualAmount !== null
      ? parsedManualAmount * selectedDates.length
      : usesSavedTariff && editingGuardia
        ? editingGuardia.amount
        : suggestedAmount;

  useEffect(() => {
    const previousAmount = holidayAmountBeforeChoice.current;
    const status = holidayAmountStatus.current;
    if (previousAmount === null || !status) return;
    holidayAmountBeforeChoice.current = null;
    status.textContent =
      previousAmount === effectiveAmount
        ? ''
        : t.t('reg.holidayNewAmount', { amount: t.money(effectiveAmount) });
  }, [effectiveAmount, holidayOverride, t]);

  const isManualOverride =
    blockMode !== '24h' &&
    manualAmountText !== null &&
    parsedManualAmount !== null &&
    evaluation !== null &&
    selectedDates.length > 0 &&
    parsedManualAmount * selectedDates.length !== suggestedAmount;

  useEffect(() => {
    if (editGuardiaId || !state.ready) return;
    let active = true;
    void loadRegistroSubmission(store.db).then(
      (submission) => {
        if (active && !savingRef.current) setPendingSubmission(submission);
      },
      () => {
        if (active && !savingRef.current) setErrorMsg(t.t('reg.pendingError'));
      },
    );
    return () => {
      active = false;
    };
  }, [editGuardiaId, state.ready, store, t]);

  useEffect(() => {
    if (pendingSubmission) recoveryHeading.current?.focus();
  }, [pendingSubmission]);

  useEffect(() => {
    if (!restoreBonusFocus.current) return;
    restoreBonusFocus.current = false;
    (bonificacionEnabled ? bonusInput.current : bonusAddButton.current)?.focus();
  }, [bonificacionEnabled]);

  useEffect(() => {
    if (!focusDatePending) return;
    dayRefs.current[focusDatePending]?.focus();
    setFocusDatePending(null);
  }, [focusDatePending, anchorDate]);

  const selectBlock = (mode: BlockMode) => {
    setErrorMsg(null);
    setBlockMode(mode);
    if (mode !== '24h' && institution) {
      setStart(institution.times[mode].start);
      setEnd(institution.times[mode].end);
    }
  };

  const selectDates = (dates: IsoDate[]) => {
    setAppliedRepeat(null);
    setErrorMsg(null);
    setHolidayResetForMultipleDates((visible) =>
      holidayResetNoticeForSelection(visible, dates.length, holidayOverride),
    );
    if (dates.length !== 1 || selectedDates.length !== 1 || dates[0] !== selectedDates[0]) {
      setHolidayOverride(null);
    }
    if (holidayAmountStatus.current) holidayAmountStatus.current.textContent = '';
    setSelectedDates(dates);
  };

  const openRepeat = () => {
    const startDate = appliedRepeat?.startDate ?? primaryDate;
    setRepeatStart(startDate);
    setRepeatDraft(
      appliedRepeat?.draft ?? {
        frequency: 'weekly',
        intervalWeeks: 2,
        weekdays: [dayOfWeek(startDate)],
        endMode: 'count',
        count: 4,
        until: addDays(startDate, 28),
      },
    );
    setRepeatOpen(true);
  };

  const clearRepeat = () => {
    selectDates([primaryDate]);
    setRepeatOpen(false);
  };

  const weekPaint = useDatePaintStroke({
    enabled: paintMode && !editingGuardia,
    onStartStroke: (startDate, enteredDate) => {
      const started = beginPaintStroke(latestSelectedDatesRef.current, startDate);
      const extended = extendPaintStroke(started.selected, started.stroke, enteredDate);
      latestSelectedDatesRef.current = extended.selected;
      selectDates(extended.selected);
      return extended.stroke;
    },
    onExtendStroke: (stroke, enteredDate) => {
      const res = extendPaintStroke(latestSelectedDatesRef.current, stroke, enteredDate);
      if (res.changed) {
        latestSelectedDatesRef.current = res.selected;
        selectDates(res.selected);
      }
      return res.stroke;
    },
  });

  const selectHolidayOverride = (value: HolidayOverride | null, announceAmount = false) => {
    if (announceAmount && value !== holidayOverride)
      holidayAmountBeforeChoice.current = effectiveAmount;
    setHolidayResetForMultipleDates(false);
    setHolidayOverride(value);
  };

  const selectInstitution = (id: string) => {
    setErrorMsg(null);
    setInstitutionId(id);
    const nextInst = institutions.find((i) => i.id === id);
    if (nextInst && blockMode !== '24h') {
      setStart(nextInst.times[blockMode].start);
      setEnd(nextInst.times[blockMode].end);
    }
  };

  const reviewSubmission = (submission: PendingRegistroSubmission) => {
    setRevisingKey(submission.idempotencyKey);
    setPendingSubmission(undefined);
    setInstitutionId(submission.institutionId);
    setTipo(submission.tipo ?? 'regular');
    setCoberturaDe(submission.coberturaDe ?? '');
    setInstitucionOriginalId(submission.institucionOriginalId ?? '');
    setCoberturaAttempted(false);
    setSelectedDates(submission.dates);
    setAnchorDate(submission.anchorDate);
    selectHolidayOverride(submission.holidayOverride ?? null);
    setBlockMode(submission.blockMode);
    setStart(submission.start);
    setEnd(submission.end);
    setStartWith24(submission.startWith24);
    setBonificacionEnabled(submission.bonificacion > 0);
    setBonificacionText(formatNumber(submission.bonificacion, currency));
    setManualAmountText(
      submission.amount === undefined ? null : formatNumber(submission.amount, currency),
    );
    setNote(submission.note);
    setShowMore(true);
    setErrorMsg(submission.reviewErrors?.map((key) => t.t(key)).join(' ') ?? null);
  };

  const finishSubmission = async (submission: PendingRegistroSubmission) => {
    try {
      await store.saveGuardiasBatch(
        { ...submission, expectedPricing: submission.expectedPricing ?? null },
        registroSubmissionClaim(submission),
      );
    } catch (err) {
      if (!(
        err instanceof LockedError ||
        err instanceof ValidationException ||
        err instanceof TariffBlockedError
      ))
        throw err;
      const reasons =
        err instanceof LockedError
          ? ['cal.lockedHint']
          : err instanceof TariffBlockedError
            ? ['reg.pendingTariffBlocked']
            : err.errors;
      setPendingSubmission(await markRegistroForReview(store.db, submission, reasons));
      if (err instanceof TariffBlockedError) await store.refresh();
      throw err;
    }
  };

  const doSaveBatch = async () => {
    if (savingRef.current || (!pendingSubmission && !institution)) return;
    if (!pendingSubmission && !tariffReady) return;
    if (!pendingSubmission && editGuardiaId && !editingGuardia) {
      setErrorMsg(t.t('reg.editDataChanged'));
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    try {
      if (pendingSubmission) {
        await finishSubmission(pendingSubmission);
      } else if (institution && editingGuardia) {
        await store.saveGuardia(
          institution.id,
          {
            date: primaryDate,
            start,
            end,
            bonificacion: effectiveBonificacion,
            holidayOverride,
            note: note.trim(),
            amount: parsedManualAmount ?? undefined,
            resetAmount: manualAmountText === null,
            acceptClash: clashAccepted.current,
            ...(tipo === undefined ? {} : { tipo }),
            ...(tipo === undefined
              ? {}
              : {
                  coberturaDe: tipo === 'cobertura' ? coberturaDe.trim() : null,
                  institucionOriginalId:
                    tipo === 'cobertura' ? institucionOriginalId || null : null,
                }),
          },
          editingGuardia.id,
          editingOriginal.current,
        );
      } else if (institution && evaluation) {
        const idempotencyKey = randomIds.newId();
        const submission = await stageRegistroSubmission(
          store.db,
          {
            idempotencyKey,
            institutionId: institution.id,
            dates: selectedDates,
            anchorDate,
            blockMode,
            start,
            end,
            startWith24,
            bonificacion: effectiveBonificacion,
            holidayOverride: effectiveHolidayOverride,
            amount: parsedManualAmount ?? undefined,
            tipo: tipo ?? (institucionOriginalId ? 'esporadica' : 'regular'),
            coberturaDe: tipo === 'cobertura' ? coberturaDe.trim() : null,
            institucionOriginalId:
              tipo === 'cobertura' || tipo === undefined ? institucionOriginalId || null : null,
            note: note.trim(),
            ...(clashAccepted.current ? { acceptClash: true } : {}),
            expectedPricing: evaluation.shifts.map((shift, index) =>
              shiftPricingKey(shift, evaluation.previews[index]!),
            ),
          },
          revisingKey,
        );
        setRevisingKey(undefined);
        setPendingSubmission(submission);
        if (submission.idempotencyKey !== idempotencyKey) return;
        await finishSubmission(submission);
      }
      if (isSessionCurrent && !isSessionCurrent()) return;
      finishCommittedAction();
    } catch (err) {
      if (err instanceof LockedError) {
        setErrorMsg(t.t('cal.lockedHint'));
      } else if (err instanceof TariffBlockedError) {
        await store.refresh();
        setErrorMsg(
          t.t('reg.tariffBlocked', { dates: pickerDateLabel(t, err.date as IsoDate, today) }),
        );
      } else if (err instanceof ValidationException) {
        setErrorMsg(err.errors.map((k) => t.t(k)).join(' '));
      } else if (editingGuardia) {
        setErrorMsg(t.t('reg.saveFailed'));
      } else if (err instanceof IncompleteGuardiasReceiptError) {
        setErrorMsg(t.t('reg.pendingReceiptInvalid'));
      } else {
        setErrorMsg(t.t('reg.pendingError'));
      }
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const handleSave = async (acceptClash = false) => {
    if (savingRef.current || (!pendingSubmission && !institution)) return;
    if (!pendingSubmission && !tariffReady) return;
    if (!pendingSubmission && editGuardiaId && !editingGuardia) {
      setErrorMsg(t.t('reg.editDataChanged'));
      return;
    }
    setErrorMsg(null);

    if (!pendingSubmission && selectedDates.length === 0) {
      setErrorMsg(t.t('error.guardia.dateInvalid'));
      return;
    }

    if (!pendingSubmission && tipo === 'cobertura' && !coberturaDe.trim()) {
      setCoberturaAttempted(true);
      return;
    }

    if (
      !pendingSubmission &&
      bonificacionEnabled &&
      bonificacionText.trim() !== '' &&
      parsedBonificacion === null
    ) {
      setErrorMsg(t.t('error.guardia.bonificacionInvalid'));
      return;
    }

    if (!pendingSubmission && manualAmountStatus === 'invalid') {
      setErrorMsg(t.t('error.guardia.amountInvalid'));
      return;
    }

    clashAccepted.current = acceptClash;
    if (!pendingSubmission && timeTaken && !(acceptClash && clashBlocks.length === 0)) {
      setClashOpen(true);
      return;
    }

    // Pre-confirmation for batch saves (not pending, not editing single guardia)
    if (!pendingSubmission && !editingGuardia && institution && evaluation) {
      const origin = formStatus.current;
      if (!origin?.active || origin.validating || showBatchRateConfirm) return;
      origin.validating = true;
      try {
        const validation = await store.validateGuardiasBatch({
          institutionId: institution.id,
          dates: selectedDates,
          blockMode,
          start,
          end,
          startWith24,
          bonificacion: effectiveBonificacion,
          holidayOverride: effectiveHolidayOverride,
          amount: parsedManualAmount ?? undefined,
          note: note.trim(),
          tipo: tipo ?? (institucionOriginalId ? 'esporadica' : 'regular'),
          coberturaDe: tipo === 'cobertura' ? coberturaDe.trim() : null,
          institucionOriginalId:
            tipo === 'cobertura' || tipo === undefined ? institucionOriginalId || null : null,
        });
        if (origin !== formStatus.current || (isSessionCurrent && !isSessionCurrent())) return;
        if (validation && validation.batchRateWarnings.length > 0) {
          setBatchRateWarnings(validation.batchRateWarnings);
          setShowBatchRateConfirm(true);
          return;
        }
      } finally {
        origin.validating = false;
      }
    }

    await doSaveBatch();
  };

  const handleDelete = async () => {
    if (!editingGuardia) return;
    setErrorMsg(null);
    try {
      const offer = await store.removeGuardiaForUndo(editingGuardia);
      if (isSessionCurrent && !isSessionCurrent()) return;
      offerUndoDelete(offer, `${store.db.name}:${auth.user?.id ?? 'guest'}`);
      finishCommittedAction();
    } catch (err) {
      if (err instanceof LockedError) {
        setErrorMsg(t.t('cal.lockedHint'));
      } else {
        setConfirmDelete(false);
        setErrorMsg(t.t('reg.deleteFailed'));
      }
    }
  };

  const header = (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 16px 0px',
      }}
    >
      <button
        type="button"
        aria-label={t.t('nav.close')}
        onClick={() => onNavigate('calendario')}
        style={circleBtn}
      >
        <Svg size={20} sw={2.2} join={false}>
          {PATH.close}
        </Svg>
      </button>
      <h1
        style={{
          margin: 0,
          fontFamily: DISPLAY,
          fontSize: 20,
          fontWeight: 800,
          letterSpacing: -0.3,
        }}
      >
        {editingGuardia ? t.t('reg.titleEdit') : t.t('reg.titleNew')}
      </h1>
      {editingGuardia && !isLocked ? (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          style={{
            height: 44,
            padding: '0px 14px',
            borderRadius: 22,
            border: 'none',
            background: 'var(--bad-bg)',
            color: 'var(--bad-ink)',
            font: '800 13px Manrope, sans-serif',
          }}
        >
          {t.t('reg.delete')}
        </button>
      ) : (
        <span style={{ width: 44 }} />
      )}
    </header>
  );

  if (pendingSubmission) {
    const draft = pendingSubmission;
    return wrapDesktop(
      <div style={pageStyle}>
        {header}
        <section style={{ padding: 16 }}>
          <h2 ref={recoveryHeading} tabIndex={-1} style={{ fontFamily: DISPLAY, fontSize: 20 }}>
            {t.t('reg.pendingTitle')}
          </h2>
          <p>{t.t(draft.reviewErrors ? 'reg.pendingReviewBody' : 'reg.pendingBody')}</p>
          <p>{institutionsById.get(draft.institutionId)?.name}</p>
          <p>{draft.dates.map((date) => t.date(date)).join(', ')}</p>
          <p>{draft.blockMode === '24h' ? '24 h' : `${draft.start} – ${draft.end}`}</p>
          {draft.bonificacion > 0 && (
            <p>
              {t.t(
                draft.amount === undefined
                  ? 'reg.bonificacionPerGuardia'
                  : 'reg.bonificacionSuggestedOnly',
                { amount: t.money(draft.bonificacion) },
              )}
            </p>
          )}
          {draft.amount !== undefined && <p>{t.money(draft.amount)}</p>}
          {draft.note && <p style={{ overflowWrap: 'anywhere' }}>{draft.note}</p>}
          {(errorMsg || draft.reviewErrors) && (
            <p role="alert">{errorMsg ?? draft.reviewErrors?.map((key) => t.t(key)).join(' ')}</p>
          )}
          <SolBtn
            disabled={isSaving}
            onClick={() => (draft.reviewErrors ? reviewSubmission(draft) : void handleSave())}
          >
            {t.t(draft.reviewErrors ? 'reg.pendingReview' : 'reg.pendingRetry')}
          </SolBtn>
        </section>
      </div>,
    );
  }

  if (!institution || !evaluation) {
    return wrapDesktop(
      <div style={pageStyle}>
        {header}
        <section
          style={{
            margin: '18px 16px 0px',
            padding: 18,
            borderRadius: 24,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 }}>
            {t.t('reg.noInstitutionsTitle')}
          </h2>
          <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('reg.noInstitutionsSub')}
          </span>
        </section>
        <div style={footer}>
          <button
            type="button"
            onClick={() => onNavigate('institucion')}
            style={{ ...saveBtn, justifyContent: 'center' }}
          >
            {t.t('reg.addInstitution')}
          </button>
        </div>
      </div>,
    );
  }

  const weekDates = weekStripFor(anchorDate);
  const monthHeading = weekHeadingFor(weekDates, today, (d, opts) => t.date(d, opts));
  const weekSet = new Set(weekDates);
  const offWeekCount = selectedDates.filter((d) => !weekSet.has(d)).length;
  const moveWeek = (deltaWeeks: number) => {
    const nextAnchor = shiftWeek(anchorDate, deltaWeeks);
    setAnchorDate(nextAnchor);
    const nextStrip = weekStripFor(nextAnchor);
    const from = t.date(nextStrip[0]!, { day: 'numeric', month: 'short' }).replace('.', '');
    const to = t.date(nextStrip[6]!, { day: 'numeric', month: 'short' }).replace('.', '');
    const selLabel = t.t('reg.selectedCount', { count: selectedDates.length });
    setStripAnnouncement(t.t('reg.weekRangeAnnouncement', { from, to, selected: selLabel }));
  };
  const handleDayToggle = (d: IsoDate) => {
    setErrorMsg(null);
    // The day the form chose by itself gives way to the first one the person picks.
    const replaces =
      editingGuardia || (automaticDate && !dateTouched && !selectedDates.includes(d));
    setDateTouched(true);
    selectDates(replaces ? [d] : toggleDateSelection(selectedDates, d));
  };
  const handleDayKeyDown = (
    d: IsoDate,
    index: number,
    e: ReactKeyboardEvent<HTMLButtonElement>,
  ) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const { nextDate, weekDelta } = arrowStepInWeek(d, index, e.key);
    if (weekDelta !== 0) {
      moveWeek(weekDelta);
      setFocusDatePending(nextDate);
    } else {
      dayRefs.current[nextDate]?.focus();
    }
  };
  const handleStripPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (paintMode && !editingGuardia) return;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      horizontal: false,
      swiped: false,
    };
  };
  const handleStripPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (paintMode && !editingGuardia) {
      weekPaint.moveContainer(e);
      return;
    }
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.horizontal) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
        drag.horizontal = true;
      } else {
        return;
      }
    }
    setDragOffsetX(Math.max(-56, Math.min(56, dx)));
  };
  const handleStripPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (paintMode && !editingGuardia) {
      weekPaint.endContainer(e);
      return;
    }
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const weekDelta = resolveWeekSwipe(e.clientX - drag.startX, e.clientY - drag.startY);
    if (drag.horizontal && weekDelta !== 0) {
      drag.swiped = true;
      moveWeek(weekDelta);
    }
    setDragOffsetX(0);
    window.setTimeout(() => {
      if (dragStateRef.current?.pointerId === e.pointerId) {
        dragStateRef.current = null;
      }
    }, 0);
  };
  const handleStripPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (paintMode && !editingGuardia) {
      weekPaint.endContainer(e);
      return;
    }
    const drag = dragStateRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      dragStateRef.current = null;
    }
    setDragOffsetX(0);
  };
  const { gradient, activeAngles } = dialGradient(
    blockMode,
    start,
    end,
    institution.color,
    'var(--track)',
  );
  const firstPreview = usesSavedTariff && editingGuardia ? editingGuardia : evaluation.previews[0];
  const hasManualHolidayDate = tariffDates.some(isManualHolidayDate);
  const holidayNeedsSeparateEntry = hasManualHolidayDate && tariffDates.length > 1;
  const selectedHolidayOption = effectiveHolidayOverride;
  const holidayLabel = t.t(usesManualHoliday ? 'reg.holidayExplicit' : 'reg.holidayLabel');
  const holidayOptions: { id: HolidayOverride | null; label: string }[] = usesManualHoliday
    ? [
        { id: 'feriado', label: holidayLabel },
        { id: 'no_feriado', label: t.t('reg.holidayExplicitNo') },
      ]
    : [
        { id: null, label: t.t('reg.holidayAuto') },
        { id: 'feriado', label: t.t('reg.holidayMark') },
        { id: 'no_feriado', label: t.t('reg.holidayUnmark') },
      ];
  const secondPreview = evaluation.previews[1];
  const formattedAmount = tariffReady ? t.money(effectiveAmount) : '—';
  const isOverlap = allClashes.length > 0;
  const isSameDay = evaluation.conflicts.level === 'sameDay';
  const overlapFirst: Guardia | undefined = evaluation.conflicts.overlaps[0];
  const sameDayFirst: Guardia | undefined = evaluation.conflicts.sameDay[0];
  const repeatPanel = (() => {
    // The sheet is drawn in document.body, so hiding this form does not hide it.
    if (!active || !repeatOpen || !repeatDraft || !institution || editingGuardia) return null;
    const rule: RecurrenceRule = {
      startDate: repeatStart,
      frequency: repeatDraft.frequency,
      weekdays: repeatDraft.weekdays,
      intervalWeeks: repeatDraft.intervalWeeks,
      clampEndOfMonth: true,
      end:
        repeatDraft.endMode === 'count'
          ? { kind: 'count', value: repeatDraft.count }
          : { kind: 'date', value: repeatDraft.until },
    };
    const horizon = addDays(repeatStart, 365);
    const generated = validateRecurringRule(rule).length
      ? []
      : generateRecurringDates(rule, horizon);
    const dates = generated.slice(0, 52);
    const ranges = recurringShiftRanges(dates, {
      blockMode,
      start,
      end,
      startWith24,
      times: institution.times,
    });
    const conflicts = detectRecurringConflicts(ranges, [
      ...guardias.filter((g) => g.institutionId === institution.id),
      ...calendarTeamShifts(myTeamShifts).map((s) => ({
        id: s.id,
        date: s.date,
        start: s.start as HHMM,
        end: s.end as HHMM,
        deletedAt: null,
      })),
    ]);
    const occupied = new Set(
      conflicts.filter((item) => item.level === 'overlap').map((item) => item.occurrenceDate),
    );
    const elsewhere = detectRecurringConflicts(
      ranges,
      guardias.filter((g) => g.institutionId !== institution.id),
    );
    const clashing = new Set(
      elsewhere.filter((item) => item.level === 'overlap').map((item) => item.occurrenceDate),
    );
    const sameDay = new Set(
      [...conflicts, ...elsewhere]
        .filter((item) => item.level === 'sameDay')
        .map((item) => item.occurrenceDate),
    );
    const locked = new Set(
      ranges
        .filter((item) => isBatchLocked(cobros, institution.id, periodOf(item.date)))
        .map((item) => item.occurrenceDate),
    );
    const holidays = new Set(
      ranges
        .filter(
          (item) =>
            dayTypeOf(item.date, ratingContext.holidays, ratingContext.weekendDays).tipoDia ===
            'feriado',
        )
        .map((item) => item.occurrenceDate),
    );
    const entries = dates.map((date) => ({
      date,
      occupied: occupied.has(date),
      locked: locked.has(date),
      holiday: holidays.has(date),
      sameDay: sameDay.has(date),
      clash: clashing.has(date),
    }));
    const applicable = entries
      .filter((item) => !item.locked && !item.occupied)
      .map((item) => item.date);
    const limitReached =
      generated.length > 52 ||
      (rule.end.kind === 'count'
        ? generated.length > 0 && generated.length < rule.end.value
        : rule.end.value > horizon);
    return (
      <RecurrenceSheet
        t={t}
        startDate={repeatStart}
        shift={blockMode === '24h' ? '24h' : `${t.t(`jornada.${blockMode}`)} ${start}–${end}`}
        draft={repeatDraft}
        preview={{ entries, applicableCount: applicable.length, limitReached }}
        onChange={setRepeatDraft}
        onClose={() => setRepeatOpen(false)}
        onClear={appliedRepeat ? clearRepeat : undefined}
        onApply={() => {
          selectDates(applicable);
          setAppliedRepeat({ startDate: repeatStart, draft: repeatDraft });
          setRepeatOpen(false);
        }}
      />
    );
  })();
  const overlapInst = overlapFirst ? institutionsById.get(overlapFirst.institutionId) : undefined;
  const lbl = (on: boolean) => (on ? '#FFFFFF' : 'var(--muted)');
  const otherJornada = blockMode === 'diurna' ? 'nocturna' : 'diurna';

  const alertBox = (tone: 'bad' | 'soft', children: ReactNode, role: 'alert' | 'status') => (
    <section
      role={role}
      style={{
        margin: '14px 16px 0px',
        padding: '12px 14px',
        borderRadius: 20,
        background: tone === 'bad' ? 'var(--bad-bg)' : 'var(--soft)',
        color: tone === 'bad' ? 'var(--bad-dark)' : 'var(--ink)',
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
      }}
    >
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          background: tone === 'bad' ? 'var(--bad)' : 'var(--ink)',
          color: tone === 'bad' ? 'var(--on-bad)' : 'var(--bg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Svg size={18} sw={2.2}>
          {PATH.alert}
        </Svg>
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        {children}
      </div>
    </section>
  );

  return wrapDesktop(
    <div style={pageStyle}>
      {header}

      <section
        aria-label={t.t('reg.feePreview')}
        style={{ display: 'flex', justifyContent: 'center', paddingTop: 14 }}
      >
        <div style={{ position: 'relative', width: 236, height: 236 }}>
          {isOverlap && overlapFirst && (
            <>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  background: dialGradient(
                    overlapFirst.jornada,
                    overlapFirst.start,
                    overlapFirst.end,
                    '#D6336C',
                    'transparent',
                  ).gradient,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 6,
                  borderRadius: '50%',
                  background: 'var(--bg)',
                }}
              />
            </>
          )}
          <div
            style={{ position: 'absolute', inset: 10, borderRadius: '50%', background: gradient }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 28,
              borderRadius: '50%',
              background: 'var(--cell)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              textAlign: 'center',
              boxShadow: '0 6px 18px rgba(29,27,44,0.08)',
            }}
          >
            <span style={eyebrow}>{t.t('reg.vasAGenerar')}</span>
            <span
              style={{
                fontFamily: DISPLAY,
                fontSize: Math.max(15, Math.min(31, Math.floor(270 / formattedAmount.length))),
                fontWeight: 800,
                letterSpacing: -1,
                lineHeight: 1.05,
                maxWidth: 148,
                overflowWrap: 'anywhere',
              }}
            >
              {formattedAmount}
            </span>
            <span
              style={{
                maxWidth: 148,
                fontSize: 12,
                lineHeight: 1.25,
                fontWeight: 700,
                color: 'var(--muted)',
                overflowWrap: 'anywhere',
              }}
            >
              {!tariffReady
                ? '—'
                : selectedDates.length === 0
                  ? t.t('reg.pickDateHint')
                  : selectedDates.length > 1
                    ? isManualOverride && parsedManualAmount !== null
                      ? t.t('reg.calcManualMulti', {
                          count: shiftCount,
                          perShift: t.money(parsedManualAmount),
                        })
                      : t.t('reg.calcMulti', {
                          count: shiftCount,
                          hours: evaluation.previews.reduce((s, p) => s + p.hours, 0),
                        })
                    : blockMode === '24h' && firstPreview && secondPreview
                      ? t.t('reg.calc24h', {
                          first: t.money(firstPreview.suggestedAmount),
                          second: t.money(secondPreview.suggestedAmount),
                        })
                      : firstPreview
                        ? t.t('reg.calcLine', {
                            hours: firstPreview.hours,
                            rate: t.money(firstPreview.rate),
                          })
                        : '—'}
            </span>
            {tariffReady &&
              effectiveBonificacion > 0 &&
              selectedDates.length > 0 &&
              manualAmountStatus === 'automatic' && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: institution.color,
                    background: 'var(--soft)',
                    borderRadius: 999,
                    padding: '2px 8px',
                    maxWidth: 148,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {t.t('reg.bonificacionChip', { amount: t.money(effectiveBonificacion) })}
                </span>
              )}
          </div>
          <span
            style={{
              ...dialLbl,
              top: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              color: lbl(activeAngles.top),
            }}
          >
            00
          </span>
          <span
            style={{
              ...dialLbl,
              bottom: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              color: lbl(activeAngles.bottom),
            }}
          >
            12
          </span>
          <span
            style={{
              ...dialLbl,
              left: 13,
              top: '50%',
              transform: 'translateY(-50%)',
              color: lbl(activeAngles.left),
            }}
          >
            18
          </span>
          <span
            style={{
              ...dialLbl,
              right: 13,
              top: '50%',
              transform: 'translateY(-50%)',
              color: lbl(activeAngles.right),
            }}
          >
            06
          </span>
        </div>
      </section>

      {isOverlap &&
        overlapFirst &&
        alertBox(
          'bad',
          <>
            <strong style={{ fontSize: 14, fontWeight: 800 }}>{t.t('reg.conflictTitle')}</strong>
            <span style={{ fontSize: 12.5, lineHeight: 1.4, fontWeight: 600 }}>
              {t.t('reg.conflictLead', {
                jornada: t.t(`jornada.${overlapFirst.jornada}`).toLowerCase(),
              })}{' '}
              <b>{overlapInst?.name ?? overlapFirst.institutionId}</b>{' '}
              {t.t('reg.conflictWhen', {
                date: t.date(overlapFirst.date).replace(/[.,]/g, ''),
                start: overlapFirst.start,
                end: overlapFirst.end,
              })}
            </span>
            {blockMode !== '24h' && (
              <button
                type="button"
                onClick={() => selectBlock(otherJornada)}
                style={{
                  alignSelf: 'flex-start',
                  height: 32,
                  padding: '0px 12px',
                  borderRadius: 16,
                  border: 'none',
                  background: 'var(--bad-dark)',
                  color: 'var(--on-tone)',
                  font: '800 12px Manrope, sans-serif',
                }}
              >
                {t.t('reg.switchTo', { jornada: t.t(`jornada.${otherJornada}`).toLowerCase() })}
              </button>
            )}
          </>,
          'alert',
        )}

      <ClashBanner t={t} slots={teamClashes} way="clash.wayTeam" margin="14px 16px 0px" />

      {isSameDay &&
        sameDayFirst &&
        (() => {
          const inst = institutionsById.get(sameDayFirst.institutionId);
          return (
            <SolBanner kind="amb" icon="info" title={t.t('reg.sameDayTitle')}>
              <Rich
                text={t.t('reg.sameDayText', {
                  jornada: t.t(`jornada.${sameDayFirst.jornada}`),
                  inst: inst?.name ?? '',
                  date: t.date(sameDayFirst.date).replace(/[.,]/g, ''),
                  start: sameDayFirst.start,
                  end: sameDayFirst.end,
                })}
              />
            </SolBanner>
          );
        })()}

      {evaluation.restAlerts.length > 0 && (
        <div className="sol-reg-rest-alert">
          <RestAlertBanner t={t} streaks={evaluation.restAlerts} />
        </div>
      )}

      {(isLocked || errorMsg) &&
        alertBox(
          'bad',
          <span style={{ fontSize: 12.5, lineHeight: 1.4, fontWeight: 600 }}>
            {isLocked ? t.t('cal.lockedHint') : errorMsg}
          </span>,
          'alert',
        )}

      <section
        style={{ padding: '16px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <span style={eyebrow}>{t.t('reg.institution')}</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {institutions.map((inst) => {
            const active = inst.id === institution.id;
            return (
              <button
                key={inst.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectInstitution(inst.id)}
                style={{
                  height: 38,
                  padding: '0px 14px',
                  borderRadius: 19,
                  border: active ? 'none' : '1.5px solid var(--line)',
                  background: active ? inst.color : 'transparent',
                  color: active ? '#FFFFFF' : 'var(--ink)',
                  font: `${active ? 800 : 700} 13px Manrope, sans-serif`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: active ? '#FFFFFF' : inst.color,
                  }}
                />
                {shortName(inst.name)}
              </button>
            );
          })}
        </div>
      </section>

      <section
        style={{ padding: '14px 16px 0px', display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        {/* Ref 58: same segmented control as FERIADO. */}
        <span style={eyebrow}>{t.t('reg.tipoLabel')}</span>
        <div
          role="group"
          aria-label={t.t('reg.tipoLabel')}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0px, 1fr))',
            padding: 4,
            gap: 4,
            borderRadius: 18,
            background: 'var(--soft)',
          }}
        >
          {(['regular', 'esporadica', 'cobertura'] as const).map((option) => {
            const active = tipo === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setTipo(option);
                  setCoberturaAttempted(false);
                  setErrorMsg(null);
                }}
                style={{
                  minHeight: 44,
                  padding: '0px 6px',
                  borderRadius: 14,
                  border: 'none',
                  background: active ? 'var(--ink)' : 'transparent',
                  color: active ? 'var(--bg)' : 'var(--ink)',
                  font: `${active ? 800 : 700} 12.5px Manrope, sans-serif`,
                  overflowWrap: 'anywhere',
                  touchAction: 'manipulation',
                }}
              >
                {option === 'regular' ? t.t('reg.tipoRegular') : t.t(`guardia.tipo.${option}`)}
              </button>
            );
          })}
        </div>
        {tipo === 'cobertura' && (
          <>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={eyebrow}>{t.t('reg.coberturaDeLabel')}</span>
              <input
                type="text"
                required
                maxLength={120}
                value={coberturaDe}
                placeholder={t.t('reg.coberturaDePlaceholder')}
                aria-invalid={showCoberturaError || undefined}
                aria-describedby={showCoberturaError ? coberturaErrorId : undefined}
                onChange={(event) => {
                  setCoberturaDe(event.target.value);
                  setErrorMsg(null);
                }}
                onBlur={() => setCoberturaAttempted(true)}
                style={field}
              />
              {showCoberturaError && (
                <span
                  id={coberturaErrorId}
                  role="alert"
                  style={{ fontSize: 12, color: 'var(--bad-ink)' }}
                >
                  {t.t('error.guardia.coberturaDeRequired')}
                </span>
              )}
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={eyebrow}>{t.t('reg.institucionOriginalLabel')}</span>
              <SolSelectBox>
                <select
                  value={institucionOriginalId === institution.id ? '' : institucionOriginalId}
                  onChange={(event) => {
                    setInstitucionOriginalId(event.target.value);
                    setErrorMsg(null);
                  }}
                  style={selectFieldStyle}
                >
                  <option value="">
                    {t.t('reg.institucionOriginalCurrent', { inst: shortName(institution.name) })}
                  </option>
                  {institutions
                    .filter((item) => item.id !== institution.id)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </SolSelectBox>
            </label>
          </>
        )}
      </section>

      <section
        style={{ padding: '14px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span style={eyebrow}>{t.t('reg.dateMonth', { month: monthHeading })}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              aria-label={t.t('reg.prevWeek')}
              onClick={() => moveWeek(-1)}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: 'none',
                background: 'var(--soft)',
                color: 'var(--ink)',
                font: '800 15px Manrope, sans-serif',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              ‹
            </button>
            <button
              type="button"
              aria-label={t.t('reg.nextWeek')}
              onClick={() => moveWeek(1)}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: 'none',
                background: 'var(--soft)',
                color: 'var(--ink)',
                font: '800 15px Manrope, sans-serif',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              ›
            </button>
          </div>
        </div>
        <div
          role="group"
          aria-label={t.t('reg.dateMonth', { month: monthHeading })}
          data-testid="week-strip"
          onPointerDown={handleStripPointerDown}
          onPointerMove={handleStripPointerMove}
          onPointerUp={handleStripPointerEnd}
          onPointerCancel={handleStripPointerCancel}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0px, 1fr))',
            gap: 6,
            touchAction: paintMode && !editingGuardia ? 'none' : 'pan-y',
            transform: dragOffsetX !== 0 ? `translateX(${dragOffsetX}px)` : undefined,
            transition:
              dragOffsetX === 0 ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
          }}
        >
          {weekDates.map((d, index) => {
            const active = selectedDates.includes(d);
            const wd = t.date(d, { weekday: 'short' }).replace('.', '').slice(0, 2).toUpperCase();
            const dayClassification = dayTypeOf(
              d,
              ratingContext.holidays,
              ratingContext.weekendDays,
            );
            const isHolidayDay = dayClassification.tipoDia === 'feriado';
            const fullDateText = t.date(d, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            });
            const fullAria = dayClassification.holidayName
              ? `${fullDateText} · ${dayClassification.holidayName}`
              : fullDateText;
            return (
              <button
                key={d}
                ref={(el) => {
                  dayRefs.current[d] = el;
                }}
                type="button"
                aria-pressed={active}
                aria-label={fullAria}
                data-date={d}
                onFocus={() => {
                  lastFocusedDate.current = d;
                }}
                onPointerDown={(e) => {
                  weekPaint.startCell(e, d);
                }}
                onPointerEnter={(e) => {
                  weekPaint.enterCell(e, d);
                }}
                onClick={() => {
                  if (dragStateRef.current?.swiped || weekPaint.shouldSuppressClick()) return;
                  handleDayToggle(d);
                }}
                onKeyDown={(e) => handleDayKeyDown(d, index, e)}
                style={{
                  height: 52,
                  borderRadius: 16,
                  border: !active && isHolidayDay ? '1.5px solid var(--sol-ink)' : 'none',
                  background: active ? 'var(--ink)' : 'var(--soft)',
                  color: active ? 'var(--bg)' : 'var(--ink)',
                  fontFamily: 'Manrope, sans-serif',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 1,
                  padding: 0,
                  cursor: 'pointer',
                  position: 'relative',
                }}
              >
                <span style={{ fontSize: 10, fontWeight: 800, opacity: 0.75 }}>{wd}</span>
                <span style={{ fontSize: 16, fontWeight: 800 }}>{Number(d.slice(8, 10))}</span>
              </button>
            );
          })}
        </div>
        {!editingGuardia && (
          <div className="sol-reg-date-tools">
            <button
              type="button"
              aria-pressed={paintMode}
              onClick={() => setPaintMode((on) => !on)}
            >
              {t.t('reg.paintToggle')}
            </button>
            <button type="button" aria-pressed={Boolean(appliedRepeat)} onClick={openRepeat}>
              {appliedRepeat
                ? t.t('reg.repeatActiveBadge', { count: selectedDates.length })
                : t.t('reg.repeatToggle')}
            </button>
            {selectedDates.length > 0 && (
              <>
                <span
                  data-testid="selected-dates-count"
                  className={offWeekCount > 0 || selectedDates.length > 1 ? 'is-strong' : undefined}
                >
                  {t.t('reg.selectedDatesBadge', { count: selectedDates.length })}
                </span>
                <button
                  type="button"
                  className="is-plain"
                  onClick={() => {
                    selectDates([]);
                    const previous = lastFocusedDate.current;
                    setFocusDatePending(
                      previous && weekSet.has(previous) ? previous : (weekDates[0] ?? anchorDate),
                    );
                  }}
                >
                  {t.t('reg.clearDates')}
                </button>
              </>
            )}
          </div>
        )}
        {appliedRepeat && (
          <div className="sol-repeat-summary">
            <span>{recurrenceSummary(t, appliedRepeat.draft, selectedDates.length)}</span>
            <button type="button" onClick={openRepeat}>
              {t.t('reg.repeatEdit')}
            </button>
            <button type="button" onClick={clearRepeat}>
              {t.t('reg.repeatClear')}
            </button>
          </div>
        )}
        {repeatPanel}
        {paintMode && !editingGuardia && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
            {t.t('reg.paintActiveHint')}
          </span>
        )}
        <span
          aria-live="polite"
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            overflow: 'hidden',
            clipPath: 'inset(50%)',
          }}
        >
          {stripAnnouncement}
        </span>
        <span
          data-testid="selection-announcement"
          aria-live={
            !tariffReady || (usesManualHoliday && selectedDates.length === 1) ? 'off' : 'polite'
          }
          style={
            selectedDates.length > 1
              ? { fontSize: 12, fontWeight: 700, color: 'var(--muted)' }
              : {
                  position: 'absolute',
                  width: 1,
                  height: 1,
                  overflow: 'hidden',
                  clipPath: 'inset(50%)',
                }
          }
        >
          {tariffReady &&
            t.t('reg.selectionAnnouncement', {
              count: selectedDates.length,
              total: t.money(effectiveAmount),
            })}
        </span>
        <span
          role="status"
          style={
            holidayResetForMultipleDates
              ? { fontSize: 12, fontWeight: 700, color: 'var(--ink-2)' }
              : {
                  position: 'absolute',
                  width: 1,
                  height: 1,
                  overflow: 'hidden',
                  clipPath: 'inset(50%)',
                }
          }
        >
          {holidayResetForMultipleDates &&
            !hasManualHolidayDate &&
            t.t('reg.holidayManualClearedForMultipleDates')}
        </span>
      </section>

      <section
        style={{ padding: '14px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <div
          role="status"
          aria-live="assertive"
          aria-atomic="true"
          className="sol-visually-hidden"
          data-testid="tariff-announcement"
        >
          <span ref={holidayAmountStatus} hidden={!tariffReady || !usesManualHoliday} />
          <span ref={blockedTariffStatus} />
        </div>
        {!tariffReady && (
          <div style={{ color: 'var(--bad-text-on-bg)', fontSize: 13, lineHeight: 1.4 }}>
            {state.ready ? blockedTariffMessage : t.t('reg.tariffChecking')}
          </div>
        )}
        <span style={eyebrow}>{t.t('reg.jornada')}</span>
        <div
          style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0px, 1fr))', gap: 10 }}
        >
          {(['diurna', 'nocturna'] as const).map((j) => {
            const on = blockMode === j || blockMode === '24h';
            const dia = j === 'diurna';
            return (
              <button
                key={j}
                type="button"
                aria-pressed={blockMode === j}
                onClick={() => selectBlock(j)}
                style={{
                  height: 62,
                  borderRadius: 20,
                  border: `2px solid ${on ? (dia ? '#FF7A1A' : 'var(--ink)') : 'var(--line)'}`,
                  background: on ? (dia ? 'var(--sol-bg)' : 'var(--ink)') : 'transparent',
                  color: on && !dia ? 'var(--bg)' : 'var(--ink)',
                  fontFamily: 'Manrope, sans-serif',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '0px 14px',
                  textAlign: 'left',
                }}
              >
                {dia ? (
                  <Svg size={26} join={false} style={{ color: 'var(--sol-ink)' }}>
                    {PATH.sun}
                  </Svg>
                ) : (
                  <Svg size={24}>{PATH.moon}</Svg>
                )}
                <span style={{ display: 'flex', flexDirection: 'column' }}>
                  <b style={{ fontSize: 14 }}>{t.t(`jornada.${j}`)}</b>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      ...(on && !dia ? { opacity: 0.75 } : { color: 'var(--muted)' }),
                    }}
                  >
                    {`${institution.times[j].start} → ${institution.times[j].end}`}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {tariffReady && selectedDates.length > 1 && evaluation.previews.length > 0 && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
            {t.t('reg.autoRateMulti', {
              types: [
                ...new Set(
                  evaluation.previews.map((p) =>
                    (p.holidayName ?? t.t(`tipoDia.${p.tipoDia}`)).toLowerCase(),
                  ),
                ),
              ].join(', '),
              inst: pricingInstitution?.name ?? institution.name,
            })}
            {bonusRateLabel && ` · ${bonusRateLabel}`}
          </span>
        )}
        {tariffReady && selectedDates.length === 1 && firstPreview && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
            {usesManualHoliday
              ? `${t.t(`tipoDia.${firstPreview.tipoDia}`)} · ${pricingInstitution?.name ?? institution.name}`
              : t.t(
                  holidayOverride === 'feriado'
                    ? 'reg.manualHolidayRate'
                    : holidayOverride === 'no_feriado'
                      ? 'reg.manualNoHolidayRate'
                      : 'reg.autoRate',
                  {
                    weekday: t.date(primaryDate, { weekday: 'long' }),
                    dayType:
                      firstPreview.holidayName ??
                      t.t(`tipoDia.${firstPreview.tipoDia}`).toLowerCase(),
                    inst: pricingInstitution?.name ?? institution.name,
                  },
                )}
            {!usesSavedTariff &&
              evaluation.inheritsFrom &&
              ` · ${t.t('rate.inherits', {
                source: `${t.t(`jornada.${evaluation.inheritsFrom.jornada}`).toLowerCase()} ${t
                  .t(`tipoDia.${evaluation.inheritsFrom.tipoDia}`)
                  .toLowerCase()}`,
              })}`}
            {bonusRateLabel && ` · ${bonusRateLabel}`}
          </span>
        )}
      </section>

      {tariffReady && holidayNeedsSeparateEntry && (
        <p style={{ margin: '8px 16px 0', fontSize: 13, color: 'var(--muted)' }}>
          {t.t('reg.holidaySeparate')}
        </p>
      )}
      {tariffReady && selectedDates.length === 1 && !manualHolidayNeedsSeparateEntry && (
        <section
          style={{ padding: '14px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <span style={eyebrow}>{holidayLabel}</span>
          {usesManualHoliday && editingGuardia && holidayOverride === null && (
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>
              {editingGuardia.tipoDia === 'feriado'
                ? t.t('reg.holidaySavedRate')
                : t.t(`tipoDia.${editingGuardia.tipoDia}`)}
            </span>
          )}
          <div
            role="radiogroup"
            aria-label={holidayLabel}
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${holidayOptions.length}, minmax(0px, 1fr))`,
              padding: 4,
              gap: 4,
              borderRadius: 18,
              background: 'var(--soft)',
            }}
          >
            {holidayOptions.map((opt, index, options) => {
              const on = selectedHolidayOption === opt.id;
              return (
                <button
                  key={opt.id ?? 'auto'}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={
                    on || (usesManualHoliday && selectedHolidayOption === null && index === 0)
                      ? 0
                      : -1
                  }
                  disabled={isLocked}
                  onClick={() => selectHolidayOverride(opt.id, usesManualHoliday)}
                  onKeyDown={(event) => {
                    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key)
                      ? 1
                      : ['ArrowLeft', 'ArrowUp'].includes(event.key)
                        ? -1
                        : 0;
                    if (!direction) return;
                    event.preventDefault();
                    const next = (index + direction + options.length) % options.length;
                    selectHolidayOverride(options[next]!.id, usesManualHoliday);
                    event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
                  }}
                  style={{
                    minHeight: usesManualHoliday ? 48 : 38,
                    padding: usesManualHoliday ? '4px 8px' : '0px 8px',
                    borderRadius: 14,
                    border: 'none',
                    background: on
                      ? opt.id === 'feriado'
                        ? 'var(--sol)'
                        : 'var(--ink)'
                      : 'transparent',
                    color: on
                      ? opt.id === 'feriado'
                        ? 'var(--on-sol)'
                        : 'var(--bg)'
                      : 'var(--ink)',
                    font: `${on ? 800 : 700} 12.5px Manrope, sans-serif`,
                    ...(usesManualHoliday
                      ? { whiteSpace: 'normal', overflowWrap: 'anywhere' }
                      : { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }),
                    touchAction: 'manipulation',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    cursor: isLocked ? 'default' : 'pointer',
                    opacity: isLocked ? 0.6 : 1,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!showMore && manualAmountNotice}

      {!showMore && (
        <div style={formFooter}>
          <button
            type="button"
            disabled={
              !tariffReady ||
              isLocked ||
              isSaving ||
              !evaluation.validTimes ||
              selectedDates.length === 0
            }
            aria-describedby={showManualAmountNotice ? manualAmountNoticeId : undefined}
            onClick={() => void handleSave()}
            style={{
              ...saveBtn,
              opacity:
                !tariffReady ||
                isLocked ||
                isSaving ||
                !evaluation.validTimes ||
                selectedDates.length === 0
                  ? 0.5
                  : 1,
            }}
          >
            <span>
              {shiftCount > 1 ? t.t('reg.saveMany', { count: shiftCount }) : t.t('reg.save')}
            </span>
            <span style={{ fontFamily: DISPLAY, color: 'var(--sol-on-ink)' }}>
              {formattedAmount}
            </span>
          </button>
        </div>
      )}

      {/* Beyond the reference's first screen: 24 h, other date, times, final amount and note. */}
      <section
        style={{ padding: '18px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <button
          type="button"
          aria-expanded={showMore}
          onClick={() => setShowMore((v) => !v)}
          style={{
            alignSelf: 'flex-start',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            border: 'none',
            background: 'transparent',
            padding: 0,
            ...eyebrow,
            font: '800 11px Manrope, sans-serif',
          }}
        >
          {t.t('reg.moreOptions')}
          <Svg size={14} sw={2.4} style={{ transform: showMore ? 'rotate(180deg)' : undefined }}>
            {PATH.chevronDown}
          </Svg>
        </button>
        {showMore && (
          <>
            {!editingGuardia && (
              <div ref={blockOptionsRef} style={{ scrollMarginBlock: 12 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    aria-pressed={blockMode === '24h'}
                    onClick={() => selectBlock(blockMode === '24h' ? 'diurna' : '24h')}
                    style={{
                      height: 38,
                      padding: '0px 14px',
                      borderRadius: 19,
                      border: blockMode === '24h' ? 'none' : '1.5px solid var(--line)',
                      background: blockMode === '24h' ? 'var(--ink)' : 'transparent',
                      color: blockMode === '24h' ? 'var(--bg)' : 'var(--ink)',
                      font: '700 13px Manrope, sans-serif',
                    }}
                  >
                    {t.t('reg.full24h')}
                  </button>
                  {blockMode === '24h' && (
                    <button
                      type="button"
                      onClick={() =>
                        setStartWith24((s) => (s === 'diurna' ? 'nocturna' : 'diurna'))
                      }
                      style={{
                        height: 38,
                        padding: '0px 14px',
                        borderRadius: 19,
                        border: '1.5px solid var(--line)',
                        background: 'transparent',
                        color: 'var(--ink)',
                        font: '700 13px Manrope, sans-serif',
                      }}
                    >
                      {t.t('reg.startWith')}: {t.t(`jornada.${startWith24}`)}
                    </button>
                  )}
                </div>
                {manualAmountNotice}
              </div>
            )}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0px, 1fr))',
                gap: 10,
              }}
            >
              <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
                <SolDateField
                  label={t.t('reg.otherDate')}
                  value={primaryDate}
                  display={pickerDateLabel(t, primaryDate, today)}
                  onChange={(picked) => {
                    if (!picked) return;
                    setAnchorDate(picked);
                    if (editingGuardia) {
                      selectDates([picked]);
                    } else if (!selectedDates.includes(picked)) {
                      handleDayToggle(picked);
                    }
                  }}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  gridColumn: '1 / -1',
                }}
              >
                <span
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span style={eyebrow}>{t.t('reg.bonificacionLabel')}</span>
                  {bonificacionEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        restoreBonusFocus.current = true;
                        setBonificacionEnabled(false);
                        setBonificacionText('');
                        setErrorMsg(null);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--sol-ink)',
                        font: '800 12px Manrope, sans-serif',
                        padding: 0,
                        cursor: 'pointer',
                      }}
                    >
                      {t.t('reg.bonificacionDisable')}
                    </button>
                  )}
                </span>
                {!bonificacionEnabled ? (
                  <button
                    ref={bonusAddButton}
                    type="button"
                    onClick={() => {
                      restoreBonusFocus.current = true;
                      setBonificacionEnabled(true);
                    }}
                    style={{
                      height: 40,
                      padding: '0px 14px',
                      borderRadius: 12,
                      border: '1.5px solid var(--line)',
                      background: 'transparent',
                      color: 'var(--ink)',
                      font: '700 13px Manrope, sans-serif',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    + {t.t('reg.bonificacionToggle')}
                  </button>
                ) : (
                  <>
                    <span style={{ ...field, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ color: 'var(--muted)' }}>+ {currency.symbol}</span>
                      <input
                        ref={bonusInput}
                        type="text"
                        inputMode="numeric"
                        aria-label={t.t('reg.bonificacionAmountLabel')}
                        placeholder={t.t('reg.bonificacionPlaceholder')}
                        value={bonificacionText}
                        onChange={(e) => {
                          setErrorMsg(null);
                          setBonificacionText(e.target.value);
                        }}
                        style={{
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          font: 'inherit',
                          flex: 1,
                          minWidth: 0,
                          padding: 0,
                        }}
                      />
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
                      {t.t('reg.bonificacionHint')}
                    </span>
                  </>
                )}
              </div>
              {blockMode !== '24h' && (
                <>
                  <SolTimeField
                    label={t.t('reg.startTime').toLocaleUpperCase()}
                    value={start}
                    onChange={(v) => {
                      setStart(v);
                      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) setBlockMode(jornadaOf(v));
                    }}
                  />
                  <SolTimeField
                    label={t.t('reg.endTime').toLocaleUpperCase()}
                    value={end}
                    onChange={(v) => setEnd(v)}
                  />
                  <label
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      gridColumn: '1 / -1',
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span style={eyebrow}>{t.t('reg.amountLabel')}</span>
                      {manualAmountStatus !== 'automatic' && (
                        <button
                          type="button"
                          onClick={() => {
                            setManualAmountText(null);
                            manualAmountInput.current?.focus();
                          }}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--sol-ink)',
                            font: '800 12px Manrope, sans-serif',
                            padding: 0,
                          }}
                        >
                          {t.t('reg.amountReset')}
                        </button>
                      )}
                    </span>
                    <span style={{ ...field, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ color: 'var(--muted)' }}>{currency.symbol}</span>
                      <input
                        ref={manualAmountInput}
                        disabled={!tariffReady}
                        type="text"
                        inputMode="numeric"
                        aria-label={t.t('reg.amountLabel')}
                        aria-invalid={manualAmountStatus === 'invalid' || undefined}
                        aria-describedby={
                          manualAmountStatus === 'invalid' ? manualAmountErrorId : undefined
                        }
                        value={
                          manualAmountText ??
                          (tariffReady
                            ? formatNumber(
                                selectedDates.length > 1 && evaluation.previews[0]
                                  ? evaluation.previews[0].suggestedAmount
                                  : evaluation.totalSuggested,
                                currency,
                              )
                            : '')
                        }
                        onChange={(e) => setManualAmountText(e.target.value)}
                        style={{
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          font: 'inherit',
                          flex: 1,
                          minWidth: 0,
                          padding: 0,
                        }}
                      />
                    </span>
                    {manualAmountStatus === 'invalid' && (
                      <span
                        id={manualAmountErrorId}
                        style={{ fontSize: 12, color: 'var(--bad-ink)' }}
                      >
                        {t.t('error.guardia.amountInvalid')}
                      </span>
                    )}
                    {tariffReady && isManualOverride && (
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                        {selectedDates.length > 1
                          ? t.t('reg.manualPerGuardia', { count: selectedDates.length })
                          : t.t('reg.amountManual', {
                              suggested: t.money(suggestedAmount),
                            })}
                        {effectiveBonificacion > 0 &&
                          ` · ${t.t('reg.bonificacionManualNote', {
                            manual: t.money(effectiveAmount),
                            suggested: t.money(suggestedAmount),
                          })}`}
                      </span>
                    )}
                  </label>
                </>
              )}
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  gridColumn: '1 / -1',
                }}
              >
                <span style={eyebrow}>{t.t('reg.noteLabel')}</span>
                <input
                  type="text"
                  value={note}
                  placeholder={t.t('reg.notePlaceholder')}
                  onChange={(e) => setNote(e.target.value)}
                  style={field}
                />
              </label>
            </div>
          </>
        )}
      </section>

      {showMore && (
        <div style={formFooter}>
          <button
            type="button"
            disabled={
              !tariffReady ||
              isLocked ||
              isSaving ||
              !evaluation.validTimes ||
              selectedDates.length === 0
            }
            aria-describedby={showManualAmountNotice ? manualAmountNoticeId : undefined}
            onClick={() => void handleSave()}
            style={{
              ...saveBtn,
              opacity:
                !tariffReady ||
                isLocked ||
                isSaving ||
                !evaluation.validTimes ||
                selectedDates.length === 0
                  ? 0.5
                  : 1,
            }}
          >
            <span>
              {shiftCount > 1 ? t.t('reg.saveMany', { count: shiftCount }) : t.t('reg.save')}
            </span>
            <span style={{ fontFamily: DISPLAY, color: 'var(--sol-on-ink)' }}>
              {formattedAmount}
            </span>
          </button>
        </div>
      )}
      {active && clashOpen && allClashes.length > 0 && (
        <ClashDialog
          t={t}
          slots={clashBlocks.length > 0 ? clashBlocks : allClashes}
          way="clash.wayTeam"
          onAccept={
            clashBlocks.length > 0
              ? undefined
              : () => {
                  setClashOpen(false);
                  void handleSave(true);
                }
          }
          onClose={() => setClashOpen(false)}
        />
      )}
      {active && confirmDelete && editingGuardia && (
        <SolDialog
          icon="trash"
          kind="bad"
          onClose={() => setConfirmDelete(false)}
          title={t.t('guardia.deleteTitle')}
          text={
            <Rich
              text={t.t('guardia.deleteText', {
                jornada: t.t(`jornada.${editingGuardia.jornada}`),
                inst: institutionsById.get(editingGuardia.institutionId)?.name ?? '',
                date: t.date(editingGuardia.date).replace(/[.,]/g, ''),
                amount: t.money(editingGuardia.amount),
              })}
            />
          }
          extra={
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
              {t.t('guardia.deleteUndoHint')}
            </span>
          }
          actions={
            <>
              <SolBtn kind="bad" h={54} onClick={() => void handleDelete()}>
                {t.t('guardia.deleteConfirm')}
              </SolBtn>
              <SolBtn kind="ghost" h={54} onClick={() => setConfirmDelete(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
      {active && showBatchRateConfirm && batchRateWarnings.length > 0 && (
        <SolDialog
          icon="alert"
          kind="bad"
          onClose={() => setShowBatchRateConfirm(false)}
          title={t.t('reg.batchRateWarningTitle')}
          text={
            <Rich
              text={t.t('reg.batchRateWarningText', {
                ratio: Math.max(...batchRateWarnings.map((w) => w.ratio)),
                baseRate: t.money(batchRateWarnings[0]!.baseRate),
                details: batchRateWarnings
                  .map(
                    (w) =>
                      `${t.t(`tipoDia.${w.tipoDia}`)}: ${t.money(w.rate)} (base ${t.money(w.baseRate)}, ×${w.ratio.toFixed(1)})`,
                  )
                  .join('; '),
              })}
            />
          }
          actions={
            <>
              <SolBtn
                kind="ink"
                h={54}
                onClick={() => {
                  setShowBatchRateConfirm(false);
                  void doSaveBatch();
                }}
              >
                {t.t('reg.batchRateWarningConfirm', { count: batchRateWarnings.length })}
              </SolBtn>
              <SolBtn kind="ghost" h={54} onClick={() => setShowBatchRateConfirm(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </div>,
  );
}

const page: CSSProperties = {
  position: 'relative',
  minHeight: '100dvh',
  boxSizing: 'border-box',
  background: 'var(--bg)',
  color: 'var(--ink)',
  fontFamily: 'Manrope, system-ui, sans-serif',
  display: 'flex',
  flexDirection: 'column',
};

const formFooter: CSSProperties = {
  margin: 'auto 16px 22px',
  paddingTop: 28,
};

/** The reference pins the CTA 22 px above the bottom edge; sticky keeps that on long pages. */
const footer: CSSProperties = {
  ...formFooter,
  position: 'sticky',
  bottom: 22,
  zIndex: 2,
};

const saveBtn: CSSProperties = {
  width: '100%',
  height: 58,
  borderRadius: 22,
  border: 'none',
  background: 'var(--ink)',
  color: 'var(--bg)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0px 22px',
  font: '800 15px Manrope, sans-serif',
};

const dialLbl: CSSProperties = { position: 'absolute', fontSize: 10, fontWeight: 800 };
