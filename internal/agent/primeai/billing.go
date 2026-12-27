package primeai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

type BillingTerm struct {
	Months          int     `json:"months"`
	DiscountPercent int     `json:"discountPercent"`
	Amount          float64 `json:"amount"`
	OriginalAmount  float64 `json:"originalAmount"`
	MonthlyAmount   float64 `json:"monthlyAmount"`
}

type BillingPlan struct {
	ID                      string        `json:"id"`
	Name                    string        `json:"name"`
	PriceMonthly            float64       `json:"priceMonthly"`
	OriginalPriceMonthly    float64       `json:"originalPriceMonthly,omitempty"`
	DiscountPercent         int           `json:"discountPercent,omitempty"`
	Terms                   []BillingTerm `json:"terms,omitempty"`
	Recommended             bool          `json:"recommended"`
	RequestsPer5h           int64         `json:"requestsPer5h"`
	TokensPer5h             int64         `json:"tokensPer5h"`
	RequestsPerWeek         int64         `json:"requestsPerWeek"`
	TokensPerWeek           int64         `json:"tokensPerWeek"`
	MonthlyEnabled          bool          `json:"monthlyEnabled"`
	RequestsPerMonth        int64         `json:"requestsPerMonth"`
	TokensPerMonth          int64         `json:"tokensPerMonth"`
	CacheTokenWeightPercent int           `json:"cacheTokenWeightPercent"`
}

type BillingBasePlan struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	RequestsPer5h   int64  `json:"requestsPer5h"`
	TokensPer5h     int64  `json:"tokensPer5h"`
	RequestsPerWeek int64  `json:"requestsPerWeek"`
	TokensPerWeek   int64  `json:"tokensPerWeek"`
}

type BillingCurrentPlan struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	ExpiresAt *string `json:"expiresAt,omitempty"`
}

type BillingPlansResponse struct {
	Plans       []BillingPlan      `json:"plans"`
	BasePlan    *BillingBasePlan   `json:"basePlan,omitempty"`
	CurrentPlan BillingCurrentPlan `json:"currentPlan"`
	Balance     float64            `json:"balance"`
}

type BillingCheckoutRequest struct {
	Months int    `json:"months,omitempty"`
	PlanID string `json:"planId"`
	Method string `json:"method"`
}

type BillingCheckoutResponse struct {
	Status     string   `json:"status"`
	OrderID    string   `json:"orderId,omitempty"`
	PaymentURL *string  `json:"paymentUrl,omitempty"`
	Amount     float64  `json:"amount,omitempty"`
	PlanID     string   `json:"planId,omitempty"`
	PlanName   string   `json:"planName,omitempty"`
	ExpiresAt  *string  `json:"expiresAt,omitempty"`
	Balance    *float64 `json:"balance,omitempty"`
	Limits     *Limits  `json:"limits,omitempty"`
	Error      string   `json:"error,omitempty"`
}

type BillingRequisitesResponse struct {
	Status      string  `json:"status"`
	QR          string  `json:"qr,omitempty"`
	QRImage     string  `json:"qr_image,omitempty"`
	PaymentLink string  `json:"payment_link,omitempty"`
	PaymentURL  string  `json:"payment_url,omitempty"`
	Amount      float64 `json:"amount,omitempty"`
	Error       string  `json:"error,omitempty"`
}

type BillingStatusResponse struct {
	Status    string  `json:"status"`
	PlanID    string  `json:"planId,omitempty"`
	PlanName  string  `json:"planName,omitempty"`
	ExpiresAt *string `json:"expiresAt,omitempty"`
	Amount    float64 `json:"amount,omitempty"`
	Limits    *Limits `json:"limits,omitempty"`
	Error     string  `json:"error,omitempty"`
}

func sharedTokenClient(accountToken string) *Client {
	token := strings.TrimSpace(accountToken)
	base := BaseURL()
	digest := tokenDigest(token)
	tokenLimitsClientMu.Lock()
	defer tokenLimitsClientMu.Unlock()
	if tokenLimitsClient == nil || tokenLimitsClientBaseURL != base || tokenLimitsClientDigest != digest {
		tokenLimitsClient = NewClient(
			func() string { return token },
			WithBaseURL(func() string { return base }),
			WithLimitsStore(defaultLimitsStore),
		)
		tokenLimitsClientBaseURL = base
		tokenLimitsClientDigest = digest
	}
	return tokenLimitsClient
}

func (c *Client) doBillingRequest(
	ctx context.Context,
	method string,
	path string,
	accountToken string,
	payload any,
) (int, []byte, error) {
	var bodyBytes []byte
	if payload != nil {
		encoded, err := json.Marshal(payload)
		if err != nil {
			return 0, nil, err
		}
		bodyBytes = encoded
	}
	endpoint := strings.TrimRight(c.baseURL(), "/") + path

	doOnce := func() (string, *http.Response, error) {
		sessionToken, err := c.session.Get(ctx)
		if err != nil {
			return "", nil, err
		}
		var reader io.Reader
		if len(bodyBytes) > 0 {
			reader = bytes.NewReader(bodyBytes)
		}
		req, err := http.NewRequestWithContext(ctx, method, endpoint, reader)
		if err != nil {
			return "", nil, err
		}
		req.Header.Set("Authorization", "Bearer "+sessionToken)
		req.Header.Set("x-vpn-token", accountToken)
		req.Header.Set("Accept", "application/json")
		if len(bodyBytes) > 0 {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := c.httpClient.Do(req)
		return sessionToken, resp, err
	}

	sessionToken, resp, err := doOnce()
	if err != nil {
		return 0, nil, err
	}
	if resp.StatusCode == http.StatusUnauthorized {
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
		c.session.Invalidate(sessionToken)
		_, resp, err = doOnce()
		if err != nil {
			return 0, nil, err
		}
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return resp.StatusCode, nil, err
	}
	return resp.StatusCode, raw, nil
}

func parseBillingErrorMessage(raw []byte, fallback string) string {
	var envelope struct {
		Error   string `json:"error"`
		Message string `json:"message"`
	}
	if json.Unmarshal(raw, &envelope) == nil {
		if msg := strings.TrimSpace(envelope.Error); msg != "" {
			return msg
		}
		if msg := strings.TrimSpace(envelope.Message); msg != "" {
			return msg
		}
	}
	return fallback
}

func extractEmbeddedLimits(raw []byte, accountToken string) *Limits {
	var envelope struct {
		Limits json.RawMessage `json:"limits"`
	}
	if json.Unmarshal(raw, &envelope) != nil || len(envelope.Limits) == 0 || string(envelope.Limits) == "null" {
		return nil
	}
	decoded, err := DecodeLimits(envelope.Limits)
	if err != nil || !hasLimitWindows(decoded) {
		return nil
	}
	defaultLimitsStore.setWithDigest(tokenDigest(accountToken), decoded)
	return &decoded
}

func (c *Client) doDesktopBillingRequest(
	ctx context.Context,
	method string,
	suffix string,
	accountToken string,
	payload any,
) (int, []byte, bool, error) {
	status, raw, err := c.doBillingRequest(ctx, method, "/api/prime/billing"+suffix, accountToken, payload)
	if err != nil {
		return 0, nil, false, err
	}
	if status != http.StatusNotFound {
		return status, raw, true, nil
	}
	fallbackStatus, fallbackRaw, fallbackErr := c.doBillingRequest(ctx, method, "/api/plugin/billing"+suffix, accountToken, payload)
	return fallbackStatus, fallbackRaw, false, fallbackErr
}

func FetchBillingPlansWithToken(ctx context.Context, accountToken string) (BillingPlansResponse, int, error) {
	token := strings.TrimSpace(accountToken)
	if token == "" {
		return BillingPlansResponse{}, http.StatusUnauthorized, fmt.Errorf("войдите в аккаунт для просмотра тарифов")
	}
	status, raw, _, err := sharedTokenClient(token).doDesktopBillingRequest(ctx, http.MethodGet, "/plans", token, nil)
	if err != nil {
		return BillingPlansResponse{}, http.StatusBadGateway, err
	}
	if status < 200 || status >= 300 {
		return BillingPlansResponse{}, status, fmt.Errorf("%s", parseBillingErrorMessage(raw, "не удалось загрузить тарифы"))
	}
	var result BillingPlansResponse
	if err := json.Unmarshal(raw, &result); err != nil {
		return BillingPlansResponse{}, http.StatusBadGateway, fmt.Errorf("некорректный ответ сервера тарифов")
	}
	if result.Plans == nil {
		result.Plans = []BillingPlan{}
	}
	return result, http.StatusOK, nil
}

func CheckoutBillingWithToken(ctx context.Context, accountToken string, req BillingCheckoutRequest) (BillingCheckoutResponse, int, error) {
	token := strings.TrimSpace(accountToken)
	if token == "" {
		return BillingCheckoutResponse{}, http.StatusUnauthorized, fmt.Errorf("войдите в аккаунт для покупки подписки")
	}
	status, raw, isDesktopChannel, err := sharedTokenClient(token).doDesktopBillingRequest(ctx, http.MethodPost, "/checkout", token, req)
	if err != nil {
		return BillingCheckoutResponse{}, http.StatusBadGateway, err
	}
	if status < 200 || status >= 300 {
		return BillingCheckoutResponse{}, status, fmt.Errorf("%s", parseBillingErrorMessage(raw, "не удалось создать платёж"))
	}
	var result BillingCheckoutResponse
	if err := json.Unmarshal(raw, &result); err != nil {
		return BillingCheckoutResponse{}, http.StatusBadGateway, fmt.Errorf("некорректный ответ создания платежа")
	}
	if isDesktopChannel {
		if limits := extractEmbeddedLimits(raw, token); limits != nil {
			result.Limits = limits
		}
	} else if result.Status == "success" {
		result.Limits = nil
		if refreshed, limErr := FetchLimitsWithToken(ctx, token); limErr == nil && hasLimitWindows(refreshed) {
			result.Limits = &refreshed
		}
	}
	return result, http.StatusOK, nil
}

func FetchBillingRequisitesWithToken(ctx context.Context, accountToken string, orderID string) (BillingRequisitesResponse, int, error) {
	token := strings.TrimSpace(accountToken)
	if token == "" {
		return BillingRequisitesResponse{}, http.StatusUnauthorized, fmt.Errorf("войдите в аккаунт")
	}
	trimmedOrder := strings.TrimSpace(orderID)
	if trimmedOrder == "" {
		return BillingRequisitesResponse{}, http.StatusBadRequest, fmt.Errorf("не указан номер заказа")
	}
	suffix := "/requisites/" + url.PathEscape(trimmedOrder)
	status, raw, _, err := sharedTokenClient(token).doDesktopBillingRequest(ctx, http.MethodGet, suffix, token, nil)
	if err != nil {
		return BillingRequisitesResponse{}, http.StatusBadGateway, err
	}
	if status < 200 || status >= 300 {
		return BillingRequisitesResponse{}, status, fmt.Errorf("%s", parseBillingErrorMessage(raw, "реквизиты оплаты недоступны"))
	}
	var result BillingRequisitesResponse
	if err := json.Unmarshal(raw, &result); err != nil {
		return BillingRequisitesResponse{}, http.StatusBadGateway, fmt.Errorf("некорректный ответ реквизитов оплаты")
	}
	return result, http.StatusOK, nil
}

func FetchBillingStatusWithToken(ctx context.Context, accountToken string, orderID string) (BillingStatusResponse, int, error) {
	token := strings.TrimSpace(accountToken)
	if token == "" {
		return BillingStatusResponse{}, http.StatusUnauthorized, fmt.Errorf("войдите в аккаунт")
	}
	trimmedOrder := strings.TrimSpace(orderID)
	if trimmedOrder == "" {
		return BillingStatusResponse{}, http.StatusBadRequest, fmt.Errorf("не указан номер заказа")
	}
	suffix := "/status/" + url.PathEscape(trimmedOrder)
	status, raw, isDesktopChannel, err := sharedTokenClient(token).doDesktopBillingRequest(ctx, http.MethodGet, suffix, token, nil)
	if err != nil {
		return BillingStatusResponse{}, http.StatusBadGateway, err
	}
	if status < 200 || status >= 300 {
		return BillingStatusResponse{}, status, fmt.Errorf("%s", parseBillingErrorMessage(raw, "платёж не найден"))
	}
	var result BillingStatusResponse
	if err := json.Unmarshal(raw, &result); err != nil {
		return BillingStatusResponse{}, http.StatusBadGateway, fmt.Errorf("некорректный ответ статуса платежа")
	}
	if isDesktopChannel {
		if limits := extractEmbeddedLimits(raw, token); limits != nil {
			result.Limits = limits
		}
	} else if result.Status == "success" {
		result.Limits = nil
		if refreshed, limErr := FetchLimitsWithToken(ctx, token); limErr == nil && hasLimitWindows(refreshed) {
			result.Limits = &refreshed
		}
	}
	return result, http.StatusOK, nil
}
