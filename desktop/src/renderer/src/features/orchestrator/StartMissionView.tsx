import { useState } from 'react'
import {
  ArrowRight,
  Code2,
  FileCheck2,
  FlaskConical,
  Hexagon,
  Inbox,
  Layers,
  ShieldCheck,
  Sparkles,
  Zap
} from 'lucide-react'
import type {
  CreateMissionInput,
  MissionMode,
  MissionReviewPolicy
} from '../../../../shared/customAgents'
import { nextReviewPolicy, reviewPolicyLabel } from './orchestratorFormat'

interface WorkspaceOption {
  id: string
  name: string
  path: string
}

const MODE_PRESETS: Array<{
  mode: MissionMode
  cmd: string
  title: string
  desc: string
  icon: typeof Hexagon
  accent: string
}> = [
  {
    mode: 'swarm',
    cmd: '/swarm',
    title: 'Параллельный рой',
    desc: 'Координатор делит задачу на изолированные треки в worktree, запускает воркеров параллельно и сводит после проверки.',
    icon: Hexagon,
    accent: 'accent'
  },
  {
    mode: 'boost',
    cmd: '/boost',
    title: 'Глубокий разбор',
    desc: 'Итеративный цикл «решение → критика → фикс → проверка» для сложных багов, гонок и регрессий.',
    icon: Zap,
    accent: 'amber'
  },
  {
    mode: 'teamwork',
    cmd: '/teamwork',
    title: 'Длинный проект',
    desc: 'Фиксированные роли (Explorer, Worker, Critic, Auditor) и ворота приёмки по каждой вехе.',
    icon: Layers,
    accent: 'green'
  },
  {
    mode: 'plan',
    cmd: '/plan',
    title: 'Строгий план',
    desc: 'Read-only планировщик готовит Implementation Plan и ставит чекпоинт-паузу до вашего одобрения.',
    icon: FileCheck2,
    accent: 'muted'
  }
]

export function StartMissionView({
  workspaces,
  defaultWorkspacePath,
  defaultPlayground,
  defaultReviewPolicy,
  plannerPairLabel,
  inboxUnread,
  busy,
  onSubmit,
  onOpenInbox,
  onOpenEditor,
  onOpenSettings
}: {
  workspaces: WorkspaceOption[]
  defaultWorkspacePath: string
  defaultPlayground: boolean
  defaultReviewPolicy: MissionReviewPolicy
  plannerPairLabel: string
  inboxUnread: number
  busy: boolean
  onSubmit: (input: CreateMissionInput) => Promise<void>
  onOpenInbox: () => void
  onOpenEditor: () => void
  onOpenSettings: () => void
}) {
  const [goal, setGoal] = useState('')
  const [mode, setMode] = useState<MissionMode>('swarm')
  const [executionMode, setExecutionMode] = useState<'planning' | 'fast'>('planning')
  const [reviewPolicy, setReviewPolicy] = useState<MissionReviewPolicy>(defaultReviewPolicy)
  const [isPlayground, setIsPlayground] = useState(defaultPlayground)
  const [workspacePath, setWorkspacePath] = useState(
    defaultWorkspacePath || workspaces[0]?.path || ''
  )

  async function handleSubmit() {
    const trimmed = goal.trim()
    if (!trimmed || busy) return
    await onSubmit({
      goal: trimmed,
      mode,
      execution_mode: executionMode,
      review_policy: reviewPolicy,
      workspace_path: isPlayground ? '' : workspacePath,
      is_playground: isPlayground
    })
    setGoal('')
  }

  return (
    <div className="orch-start-stage">
      <div className="orch-start-shell">
        <div className="orch-start-header">
          <div className="orch-start-headline">
            <span className="orch-eyebrow">
              <Sparkles size={12} />
              <span>Центр оркестрации Prime</span>
            </span>
            <div className="orch-start-title-row">
              <h1>Начать новую миссию в</h1>
              {isPlayground ? (
                <button
                  type="button"
                  className="orch-ws-pill is-playground"
                  onClick={() => setIsPlayground(false)}
                  title="Переключить на воркспейс"
                >
                  <FlaskConical size={13} />
                  <span>Песочница</span>
                </button>
              ) : (
                <select
                  className="orch-ws-select"
                  value={workspacePath}
                  onChange={(e) => setWorkspacePath(e.target.value)}
                  aria-label="Выбор проекта"
                >
                  {workspaces.length === 0 && <option value="">Текущий проект</option>}
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.path}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <button type="button" className="orch-soft-btn" onClick={onOpenInbox}>
            <Inbox size={14} />
            <span>Входящие</span>
            {inboxUnread > 0 && <span className="orch-unread-inline">{inboxUnread}</span>}
          </button>
        </div>

        <div className="orch-composer-hero">
          <textarea
            className="orch-composer-textarea"
            rows={4}
            value={goal}
            placeholder="Опишите цель миссии, введите /swarm, /boost, /teamwork или /plan..."
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
                e.preventDefault()
                void handleSubmit()
              }
            }}
          />

          <div className="orch-composer-footer">
            <div className="orch-composer-controls">
              <button
                type="button"
                className="orch-pill-btn"
                onClick={() =>
                  setExecutionMode((m) => (m === 'planning' ? 'fast' : 'planning'))
                }
              >
                <span>{executionMode === 'planning' ? 'Планирование' : 'Быстрый'}</span>
              </button>

              <button
                type="button"
                className="orch-pill-btn is-accent"
                onClick={onOpenSettings}
              >
                <Sparkles size={12} />
                <span>{plannerPairLabel}</span>
              </button>

              <button
                type="button"
                className="orch-pill-btn"
                onClick={() => setReviewPolicy((p) => nextReviewPolicy(p))}
                title="Переключить политику ревью артефактов"
              >
                <ShieldCheck size={12} />
                <span>{reviewPolicyLabel(reviewPolicy)}</span>
              </button>
            </div>

            <button
              type="button"
              className="orch-send-cta"
              disabled={!goal.trim() || busy}
              onClick={() => void handleSubmit()}
              title="Запустить миссию (Enter)"
            >
              <span>{busy ? 'Запуск...' : 'Запустить'}</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <div className="orch-start-links">
          <button type="button" className="orch-link-btn" onClick={onOpenEditor}>
            <Code2 size={13} />
            <span>Открыть редактор (Ctrl+E)</span>
          </button>
          <button
            type="button"
            className={`orch-link-btn ${isPlayground ? 'active' : ''}`}
            onClick={() => setIsPlayground((v) => !v)}
          >
            <FlaskConical size={13} />
            <span>{isPlayground ? 'Вернуться в воркспейс' : 'Использовать Песочницу'}</span>
          </button>
        </div>

        <div className="orch-preset-grid">
          {MODE_PRESETS.map((preset) => {
            const Icon = preset.icon
            const selected = mode === preset.mode
            return (
              <button
                type="button"
                key={preset.mode}
                className={`orch-preset-card ${selected ? 'selected' : ''}`}
                onClick={() => setMode(preset.mode)}
              >
                <div className="orch-preset-head">
                  <span className={`orch-preset-icon tone-${preset.accent}`}>
                    <Icon size={15} />
                  </span>
                  <span className="orch-preset-cmd">{preset.cmd}</span>
                  <span className="orch-preset-title">{preset.title}</span>
                </div>
                <p className="orch-preset-desc">{preset.desc}</p>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
