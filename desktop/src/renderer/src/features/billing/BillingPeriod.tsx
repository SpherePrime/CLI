import type { BillingPlan, BillingTerm } from '../../../../shared/billing'
import { useI18n } from '../../i18n'

export function formatRub(value: number, locale: string) {
  return value.toLocaleString(locale, { maximumFractionDigits: 2 })
}

export function billingTerms(plan: BillingPlan): BillingTerm[] {
  const monthly = plan.terms?.find((term) => term.months === 1) ?? {
    months: 1,
    discountPercent: 0,
    amount: plan.priceMonthly,
    originalAmount: plan.originalPriceMonthly ?? plan.priceMonthly,
    monthlyAmount: plan.priceMonthly
  }
  const longer = plan.terms?.filter((term) => [3, 6, 12].includes(term.months)) ?? []
  return [monthly, ...longer.sort((a, b) => a.months - b.months)]
}

export function PlanDiscount({ plan }: { plan: BillingPlan }) {
  const { locale } = useI18n()
  const original = plan.originalPriceMonthly
  if (!original || original <= plan.priceMonthly || !plan.discountPercent) return null
  return (
    <span className="prime-billing-discount">
      <del>{formatRub(original, locale)} ₽</del>
      <span className="prime-billing-saving">−{plan.discountPercent}%</span>
    </span>
  )
}

export function BillingPeriod({
  terms,
  selected,
  onChange
}: {
  terms: BillingTerm[]
  selected: BillingTerm
  onChange: (months: number) => void
}) {
  const { t, locale } = useI18n()
  const savings = selected.originalAmount - selected.amount
  return (
    <div className="prime-billing-period">
      <div className="prime-billing-period-label">
        <span>{t('Срок подписки')}</span>
        {terms.some((term) => term.discountPercent > 0) && (
          <span>{t('Дополнительная скидка за срок')}</span>
        )}
      </div>
      <div className="prime-billing-terms" role="radiogroup" aria-label={t('Срок подписки')}>
        {terms.map((term) => (
          <label key={term.months} className="prime-billing-term">
            <input
              type="radio"
              name="billing-term"
              value={term.months}
              checked={term.months === selected.months}
              onChange={() => onChange(term.months)}
            />
            <strong>
              {term.months} {t('мес')}
            </strong>
            {term.discountPercent > 0 && (
              <span className="prime-billing-saving">−{term.discountPercent}%</span>
            )}
          </label>
        ))}
      </div>
      <div className="prime-billing-summary" aria-live="polite">
        <span>
          {formatRub(selected.monthlyAmount, locale)} ₽ / {t('мес')}
        </span>
        {savings > 0 && (
          <span className="prime-billing-saving">
            {t('Экономия {amount} ₽', { amount: formatRub(savings, locale) })}
          </span>
        )}
      </div>
    </div>
  )
}
