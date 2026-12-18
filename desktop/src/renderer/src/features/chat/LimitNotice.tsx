import { useEffect, useState } from 'react'
import { ArrowUpRight, CirclePause, Clock3, Crown, TimerReset, X } from 'lucide-react'
import type { Workspace } from '../../app/useWorkspace'
import { useI18n } from '../../i18n'
import '../../styles/limit-notice.css'

function Countdown({ deadline }: { deadline: number }) {
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.ceil((deadline - now) / 1000)
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
  return (
    <span className="limit-countdown">
      <Clock3 size={14} />
      {seconds > 0 ? t('Сброс через {time}', { time }) : t('Проверяем лимиты…')}
    </span>
  )
}

export function LimitNotice({
  workspace: w,
  hasDraft
}: {
  workspace: Workspace
  hasDraft: boolean
}) {
  const { t } = useI18n()
  const { waiting, saving, toggle, deadline, online } = w.limitResume
  return (
    <section className="limit-notice" aria-label={t('Лимиты PrimeAI исчерпаны')}>
      <header>
        <CirclePause size={18} />
        <strong>
          {waiting ? t('Агент продолжит работу автоматически') : t('Лимиты PrimeAI исчерпаны')}
        </strong>
        <Countdown deadline={deadline} />
      </header>
      {hasDraft && <p>{t('Черновик останется в поле ввода')}</p>}
      <div className="limit-actions">
        <button
          type="button"
          className={waiting ? 'limit-cancel' : 'limit-resume'}
          disabled={saving || (!waiting && (!online || !w.session || !w.messages.length || w.busy))}
          onClick={() => void toggle()}
        >
          {waiting ? <X size={15} /> : <TimerReset size={16} />}
          {waiting ? t('Отменить ожидание') : t('Продолжить после сброса')}
        </button>
        <button
          type="button"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent('prime:open-billing', { detail: { reason: 'exhausted' } })
            )
          }
        >
          <Crown size={15} />
          {t('Обновить тариф')}
          <ArrowUpRight size={14} />
        </button>
      </div>
    </section>
  )
}
