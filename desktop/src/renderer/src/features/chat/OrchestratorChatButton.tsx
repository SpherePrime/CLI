import { useEffect, useRef, useState } from 'react'
import {
  FileCheck2,
  Hexagon,
  Layers,
  Maximize2,
  Settings2,
  ShieldCheck,
  Sparkles,
  Wand2,
  Zap
} from 'lucide-react'
import { Popover } from '../../components/Popover'
import type { Workspace } from '../../app/useWorkspace'
import type { OrchestratorReviewPolicy } from '../../../../shared/contracts'
import { useI18n } from '../../i18n'
import { detectChatSlashMode } from './chatOrchestratorBridge'
import { compactModelLabel, resolveRoleDisplay } from '../models/orchestrator'
import './orchestratorChat.css'

const SLASH_MODES = [
  {
    cmd: '/swarm',
    title: 'Рой',
    badge: '/swarm',
    desc: 'Делит задачу на параллельных агентов, запускает вместе и сводит результат.',
    Icon: Hexagon
  },
  {
    cmd: '/boost',
    title: 'Глубокий разбор',
    badge: '/boost',
    desc: 'Ищет причину бага по кругу: решение → критика → правка → проверка.',
    Icon: Zap
  },
  {
    cmd: '/teamwork',
    title: 'Команда',
    badge: '/teamwork',
    desc: 'Большая задача по этапам с разными ролями и проверкой на каждом шаге.',
    Icon: Layers
  },
  {
    cmd: '/plan',
    title: 'Строгий план',
    badge: '/plan',
    desc: 'Изучает код и пишет пошаговый план без правок до вашего одобрения.',
    Icon: FileCheck2
  }
] as const

const REVIEW_POLICIES: {
  value: OrchestratorReviewPolicy
  label: string
  hint: string
}[] = [
  {
    value: 'request_review',
    label: 'Запрос ревью',
    hint: 'Всегда показывает план на одобрение перед внесением правок.'
  },
  {
    value: 'agent_decides',
    label: 'Агент решает',
    hint: 'Спрашивает подтверждение только перед сложными или рискованными шагами.'
  },
  {
    value: 'always_proceed',
    label: 'Авто',
    hint: 'Сразу переходит к выполнению без пауз на подтверждение плана.'
  }
]

function shortModelName(raw?: string, fallback = 'Auto'): string {
  if (!raw) return fallback
  const tail = raw.includes('/') ? raw.split('/').pop() || raw : raw
  return compactModelLabel(tail) || tail
}

export function OrchestratorChatButton({
  workspace: w,
  draftText = '',
  variant = 'composer',
  onInsertCommand,
  onOpenGraph,
  onOpenCenter
}: {
  workspace: Workspace
  draftText?: string
  variant?: 'composer' | 'topbar'
  onInsertCommand: (cmd: string) => void
  onOpenGraph: () => void
  onOpenCenter: () => void
}) {
  const { t } = useI18n()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pickedCmd, setPickedCmd] = useState<string>('')

  const enabled = Boolean(w.orchestratorEnabled)
  const slash = detectChatSlashMode(draftText)
  const activeCmd = slash?.command || pickedCmd
  const active = enabled || Boolean(slash)
  const disabled = !w.project
  const reviewPolicy: OrchestratorReviewPolicy =
    w.config?.orchestrator?.review_policy || 'request_review'
  const activePolicyMeta =
    REVIEW_POLICIES.find((p) => p.value === reviewPolicy) || REVIEW_POLICIES[0]

  const planner = resolveRoleDisplay('planner', w.config, w.session?.id, [])
  const executor = resolveRoleDisplay('executor', w.config, w.session?.id, [])
  const plannerShort = shortModelName(planner.name, 'Planner')
  const executorShort = shortModelName(executor.name, 'Executor')
  const fullPairTitle = `${planner.name || 'Planner'} → ${executor.name || 'Executor'}`

  useEffect(() => {
    setOpen(false)
    setPickedCmd('')
  }, [w.project?.id, w.session?.id])

  async function toggleEnabled() {
    if (saving || disabled) return
    setSaving(true)
    try {
      await w.setOrchestrator({ enabled: !enabled })
    } catch (err) {
      w.errorHandler(err)
    } finally {
      setSaving(false)
    }
  }

  async function pickPolicy(policy: OrchestratorReviewPolicy) {
    if (saving || disabled) return
    setSaving(true)
    try {
      await w.setOrchestrator({ reviewPolicy: policy, scope: 1 })
    } catch (err) {
      w.errorHandler(err)
    } finally {
      setSaving(false)
    }
  }

  async function pickCommand(cmd: string) {
    setPickedCmd(cmd)
    onInsertCommand(cmd)
    if (!enabled && !disabled) {
      try {
        await w.setOrchestrator({ enabled: true })
      } catch (err) {
        w.errorHandler(err)
      }
    }
    setOpen(false)
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={
          variant === 'topbar'
            ? `orch-topbar-btn ${active ? 'is-active' : ''}`
            : `orch-chat-chip ${active ? 'is-active' : ''}`
        }
        title={
          active
            ? `${t('Оркестратор')}: ${t('Включён')} · ${t('Планировщик + исполнитель, /swarm и граф связей')} (Alt+S)`
            : `${t('Оркестратор')}: ${t('Выключен')} · ${t('Планировщик + исполнитель, /swarm и граф связей')} (Alt+S)`
        }
        aria-label={t('Режим оркестратора')}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-active={active ? 'true' : 'false'}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <Hexagon size={15} aria-hidden="true" />
        {variant === 'topbar' && (
          <span className="orch-topbar-label">{t('Оркестратор')}</span>
        )}
        {variant === 'composer' && slash && (
          <span className="orch-chat-chip-label">{slash.command}</span>
        )}
        {active && <span className="orch-chat-chip-dot" aria-hidden="true" />}
      </button>

      {open && !disabled && (
        <Popover
          anchor={anchor}
          close={() => setOpen(false)}
          width={392}
          label={t('Режим оркестратора')}
        >
          <div className="orch-chat-pop">
            <div className="orch-chat-pop-head">
              <div className="orch-chat-pop-title">
                <span className="orch-chat-pop-ico" aria-hidden="true">
                  <Sparkles size={15} />
                </span>
                <div className="orch-chat-pop-title-copy">
                  <strong>{t('Режим оркестратора')}</strong>
                  <small title={fullPairTitle}>
                    {plannerShort} → {executorShort}
                  </small>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="orch-chat-ghost-btn"
                  style={{ padding: '5px 7px', minHeight: 26 }}
                  title={t('Настройки оркестратора')}
                  aria-label={t('Настройки оркестратора')}
                  onClick={() => {
                    setOpen(false)
                    window.dispatchEvent(
                      new CustomEvent('prime:open-settings', { detail: { tab: 'orchestrator' } })
                    )
                  }}
                >
                  <Settings2 size={13} />
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-label={t('Включить режим оркестратора')}
                  aria-checked={enabled}
                  disabled={saving}
                  className={`orch-chat-switch ${enabled ? 'is-on' : ''}`}
                  onClick={() => void toggleEnabled()}
                >
                  <span className="orch-chat-switch-thumb" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="orch-chat-pop-section">
              <div className="orch-chat-pop-label">{t('Стратегия работы в чате')}</div>

              <button
                type="button"
                className={`orch-chat-auto-card ${enabled && !activeCmd ? 'is-selected' : ''}`}
                onClick={() => void pickCommand('')}
              >
                <div className="orch-chat-mode-top">
                  <Wand2 size={13} />
                  <strong>{t('Авто — ИИ сам выбирает')}</strong>
                  <span className="orch-chat-mode-badge">{t('Рекомендуется')}</span>
                </div>
                <span className="orch-chat-mode-desc">
                  {t(
                    'Нейронка сама решает под вашу задачу: выполнить напрямую, составить план или запустить субагентов.'
                  )}
                </span>
              </button>

              <div className="orch-chat-modes-grid">
                {SLASH_MODES.map((item) => {
                  const Icon = item.Icon
                  const selected = activeCmd === item.cmd
                  return (
                    <button
                      key={item.cmd}
                      type="button"
                      className={`orch-chat-mode-card ${selected ? 'is-selected' : ''}`}
                      onClick={() => void pickCommand(item.cmd)}
                    >
                      <div className="orch-chat-mode-top">
                        <Icon size={13} />
                        <strong>{item.title}</strong>
                        <code className="orch-chat-mode-cmd">{item.badge}</code>
                      </div>
                      <span className="orch-chat-mode-desc">{item.desc}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="orch-chat-pop-section">
              <div className="orch-chat-pop-label">
                <ShieldCheck size={12} />
                <span>{t('Политика ревью плана')}</span>
              </div>
              <div
                className="orch-chat-policy-row"
                role="radiogroup"
                aria-label={t('Политика ревью плана')}
              >
                {REVIEW_POLICIES.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={reviewPolicy === p.value}
                    className={reviewPolicy === p.value ? 'active' : ''}
                    disabled={saving}
                    onClick={() => void pickPolicy(p.value)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="orch-chat-policy-hint">{activePolicyMeta.hint}</div>
            </div>

            <div className="orch-chat-pop-actions">
              <button
                type="button"
                className="orch-chat-primary-btn"
                onClick={() => {
                  setOpen(false)
                  onOpenGraph()
                }}
              >
                <Maximize2 size={13} />
                <span>{t('Открыть граф и рой (Alt+S)')}</span>
              </button>
              <button
                type="button"
                className="orch-chat-ghost-btn"
                onClick={() => {
                  setOpen(false)
                  onOpenCenter()
                }}
              >
                <span>{t('Агенты (Ctrl+E)')}</span>
              </button>
            </div>
          </div>
        </Popover>
      )}
    </>
  )
}
