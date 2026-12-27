import type { PrimeAILimits } from './contracts'

export type BillingPaymentMethod = 'sbp' | 'crypto' | 'balance'

export type BillingTerm = {
  months: number
  discountPercent: number
  amount: number
  originalAmount: number
  monthlyAmount: number
}

export type BillingPlan = {
  id: string
  name: string
  priceMonthly: number
  originalPriceMonthly?: number
  discountPercent?: number
  terms?: BillingTerm[]
  recommended: boolean
  requestsPer5h: number
  tokensPer5h: number
  requestsPerWeek: number
  tokensPerWeek: number
  monthlyEnabled: boolean
  requestsPerMonth: number
  tokensPerMonth: number
  cacheTokenWeightPercent: number
}

export type BillingBasePlan = {
  id: string
  name: string
  requestsPer5h: number
  tokensPer5h: number
  requestsPerWeek: number
  tokensPerWeek: number
}

export type BillingCurrentPlan = {
  id: string
  name: string
  expiresAt?: string | null
}

export type BillingPlansResponse = {
  plans: BillingPlan[]
  basePlan?: BillingBasePlan | null
  currentPlan: BillingCurrentPlan
  balance: number
}

export type BillingCheckoutResponse = {
  status: 'pending' | 'success'
  orderId?: string
  paymentUrl?: string | null
  amount?: number
  planId?: string
  planName?: string
  expiresAt?: string | null
  balance?: number
  limits?: PrimeAILimits | null
  error?: string
}

export type BillingRequisitesResponse = {
  status: 'preparing' | 'ready' | 'paid' | string
  qr?: string
  qr_image?: string
  payment_link?: string
  payment_url?: string
  amount?: number
  error?: string
}

export type BillingStatusResponse = {
  status: 'pending' | 'success' | 'failed' | 'expired' | string
  planId?: string
  planName?: string
  expiresAt?: string | null
  amount?: number
  limits?: PrimeAILimits | null
  error?: string
}

export type BillingRequest =
  | { action: 'plans' }
  | { action: 'checkout'; planId: string; months: number; method: BillingPaymentMethod }
  | { action: 'requisites'; orderId: string }
  | { action: 'status'; orderId: string }
