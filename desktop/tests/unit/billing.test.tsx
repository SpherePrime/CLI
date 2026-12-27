import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nProvider } from '../../src/renderer/src/i18n'
import { PrimeBillingCheckout } from '../../src/renderer/src/features/billing/PrimeBillingCheckout'
import type { BillingPlan } from '../../src/shared/billing'

const plan: BillingPlan = {
  id: 'plus',
  name: 'Plus',
  priceMonthly: 400,
  recommended: false,
  requestsPer5h: 0,
  tokensPer5h: 500000,
  requestsPerWeek: 0,
  tokensPerWeek: 4000000,
  monthlyEnabled: false,
  requestsPerMonth: 0,
  tokensPerMonth: 0,
  cacheTokenWeightPercent: 25
}

function checkout(offer: BillingPlan) {
  return renderToStaticMarkup(
    <I18nProvider language="en">
      <PrimeBillingCheckout plan={offer} balance={400} onBack={() => {}} onCompleted={() => {}} />
    </I18nProvider>
  )
}

describe('Subscription checkout', () => {
  it('requires 10 ₽ for external methods but allows smaller balance payments', () => {
    const html = checkout({ ...plan, priceMonthly: 9.99 })
    expect(html.match(/disabled=""/g)).toHaveLength(2)
    expect(html).toContain('Minimum payment: 10 ₽')
    expect(checkout({ ...plan, priceMonthly: 10 })).not.toContain('disabled=""')
  })

  it('only offers one month without server terms', () => {
    const html = checkout(plan)
    expect(html.match(/type="radio"/g)).toHaveLength(1)
    expect(html).toContain('400 ₽')
    expect(html).not.toContain('<del>')
  })

  it('selects one month even when terms are unordered and keeps both discounts distinct', () => {
    const html = checkout({
      ...plan,
      originalPriceMonthly: 500,
      discountPercent: 20,
      terms: [
        { months: 3, discountPercent: 5, amount: 1140, originalAmount: 1500, monthlyAmount: 380 },
        { months: 1, discountPercent: 0, amount: 400, originalAmount: 500, monthlyAmount: 400 }
      ]
    })
    expect(html.match(/type="radio"/g)).toHaveLength(2)
    expect(html).toContain('<del>500 ₽</del>')
    expect(html).toContain('−20%')
    expect(html).toContain('−5%')
    expect(html).toContain('Save 100 ₽')
    expect(html).toContain('400 ₽')
    expect(html).not.toContain('320 ₽')
  })
})
