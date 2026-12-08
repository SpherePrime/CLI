import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Code2,
  FileCheck2,
  FlaskConical,
  FolderGit2,
  Hexagon,
  Inbox,
  Layers,
  Settings2,
  ShieldCheck,
  Sparkles,
  Wand2,
  Zap
} from 'lucide-react'
import type {
  CreateMissionInput,
  MissionMode,
  MissionReviewPolicy
} from '../../../../shared/customAgents'
import { Popover } from '../../components/Popover'
import { Select } from '../../components/Select'
import { compactModelLabel } from '../models/orchestrator'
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
    desc: 'Делит задачу на несколько независимых веток, запускает воркеров параллельно и собирает итог после проверки.',
    icon: Hexagon,
    accent: 'accent'
  },
  {
    mode: 'boost',
    cmd: '/boost',
    title: 'Глубокий разбор',
    desc: 'Прогоняет сложную проблему по кругу «решение → критика → фикс → проверка», пока не найдёт корень бага.',
    icon: Zap,
    accent: 'amber'
  },
  {
    mode: 'teamwork',
    cmd: '/teamwork',
    title: 'Команда по вехам',
    desc: 'Разделяет большой проект на этапы с отдельными ролями (разведка, правки, ревью, проверка) и отчётом по каждой вехе.',
    icon: Layers,
    accent: 'green'
  },
  {
    mode: 'plan',
    cmd: '/plan',
    title: 'Строгий план',
    desc: 'Только изучает проект и готовит подробный план работ без изменений в коде, пока вы не подтвердите запуск.',
    icon: FileCheck2,
    accent: 'muted'
  }
]

function compactPair(raw: string): { short: string; plannerFull: string; executorFull: string } {
  const parts = raw.split('→').map((s) => s.trim())
  const plannerFull = parts[0] || 'Planner'
  const executorFull = parts[1] || 'Executor'
  const shortOne = (val: string) => {
    const tail = val.includes('/') ? val.split('/').pop() || val : val
    return compactModelLabel(tail) || tail
  }
  return {
    short: `${shortOne(plannerFull)} → ${shortOne(executorFull)}`,
    plannerFull,
    executorFull
  }
}

function reviewPolicyHint(policy: MissionReviewPolicy): string {
  if (policy === 'agent_decides') {
    return 'Агент решает: спрашивает подтверждение только перед сложными или рискованными изменениями.'
  }
  if (policy === 'always_proceed') {
    return 'Всегда авто: выполняет все этапы без пауз на подтверждение.'
  }
  return 'Запрос ревью: сначала показывает план и ждёт вашего подтверждения.'
}

const PLAYGROUND_TEMPLATES = [
  'Проверить новую идею архитектуры в изолированной среде без правок основного проекта',
  'Собрать быстрый прототип и прогнать верификацию перед переносом',
  'Воспроизвести и диагностировать баг на тестовых данных'
]

export function StartMissionView({
  workspaces,
  defaultWorkspacePath,
  defaultPlayground,
  defaultReviewPolicy,
  plannerPairLabel,
  plannerModelSpec = '',
  executorModelSpec = '',
  verifierModelSpec = '',
  worktreeIsolation = true,
  zeroTokenParking = true,
  focusKey = 0,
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
  plannerModelSpec?: string
  executorModelSpec?: string
  verifierModelSpec?: string
  worktreeIsolation?: boolean
  zeroTokenParking?: boolean
  focusKey?: number
  inboxUnread: number
  busy: boolean
  onSubmit: (input: CreateMissionInput) => Promise<void>
  onOpenInbox: () => void
  onOpenEditor: () => void
  onOpenSettings: () => void
}) {
  const [goal, setGoal] = useState('')
  const [mode, setMode] = useState<MissionMode>('orchestrator')
  const [executionMode, setExecutionMode] = useState<'planning' | 'fast'>('planning')
  const [reviewPolicy, setReviewPolicy] = useState<MissionReviewPolicy>(defaultReviewPolicy)
  const [isPlayground, setIsPlayground] = useState(defaultPlayground)
  const [workspacePath, setWorkspacePath] = useState(
    defaultWorkspacePath || workspaces[0]?.path || ''
  )
  const [modelsOpen, setModelsOpen] = useState(false)
  const modelsAnchor = useRef<HTMLButtonElement>(null)
  const goalInputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setIsPlayground(defaultPlayground)
  }, [defaultPlayground, focusKey])

  useEffect(() => {
    if (defaultWorkspacePath) {
      setWorkspacePath(defaultWorkspacePath)
    } else if (!workspacePath && workspaces[0]?.path) {
      setWorkspacePath(workspaces[0].path)
    }
  }, [defaultWorkspacePath, workspaces, focusKey])

  useEffect(() => {
    setReviewPolicy(defaultReviewPolicy)
  }, [defaultReviewPolicy])

  useEffect(() => {
    if (focusKey > 0) {
      goalInputRef.current?.focus()
    }
  }, [focusKey])

  const pair = compactPair(plannerPairLabel)

  async function handleSubmit() {
    const trimmed = goal.trim()
    if (!trimmed || busy) return
    await onSubmit({
      goal: trimmed,
      mode,
      execution_mode: executionMode,
      review_policy: reviewPolicy,
      workspace_path: isPlayground ? '' : workspacePath,
      is_playground: isPlayground,
      ...(plannerModelSpec ? { planner_model: plannerModelSpec } : {}),
      ...(executorModelSpec ? { executor_model: executorModelSpec } : {}),
      ...(verifierModelSpec ? { verifier_model: verifierModelSpec } : {}),
      worktree_isolation: worktreeIsolation,
      zero_token_parking: zeroTokenParking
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
              <h1>{isPlayground ? 'Быстрый изолированный эксперимент' : 'Начать новую миссию в'}</h1>
              <div className="orch-target-switch" role="group" aria-label="Среда запуска">
                <button
                  type="button"
                  className={!isPlayground ? 'active' : ''}
                  onClick={() => setIsPlayground(false)}
                >
                  <FolderGit2 size={13} />
                  <span>Проект</span>
                </button>
                <button
                  type="button"
                  className={isPlayground ? 'active is-playground' : ''}
                  onClick={() => {
                    setIsPlayground(true)
                    goalInputRef.current?.focus()
                  }}
                >
                  <FlaskConical size={13} />
                  <span>Песочница</span>
                </button>
              </div>
              {!isPlayground && (
                <div className="orch-ws-select-wrap">
                  <Select
                    value={workspacePath}
                    onChange={setWorkspacePath}
                    label="Выбор проекта"
                    options={
                      workspaces.length === 0
                        ? [{ value: '', label: 'Текущий проект' }]
                        : workspaces.map((ws) => ({ value: ws.path, label: ws.name }))
                    }
                  />
                </div>
              )}
            </div>
          </div>

          <button type="button" className="orch-soft-btn" onClick={onOpenInbox}>
            <Inbox size={14} />
            <span>Входящие</span>
            {inboxUnread > 0 && <span className="orch-unread-inline">{inboxUnread}</span>}
          </button>
        </div>

        {isPlayground && (
          <div className="orch-playground-banner">
            <div className="orch-playground-banner-info">
              <FlaskConical size={15} />
              <div>
                <strong>Изолированная песочница (Playground)</strong>
                <span>
                  Создаёт отдельный временный каталог без изменений в основном проекте. Удачный результат можно перенести в проект одной кнопкой.
                </span>
              </div>
            </div>
            <div className="orch-playground-chips">
              {PLAYGROUND_TEMPLATES.map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  className="orch-playground-chip"
                  onClick={() => {
                    setGoal(tpl)
                    goalInputRef.current?.focus()
                  }}
                >
                  {tpl}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="orch-composer-hero">
          <textarea
            ref={goalInputRef}
            className="orch-composer-textarea"
            rows={4}
            value={goal}
            placeholder={
              isPlayground
                ? 'Опишите идею или эксперимент для изолированной песочницы...'
                : 'Опишите задачу обычными словами — оркестратор сам подберёт стратегию. Или укажите /swarm, /boost, /teamwork, /plan...'
            }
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
                title={
                  executionMode === 'planning'
                    ? 'Планирование: сначала строит план и согласует шаги'
                    : 'Быстрый: сразу приступает к выполнению'
                }
              >
                <span>{executionMode === 'planning' ? 'Планирование' : 'Быстрый'}</span>
              </button>

              <button
                ref={modelsAnchor}
                type="button"
                className="orch-pill-btn is-accent orch-models-pill"
                onClick={() => setModelsOpen((v) => !v)}
                aria-haspopup="dialog"
                aria-expanded={modelsOpen}
                title={plannerPairLabel}
              >
                <Sparkles size={12} />
                <span className="orch-models-pill-text">{pair.short}</span>
              </button>

              {modelsOpen && (
                <Popover
                  anchor={modelsAnchor}
                  close={() => setModelsOpen(false)}
                  width={310}
                  label="Модели оркестратора"
                >
                  <div className="orch-models-popover">
                    <div className="orch-models-pop-title">Модели оркестратора</div>
                    <div className="orch-models-pop-row">
                      <span>Планировщик</span>
                      <strong title={pair.plannerFull}>{pair.plannerFull}</strong>
                    </div>
                    <div className="orch-models-pop-row">
                      <span>Исполнитель</span>
                      <strong title={pair.executorFull}>{pair.executorFull}</strong>
                    </div>
                    <p className="orch-models-pop-note">
                      Планировщик проектирует решение и проверяет итог, исполнитель вносит правки и запускает команды.
                    </p>
                    <button
                      type="button"
                      className="orch-models-pop-settings"
                      onClick={() => {
                        setModelsOpen(false)
                        onOpenSettings()
                      }}
                    >
                      <Settings2 size={13} />
                      <span>Изменить модели в настройках</span>
                    </button>
                  </div>
                </Popover>
              )}

              <button
                type="button"
                className="orch-pill-btn"
                onClick={() => setReviewPolicy((p) => nextReviewPolicy(p))}
                title={reviewPolicyHint(reviewPolicy)}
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
            <span>Вернуться в чат (Ctrl+E)</span>
          </button>
          <button
            type="button"
            className={`orch-link-btn ${isPlayground ? 'active' : ''}`}
            onClick={() => setIsPlayground((v) => !v)}
            title="Эксперимент без изменений в основном воркспейсе"
          >
            <FlaskConical size={13} />
            <span>{isPlayground ? 'Вернуться в воркспейс' : 'Использовать Песочницу'}</span>
          </button>
        </div>

        <button
          type="button"
          className={`orch-auto-preset-card ${mode === 'orchestrator' ? 'selected' : ''}`}
          onClick={() => setMode('orchestrator')}
        >
          <div className="orch-preset-head">
            <span className="orch-preset-icon tone-accent">
              <Wand2 size={15} />
            </span>
            <span className="orch-preset-cmd">Авто</span>
            <span className="orch-preset-title">ИИ сам выбирает стратегию</span>
            <span className="orch-auto-preset-badge">Рекомендуется</span>
          </div>
          <p className="orch-preset-desc">
            Оркестратор сам оценивает сложность задачи: выполнит напрямую, построит пошаговый план или запустит нескольких агентов параллельно.
          </p>
        </button>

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
