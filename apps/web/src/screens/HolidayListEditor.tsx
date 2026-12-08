import { useEffect, useState } from 'react';
import {
  resolveHolidaysWithTransferContract,
  type HolidayEntry,
  type ValidatedCalendar,
} from '@sun/core';
import { useSun } from '../data/SunContext';

/** A personally maintained list. Saving it does not change existing shift snapshots. */
export function HolidayListEditor() {
  const { store, state } = useSun();
  const { t, country, holidays, today } = state;
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [entries, setEntries] = useState<HolidayEntry[]>([]);
  const [calendar, setCalendar] = useState<ValidatedCalendar | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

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

  return (
    <section style={{ padding: '14px 16px', display: 'grid', gap: 8 }}>
      <h2>{t.t('holidays.title')}</h2>
      <p>{t.t('holidays.help')}</p>
      <label>
        {t.t('holidays.year')}{' '}
        <input
          type="number"
          min={1900}
          max={2200}
          value={year}
          onChange={(event) => setYear(Number(event.target.value))}
        />
      </label>
      {entries.map((entry, index) => (
        <div key={index} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <label>
            {t.t('holidays.date')}{' '}
            <input
              type="date"
              value={entry.date}
              onChange={(event) =>
                setEntries((items) =>
                  items.map((item, i) =>
                    i === index ? { ...item, date: event.target.value } : item,
                  ),
                )
              }
            />
          </label>
          <label>
            {t.t('holidays.name')}{' '}
            <input
              value={entry.name}
              onChange={(event) =>
                setEntries((items) =>
                  items.map((item, i) =>
                    i === index ? { ...item, name: event.target.value } : item,
                  ),
                )
              }
            />
          </label>
          <button
            type="button"
            onClick={() => setEntries((items) => items.filter((_, i) => i !== index))}
          >
            {t.t('holidays.remove')}
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          setEntries((items) => [...items, { date: `${year}-01-01`, name: '', kind: 'decree' }])
        }
      >
        {t.t('holidays.add')}
      </button>
      <button
        type="button"
        disabled={busy || year < 1900 || year > 2200}
        onClick={() => void save()}
      >
        {t.t('holidays.save')}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
