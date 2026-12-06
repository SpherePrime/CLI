package proto

import (
	"github.com/SpherePrime/CLI/internal/account"
	"github.com/SpherePrime/CLI/internal/agent/primeai"
)

type AccountState = account.State
type PrimeAILimitWindow = primeai.LimitWindow
type PrimeAILimits = primeai.Limits
type BillingPlan = primeai.BillingPlan
type BillingBasePlan = primeai.BillingBasePlan
type BillingCurrentPlan = primeai.BillingCurrentPlan
type BillingPlansResponse = primeai.BillingPlansResponse
type BillingCheckoutRequest = primeai.BillingCheckoutRequest
type BillingCheckoutResponse = primeai.BillingCheckoutResponse
type BillingRequisitesResponse = primeai.BillingRequisitesResponse
type BillingStatusResponse = primeai.BillingStatusResponse
