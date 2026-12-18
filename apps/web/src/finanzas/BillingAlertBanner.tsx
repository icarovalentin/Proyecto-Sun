import { sumAmounts } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolIcon } from '../components/Overlays';
import type { BillingNotice } from './finanzasModel';

interface BillingAlertBannerProps {
  t: Translator;
  notices: readonly BillingNotice[];
  compact?: boolean;
  desktop?: boolean;
  institutionName: (id: string) => string | undefined;
  onOpenBatch: (key: string) => void;
  onViewBilling: () => void;
}

export function BillingAlertBanner({
  t,
  notices,
  compact = false,
  desktop = false,
  institutionName,
  onOpenBatch,
  onViewBilling,
}: BillingAlertBannerProps) {
  if (notices.length === 0) return null;
  const overdue = notices.filter((notice) => notice.kind === 'overdue');
  const dueSoon = notices.filter((notice) => notice.kind === 'dueSoon');

  const renderAlert = (tone: 'overdue' | 'due-soon', group: readonly BillingNotice[]) => {
    const [firstBatch] = group;
    if (!firstBatch) return null;
    const count = group.length;
    const total = sumAmounts(group.map((notice) => notice.total));
    const urgent = tone === 'overdue';
    const combine = compact && urgent && dueSoon.length > 0;
    const showList = combine || (count > 1 && (compact || !urgent));
    const name = desktop && count === 1 ? institutionName(firstBatch.institutionId) : undefined;
    const message = urgent
      ? count === 1
        ? t.t('fin.overdueOne', { days: firstBatch.days })
        : t.t('fin.overdueMany', { count })
      : count > 1
        ? t.t('fin.dueSoonMany', { count })
        : firstBatch.days === 0
          ? t.t('fin.dueSoonToday')
          : t.t('fin.dueSoonOne', { days: firstBatch.days });

    return (
      <div className={`sol-billing-alert sol-billing-alert--${tone}`}>
        <span className="sol-billing-alert-icon">
          <SolIcon name="clock" size={desktop ? 18 : 17} />
        </span>
        <span
          className="sol-billing-alert-message"
          role={urgent ? 'alert' : 'status'}
          aria-live={urgent ? undefined : 'polite'}
        >
          {message} <b>{t.money(total)}</b>
          {name && (
            <>
              {' '}
              {t.t('fin.dueSoonFrom', {
                inst: name,
                month: t.date(`${firstBatch.period}-01`, { month: 'long' }),
              })}
            </>
          )}
          {combine && (
            <span className="sol-billing-alert-secondary">
              {t.t('fin.dueSoonAlso', { count: dueSoon.length })}
            </span>
          )}
        </span>
        <button
          type="button"
          className="sol-billing-alert-action"
          onClick={showList ? onViewBilling : () => onOpenBatch(firstBatch.batchKey)}
        >
          {showList
            ? t.t('fin.dueSoonActionMany')
            : t.t(urgent && !compact ? 'fin.claim' : 'fin.openBatch')}
        </button>
      </div>
    );
  };

  return (
    <div
      className={`sol-billing-alerts${compact ? ' is-compact' : ''}${desktop ? ' is-desktop' : ''}`}
    >
      {renderAlert('overdue', overdue)}
      {(!compact || overdue.length === 0) && renderAlert('due-soon', dueSoon)}
    </div>
  );
}
