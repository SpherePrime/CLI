import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Gamepad2,
  Pencil,
  Play,
  SlidersHorizontal,
  Target,
  X
} from 'lucide-react'
import { Popover } from '../../components/Popover'
import type { Workspace } from '../../app/useWorkspace'
import { useI18n } from '../../i18n'
import { useChatGoal } from '../goal/useChatGoal'
import { GoalEditor } from '../goal/GoalEditor'
import { GoalStatus } from '../goal/GoalStatus'
import '../goal/goal.css'
import './chatModes.css'

export function ChatModesButton({ workspace: w }: { workspace: Workspace }) {
  const { t } = useI18n()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [goalView, setGoalView] = useState(false)
  const [editingGoal, setEditingGoal] = useState(false)
  const [savingStrict, setSavingStrict] = useState(false)
  const [savingGameDev, setSavingGameDev] = useState(false)

  const chatGoal = useChatGoal(w)
  const strictOn = w.strictVerifyEnabled
  const gameDevOn = w.gameDevEnabled
  const hasGoal = Boolean(chatGoal.goal)
  const activeCount = (strictOn ? 1 : 0) + (gameDevOn ? 1 : 0) + (hasGoal ? 1 : 0)
  const showGoalEditor = editingGoal || !chatGoal.goal
  const canResumeGoal =
    chatGoal.phase === 'paused' &&
    (chatGoal.progress.total === 0 || chatGoal.progress.completed < chatGoal.progress.total)

  useEffect(() => {
    setOpen(false)
    setGoalView(false)
    setEditingGoal(false)
  }, [w.project?.id, w.session?.id])

  const close = () => {
    setOpen(false)
    setGoalView(false)
    setEditingGoal(false)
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
          width={goalView ? 392 : 336}
          label={t('Режимы чата')}
        >
          {goalView ? (
            <div className="goal-panel">
              <div className="goal-panel-nav">
                <button
                  type="button"
                  className="goal-back-btn"
                  onClick={() => {
                    setEditingGoal(false)
                    setGoalView(false)
                  }}
                >
                  <ArrowLeft size={13} />
                  <span>{t('Назад')}</span>
                </button>
              </div>
              <header className="goal-panel-head">
                <span className="goal-panel-icon">
                  <Target size={16} />
                </span>
                <div className="goal-panel-copy">
                  <strong>{t('Цель чата')}</strong>
                  <small>
                    {t('Агент доводит цель до готового проверенного результата без остановок.')}
                  </small>
                </div>
              </header>
              {showGoalEditor ? (
                <GoalEditor
                  initial={chatGoal.goal?.text || ''}
                  canSave={chatGoal.hasSession}
                  canStart={!chatGoal.busy}
                  saving={chatGoal.saving}
                  onCancel={() => {
                    if (chatGoal.goal) {
                      setEditingGoal(false)
                    } else {
                      setGoalView(false)
                    }
                  }}
                  onSave={async (text, start) => {
                    if (await chatGoal.save(text, start)) {
                      setEditingGoal(false)
                      if (start) {
                        close()
                      }
                    }
                  }}
                />
              ) : (
                chatGoal.goal && (
                  <>
                    <GoalStatus
                      goal={chatGoal.goal}
                      phase={chatGoal.phase}
                      progress={chatGoal.progress}
                      stages={chatGoal.stages}
                    />
                    <footer className="goal-actions">
                      <button
                        type="button"
                        className="quiet danger"
                        disabled={chatGoal.saving}
                        onClick={() => void chatGoal.clear()}
                      >
                        <X size={14} />
                        {t('Снять')}
                      </button>
                      <button
                        type="button"
                        className="quiet"
                        disabled={chatGoal.saving}
                        onClick={() => setEditingGoal(true)}
                      >
                        <Pencil size={13} />
                        {t('Изменить')}
                      </button>
                      {canResumeGoal && (
                        <button
                          type="button"
                          className="primary"
                          onClick={() => {
                            close()
                            void chatGoal.resume(t('Продолжи'))
                          }}
                        >
                          <Play size={13} />
                          {t('Продолжить')}
                        </button>
                      )}
                    </footer>
                  </>
                )
              )}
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
                disabled={w.busy && !hasGoal}
                onClick={() => {
                  setEditingGoal(false)
                  setGoalView(true)
                }}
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
                <span className={`chat-modes-switch ${strictOn ? 'is-on' : ''}`} aria-hidden="true">
                  <span className="chat-modes-switch-thumb" />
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
                <span className={`chat-modes-switch ${gameDevOn ? 'is-on' : ''}`} aria-hidden="true">
                  <span className="chat-modes-switch-thumb" />
                </span>
              </button>
            </div>
          )}
        </Popover>
      )}
    </>
  )
}
