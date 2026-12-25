import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  COUNTRIES,
  resolveHolidaysWithTransferContract,
  nextTimestamp,
  systemClock,
  type HolidayEntry,
  type HolidayKind,
  type ValidatedCalendar,
} from '@sun/core';
import {
  SolBtn,
  SolField,
  SolIcon,
  SolLink,
  SolNote,
  SolSheet,
  sheetDragLabels,
} from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { useDirtyForm } from '../pwa/swUpdate';
import { pickerDateLabel, SolDateField } from '../ui/pickerFields';
import { circleBtn, DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';
import { useLeaveGuard } from '../ui/useLeaveGuard';

const MIN_YEAR = 1900;
const MAX_YEAR = 2200;

const KIND_KEY: Record<HolidayKind, string> = {
  fixed: 'holidays.kindFixed',
  movable: 'holidays.kindMovable',
  decree: 'holidays.kindDecree',
};

type Draft = { index: number | null; date: string; name: string; kind: HolidayKind };
type DraftErrors = { date?: string; name?: string };

const byDate = (a: HolidayEntry, b: HolidayEntry) => a.date.localeCompare(b.date);

const isRealDate = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === iso;
};

/**
 * Ref 54 (`54-ajustes-feriados.html`) and 54b (`54b-feriado-editar.html`): the year's holiday
 * list on its own screen. Saving it does not change existing shift snapshots.
 */
export function FeriadosScreen({ onBack }: { onBack: () => void }) {
  const { store, state } = useSun();
  const { t, country, holidays, today } = state;
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [entries, setEntries] = useState<HolidayEntry[]>([]);
  const [saved, setSaved] = useState<HolidayEntry[]>([]);
  const [calendar, setCalendar] = useState<ValidatedCalendar | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [calendarYear, setCalendarYear] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftErrors, setDraftErrors] = useState<DraftErrors>({});

  const dirty = JSON.stringify(entries) !== JSON.stringify(saved);
  // What the list on screen was edited from: a sync in the background must not undo the edits.
  const editing = useRef<{ year: number; dirty: boolean } | null>(null);
  editing.current = calendarYear === null ? null : { year: calendarYear, dirty };
  useDirtyForm(dirty);
  const { guard, leaveDialog } = useLeaveGuard(t, dirty);

  useEffect(() => {
    let active = true;
    setBusy(true);
    void store
      .getCalendarForYear(year)
      .then((existing) => {
        if (!active) return;
        if (editing.current?.year === year && editing.current.dirty) {
          setBusy(false);
          return;
        }
        const list = (
          existing?.entries.map((entry) => ({ ...entry })) ??
          resolveHolidaysWithTransferContract(country, year, holidays).entries
        ).sort(byDate);
        setCalendar(existing);
        setEntries(list);
        setSaved(list);
        setCalendarYear(year);
        setBusy(false);
      })
      .catch(() => {
        if (active) {
          setMessage({ text: t.t('holidays.failed'), bad: true });
          setBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, [store, country, year, holidays, t]);

  const nextDate = useMemo(
    () => entries.find((entry) => entry.date >= today)?.date ?? null,
    [entries, today],
  );

  // Saving refreshes the store, which reloads this list; only a new year clears the message.
  const stepYear = (delta: number) => {
    setMessage(null);
    setYear((current) => Math.min(MAX_YEAR, Math.max(MIN_YEAR, current + delta)));
  };

  const openDraft = (index: number | null) => {
    const entry = index === null ? null : entries[index];
    setDraft(
      entry
        ? { index, date: entry.date, name: entry.name, kind: entry.kind }
        : { index: null, date: `${year}-01-01`, name: '', kind: 'decree' },
    );
    setDraftErrors({});
  };

  const applyDraft = () => {
    if (!draft) return;
    const errors: DraftErrors = {};
    if (!isRealDate(draft.date) || Number(draft.date.slice(0, 4)) !== year) {
      errors.date = t.t('holidays.dateYear', { year });
    } else if (entries.some((entry, i) => i !== draft.index && entry.date === draft.date)) {
      errors.date = t.t('holidays.dateRepeated');
    }
    if (!draft.name.trim()) errors.name = t.t('holidays.nameRequired');
    setDraftErrors(errors);
    if (errors.date || errors.name) return;
    const entry: HolidayEntry = { date: draft.date, name: draft.name.trim(), kind: draft.kind };
    setEntries((items) =>
      (draft.index === null
        ? [...items, entry]
        : items.map((item, i) => (i === draft.index ? entry : item))
      ).sort(byDate),
    );
    setMessage(null);
    setDraft(null);
  };

  const removeDraft = () => {
    if (!draft || draft.index === null) return;
    const index = draft.index;
    setEntries((items) => items.filter((_, i) => i !== index));
    setMessage(null);
    setDraft(null);
  };

  const save = async () => {
    const dates = new Set<string>();
    for (const entry of entries) {
      if (
        !entry.name.trim() ||
        !isRealDate(entry.date) ||
        Number(entry.date.slice(0, 4)) !== year ||
        dates.has(entry.date)
      ) {
        setMessage({ text: t.t('holidays.invalid'), bad: true });
        return;
      }
      dates.add(entry.date);
    }
    setBusy(true);
    try {
      // After the stored calendar, even when this device's clock runs behind.
      const now = nextTimestamp(systemClock, calendar?.updatedAt);
      const next: ValidatedCalendar = {
        id: calendar?.id ?? crypto.randomUUID(),
        userId: store.db.accountId ?? 'local',
        country,
        year,
        version: now,
        entries: entries.map((entry) => ({ ...entry, name: entry.name.trim() })),
        isComplete: true,
        createdAt: calendar?.createdAt ?? now,
        updatedAt: now,
        deletedAt: null,
      };
      await store.setValidatedCalendar(next);
      setCalendar(next);
      setSaved(entries);
      setMessage({ text: t.t('holidays.saved') });
    } catch {
      setMessage({ text: t.t('holidays.failed'), bad: true });
    } finally {
      setBusy(false);
    }
  };

  const countText = t.t(entries.length === 1 ? 'holidays.countOne' : 'holidays.countOther', {
    country: t.t(COUNTRIES[country].nameKey),
    count: entries.length,
  });

  const monthShort = (iso: string) =>
    t.date(iso, { month: 'short' }).replace(/\./g, '').toLocaleUpperCase();

  return (
    <div
      style={{
        minHeight: '100dvh',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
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
          aria-label={t.t('nav.back')}
          onClick={() => guard(onBack)}
          style={circleBtn}
        >
          <Svg size={20}>{PATH.back}</Svg>
        </button>
        <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 }}>
          {t.t('holidays.screenTitle')}
        </h1>
        <span style={{ width: 44 }} />
      </header>

      <section
        aria-label={t.t('holidays.year')}
        style={{
          margin: '14px 16px 0px',
          padding: 12,
          borderRadius: 22,
          background: 'var(--cell)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <button
          type="button"
          aria-label={t.t('holidays.prevYear')}
          disabled={busy || year <= MIN_YEAR}
          onClick={() => guard(() => stepYear(-1))}
          style={circleBtn}
        >
          <SolIcon name="back" size={20} />
        </button>
        <div
          aria-live="polite"
          style={{
            flex: '1 1 0%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
          }}
        >
          <span
            style={{
              fontFamily: DISPLAY,
              fontSize: 38,
              fontWeight: 800,
              letterSpacing: -1.2,
              lineHeight: 1,
            }}
          >
            {year}
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
            {countText}
          </span>
        </div>
        <button
          type="button"
          aria-label={t.t('holidays.nextYear')}
          disabled={busy || year >= MAX_YEAR}
          onClick={() => guard(() => stepYear(1))}
          style={circleBtn}
        >
          <SolIcon name="fwd" size={20} />
        </button>
      </section>

      <SolNote icon="info" margin="12px 16px 0px">
        {t.t('holidays.note')}
      </SolNote>

      <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('holidays.listLabel')}</h2>
      <div
        style={{
          margin: '0px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        {entries.length === 0 && (
          <p
            style={{
              margin: 0,
              padding: '18px 14px',
              fontSize: 13.5,
              fontWeight: 600,
              color: 'var(--muted)',
            }}
          >
            {t.t('holidays.empty')}
          </p>
        )}
        {entries.map((entry, index) => {
          const isNext = entry.date === nextDate;
          return (
            <button
              key={`${entry.date}-${index}`}
              type="button"
              onClick={() => openDraft(index)}
              style={{
                ...rowStyle,
                borderBottom: index === entries.length - 1 ? 'none' : '1px solid var(--line-soft)',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  ...tileStyle,
                  background: isNext ? 'var(--sol)' : 'var(--soft)',
                  color: isNext ? 'var(--on-tone)' : 'var(--ink)',
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 800,
                    letterSpacing: 0.8,
                    color: isNext ? 'var(--on-tone)' : 'var(--muted)',
                  }}
                >
                  {monthShort(entry.date)}
                </span>
                <span style={{ fontFamily: DISPLAY, fontSize: 19, fontWeight: 800, lineHeight: 1 }}>
                  {Number(entry.date.slice(8, 10))}
                </span>
              </span>
              <span
                style={{
                  flex: '1 1 0%',
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <span style={{ fontSize: 14.5, fontWeight: 800, overflowWrap: 'anywhere' }}>
                  {entry.name}
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                  <span style={srOnly}>{pickerDateLabel(t, entry.date, today)} · </span>
                  {isNext && <b style={{ color: 'var(--sol-ink)' }}>{t.t('holidays.next')} · </b>}
                  {t.t(KIND_KEY[entry.kind])}
                </span>
              </span>
              <SolIcon name="fwd" size={18} sw={2} color="var(--muted)" style={{ flexShrink: 0 }} />
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => openDraft(null)}
        style={{
          margin: '10px 16px 0px',
          height: 52,
          borderRadius: 18,
          border: '2px dashed var(--dashed)',
          background: 'transparent',
          color: 'var(--ink)',
          font: '800 14px Manrope, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        <SolIcon name="plus" size={18} sw={2.4} />
        {t.t('holidays.add')}
      </button>

      <div
        style={{
          position: 'sticky',
          bottom: 0,
          marginTop: 'auto',
          padding: '18px 16px calc(22px + env(safe-area-inset-bottom, 0px))',
          background: 'linear-gradient(to bottom, transparent, var(--bg) 28%)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <p
          role="status"
          aria-live="polite"
          style={{
            margin: 0,
            minHeight: message ? undefined : 0,
            textAlign: 'center',
            fontSize: 12.5,
            fontWeight: 700,
            color: message?.bad ? 'var(--bad-ink)' : 'var(--muted)',
          }}
        >
          {message?.text}
        </p>
        <SolBtn
          kind="ink"
          icon="check"
          h={56}
          disabled={busy || !dirty}
          onClick={() => void save()}
        >
          {t.t('holidays.saveAll')}
        </SolBtn>
      </div>

      {leaveDialog}
      {draft && (
        <SolSheet
          draggableLabels={sheetDragLabels(t)}
          compactDrag
          gap={12}
          manageFocus
          onClose={() => setDraft(null)}
          label={t.t(draft.index === null ? 'holidays.newTitle' : 'holidays.editTitle')}
        >
          <h2
            style={{
              margin: 0,
              fontFamily: DISPLAY,
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: -0.8,
              lineHeight: 1.1,
            }}
          >
            {t.t(draft.index === null ? 'holidays.newTitle' : 'holidays.editTitle')}
          </h2>
          <SolDateField
            label={t.t('holidays.date').toLocaleUpperCase()}
            value={draft.date}
            display={pickerDateLabel(t, draft.date, today)}
            error={draftErrors.date}
            onChange={(value) => {
              setDraft({ ...draft, date: value });
              setDraftErrors({ ...draftErrors, date: undefined });
            }}
          />
          <SolField
            label={t.t('holidays.name').toLocaleUpperCase()}
            value={draft.name}
            error={draftErrors.name}
            onChange={(value) => {
              setDraft({ ...draft, name: value });
              setDraftErrors({ ...draftErrors, name: undefined });
            }}
          />
          <SolBtn kind="ink" icon="check" h={56} onClick={applyDraft}>
            {t.t('holidays.done')}
          </SolBtn>
          {draft.index === null ? (
            <SolLink onClick={() => setDraft(null)}>{t.t('common.cancel')}</SolLink>
          ) : (
            <SolLink color="var(--bad-ink)" onClick={removeDraft}>
              {t.t('holidays.removeOne')}
            </SolLink>
          )}
        </SolSheet>
      )}
    </div>
  );
}

const rowStyle: CSSProperties = {
  width: '100%',
  minHeight: 64,
  padding: '8px 14px',
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  border: 'none',
  background: 'transparent',
  color: 'var(--ink)',
  textAlign: 'left',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

const tileStyle: CSSProperties = {
  width: 46,
  height: 48,
  borderRadius: 14,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const srOnly: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};
