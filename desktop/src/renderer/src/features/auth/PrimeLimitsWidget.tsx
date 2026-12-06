import { useRef, useState } from 'react'
import type { PrimeAILimits } from '../../../../shared/contracts'
import { Popover } from '../../components/Popover'
import { useI18n } from '../../i18n'
import { PrimeLimitsDetails } from './PrimeLimitsDetails'
import {
  getLimitLevel,
  getLowestRemainingPercent,
  getMaxLimitsLevel,
  getRemainingLimitPercent,
  isUnlimitedLimitWindow
} from './primeLimitsFormat'

export function PrimeLimitsWidget({
  limits,
  onRefresh,
  onOpenBilling
}: {
  limits: PrimeAILimits | null
  onRefresh: () => Promise<unknown> | void
  onOpenBilling?: () => void
}) {
  const { t } = useI18n()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  if (!limits?.available) return null

  const hasFiveHour = Boolean(limits.fiveHour)
  const hasWeekly = Boolean(limits.weekly)
  if (!hasFiveHour && !hasWeekly) return null

  const fiveHourUnlimited = isUnlimitedLimitWindow(limits.fiveHour)
  const weeklyUnlimited = isUnlimitedLimitWindow(limits.weekly)
  const fiveHourRemaining = fiveHourUnlimited
    ? 100
    : Math.round(getRemainingLimitPercent(limits.fiveHour?.percent))
  const weeklyRemaining = weeklyUnlimited
    ? 100
    : Math.round(getRemainingLimitPercent(limits.weekly?.percent))
  const fiveHourLevel = fiveHourUnlimited ? 'normal' : getLimitLevel(limits.fiveHour?.percent)
  const weeklyLevel = weeklyUnlimited ? 'normal' : getLimitLevel(limits.weekly?.percent)
  const level = getMaxLimitsLevel(limits)
  const minRemaining = Math.round(getLowestRemainingPercent(limits))
  const allUnlimited =
    (!hasFiveHour || fiveHourUnlimited) && (!hasWeekly || weeklyUnlimited)

  const fiveHourText = fiveHourUnlimited ? '∞' : `${fiveHourRemaining}%`
  const weeklyText = weeklyUnlimited ? '∞' : `${weeklyRemaining}%`

  const tooltipParts: string[] = []
  if (limits.planName) tooltipParts.push(t('Тариф: {plan}', { plan: limits.planName }))
  if (hasFiveHour) {
    tooltipParts.push(
      fiveHourUnlimited
        ? `${t('5ч')}: ${t('Без лимита')}`
        : `${t('5ч')}: ${t('осталось {percent}%', { percent: fiveHourRemaining })}`
    )
  }
  if (hasWeekly) {
    tooltipParts.push(
      weeklyUnlimited
        ? `${t('7д')}: ${t('Без лимита')}`
        : `${t('7д')}: ${t('осталось {percent}%', { percent: weeklyRemaining })}`
    )
  }
  const tooltip = tooltipParts.join(' · ')

  async function handleRefresh() {
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`topbar-limits is-${level}${open ? ' is-open' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={tooltip || t('PrimeAI Лимиты')}
        title={tooltip || t('PrimeAI Лимиты')}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={`topbar-limits-dot is-${level}`} aria-hidden="true" />
        <span className="topbar-limits-pair">
          {hasFiveHour && (
            <span className="topbar-limits-item">
              <span className="topbar-limits-item-row">
                <span className="topbar-limits-prefix">{t('5ч')} </span>
                <span className={`topbar-limits-pct is-${fiveHourLevel}`}>{fiveHourText}</span>
              </span>
              {!fiveHourUnlimited && (
                <span className="topbar-limits-mini-bar" aria-hidden="true">
                  <span
                    className={`topbar-limits-mini-fill is-${fiveHourLevel}`}
                    style={{ width: `${fiveHourRemaining}%` }}
                  />
                </span>
              )}
            </span>
          )}
          {hasFiveHour && hasWeekly && (
            <span className="topbar-limits-sep-desktop" aria-hidden="true">
              ·
            </span>
          )}
          {hasWeekly && (
            <span className="topbar-limits-item">
              <span className="topbar-limits-item-row">
                <span className="topbar-limits-prefix">{t('7д')} </span>
                <span className={`topbar-limits-pct is-${weeklyLevel}`}>{weeklyText}</span>
              </span>
              {!weeklyUnlimited && (
                <span className="topbar-limits-mini-bar" aria-hidden="true">
                  <span
                    className={`topbar-limits-mini-fill is-${weeklyLevel}`}
                    style={{ width: `${weeklyRemaining}%` }}
                  />
                </span>
              )}
            </span>
          )}
          <span className="topbar-limits-compact-max">
            {allUnlimited ? '∞' : `${minRemaining}%`}
          </span>
        </span>
      </button>
      {open && (
        <Popover
          anchor={anchor}
          close={() => setOpen(false)}
          width={336}
          align="end"
          className="prime-limits-popover"
        >
          <PrimeLimitsDetails
            limits={limits}
            onRefresh={handleRefresh}
            refreshing={refreshing}
            onOpenBilling={
              onOpenBilling
                ? () => {
                    setOpen(false)
                    onOpenBilling()
                  }
                : undefined
            }
            variant="popover"
          />
        </Popover>
      )}
    </>
  )
}
