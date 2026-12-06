import { useEffect, useRef, useState } from 'react'
import { ArrowDown, Check, RefreshCw, TriangleAlert } from 'lucide-react'
import type { UpdateStatus } from '../../../../shared/updates'
import { PrimeLogo } from '../../components/PrimeLogo'
import { useI18n } from '../../i18n'
import { flushDrafts } from '../../host/flushDrafts'

const recheckInterval = 60 * 60 * 1000

export function shouldShowUpdateScreen(ready: boolean, status: UpdateStatus) {
  if (!ready) return false
  if (!status.version && status.state !== 'error') return false
  return ['available', 'downloading', 'downloaded', 'installing', 'error'].includes(status.state)
}

export function UpdateScreen({
  ready,
  busy,
  terminals = 0
}: {
  ready: boolean
  busy: boolean
  terminals?: number
}) {
  const { t } = useI18n()
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [error, setError] = useState('')
  const [forceRestarting, setForceRestarting] = useState(false)
  const [dismissedKey, setDismissedKey] = useState('')
  const checked = useRef(false)
  const latest = useRef(status)
  latest.current = status
  const statusKey = `${status.state}:${status.version || ''}`
  const dismissible =
    status.state === 'error' || (status.state === 'downloaded' && (terminals > 0 || busy))
  const dismissed = dismissible && dismissedKey === statusKey
  useEffect(() => {
    if (!dismissible || dismissed || !shouldShowUpdateScreen(ready, status)) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setDismissedKey(statusKey)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dismissible, dismissed, ready, status, statusKey])
  useEffect(() => {
    let alive = true
    let received = false
    const accept = (value: UpdateStatus) => {
      if (alive) setStatus(value)
    }
    const unsubscribe = window.prime.onEvent((event) => {
      if ('type' in event && event.type === 'update') {
        received = true
        accept(event.payload as UpdateStatus)
      }
    })
    void window.prime
      .info()
      .then((info) => {
        if (info.update && !received) accept(info.update as UpdateStatus)
      })
      .catch(() => {})
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])
  useEffect(() => {
    if (!ready) {
      checked.current = false
      return
    }
    if (checked.current) return
    checked.current = true
    let alive = true
    const check = () =>
      void window.prime
        .update('check')
        .then((value) => {
          if (alive) setStatus(value as UpdateStatus)
        })
        .catch(() => {})
    check()
    const timer = window.setInterval(() => {
      if (['idle', 'current', 'error', 'unavailable'].includes(latest.current.state)) check()
    }, recheckInterval)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [ready])
  const downloaded = status.state === 'downloaded'
  const failed = status.state === 'error'
  const installing = status.state === 'installing'
  if (!shouldShowUpdateScreen(ready, status) || dismissed) return null
  const percent = Math.round(status.percent || 0)
  const megabytes = (bytes?: number) => ((bytes || 0) / 1024 / 1024).toFixed(1)
  return (
    <section
      className={`update-screen ${downloaded || failed ? 'update-compact' : ''}`}
      aria-label={t('Обновление Prime Desktop')}
    >
      <div className="update-card">
        <div className="update-art" aria-hidden="true">
          <div className="update-ring update-ring-one" />
          <div className="update-ring update-ring-two" />
          <div className="update-logo">
            <PrimeLogo />
          </div>
          <span className={`update-phase ${downloaded ? 'complete' : ''}`}>
            {downloaded ? (
              <Check size={18} />
            ) : failed ? (
              <TriangleAlert size={18} />
            ) : (
              <ArrowDown size={18} />
            )}
          </span>
        </div>
        <div className="update-copy" role="status" aria-live="polite">
          <span className="update-eyebrow">
            {status.version ? `PRIME DESKTOP · ${status.version}` : 'PRIME DESKTOP'}
          </span>
          <h2>
            {downloaded
              ? t('Необходимо перезапустить приложение')
              : failed
                ? t('Не удалось загрузить обновление')
                : installing
                  ? t('Перезапускаем Prime')
                  : status.state === 'available'
                    ? t('Доступна новая версия')
                    : t('Загружаем обновление')}
          </h2>
          <p>
            {downloaded
              ? t('Новая версия загружена. Перезапустите Prime, чтобы установить её.')
              : failed
                ? t('Проверьте соединение и повторите загрузку.')
                : installing
                  ? t('Устанавливаем новую версию и открываем приложение снова.')
                  : t('Готовим новую версию Prime Desktop.')}
          </p>
        </div>
        {!downloaded && !failed && !installing && (
          <>
            <div
              className="update-progress"
              role="progressbar"
              aria-label={t('Загрузка обновления')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <span style={{ width: `${Math.max(2, percent)}%` }} />
            </div>
            <div className="update-transfer">
              <span>
                {status.total
                  ? `${megabytes(status.transferred)} / ${megabytes(status.total)} MB`
                  : t('Подготавливаем загрузку…')}
              </span>
              <strong>{percent}%</strong>
            </div>
          </>
        )}
        {(error || (failed && status.message)) && (
          <p role="alert" className="error-text">
            {error || status.message}
          </p>
        )}
        {downloaded && (
          <button
            className="primary update-restart"
            disabled={busy || terminals > 0}
            onClick={() => {
              setError('')
              void flushDrafts().then(() => window.prime.update('install')).catch((error) => setError(error.message))
            }}
          >
            <RefreshCw size={17} />
            {t('Перезапустить')}
          </button>
        )}
        {downloaded && (busy || terminals > 0) && (
          <>
            <p className="muted">
              {terminals > 0
                ? t('Закройте терминалы перед перезапуском.')
                : t('Дождитесь завершения текущей задачи.')}
            </p>
            <button
              className="primary"
              disabled={forceRestarting}
              onClick={() => {
                setError('')
                setForceRestarting(true)
                void flushDrafts()
                  .then(() => window.prime.update('install', true))
                  .catch((error) => setError(error.message))
                  .finally(() => setForceRestarting(false))
              }}
            >
              <RefreshCw size={17} />
              {t('Остановить задачи и перезапустить')}
            </button>
            <button
              type="button"
              onClick={() => setDismissedKey(statusKey)}
            >
              {t('Закрыть')}
            </button>
          </>
        )}
        {failed && (
          <>
            <button
              className="primary"
              onClick={() => {
                setError('')
                setDismissedKey('')
                void window.prime
                  .update('check')
                  .then((value) => setStatus(value as UpdateStatus))
                  .catch((error) => setError(error.message))
              }}
            >
              <RefreshCw size={16} />
              {t('Повторить загрузку')}
            </button>
            <button type="button" onClick={() => setDismissedKey(statusKey)}>
              {t('Закрыть')}
            </button>
          </>
        )}
      </div>
    </section>
  )
}
