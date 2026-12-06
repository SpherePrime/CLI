package server

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/proto"
)

func sanitizeBillingError(err error, token string) string {
	if err == nil {
		return ""
	}
	if token == "" {
		return err.Error()
	}
	return strings.ReplaceAll(err.Error(), token, "[redacted]")
}

func (c *controllerV1) handleGetAccountBillingPlans(w http.ResponseWriter, r *http.Request) {
	svc := c.accountService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "account service unavailable")
		return
	}
	token := svc.Token()
	if token == "" {
		jsonError(w, http.StatusUnauthorized, "войдите в аккаунт для просмотра тарифов")
		return
	}
	plans, code, err := primeai.FetchBillingPlansWithToken(r.Context(), token)
	if err != nil {
		jsonError(w, code, sanitizeBillingError(err, token))
		return
	}
	jsonEncode(w, plans)
}

func (c *controllerV1) handlePostAccountBillingCheckout(w http.ResponseWriter, r *http.Request) {
	svc := c.accountService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "account service unavailable")
		return
	}
	token := svc.Token()
	if token == "" {
		jsonError(w, http.StatusUnauthorized, "войдите в аккаунт для покупки подписки")
		return
	}
	var req proto.BillingCheckoutRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		jsonError(w, http.StatusBadRequest, "некорректные параметры оплаты")
		return
	}
	result, code, err := primeai.CheckoutBillingWithToken(r.Context(), token, req)
	if err != nil {
		jsonError(w, code, sanitizeBillingError(err, token))
		return
	}
	jsonEncode(w, result)
}

func (c *controllerV1) handleGetAccountBillingRequisites(w http.ResponseWriter, r *http.Request) {
	svc := c.accountService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "account service unavailable")
		return
	}
	token := svc.Token()
	if token == "" {
		jsonError(w, http.StatusUnauthorized, "войдите в аккаунт")
		return
	}
	orderID := strings.TrimSpace(r.PathValue("order_id"))
	if orderID == "" {
		jsonError(w, http.StatusBadRequest, "не указан номер заказа")
		return
	}
	result, code, err := primeai.FetchBillingRequisitesWithToken(r.Context(), token, orderID)
	if err != nil {
		jsonError(w, code, sanitizeBillingError(err, token))
		return
	}
	jsonEncode(w, result)
}

func (c *controllerV1) handleGetAccountBillingStatus(w http.ResponseWriter, r *http.Request) {
	svc := c.accountService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "account service unavailable")
		return
	}
	token := svc.Token()
	if token == "" {
		jsonError(w, http.StatusUnauthorized, "войдите в аккаунт")
		return
	}
	orderID := strings.TrimSpace(r.PathValue("order_id"))
	if orderID == "" {
		jsonError(w, http.StatusBadRequest, "не указан номер заказа")
		return
	}
	result, code, err := primeai.FetchBillingStatusWithToken(r.Context(), token, orderID)
	if err != nil {
		jsonError(w, code, sanitizeBillingError(err, token))
		return
	}
	jsonEncode(w, result)
}
