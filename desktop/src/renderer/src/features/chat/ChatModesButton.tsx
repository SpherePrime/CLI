import { useEffect, useRef, useState } from 'react'
import {
  BadgeCheck,
  Check,
  Gamepad2,
  SlidersHorizontal,
  Target
} from 'lucide-react'
import { Popover } from '../../components/Popover'
import type { Workspace } from '../../app/useWorkspace'
import { useI18n } from '../../i18n'
import { useChatGoal } from '../goal/useChatGoal'
import { GoalEditor } from '../goal/GoalEditor'
import './chatModes.css'

export function ChatModesButton({ workspace: w }: { workspace: Workspace }) {
  const { t } = useI18n()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [goalView, setGoalView] = useState(false)
  const [savingStrict, setSavingStrict] = useState(false)
  const [savingGameDev, setSavingGameDev] = useState(false)

  const chatGoal = useChatGoal(w)
  const strictOn = w.strictVerifyEnabled
  const gameDevOn = w.gameDevEnabled
  const hasGoal = Boolean(chatGoal.goal)
  const activeCount = (strictOn ? 1 : 0) + (gameDevOn ? 1 : 0) + (hasGoal ? 1 : 0)

  useEffect(() => {
    setOpen(false)
    setGoalView(false)
  }, [w.project?.id, w.session?.id])

  const close = () => {
    setOpen(false)
    setGoalView(false)
  }

  const toggleStrict = async () => {
    if (savingStrict || w.busy) return
    setSavingStrict(true)
    try {
      await w.setStrictVerify(!strictOn)
    } finally {
      setSavingStrict(false)
    }
  }

  const toggleGameDev = async () => {
    if (savingGameDev || w.busy) return
    setSavingGameDev(true)
    try {
      await w.setGameDev(!gameDevOn)
    } finally {
      setSavingGameDev(false)
    }
  }

  const tooltip =
    activeCount > 0
      ? `${t('Режимы чата')}: ${t('Активно')} ${activeCount} · ${t('Цель чата, строгая проверка и GameDev')}`
      : `${t('Режимы чата')} · ${t('Цель чата, строгая проверка и GameDev')}`

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`chat-modes-chip ${activeCount > 0 ? 'is-active' : ''}`}
        title={tooltip}
        aria-label={t('Режимы чата')}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={!w.project}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <SlidersHorizontal size={14} aria-hidden="true" />
        <span className="chat-modes-label">{t('Режимы')}</span>
        {activeCount > 0 && <span className="chat-modes-count">{activeCount}</span>}
      </button>

      {open && (
        <Popover
          anchor={anchor}
          close={close}
          width={goalView ? 380 : 324}
          label={t('Режимы чата')}
        >
          {goalView ? (
            <div className="goal-panel">
              <header className="goal-panel-head">
                <span className="goal-panel-icon">
                  <Target size={15} />
                </span>
                <div>
                  <strong>{t('Цель чата')}</strong>
                  <small>
                    {t('Агент доводит цель до готового проверенного результата без остановок.')}
                  </small>
                </div>
              </header>
              <GoalEditor
                initial={chatGoal.goal?.text || ''}
                canSave={chatGoal.hasSession}
                canStart={!chatGoal.busy}
                saving={chatGoal.saving}
                onCancel={() => setGoalView(false)}
                onSave={async (text, start) => {
                  if (await chatGoal.save(text, start)) {
                    setGoalView(false)
                    if (start) close()
                  }
                }}
              />
            </div>
          ) : (
            <div className="chat-modes-pop">
              <div className="chat-modes-head">
                <strong>{t('Режимы чата')}</strong>
                <span>{t('Дополнительные правила работы агента')}</span>
              </div>

              <button
                type="button"
                className={`chat-modes-row ${hasGoal ? 'is-on' : ''}`}
                disabled={w.busy}
                onClick={() => setGoalView(true)}
              >
                <span className="chat-modes-row-ico">
                  {hasGoal ? <Check size={15} /> : <Target size={15} />}
                </span>
                <span className="chat-modes-row-copy">
                  <strong>{t('Цель чата')}</strong>
                  <small>
                    {chatGoal.goal
                      ? chatGoal.goal.text.slice(0, 56)
                      : t('Доводить задачу до проверенного результата без остановок')}
                  </small>
                </span>
                <span className="chat-modes-pill">
                  {hasGoal ? t('Задана') : t('Задать')}
                </span>
              </button>

              <button
                type="button"
                className={`chat-modes-row ${strictOn ? 'is-on' : ''}`}
                role="switch"
                aria-checked={strictOn}
                disabled={savingStrict || w.busy}
                onClick={() => void toggleStrict()}
              >
                <span className="chat-modes-row-ico">
                  <BadgeCheck size={15} />
                </span>
                <span className="chat-modes-row-copy">
                  <strong>{t('Строгая проверка')}</strong>
                  <small>{t('Обязательный независимый ревьюер проверяет результат до идеала.')}</small>
                </span>
                <span className={`orch-chat-switch ${strictOn ? 'is-on' : ''}`}>
                  <span />
                </span>
              </button>

              <button
                type="button"
                className={`chat-modes-row ${gameDevOn ? 'is-on' : ''}`}
                role="switch"
                aria-checked={gameDevOn}
                disabled={savingGameDev || w.busy}
                onClick={() => void toggleGameDev()}
              >
                <span className="chat-modes-row-ico">
                  <Gamepad2 size={15} />
                </span>
                <span className="chat-modes-row-copy">
                  <strong>{t('Режим GameDev')}</strong>
                  <small>{t('3D-сцены, ассеты, визуальный аудит и игровые движки')}</small>
                </span>
                <span className={`orch-chat-switch ${gameDevOn ? 'is-on' : ''}`}>
                  <span />
                </span>
              </button>
            </div>
          )}
        </Popover>
      )}
    </>
  )
}
