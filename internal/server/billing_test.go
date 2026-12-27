package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/internal/account"
	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/proto"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestAccountBillingLifecycle(t *testing.T) {
	primeai.ClearLimits()
	t.Cleanup(primeai.ClearLimits)

	const rawAcctToken = "tok_acct_billing_flow"
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/auth/me":
			_ = json.NewEncoder(w).Encode(map[string]any{"user": map[string]string{"email": "billing@sphereprime.ru"}})
		case r.URL.Path == "/api/auth/desktop-start":
			w.WriteHeader(http.StatusOK)
		case strings.HasPrefix(r.URL.Path, "/api/auth/desktop-auth/"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status": "success",
				"token":  rawAcctToken,
				"user":   map[string]string{"email": "billing@sphereprime.ru"},
			})
		case r.URL.Path == "/api/prime/session":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"token":     "sess_billing",
				"expiresAt": time.Now().Add(10 * time.Minute).UnixMilli(),
			})
		case r.URL.Path == "/api/prime/billing/plans":
			require.Equal(t, "Bearer sess_billing", r.Header.Get("Authorization"))
			require.Equal(t, rawAcctToken, r.Header.Get("x-vpn-token"))
			_ = json.NewEncoder(w).Encode(map[string]any{
				"plans": []map[string]any{
					{"id": "pro", "name": "Pro", "priceMonthly": 990, "originalPriceMonthly": 1100, "discountPercent": 10,
						"terms":       []map[string]any{{"months": 3, "discountPercent": 5, "amount": 2821.5, "originalAmount": 3300, "monthlyAmount": 940.5}},
						"recommended": true, "tokensPer5h": 1000000, "tokensPerWeek": 10000000},
				},
				"currentPlan": map[string]any{"id": "free", "name": "Free"},
				"balance":     1200,
			})
		case r.URL.Path == "/api/prime/billing/checkout":
			require.Equal(t, rawAcctToken, r.Header.Get("x-vpn-token"))
			var req proto.BillingCheckoutRequest
			require.NoError(t, json.NewDecoder(r.Body).Decode(&req))
			require.Equal(t, "pro", req.PlanID)
			require.Equal(t, "sbp", req.Method)
			require.Equal(t, 3, req.Months)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status":     "pending",
				"orderId":    "ord-123",
				"paymentUrl": "https://pay.example/ord-123",
				"amount":     2821.5,
				"planId":     "pro",
				"planName":   "Pro",
			})
		case r.URL.Path == "/api/prime/billing/requisites/ord-123":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status":       "ready",
				"qr":           "https://qr.nspk.ru/test",
				"qr_image":     "data:image/png;base64,AAAA",
				"payment_link": "https://pay.example/ord-123",
				"amount":       2821.5,
			})
		case r.URL.Path == "/api/prime/billing/status/ord-123":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status":   "success",
				"planId":   "pro",
				"planName": "Pro",
				"limits": map[string]any{
					"planName": "Pro",
					"fiveHour": map[string]any{"usedTokens": 0, "limitTokens": 1000000, "percent": 0},
					"weekly":   map[string]any{"usedTokens": 0, "limitTokens": 10000000, "percent": 0},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer upstream.Close()
	t.Setenv("PRIMEAI_URL", upstream.URL)

	svc := account.NewService(testAccountOptions(t.TempDir(), upstream.URL)...)
	defer svc.Close()

	srv := &Server{account: svc}
	srv.installHandler()

	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/login", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.Eventually(t, func() bool { return svc.Token() == rawAcctToken }, 2*time.Second, 5*time.Millisecond)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/account/billing/plans", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	var plans proto.BillingPlansResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &plans))
	require.Len(t, plans.Plans, 1)
	require.Equal(t, "Pro", plans.Plans[0].Name)
	require.Equal(t, float64(1200), plans.Balance)

	require.Equal(t, 1100.0, plans.Plans[0].OriginalPriceMonthly)
	require.Equal(t, 10, plans.Plans[0].DiscountPercent)
	require.Len(t, plans.Plans[0].Terms, 1)
	term := plans.Plans[0].Terms[0]
	require.Equal(t, 3, term.Months)
	require.Equal(t, 5, term.DiscountPercent)
	require.Equal(t, 2821.5, term.Amount)
	require.Equal(t, 3300.0, term.OriginalAmount)
	require.Equal(t, 940.5, term.MonthlyAmount)

	body, _ := json.Marshal(proto.BillingCheckoutRequest{PlanID: "pro", Method: "sbp", Months: 3})
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/billing/checkout", bytes.NewReader(body)))
	require.Equal(t, http.StatusOK, rec.Code)
	var checkout proto.BillingCheckoutResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &checkout))
	require.Equal(t, "pending", checkout.Status)
	require.Equal(t, "ord-123", checkout.OrderID)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/account/billing/requisites/ord-123", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	var reqs proto.BillingRequisitesResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &reqs))
	require.Equal(t, "ready", reqs.Status)
	require.Equal(t, "data:image/png;base64,AAAA", reqs.QRImage)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/account/billing/status/ord-123", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	var status proto.BillingStatusResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &status))
	require.Equal(t, "success", status.Status)
	require.Equal(t, "Pro", status.PlanName)
	require.NotNil(t, status.Limits)

	cached, ok := primeai.CachedLimitsForToken(rawAcctToken)
	require.True(t, ok)
	require.Equal(t, "Pro", cached.PlanName)
	require.NotNil(t, cached.FiveHour)
	require.Equal(t, float64(0), cached.FiveHour.Percent)
}
