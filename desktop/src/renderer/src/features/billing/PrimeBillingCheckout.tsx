import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  Wallet
} from 'lucide-react'
import type { BillingPaymentMethod, BillingPlan } from '../../../../shared/billing'
import type { PrimeAILimits } from '../../../../shared/contracts'
import { useI18n } from '../../i18n'
import { BillingPeriod, billingTerms, formatRub, PlanDiscount } from './BillingPeriod'

type CheckoutStage = 'choose' | 'creating' | 'preparing' | 'ready' | 'link' | 'success' | 'failed'

export function PrimeBillingCheckout({
  plan,
  balance,
  onBack,
  onCompleted
}: {
  plan: BillingPlan
  balance: number
  onBack: () => void
  onCompleted: (limits?: PrimeAILimits | null) => Promise<void> | void
}) {
  const { t, locale } = useI18n()
  const [preferredMethod, setMethod] = useState<BillingPaymentMethod>('sbp')
  const [stage, setStage] = useState<CheckoutStage>('choose')
  const [orderId, setOrderId] = useState('')
  const [months, setMonths] = useState(1)
  const [paymentAmount, setPaymentAmount] = useState<number>()
  const terms = billingTerms(plan)
  const selected = terms.find((term) => term.months === months) ?? terms[0]
  const [qrImage, setQrImage] = useState('')
  const [qrText, setQrText] = useState('')
  const [paymentLink, setPaymentLink] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [activatedPlanName, setActivatedPlanName] = useState(plan.name)
  const flowIdRef = useRef(0)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  const enoughBalance = balance >= selected.amount
  const gatewayAvailable = selected.amount >= 10
  const externalMethod = preferredMethod === 'balance' ? 'sbp' : preferredMethod
  const useBalance = enoughBalance && (preferredMethod === 'balance' || !gatewayAvailable)
  const method = useBalance ? 'balance' : gatewayAvailable ? externalMethod : null
  const minimumMessage = t('Минимальный платёж: 10 ₽')

  useEffect(() => {
    setMethod('sbp')
    setStage('choose')
    setOrderId('')
    setMonths(1)
    setPaymentAmount(undefined)
    setQrImage('')
    setQrText('')
    setPaymentLink('')
    setError('')
    setActivatedPlanName(plan.name)
    return () => {
      flowIdRef.current += 1
      clearTimeout(copiedTimerRef.current)
    }
  }, [plan])

  useEffect(() => {
    if (!orderId || (stage !== 'preparing' && stage !== 'ready' && stage !== 'link')) return
    const currentFlow = flowIdRef.current
    const startedAt = Date.now()
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined

    const poll = async () => {
      if (!active || flowIdRef.current !== currentFlow) return
      try {
        if (stage === 'preparing') {
          const reqs = await window.prime.billing({ action: 'requisites', orderId })
          if (!active || flowIdRef.current !== currentFlow) return
          const nextLink = reqs.payment_link || reqs.payment_url || ''
          if (nextLink) setPaymentLink(nextLink)
          if (typeof reqs.amount === 'number' && reqs.amount > 0) setPaymentAmount(reqs.amount)
          if (reqs.status === 'paid') {
            const st = await window.prime.billing({ action: 'status', orderId })
            if (!active || flowIdRef.current !== currentFlow) return
            if (st.status === 'success') {
              setActivatedPlanName(st.planName || plan.name)
              setStage('success')
              await onCompleted(st.limits)
              return
            }
          } else if (reqs.status === 'ready') {
            const safeQrImage =
              typeof reqs.qr_image === 'string' && reqs.qr_image.startsWith('data:image/')
                ? reqs.qr_image
                : ''
            setQrImage(safeQrImage)
            setQrText(reqs.qr || '')
            if (safeQrImage) {
              setStage('ready')
            } else if (nextLink || paymentLink) {
              setStage('link')
            }
          } else if (Date.now() - startedAt > 20_000 && (nextLink || paymentLink)) {
            setStage('link')
          }
        }

        const st = await window.prime.billing({ action: 'status', orderId })
        if (!active || flowIdRef.current !== currentFlow) return
        if (st.status === 'success') {
          setActivatedPlanName(st.planName || plan.name)
          setStage('success')
          await onCompleted(st.limits)
          return
        }
        if (st.status === 'failed' || st.status === 'expired' || st.status === 'canceled') {
          setError(st.error || t('Платёж отменён или истёк'))
          setStage('failed')
          return
        }
      } catch (err) {
        if (!active || flowIdRef.current !== currentFlow) return
        if (stage === 'preparing' && Date.now() - startedAt > 20_000) {
          if (paymentLink) {
            setStage('link')
          } else {
            setError(String((err as Error)?.message || err))
            setStage('failed')
            return
          }
        }
      }
      if (active && flowIdRef.current === currentFlow) {
        timer = setTimeout(() => void poll(), 2800)
      }
    }

    timer = setTimeout(() => void poll(), stage === 'preparing' ? 700 : 3000)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [orderId, stage, paymentLink, plan.name, onCompleted, t])

  async function startCheckout() {
    if (!method) return
    const flow = ++flowIdRef.current
    setError('')
    setQrImage('')
    setQrText('')
    setPaymentLink('')
    setPaymentAmount(undefined)
    setStage('creating')
    try {
      const result = await window.prime.billing({
        action: 'checkout',
        planId: plan.id,
        months: selected.months,
        method
      })
      if (flowIdRef.current !== flow) return
      if (typeof result.amount === 'number' && result.amount > 0) {
        setPaymentAmount(result.amount)
      }
      if (result.status === 'success') {
        setActivatedPlanName(result.planName || plan.name)
        setStage('success')
        await onCompleted(result.limits)
        return
      }
      if (!result.orderId) {
        throw new Error(result.error || t('Не удалось создать платёж'))
      }
      setOrderId(result.orderId)
      if (result.paymentUrl) setPaymentLink(result.paymentUrl)
      setStage('preparing')
    } catch (err) {
      if (flowIdRef.current !== flow) return
      setError(String((err as Error)?.message || err))
      setStage('failed')
    }
  }

  function openPaymentUrl() {
    if (!paymentLink) return
    void window.prime.openExternal(paymentLink).catch(() => {})
  }

  function copyQrText() {
    if (!qrText) return
    void navigator.clipboard
      ?.writeText(qrText)
      .then(() => {
        setCopied(true)
        clearTimeout(copiedTimerRef.current)
        copiedTimerRef.current = setTimeout(() => setCopied(false), 1800)
      })
      .catch(() => {})
  }

  const amount = stage === 'choose' ? selected.amount : paymentAmount ?? selected.amount
  const formattedAmount = `${formatRub(amount, locale)} ₽`

  return (
    <div className="prime-billing-checkout">
      {stage !== 'success' && (
        <div className="prime-billing-checkout-nav">
          <button
            type="button"
            className="prime-billing-back-btn"
            onClick={() => {
              flowIdRef.current += 1
              onBack()
            }}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>{t('Назад к тарифам')}</span>
          </button>
          <span className="prime-billing-checkout-badge">
            {plan.name} · {selected.months} {t('мес')} · {formattedAmount}
          </span>
        </div>
      )}

      {stage === 'choose' && (
        <div className="prime-billing-checkout-card">
          <div className="prime-billing-checkout-head">
            <span className="prime-billing-eyebrow">{t('Оформление подписки')}</span>
            <div className="prime-billing-checkout-title">
              <h2>{plan.name}</h2>
              <PlanDiscount plan={plan} />
              <strong>{formatRub(plan.priceMonthly, locale)} ₽ / {t('мес')}</strong>
            </div>
          </div>

          <BillingPeriod terms={terms} selected={selected} onChange={setMonths} />

          <div className="prime-billing-methods" role="radiogroup" aria-label={t('Способ оплаты')}>
            <button
              type="button"
              role="radio"
              aria-checked={method === 'sbp'}
              disabled={!gatewayAvailable}
              className={`prime-billing-method${method === 'sbp' ? ' is-active' : ''}`}
              onClick={() => setMethod('sbp')}
            >
              <span className="prime-billing-method-icon" aria-hidden="true">
                <QrCode size={18} />
              </span>
              <span className="prime-billing-method-body">
                <strong>{t('СБП (QR-код)')}</strong>
                <span>
                  {gatewayAvailable ? t('Мгновенная оплата через приложение банка') : minimumMessage}
                </span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={method === 'crypto'}
              disabled={!gatewayAvailable}
              className={`prime-billing-method${method === 'crypto' ? ' is-active' : ''}`}
              onClick={() => setMethod('crypto')}
            >
              <span className="prime-billing-method-icon" aria-hidden="true">
                <Coins size={18} />
              </span>
              <span className="prime-billing-method-body">
                <strong>{t('Криптовалюта')}</strong>
                <span>
                  {gatewayAvailable ? t('QR-код или перевод из криптокошелька') : minimumMessage}
                </span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={method === 'balance'}
              disabled={!enoughBalance}
              className={`prime-billing-method${method === 'balance' ? ' is-active' : ''}`}
              onClick={() => setMethod('balance')}
            >
              <span className="prime-billing-method-icon" aria-hidden="true">
                <Wallet size={18} />
              </span>
              <span className="prime-billing-method-body">
                <strong>{t('С баланса аккаунта')}</strong>
                <span>
                  {enoughBalance
                    ? t('Доступно: {amount} ₽', { amount: formatRub(balance, locale) })
                    : t('Баланс: {amount} ₽ — недостаточно средств', {
                        amount: formatRub(balance, locale)
                      })}
                </span>
              </span>
            </button>
          </div>

          <div className="prime-billing-total">
            <span>{t('К оплате')} · {selected.months} {t('мес')}</span>
            <span className="prime-billing-discount">
              {selected.originalAmount > selected.amount && (
                <del>{formatRub(selected.originalAmount, locale)} ₽</del>
              )}
              <strong>{formattedAmount}</strong>
            </span>
          </div>

          <button
            type="button"
            className="prime-billing-primary-btn"
            disabled={!method}
            onClick={() => void startCheckout()}
          >
            <span>
              {method === 'balance'
                ? t('Оплатить с баланса · {amount}', { amount: formattedAmount })
                : t('Перейти к оплате · {amount}', { amount: formattedAmount })}
            </span>
          </button>
        </div>
      )}

      {(stage === 'creating' || stage === 'preparing') && (
        <div className="prime-billing-checkout-card is-centered" role="status">
          <Loader2 size={32} className="spin prime-billing-spinner" aria-hidden="true" />
          <h3>
            {stage === 'creating' ? t('Создаём платёж…') : t('Получаем QR-код для оплаты…')}
          </h3>
          <p className="prime-billing-sub">
            {t('Обычно это занимает несколько секунд.')}
          </p>
          {paymentLink && (
            <button
              type="button"
              className="prime-billing-secondary-btn"
              onClick={openPaymentUrl}
            >
              <span>{t('Открыть страницу оплаты')}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {stage === 'ready' && (
        <div className="prime-billing-checkout-card is-centered">
          {qrImage && (
            <div className="prime-billing-qr-frame">
              <img src={qrImage} alt={t('QR-код для оплаты')} />
            </div>
          )}
          <div className="prime-billing-ready-amount">
            <span>{t('К оплате')}</span>
            <strong>{formattedAmount}</strong>
          </div>
          <p className="prime-billing-sub">
            {method === 'crypto'
              ? t('Отсканируйте QR в криптокошельке или откройте страницу оплаты.')
              : t('Отсканируйте QR камерой телефона или в приложении банка.')}
          </p>
          {qrText && method === 'crypto' && (
            <div className="prime-billing-qr-code-row">
              <code>{qrText}</code>
              <button
                type="button"
                className="prime-billing-copy-btn"
                onClick={copyQrText}
                aria-label={t('Скопировать')}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          )}
          {paymentLink && (
            <button
              type="button"
              className="prime-billing-primary-btn is-compact"
              onClick={openPaymentUrl}
            >
              <span>{t('Открыть страницу оплаты')}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </button>
          )}
          <div className="prime-billing-waiting" role="status">
            <Loader2 size={14} className="spin" aria-hidden="true" />
            <span>{t('Ожидаем подтверждение оплаты…')}</span>
          </div>
        </div>
      )}

      {stage === 'link' && (
        <div className="prime-billing-checkout-card is-centered">
          <span className="prime-billing-method-icon is-large" aria-hidden="true">
            <ExternalLink size={24} />
          </span>
          <h3>{t('Завершите оплату в браузере')}</h3>
          <p className="prime-billing-sub">
            {t('После оплаты подписка и лимиты применятся автоматически.')}
          </p>
          {paymentLink && (
            <button
              type="button"
              className="prime-billing-primary-btn is-compact"
              onClick={openPaymentUrl}
            >
              <span>{t('Открыть страницу оплаты')}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </button>
          )}
          <div className="prime-billing-waiting" role="status">
            <Loader2 size={14} className="spin" aria-hidden="true" />
            <span>{t('Ожидаем подтверждение оплаты…')}</span>
          </div>
        </div>
      )}

      {stage === 'success' && (
        <div className="prime-billing-checkout-card is-centered">
          <span className="prime-billing-success-icon" aria-hidden="true">
            <CheckCircle2 size={38} />
          </span>
          <h2>{t('Тариф {plan} активирован', { plan: activatedPlanName })}</h2>
          <p className="prime-billing-sub">
            {t('Лимиты PrimeAI уже обновлены — можно продолжать работу.')}
          </p>
          <button
            type="button"
            className="prime-billing-primary-btn is-compact"
            onClick={onBack}
          >
            <span>{t('Продолжить работу')}</span>
          </button>
        </div>
      )}

      {stage === 'failed' && (
        <div className="prime-billing-checkout-card is-centered">
          <span className="prime-billing-error-icon" aria-hidden="true">
            <AlertCircle size={32} />
          </span>
          <h3>{t('Не удалось завершить оплату')}</h3>
          <p className="prime-billing-error-text" role="alert">
            {error || t('Проверьте подключение и попробуйте снова.')}
          </p>
          <button
            type="button"
            className="prime-billing-primary-btn is-compact"
            onClick={() => {
              setError('')
              setOrderId('')
              setStage('choose')
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>{t('Попробовать снова')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
