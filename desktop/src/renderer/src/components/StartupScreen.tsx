import { PrimeSignal } from './PrimeSignal'
import { useI18n } from '../i18n'
import { Titlebar } from './Titlebar'
import type { ReactNode } from 'react'

export function StartupScreen({
  ready,
  failed,
  children
}: {
  ready: boolean
  failed: boolean
  children?: ReactNode
}) {
  const { t } = useI18n()
  if (ready || failed) return children ?? null
  return (
    <>
      <Titlebar />
      <div
        className="startup-screen"
        role="status"
        aria-live="polite"
        aria-label={t('Запускаем Prime')}
      >
        <div className="startup-brand">
          <PrimeSignal />
          <h1>
            Prime <span>Desktop</span>
          </h1>
          <div className="startup-track" aria-hidden="true">
            <span />
          </div>
          <small>
            {t('Запускаем Prime')}
            <span className="startup-dots">…</span>
          </small>
        </div>
        <span className="startup-signature">SPHEREPRIME</span>
      </div>
    </>
  )
}
