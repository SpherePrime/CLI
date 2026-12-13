import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { UpdateStatus } from '../../../../shared/updates'
import { PrimeLogo } from '../../components/PrimeLogo'
import { useI18n } from '../../i18n'
import { flushDrafts } from '../../host/flushDrafts'
import { scheduleRestart, type Readiness, type RestartState } from './restart'
import './updates.css'

export function shouldShowUpdateScreen(ready: boolean, status: UpdateStatus) {
  if (!ready) return false
  if (!status.version && status.state !== 'error') return false
  return ['available', 'downloading', 'downloaded', 'installing', 'error'].includes(status.state)
}

export function UpdateScreen({ ready }: { ready: boolean }) {
  const { t } = useI18n()
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [restart, setRestart] = useState<RestartState>({ phase: 'checking' })
  const [dismissed, setDismissed] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const scheduler = useRef<ReturnType<typeof scheduleRestart> | null>(null)
  const latest = useRef(status)
  latest.current = status

  async function check() {
    try {
      const result = (await window.prime.update('check')) as UpdateStatus
      if (latest.current.state !== 'installing') setStatus(result)
    } catch (error) {
      if (['idle', 'checking', 'error'].includes(latest.current.state)) {
        setStatus({ state: 'error', message: (error as Error).message })
      }
    }
  }

  useEffect(() => {
    let received = false
    const unsubscribe = window.prime.onEvent((event) => {
      if ('type' in event && event.type === 'update') {
        received = true
        const next = event.payload as UpdateStatus
        if (next.state !== 'error') setDismissed(false)
        setStatus(next)
      }
    })
    void window.prime
      .info()
      .then((info) => {
        if (!received && info.update) setStatus(info.update as UpdateStatus)
      })
      .catch(console.error)
    return () => {
      received = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    const first = window.setTimeout(check, 0)
    const timer = window.setInterval(() => {
      if (['idle', 'current', 'error', 'unavailable'].includes(latest.current.state)) void check()
    }, 3600000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [ready])

  const downloaded = status.state === 'downloaded'
  useEffect(() => {
    if (!downloaded) return
    setRestart({ phase: 'checking' })
    const job = scheduleRestart(
      async () => (await window.prime.update('readiness')) as Readiness,
      async (force) => {
        await flushDrafts()
        await window.prime.update('install', force)
      },
      setRestart
    )
    scheduler.current = job
    return () => job.stop()
  }, [downloaded, status.version])

  const failed = status.state === 'error'
  const installing = status.state === 'installing' || (downloaded && restart.phase === 'installing')
  const countdown = downloaded && restart.phase === 'countdown'
  const blocking = installing || countdown
  useEffect(() => {
    const element = dialog.current
    if (!blocking || !element) return
    element.showModal()
    return () => element.close()
  }, [blocking])
  if (!shouldShowUpdateScreen(ready || downloaded || installing, status) || (failed && dismissed))
    return null

  const version = `Prime Desktop${status.version ? ` · ${status.version}` : ''}`
  if (blocking) {
    return (
      <dialog
        ref={dialog}
        className="update-screen"
        onCancel={(event) => event.preventDefault()}
        aria-labelledby="restart-title"
      >
        <div className="restart-stage">
          <div className={`restart-dial ${installing ? 'is-installing' : ''}`} aria-hidden="true">
            <svg viewBox="0 0 160 160" className="restart-track">
              <circle cx="80" cy="80" r="68" pathLength="100" strokeDasharray="0.36 1.64" />
              <circle
                cx="80"
                cy="80"
                r="76"
                pathLength="100"
                strokeDasharray="100"
                strokeDashoffset={installing ? 72 : 0}
              />
            </svg>
            <PrimeLogo />
          </div>
          <div className="update-version">{version}</div>
          <h2 id="restart-title" role="status">
            {installing
              ? t('Перезапускаем Prime')
              : t('Перезапуск через {seconds} с', { seconds: restart.seconds! })}
          </h2>
          <p>
            {installing
              ? t('Устанавливаем новую версию и открываем приложение снова.')
              : t('Prime установит обновление и откроется снова.')}
          </p>
          {!!restart.terminals && <p>{t('Открытые терминалы будут закрыты.')}</p>}
        </div>
      </dialog>
    )
  }

  const percent = status.total
    ? Math.min(100, Math.max(0, Math.round(status.percent || 0)))
    : undefined
  const mb = (bytes = 0) => (bytes / 1048576).toFixed(1)
  return (
    <aside className="update-notice" aria-label={t('Обновление Prime Desktop')}>
      <div className="update-version">
        <PrimeLogo />
        {version}
      </div>
      <h2 role="status">
        {failed
          ? t('Не удалось загрузить обновление')
          : downloaded
            ? t('Обновление готово')
            : t('Загружаем обновление')}
      </h2>
      {downloaded ? (
        <>
          <p>
            {restart.error
              ? `${restart.error} ${t('Проверим ещё раз автоматически.')}`
              : restart.phase === 'saving'
                ? t('Сохраните изменения в редакторе для автоматического перезапуска.')
                : restart.phase === 'waiting'
                  ? t('После завершения задач Prime перезапустится автоматически.')
                  : t('Проверяем активные задачи…')}
          </p>
          {restart.phase === 'waiting' && (
            <button onClick={() => scheduler.current?.force()}>
              <RefreshCw size={15} />
              {t('Остановить задачи и перезапустить')}
            </button>
          )}
        </>
      ) : failed ? (
        <>
          <p role="alert">{status.message || t('Проверьте соединение и повторите загрузку.')}</p>
          <button onClick={check}>{t('Повторить загрузку')}</button>
          <button onClick={() => setDismissed(true)}>{t('Закрыть')}</button>
        </>
      ) : (
        <>
          <div
            className="update-progress"
            role="progressbar"
            aria-label={t('Загрузка обновления')}
            aria-valuenow={percent}
          >
            <span style={{ width: percent === undefined ? undefined : `${percent}%` }} />
          </div>
          <div className="update-transfer">
            <span>
              {status.total
                ? `${mb(status.transferred)} / ${mb(status.total)} MB`
                : status.transferred
                  ? `${mb(status.transferred)} MB`
                  : t('Подготавливаем загрузку…')}
            </span>
            <strong>{percent !== undefined && `${percent}%`}</strong>
          </div>
        </>
      )}
    </aside>
  )
}
