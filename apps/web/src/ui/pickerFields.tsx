import { useId, useState, type ReactNode, type Ref } from 'react';
import type { Translator } from '@sun/i18n';
import { IconChevronDown } from '../components/Icons';
import { eyebrow, field } from './sol';

/**
 * Date, time and list fields in the Solsticio field box (refs 22 and 27: 52 px, radius 16,
 * 1.5 px line, 700 15px text). The box shows plain text ("hoy, 2 dic", "19:00"); the native
 * picker sits invisible on top so the phone still opens its own date or time wheel, the same
 * pattern the Institución hours already use (.sol-time-hit).
 */

const hitStyle = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  opacity: 0,
  border: 'none',
  padding: 0,
  margin: 0,
  cursor: 'pointer',
} as const;

function boxStyle(focused: boolean, error: boolean) {
  return {
    ...field,
    height: 52,
    padding: '0px 14px',
    position: 'relative' as const,
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    border: error
      ? '1.5px solid var(--bad)'
      : focused
        ? '2px solid var(--ink)'
        : '1.5px solid var(--line)',
  };
}

function openPicker(input: HTMLInputElement) {
  try {
    input.showPicker?.();
  } catch {
    /* focus fallback: the native field still takes keyboard input */
  }
}

/** "hoy, 2 dic" for today, otherwise "jue 3 dic" (refs 22 and 27). */
export function pickerDateLabel(t: Translator, iso: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const short = t.date(iso, { day: 'numeric', month: 'short' }).replace(/\./g, '');
  if (iso === today) return t.t('common.todayDate', { date: short });
  return t
    .date(iso, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      // A day of another year says so ("mié 6 ene 2027").
      ...(iso.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
    })
    .replace(/[.,]/g, '');
}

function PickerField({
  label,
  type,
  value,
  display,
  onChange,
  error,
  inputRef,
}: {
  label: string;
  type: 'date' | 'time';
  value: string;
  display: ReactNode;
  onChange: (value: string) => void;
  error?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [focused, setFocused] = useState(false);
  const errorId = useId();
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={eyebrow}>{label}</span>
      <span style={boxStyle(focused, Boolean(error))}>
        <span
          aria-hidden="true"
          style={{
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {display}
        </span>
        <input
          type={type}
          ref={inputRef}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={value}
          onClick={(e) => openPicker(e.currentTarget)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          style={hitStyle}
        />
      </span>
      {error && (
        <span id={errorId} style={{ fontSize: 12, fontWeight: 700, color: 'var(--bad-ink)' }}>
          {error}
        </span>
      )}
    </label>
  );
}

export function SolDateField(props: {
  label: string;
  value: string;
  display: string;
  onChange: (value: string) => void;
  error?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return <PickerField type="date" {...props} />;
}

export function SolTimeField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return <PickerField type="time" display={props.value || '––:––'} {...props} />;
}

/** A list in the Solsticio field box with the chevron of the period chip, instead of the OS arrow. */
export function SolSelectBox({ children }: { children: ReactNode }) {
  return (
    <span style={{ position: 'relative', display: 'block', minWidth: 0 }}>
      {children}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: 14,
          top: '50%',
          transform: 'translateY(-50%)',
          pointerEvents: 'none',
          color: 'var(--muted)',
          display: 'flex',
        }}
      >
        <IconChevronDown size={16} strokeWidth={2.4} />
      </span>
    </span>
  );
}

export const selectFieldStyle = {
  ...field,
  height: 52,
  padding: '0px 40px 0px 14px',
  appearance: 'none' as const,
  WebkitAppearance: 'none' as const,
  cursor: 'pointer',
};
