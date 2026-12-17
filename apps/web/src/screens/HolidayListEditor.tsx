import { useEffect, useState } from 'react';
import {
  resolveHolidaysWithTransferContract,
  type HolidayEntry,
  type ValidatedCalendar,
} from '@sun/core';
import { IconChevronLeft, IconChevronRight } from '../components/Icons';
import { useSun } from '../data/SunContext';
import { circleBtn, DISPLAY, eyebrow, field, PATH, Svg } from '../ui/sol';

/** A personally maintained list. Saving it does not change existing shift snapshots. */
export function HolidayListEditor() {
  const { store, state } = useSun();
  const { t, country, holidays, today } = state;
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [entries, setEntries] = useState<HolidayEntry[]>([]);
  const [calendar, setCalendar] = useState<ValidatedCalendar | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  // Typed text can be partial or empty while editing; the year only changes at 4 valid digits.
  const [yearText, setYearText] = useState(String(year));

  useEffect(() => {
    setYearText(String(year));
  }, [year]);

  useEffect(() => {
    let active = true;
    setBusy(true);
    void store
      .getCalendarForYear(year)
      .then((existing) => {
        if (!active) return;
        setCalendar(existing);
        setEntries(
          existing?.entries.map((entry) => ({ ...entry })) ??
            resolveHolidaysWithTransferContract(country, year, holidays).entries,
        );
        setMessage('');
        setBusy(false);
      })
      .catch(() => {
        if (active) {
          setMessage(t.t('holidays.failed'));
          setBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, [store, country, year, holidays, t]);

  const save = async () => {
    const dates = new Set<string>();
    for (const entry of entries) {
      const date = new Date(`${entry.date}T00:00:00Z`);
      if (
        !entry.name.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
        Number.isNaN(date.valueOf()) ||
        date.toISOString().slice(0, 10) !== entry.date ||
        Number(entry.date.slice(0, 4)) !== year ||
        dates.has(entry.date)
      ) {
        setMessage(t.t('holidays.invalid'));
        return;
      }
      dates.add(entry.date);
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await store.setValidatedCalendar({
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
      });
      setMessage(t.t('holidays.saved'));
    } catch {
      setMessage(t.t('holidays.failed'));
    } finally {
      setBusy(false);
    }
  };

  const yearInRange = year >= 1900 && year <= 2200;
  const stepYear = (delta: number) =>
    setYear((current) => Math.min(2200, Math.max(1900, current + delta)));
  const updateEntry = (index: number, patch: Partial<HolidayEntry>) =>
    setEntries((items) => items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <section style={{ padding: '14px 16px 0px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ ...eyebrow, paddingLeft: 4 }}>
        {t.t('holidays.title').toLocaleUpperCase()}
      </span>
      <div style={{ borderRadius: 20, background: 'var(--cell)', overflow: 'hidden' }}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          style={{
            width: '100%',
            minHeight: 63,
            padding: '10px 14px',
            border: 'none',
            background: 'transparent',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            textAlign: 'left',
            font: 'inherit',
          }}
        >
          <span style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <b style={{ fontSize: 14.5 }}>
              {t.t('holidays.title')} {year}
            </b>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('holidays.help')}
            </span>
          </span>
          <span
            aria-hidden="true"
            style={{
              display: 'flex',
              color: 'var(--muted)',
              transform: open ? 'rotate(180deg)' : undefined,
              transition: 'transform 160ms ease',
            }}
          >
            <Svg size={18} sw={2.2}>
              {PATH.chevronDown}
            </Svg>
          </span>
        </button>

        {open && (
          <div
            style={{
              padding: '4px 14px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              borderTop: '1px solid var(--line-soft)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 10 }}>
              <button
                type="button"
                aria-label={t.t('holidays.prevYear')}
                onClick={() => stepYear(-1)}
                style={{ ...circleBtn, width: 40, height: 40 }}
              >
                <IconChevronLeft size={18} />
              </button>
              <label style={{ flex: '1 1 0%', minWidth: 0 }}>
                <span style={srOnly}>{t.t('holidays.year')}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  value={yearText}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, '').slice(0, 4);
                    setYearText(digits);
                    const next = Number(digits);
                    if (digits.length === 4 && next >= 1900 && next <= 2200) setYear(next);
                  }}
                  onBlur={() => setYearText(String(year))}
                  style={{
                    ...field,
                    height: 44,
                    textAlign: 'center',
                    fontFamily: DISPLAY,
                    fontSize: 18,
                    fontWeight: 800,
                  }}
                />
              </label>
              <button
                type="button"
                aria-label={t.t('holidays.nextYear')}
                onClick={() => stepYear(1)}
                style={{ ...circleBtn, width: 40, height: 40 }}
              >
                <IconChevronRight size={18} />
              </button>
            </div>

            {entries.map((entry, index) => (
              <div
                key={index}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0px, 132px) minmax(0px, 1fr) 40px',
                  gap: 8,
                  alignItems: 'end',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <span style={eyebrow}>{t.t('holidays.date').toLocaleUpperCase()}</span>
                  <input
                    type="date"
                    value={entry.date}
                    onChange={(event) => updateEntry(index, { date: event.target.value })}
                    style={{ ...field, height: 44, padding: '0px 10px', fontSize: 14 }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <span style={eyebrow}>{t.t('holidays.name').toLocaleUpperCase()}</span>
                  <input
                    value={entry.name}
                    onChange={(event) => updateEntry(index, { name: event.target.value })}
                    style={{ ...field, height: 44, padding: '0px 12px', fontSize: 14 }}
                  />
                </label>
                <button
                  type="button"
                  aria-label={`${t.t('holidays.remove')}: ${entry.name || entry.date}`}
                  onClick={() => setEntries((items) => items.filter((_, i) => i !== index))}
                  style={{ ...circleBtn, width: 40, height: 40, marginBottom: 2 }}
                >
                  <Svg size={16} sw={2.4}>
                    {PATH.close}
                  </Svg>
                </button>
              </div>
            ))}

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setEntries((items) => [
                  ...items,
                  { date: `${year}-01-01`, name: '', kind: 'decree' },
                ])
              }
              style={{
                height: 48,
                borderRadius: 16,
                border: '1.5px dashed var(--dashed, var(--line))',
                background: 'transparent',
                color: 'var(--ink)',
                font: '800 13.5px Manrope, sans-serif',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <Svg size={16} sw={2.4}>
                {PATH.plus}
              </Svg>
              {t.t('holidays.add')}
            </button>
            <button
              type="button"
              disabled={busy || !yearInRange}
              onClick={() => void save()}
              style={{
                height: 56,
                borderRadius: 22,
                border: 'none',
                background: 'var(--ink)',
                color: 'var(--bg)',
                font: '800 15px Manrope, sans-serif',
                opacity: busy || !yearInRange ? 0.5 : 1,
              }}
            >
              {t.t('holidays.save')}
            </button>
            {message && (
              <p
                role="status"
                style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}
              >
                {message}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const srOnly = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;
