import { AlertCircle, ArrowUpRight, Clock, Crown, RefreshCw } from 'lucide-react'
import type { PrimeAILimitWindow, PrimeAILimits } from '../../../../shared/contracts'
import { useI18n } from '../../i18n'
import { PanelLoadingState } from '../../components/LoadingState'
import {
  formatResetCountdown,
  formatUpdatedTimestamp,
  getLimitLevel,
  getRemainingLimitPercent,
  isLimitExhausted,
  isUnlimitedLimitWindow
} from './primeLimitsFormat'

function LimitWindowRow({
  label,
  windowData
}: {
  label: string
  windowData: PrimeAILimitWindow
}) {
  const { t } = useI18n()
  const unlimited = isUnlimitedLimitWindow(windowData)
  const remaining = unlimited ? 100 : getRemainingLimitPercent(windowData.percent)
  const roundedRemaining = Math.round(remaining)
  const level = unlimited ? 'normal' : getLimitLevel(windowData.percent)
  const resetText = formatResetCountdown(windowData, t)

  return (
    <div className={`prime-limits-row is-${level}`}>
      <div className="prime-limits-row-top">
        <div className="prime-limits-row-heading">
          <span className="prime-limits-row-label">{label}</span>
          {resetText && (
            <span className="prime-limits-reset">
              <Clock size={11} aria-hidden="true" />
              <span>{resetText}</span>
            </span>
          )}
        </div>
        <span
          className={`prime-limits-row-pct is-${level}${unlimited ? ' is-unlimited' : ''}`}
        >
          {unlimited ? (
            t('Без лимита')
          ) : (
            <>
              <strong>{roundedRemaining}%</strong>
              <span className="prime-limits-row-pct-hint">{t('осталось')}</span>
            </>
          )}
        </span>
      </div>
      <div
        className="prime-limits-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={roundedRemaining}
      >
        <span
          className={`prime-limits-fill is-${level}`}
          style={{ width: `${remaining}%` }}
        />
      </div>
    </div>
  )
}

export function PrimeLimitsDetails({
  limits,
  onRefresh,
  refreshing = false,
  onOpenBilling,
  variant = 'popover'
}: {
  limits: PrimeAILimits | null
  onRefresh?: () => Promise<unknown> | void
  refreshing?: boolean
  onOpenBilling?: () => void
  variant?: 'popover' | 'card'
}) {
  const { t, locale } = useI18n()
  const updatedTime = formatUpdatedTimestamp(limits?.updatedAt, locale)
  const exhausted = isLimitExhausted(limits)

  return (
    <div className={`prime-limits-panel is-${variant}`}>
      <div className="prime-limits-head">
        <div className="prime-limits-title-group">
          <strong>{t('PrimeAI Лимиты')}</strong>
          {limits?.available && limits.planName && (
            <span
              className="prime-limits-plan"
              title={t('Тариф: {plan}', { plan: limits.planName })}
            >
              <Crown size={11} aria-hidden="true" />
              <span>{limits.planName}</span>
            </span>
          )}
        </div>
        {onRefresh && (
          <button
            type="button"
            className="prime-limits-refresh"
            disabled={refreshing}
            aria-busy={refreshing}
            title={t('Обновить')}
            onClick={() => void onRefresh()}
          >
            <RefreshCw size={12} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
            <span>{t('Обновить')}</span>
          </button>
        )}
      </div>

      {!limits ? (
        <PanelLoadingState variant="inline" label={t('Загрузка лимитов…')} />
      ) : limits.available ? (
        <>
          <div className="prime-limits-rows">
            {limits.fiveHour && (
              <LimitWindowRow label={t('5-часовой лимит')} windowData={limits.fiveHour} />
            )}
            {limits.weekly && (
              <LimitWindowRow label={t('Недельный лимит')} windowData={limits.weekly} />
            )}
          </div>
          {limits.error && (
            <p className="prime-limits-error" role="alert">
              <AlertCircle size={13} aria-hidden="true" />
              <span>{limits.error}</span>
            </p>
          )}
          <div className="prime-limits-footer">
            {onOpenBilling && (
              <button
                type="button"
                className={`prime-limits-upgrade-btn${exhausted ? ' is-urgent' : ''}`}
                onClick={onOpenBilling}
              >
                <Crown size={14} aria-hidden="true" />
                <span>{exhausted ? t('Увеличить лимиты') : t('Тарифы и подписка')}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            )}
            {updatedTime && (
              <span className="prime-limits-updated">
                {t('Обновлено в {time}', { time: updatedTime })}
              </span>
            )}
          </div>
        </>
      ) : limits.error ? (
        <p className="prime-limits-error" role="alert">
          <AlertCircle size={13} aria-hidden="true" />
          <span>{limits.error}</span>
        </p>
      ) : (
        <p className="prime-limits-empty" role="status">
          {t('Лимиты PrimeAI недоступны')}
        </p>
      )}
    </div>
  )
}
