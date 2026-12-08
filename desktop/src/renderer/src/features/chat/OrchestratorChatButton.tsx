import { useEffect, useRef, useState } from 'react'
import {
  FileCheck2,
  Hexagon,
  Layers,
  Maximize2,
  ShieldCheck,
  Sparkles,
  Zap
} from 'lucide-react'
import { Popover } from '../../components/Popover'
import type { Workspace } from '../../app/useWorkspace'
import type { OrchestratorReviewPolicy } from '../../../../shared/contracts'
import { useI18n } from '../../i18n'
import { detectChatSlashMode } from './chatOrchestratorBridge'
import { resolveRoleDisplay } from '../models/orchestrator'
import './orchestratorChat.css'

const SLASH_MODES = [
  {
    cmd: '/swarm',
    title: 'Рой (/swarm)',
    desc: 'Параллельные воркеры + доска + верификатор',
    Icon: Hexagon
  },
  {
    cmd: '/boost',
    title: 'Глубокий (/boost)',
    desc: 'Цикл «решение → критика → фикс» для сложных багов',
    Icon: Zap
  },
  {
    cmd: '/teamwork',
    title: 'Команда (/teamwork)',
    desc: 'Роли и ворота приёмки по вехам',
    Icon: Layers
  },
  {
    cmd: '/plan',
    title: 'План (/plan)',
    desc: 'Read-only план и пауза на вашем ревью',
    Icon: FileCheck2
  }
] as const

const REVIEW_POLICIES: { value: OrchestratorReviewPolicy; label: string }[] = [
  { value: 'request_review', label: 'Запрос ревью' },
  { value: 'agent_decides', label: 'Агент решает' },
  { value: 'always_proceed', label: 'Авто' }
]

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

  const enabled = Boolean(w.orchestratorEnabled)
  const slash = detectChatSlashMode(draftText)
  const active = enabled || Boolean(slash)
  const disabled = !w.project
  const reviewPolicy: OrchestratorReviewPolicy =
    w.config?.orchestrator?.review_policy || 'request_review'

  const planner = resolveRoleDisplay('planner', w.config, w.session?.id, [])
  const executor = resolveRoleDisplay('executor', w.config, w.session?.id, [])

  useEffect(() => {
    setOpen(false)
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
          width={368}
          label={t('Режим оркестратора')}
        >
          <div className="orch-chat-pop">
            <div className="orch-chat-pop-head">
              <div className="orch-chat-pop-title">
                <Sparkles size={15} className="orch-chat-pop-accent" />
                <div>
                  <strong>{t('Режим оркестратора')}</strong>
                  <small>
                    {planner.name || 'Planner'} → {executor.name || 'Executor'}
                  </small>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                disabled={saving}
                className={`orch-chat-switch ${enabled ? 'is-on' : ''}`}
                onClick={() => void toggleEnabled()}
              >
                <span className="orch-chat-switch-thumb" />
              </button>
            </div>

            <div className="orch-chat-pop-section">
              <div className="orch-chat-pop-label">{t('Команды оркестрации в чате')}</div>
              <div className="orch-chat-modes-grid">
                {SLASH_MODES.map((item) => {
                  const Icon = item.Icon
                  const selected = slash?.command === item.cmd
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
                      </div>
                      <span>{item.desc}</span>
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
              <div className="orch-chat-policy-row">
                {REVIEW_POLICIES.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    className={reviewPolicy === p.value ? 'active' : ''}
                    disabled={saving}
                    onClick={() => void pickPolicy(p.value)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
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
                <span>{t('Центр (Ctrl+E)')}</span>
              </button>
            </div>
          </div>
        </Popover>
      )}
    </>
  )
}
