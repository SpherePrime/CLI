import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Crown,
  Loader2,
  RefreshCw,
  Sparkles,
  Wallet,
  X,
  Zap
} from 'lucide-react'
import type { BillingBasePlan, BillingPlan, BillingPlansResponse } from '../../../../shared/billing'
import type { PrimeAILimits } from '../../../../shared/contracts'
import { PrimeLogo } from '../../components/PrimeLogo'
import { useI18n } from '../../i18n'
import {
  formatResetCountdown,
  getRemainingLimitPercent,
  isUnlimitedLimitWindow
} from '../auth/primeLimitsFormat'
import { PrimeBillingCheckout } from './PrimeBillingCheckout'
import './prime-billing.css'

export type BillingOverlayReason = 'manual' | 'exhausted'

function computeMultiplier(planValue: number, baseValue: number): number | null {
  if (planValue <= 0 || baseValue <= 0) return null
  const ratio = planValue / baseValue
  if (!Number.isFinite(ratio) || ratio < 1.2) return null
  if (ratio >= 10) return Math.round(ratio)
  return Math.round(ratio * 10) / 10
}

function formatRatioNumber(ratio: number, locale: string): string {
  return Number.isInteger(ratio)
    ? String(ratio)
    : ratio.toLocaleString(locale, { maximumFractionDigits: 1 })
}

function resolveWindowMultiplier(
  planTokens: number,
  planRequests: number,
  baseTokens: number,
  baseRequests: number
): { unlimited: boolean; ratio: number | null } {
  if (planTokens <= 0 && planRequests <= 0) {
    return { unlimited: true, ratio: null }
  }
  const byTokens = computeMultiplier(planTokens, baseTokens)
  if (byTokens !== null) return { unlimited: false, ratio: byTokens }
  const byRequests = computeMultiplier(planRequests, baseRequests)
  return { unlimited: false, ratio: byRequests }
}

function formatMultiplierLabel(
  info: { unlimited: boolean; ratio: number | null },
  t: ReturnType<typeof useI18n>['t'],
  locale: string
): string {
  if (info.unlimited) return t('Без лимита')
  if (info.ratio !== null) {
    return t('в {count}× больше', { count: formatRatioNumber(info.ratio, locale) })
  }
  return t('Увеличенный лимит')
}

function pluralRuTimes(ratio: number): 'raz' | 'raza' {
  if (!Number.isInteger(ratio)) return 'raza'
  const mod100 = Math.abs(ratio) % 100
  const mod10 = Math.abs(ratio) % 10
  if (mod100 >= 11 && mod100 <= 14) return 'raz'
  if (mod10 >= 2 && mod10 <= 4) return 'raza'
  return 'raz'
}

function getHeadlineMultiplier(
  plan: BillingPlan,
  basePlan: BillingBasePlan | null | undefined,
  t: ReturnType<typeof useI18n>['t'],
  locale: string
): string {
  const m5 = resolveWindowMultiplier(
    plan.tokensPer5h,
    plan.requestsPer5h,
    basePlan?.tokensPer5h ?? 0,
    basePlan?.requestsPer5h ?? 0
  )
  const mw = resolveWindowMultiplier(
    plan.tokensPerWeek,
    plan.requestsPerWeek,
    basePlan?.tokensPerWeek ?? 0,
    basePlan?.requestsPerWeek ?? 0
  )
  if (m5.unlimited && mw.unlimited) return t('Безлимитные окна')
  const best = Math.max(m5.ratio ?? 0, mw.ratio ?? 0)
  if (best >= 1.2) {
    const formatted = formatRatioNumber(best, locale)
    return pluralRuTimes(best) === 'raza'
      ? t('В {count} раза больше лимитов', { count: formatted })
      : t('В {count} раз больше лимитов', { count: formatted })
  }
  return t('Расширенные лимиты PrimeAI')
}

export function PrimeBillingOverlay({
  open,
  reason,
  limits,
  onClose,
  onLimitsUpdated
}: {
  open: boolean
  reason: BillingOverlayReason
  limits: PrimeAILimits | null
  onClose: () => void
  onLimitsUpdated: (limits?: PrimeAILimits | null) => Promise<void> | void
}) {
  const { t, locale } = useI18n()
  const [data, setData] = useState<BillingPlansResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedPlan, setSelectedPlan] = useState<BillingPlan | null>(null)

  const loadPlans = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await window.prime.billing({ action: 'plans' })
      setData(response)
    } catch (err) {
      setError(String((err as Error)?.message || err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) {
      setSelectedPlan(null)
      return
    }
    void loadPlans()
  }, [open, loadPlans])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (selectedPlan) {
        setSelectedPlan(null)
      } else {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, selectedPlan, onClose])

  if (!open) return null

  const fiveHourRemaining =
    limits?.fiveHour && !isUnlimitedLimitWindow(limits.fiveHour)
      ? Math.round(getRemainingLimitPercent(limits.fiveHour.percent))
      : null
  const weeklyRemaining =
    limits?.weekly && !isUnlimitedLimitWindow(limits.weekly)
      ? Math.round(getRemainingLimitPercent(limits.weekly.percent))
      : null
  const fiveHourReset = formatResetCountdown(limits?.fiveHour, t)
  const weeklyReset = formatResetCountdown(limits?.weekly, t)
  const currentPlanId = data?.currentPlan?.id?.toLowerCase() || ''
  const expiresLabel = data?.currentPlan?.expiresAt
    ? new Date(data.currentPlan.expiresAt).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'long'
      })
    : ''

  const overlay = (
    <div
      className="prime-billing-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={reason === 'exhausted' ? t('Лимиты PrimeAI исчерпаны') : t('Тарифы PrimeAI')}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="prime-billing-topbar">
        <div className="prime-billing-brand">
          <PrimeLogo />
          <strong>PrimeAI</strong>
          {data?.currentPlan?.name && (
            <span className="prime-billing-current-pill">
              <span className="prime-billing-live-dot" aria-hidden="true" />
              <span>{data.currentPlan.name}</span>
              {expiresLabel && (
                <span className="prime-billing-pill-muted">
                  · {t('до {date}', { date: expiresLabel })}
                </span>
              )}
            </span>
          )}
        </div>
        <div className="prime-billing-topbar-right">
          {data && (
            <span className="prime-billing-balance-pill">
              <Wallet size={13} aria-hidden="true" />
              <span>
                {t('Баланс: {amount} ₽', {
                  amount: Number(data.balance || 0).toLocaleString(locale, {
                    maximumFractionDigits: 2
                  })
                })}
              </span>
            </span>
          )}
          <button
            type="button"
            className="prime-billing-close-btn"
            aria-label={t('Закрыть')}
            title={t('Закрыть')}
            onClick={onClose}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="prime-billing-scroll">
        <div className="prime-billing-container">
          {selectedPlan ? (
            <PrimeBillingCheckout
              plan={selectedPlan}
              balance={data?.balance ?? 0}
              onBack={() => {
                setSelectedPlan(null)
                void loadPlans()
              }}
              onCompleted={async (nextLimits) => {
                await onLimitsUpdated(nextLimits)
                await loadPlans()
              }}
            />
          ) : (
            <>
              <header className={`prime-billing-hero${reason === 'exhausted' ? ' is-exhausted' : ''}`}>
                {reason === 'exhausted' ? (
                  <span className="prime-billing-status-tag is-exhausted">
                    <AlertTriangle size={13} aria-hidden="true" />
                    <span>{t('Лимиты исчерпаны')}</span>
                  </span>
                ) : (
                  <span className="prime-billing-status-tag">
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{t('Подписка PrimeAI')}</span>
                  </span>
                )}

                <h1>
                  {reason === 'exhausted'
                    ? t('Лимиты PrimeAI закончились')
                    : t('Выберите тариф PrimeAI')}
                </h1>
                <p>
                  {reason === 'exhausted'
                    ? t('Обновите подписку прямо сейчас, чтобы мгновенно продолжить работу без ожидания сброса.')
                    : t('Больше 5-часовых и недельных лимитов, доступ ко всем флагманским моделям и мгновенная активация.')}
                </p>

                {limits?.available && (fiveHourRemaining !== null || weeklyRemaining !== null) && (
                  <div className="prime-billing-limit-summary">
                    {fiveHourRemaining !== null && (
                      <div
                        className={`prime-billing-limit-chip${
                          fiveHourRemaining <= 10
                            ? ' is-zero'
                            : fiveHourRemaining <= 25
                              ? ' is-warn'
                              : ''
                        }`}
                      >
                        <div className="prime-billing-limit-chip-top">
                          <span>{t('5-часовой лимит')}</span>
                          <strong>{fiveHourRemaining}%</strong>
                        </div>
                        <div className="prime-billing-limit-chip-bar" aria-hidden="true">
                          <span style={{ width: `${fiveHourRemaining}%` }} />
                        </div>
                        {fiveHourReset && (
                          <small>
                            <Clock size={11} aria-hidden="true" />
                            <span>{fiveHourReset}</span>
                          </small>
                        )}
                      </div>
                    )}
                    {weeklyRemaining !== null && (
                      <div
                        className={`prime-billing-limit-chip${
                          weeklyRemaining <= 10
                            ? ' is-zero'
                            : weeklyRemaining <= 25
                              ? ' is-warn'
                              : ''
                        }`}
                      >
                        <div className="prime-billing-limit-chip-top">
                          <span>{t('Недельный лимит')}</span>
                          <strong>{weeklyRemaining}%</strong>
                        </div>
                        <div className="prime-billing-limit-chip-bar" aria-hidden="true">
                          <span style={{ width: `${weeklyRemaining}%` }} />
                        </div>
                        {weeklyReset && (
                          <small>
                            <Clock size={11} aria-hidden="true" />
                            <span>{weeklyReset}</span>
                          </small>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </header>

              {loading && !data ? (
                <div className="prime-billing-state" role="status">
                  <Loader2 size={26} className="spin" aria-hidden="true" />
                  <span>{t('Загружаем тарифы…')}</span>
                </div>
              ) : error && !data ? (
                <div className="prime-billing-state is-error" role="alert">
                  <p>{error}</p>
                  <button
                    type="button"
                    className="prime-billing-secondary-btn"
                    onClick={() => void loadPlans()}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>{t('Повторить')}</span>
                  </button>
                </div>
              ) : data && data.plans.length > 0 ? (
                <div className="prime-billing-grid">
                  {data.plans.map((plan) => {
                    const isCurrent = plan.id.toLowerCase() === currentPlanId
                    const m5 = resolveWindowMultiplier(
                      plan.tokensPer5h,
                      plan.requestsPer5h,
                      data.basePlan?.tokensPer5h ?? 0,
                      data.basePlan?.requestsPer5h ?? 0
                    )
                    const mw = resolveWindowMultiplier(
                      plan.tokensPerWeek,
                      plan.requestsPerWeek,
                      data.basePlan?.tokensPerWeek ?? 0,
                      data.basePlan?.requestsPerWeek ?? 0
                    )
                    const headline = getHeadlineMultiplier(plan, data.basePlan, t, locale)

                    return (
                      <article
                        key={plan.id}
                        data-plan={plan.id.toLowerCase()}
                        className={`prime-billing-plan-card${plan.recommended ? ' is-recommended' : ''}${isCurrent ? ' is-current' : ''}`}
                      >
                        <div className="prime-billing-plan-head">
                          <div className="prime-billing-plan-title">
                            <span className="prime-billing-plan-term">{t('1 месяц')}</span>
                            <div className="prime-billing-plan-badges">
                              {plan.recommended && (
                                <span className="prime-billing-plan-badge is-accent">
                                  <Crown size={11} aria-hidden="true" />
                                  <span>{t('Рекомендуем')}</span>
                                </span>
                              )}
                              {isCurrent && (
                                <span className="prime-billing-plan-badge is-current">
                                  {t('Текущий')}
                                </span>
                              )}
                            </div>
                          </div>
                          <h3>{plan.name}</h3>
                          <div className="prime-billing-plan-price">
                            <strong>
                              {Number(plan.priceMonthly || 0).toLocaleString(locale, {
                                maximumFractionDigits: 2
                              })}
                            </strong>
                            <span className="prime-billing-plan-currency">₽</span>
                            <span className="prime-billing-plan-period">/ {t('мес')}</span>
                          </div>
                          <div className="prime-billing-plan-highlight">
                            <Zap size={13} aria-hidden="true" />
                            <span>{headline}</span>
                          </div>
                        </div>

                        <ul className="prime-billing-plan-features">
                          <li>
                            <Check size={14} aria-hidden="true" />
                            <span>{t('5-часовой лимит')}</span>
                            <strong>{formatMultiplierLabel(m5, t, locale)}</strong>
                          </li>
                          <li>
                            <Check size={14} aria-hidden="true" />
                            <span>{t('Недельный лимит')}</span>
                            <strong>{formatMultiplierLabel(mw, t, locale)}</strong>
                          </li>
                          <li>
                            <Check size={14} aria-hidden="true" />
                            <span>{t('Активация')}</span>
                            <strong>{t('Мгновенно')}</strong>
                          </li>
                        </ul>

                        <button
                          type="button"
                          className={`prime-billing-select-btn${plan.recommended ? ' is-primary' : ''}`}
                          onClick={() => setSelectedPlan(plan)}
                        >
                          <span>{isCurrent ? t('Продлить тариф') : t('Выбрать тариф')}</span>
                          <ArrowRight size={15} aria-hidden="true" />
                        </button>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <div className="prime-billing-state">
                  <p>{t('Доступные тарифы не найдены')}</p>
                </div>
              )}

              {reason === 'exhausted' && (
                <div className="prime-billing-dismiss-row">
                  <button
                    type="button"
                    className="prime-billing-ghost-btn"
                    onClick={onClose}
                  >
                    {t('Вернуться в рабочее пространство')}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay
}
