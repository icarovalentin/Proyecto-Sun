import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { DISPLAY, Rich, SolBtn, SolIcon, SolSheet, sheetDragLabels } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { useNowMinute } from '../reminders/ReminderScheduler';
import { buildWidgetData, type WidgetData } from './widgetModel';
import { getWidgetPlugin, type SunWidgetPluginApi, type WidgetPinStatus } from './WidgetSync';

/** Whether this phone can add the widget from inside Sun, and how many it already has. */
export function useWidgetPinStatus(
  enabled: boolean,
  api: SunWidgetPluginApi | null = getWidgetPlugin(),
): WidgetPinStatus | null {
  const [status, setStatus] = useState<WidgetPinStatus | null>(null);
  useEffect(() => {
    if (!enabled || !api?.pinStatus) return;
    let active = true;
    api.pinStatus().then(
      (next) => {
        if (active) setStatus(next);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [api, enabled]);
  return status;
}

type Phase = 'offer' | 'asking' | 'retry' | 'manual' | 'added';

/**
 * EX-43: offers the home-screen widget. "Agregar" opens Android's own window, where the person
 * only confirms. Launchers without that window get the steps to add it by hand.
 */
export function WidgetOfferSheet({
  onClose,
  api = getWidgetPlugin(),
}: {
  onClose: () => void;
  api?: SunWidgetPluginApi | null;
}) {
  const { state } = useSun();
  const { t } = state;
  const minute = useNowMinute(10 * 60_000);
  const data = useMemo(
    () =>
      buildWidgetData({
        guardias: state.guardias,
        institutions: state.institutions,
        batches: state.batches,
        t,
        nowMinute: minute,
      }),
    [state.guardias, state.institutions, state.batches, t, minute],
  );
  const [phase, setPhase] = useState<Phase>('offer');
  const before = useRef<number | null>(null);

  // Also sees a widget added by hand: the person comes back to Sun and finds it confirmed.
  const check = useCallback(() => {
    api?.pinStatus?.().then(
      ({ supported, count }) => {
        if (before.current === null) {
          before.current = count;
          if (!supported) setPhase((now) => (now === 'offer' ? 'manual' : now));
        } else if (count > before.current) setPhase('added');
      },
      () => {},
    );
  }, [api]);
  useEffect(() => {
    check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  const add = async () => {
    if (!api?.requestPin) {
      setPhase('manual');
      return;
    }
    setPhase('asking');
    let next: Phase = 'manual';
    try {
      const { result } = await api.requestPin();
      if (result === 'added') next = 'added';
      else if (result === 'dismissed') next = 'retry';
    } catch {
      // The phone refused to open its window: the steps by hand always work.
    }
    setPhase((now) => (now === 'added' ? now : next));
  };

  const added = phase === 'added';
  const lead = {
    offer: 'widgetOffer.lead',
    asking: 'widgetOffer.asking',
    retry: 'widgetOffer.retryLead',
    manual: 'widgetOffer.manualLead',
    added: 'widgetOffer.addedLead',
  }[phase];

  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      gap={14}
      onClose={onClose}
      label={t.t('widgetOffer.title')}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} role="status">
        <span
          style={{
            ...DISPLAY,
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: -0.6,
            lineHeight: 1.12,
          }}
        >
          {t.t(added ? 'widgetOffer.addedTitle' : 'widgetOffer.title')}
        </span>
        <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.45, color: 'var(--ink-2)' }}>
          {t.t(lead)}
        </span>
      </div>

      {phase === 'manual' ? <ManualSteps /> : <WidgetPreview data={data} />}

      {added || phase === 'manual' ? (
        <SolBtn h={50} icon={added ? 'check' : undefined} onClick={onClose}>
          {t.t(added ? 'widgetOffer.done' : 'widgetOffer.gotIt')}
        </SolBtn>
      ) : (
        <div style={{ display: 'flex', gap: 8 }}>
          <SolBtn kind="soft" h={50} onClick={onClose} style={{ flex: 1, fontSize: 14 }}>
            {t.t('widgetOffer.later')}
          </SolBtn>
          <SolBtn
            kind="sun"
            h={50}
            disabled={phase === 'asking'}
            onClick={() => void add()}
            style={{ flex: 1.4, fontSize: 14 }}
          >
            {t.t(phase === 'retry' ? 'widgetOffer.retry' : 'widgetOffer.add')}
          </SolBtn>
        </div>
      )}
      {phase === 'retry' && (
        <button
          type="button"
          onClick={() => setPhase('manual')}
          style={{
            minHeight: 44,
            border: 'none',
            background: 'none',
            color: 'var(--ink)',
            font: '800 13.5px Manrope, sans-serif',
            textDecoration: 'underline',
          }}
        >
          {t.t('widgetOffer.byHand')}
        </button>
      )}
    </SolSheet>
  );
}

function ManualSteps() {
  const { t } = useSun().state;
  return (
    <ol
      style={{
        margin: 0,
        padding: 0,
        listStyle: 'none',
        borderRadius: 22,
        background: 'var(--card)',
        overflow: 'hidden',
      }}
    >
      {(['widgetOffer.step1', 'widgetOffer.step2', 'widgetOffer.step3'] as const).map((key, i) => (
        <li
          key={key}
          style={{
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            padding: '12px 14px',
            borderTop: i ? '1px solid var(--line-soft)' : undefined,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: 'var(--ink)',
              color: 'var(--bg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 13,
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            {i + 1}
          </span>
          <span style={{ flex: 1, fontSize: 14, fontWeight: 600, lineHeight: 1.4 }}>
            <Rich text={t.t(key)} />
          </span>
        </li>
      ))}
    </ol>
  );
}

const cell: CSSProperties = {
  borderRadius: 16,
  background: 'var(--cell)',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};
const small: CSSProperties = {
  fontSize: 10,
  fontWeight: 800,
  letterSpacing: 1,
  color: 'var(--muted)',
};
const oneLine: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/** The big widget (res/layout/widget_large.xml) with the person's own data. */
function WidgetPreview({ data }: { data: WidgetData }) {
  const next = data.upcoming[0];
  return (
    <div
      aria-hidden="true"
      data-testid="widget-preview"
      style={{ borderRadius: 26, background: 'var(--soft)', padding: 14 }}
    >
      <div
        style={{
          borderRadius: 24,
          background: 'var(--bg)',
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          boxShadow: '0 6px 18px rgb(29 27 44 / 0.12)',
        }}
      >
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ ...cell, flex: '1.3 1 0%' }}>
            <span style={small}>{data.labels.next}</span>
            <b style={{ fontSize: 18, lineHeight: 1.2 }}>{next ? next.when : data.labels.empty}</b>
            {next ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: next.color,
                    flexShrink: 0,
                  }}
                />
                <b style={{ fontSize: 12.5, ...oneLine }}>{next.inst}</b>
              </span>
            ) : (
              <b style={{ fontSize: 12.5 }}>{data.labels.emptySub}</b>
            )}
          </div>
          <div style={{ ...cell, flex: '1 1 0%' }}>
            <span style={small}>{data.labels.owed}</span>
            <b style={{ fontSize: 17, ...oneLine }}>{data.owed}</b>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{data.openLots}</span>
          </div>
        </div>
        <span
          style={{
            height: 42,
            borderRadius: 16,
            background: 'var(--sol)',
            color: 'var(--on-sol)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 13.5,
            fontWeight: 800,
          }}
        >
          {data.labels.add}
        </span>
      </div>
    </div>
  );
}

/** Ajustes: the way back for whoever said "Ahora no". Only in the Android app. */
export function WidgetSettingsRow({
  api = getWidgetPlugin(),
}: {
  api?: SunWidgetPluginApi | null;
}) {
  const { t } = useSun().state;
  const [open, setOpen] = useState(false);
  if (!api) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          padding: '12px 14px',
          borderRadius: 20,
          border: 'none',
          background: 'var(--cell)',
          color: 'var(--ink)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          textAlign: 'left',
          fontFamily: 'inherit',
          width: '100%',
        }}
      >
        <span
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            background: 'var(--soft)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <SolIcon name="plus" size={20} />
        </span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <b style={{ fontSize: 14.5 }}>{t.t('widgetOffer.rowTitle')}</b>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('widgetOffer.rowSub')}
          </span>
        </span>
      </button>
      {open && <WidgetOfferSheet api={api} onClose={() => setOpen(false)} />}
    </>
  );
}
