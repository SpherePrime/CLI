import { useContext, useState } from 'react'
import { AgentModelCatalog, agentModelName } from '../customAgents/modelLabels'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Compass,
  FileText,
  Hexagon,
  History,
  MessageSquare,
  PanelRight,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Zap
} from 'lucide-react'
import type { MissionCheckpoint, MissionDetail } from '../../../../shared/customAgents'
import {
  formatShortTime,
  memberStatusLabel,
  missionModeLabel,
  missionModeShort,
  missionStatusLabel,
  missionStatusTone,
  reviewPolicyLabel
} from './orchestratorFormat'

export function MissionWorkspace({
  detail,
  busy,
  sideOpen,
  plannerPairLabel,
  defaultWorkspacePath,
  onToggleSide,
  onOpenSideSwarm,
  onInspectMember,
  onOpenSideArtifacts,
  onApprove,
  onRequestChanges,
  onSendMessage,
  onCancel,
  onDelete,
  onRestoreCheckpoint,
  onPromotePlayground,
  onOpenSettings
}: {
  detail: MissionDetail
  busy: boolean
  sideOpen: boolean
  plannerPairLabel: string
  defaultWorkspacePath: string
  onToggleSide: () => void
  onOpenSideSwarm: (tab: 'overview' | 'board' | 'members' | 'graph') => void
  onInspectMember?: (slug: string) => void
  onOpenSideArtifacts: (tab: 'plan' | 'tasks' | 'diff' | 'walkthrough') => void
  onApprove: (note?: string) => Promise<void>
  onRequestChanges: (feedback?: string) => Promise<void>
  onSendMessage: (body: string) => Promise<void>
  onCancel: () => Promise<void>
  onDelete: () => Promise<void>
  onRestoreCheckpoint: (seq: number) => Promise<void>
  onPromotePlayground: (workspacePath: string) => Promise<void>
  onOpenSettings: () => void
}) {
  const models = useContext(AgentModelCatalog)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [inspectCheckpoint, setInspectCheckpoint] = useState<MissionCheckpoint | null>(null)

  const { mission, artifacts, comments, checkpoints, blackboard } = detail
  const planArtifact = artifacts.find((a) => a.kind === 'plan')
  const walkthroughArtifact = artifacts.find(
    (a) => a.kind === 'walkthrough' || a.kind === 'verification'
  )
  const openComments = comments.filter((c) => c.status === 'open').length
  const statusTone = missionStatusTone(mission.status)
  const isRunning =
    mission.status === 'planning' ||
    mission.status === 'executing' ||
    mission.status === 'verifying'

  async function handleSend() {
    const trimmed = input.trim()
    if (!trimmed || sending) return
    setSending(true)
    try {
      await onSendMessage(trimmed)
      setInput('')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="orch-mission-view">
      <header className="orch-mission-header">
        <div className="orch-mission-head-left">
          <span className={`orch-status-dot tone-${statusTone}`} />
          <h2 className="orch-mission-title" title={mission.title}>
            {mission.title}
          </h2>
          <span className="orch-mode-pill" title={missionModeLabel(mission.mode)}>
            <Sparkles size={11} />
            <span>{missionModeShort(mission.mode)}</span>
          </span>
        </div>

        <div className="orch-mission-head-actions">
          {mission.is_playground && defaultWorkspacePath && (
            <button
              type="button"
              className="orch-soft-btn"
              onClick={() => void onPromotePlayground(defaultWorkspacePath)}
              title="Перенести эксперимент в текущий проект"
            >
              <ArrowUpRight size={13} />
              <span>В проект</span>
            </button>
          )}
          <span className="orch-policy-chip" title="Политика ревью артефактов">
            <ShieldCheck size={12} />
            <span>{reviewPolicyLabel(mission.review_policy)}</span>
          </span>
          {isRunning && (
            <button
              type="button"
              className="orch-danger-ghost-btn"
              onClick={() => void onCancel()}
              title="Остановить миссию"
              aria-label="Остановить миссию"
            >
              <Square size={13} />
            </button>
          )}
          <button
            type="button"
            className="orch-ghost-btn"
            onClick={() => void onDelete()}
            title="Удалить миссию"
            aria-label="Удалить миссию"
          >
            <Trash2 size={14} />
          </button>
          <button
            type="button"
            className={`orch-ghost-btn ${sideOpen ? 'is-active' : ''}`}
            onClick={onToggleSide}
            title="Открыть / скрыть панель Роя и Артефактов (Alt+S)"
            aria-label="Панель Роя и Артефактов"
          >
            <PanelRight size={15} />
          </button>
        </div>
      </header>

      <div className="orch-checkpoint-strip" aria-label="Чекпоинты StateGraph">
        <span className="orch-cp-strip-label">
          <History size={12} />
          <span>Чекпоинты</span>
        </span>
        {checkpoints.length === 0 ? (
          <span className="orch-cp-empty">Инициализация графа...</span>
        ) : (
          checkpoints.map((cp, idx) => {
            const isCurrent = cp.seq === mission.current_checkpoint_seq
            const isInspected = inspectCheckpoint?.seq === cp.seq
            return (
              <div key={cp.id} className="orch-cp-node-wrap">
                {idx > 0 && <span className="orch-cp-arrow">→</span>}
                <button
                  type="button"
                  className={`orch-cp-pill ${isCurrent ? 'current' : ''} ${isInspected ? 'inspected' : ''}`}
                  onClick={() =>
                    setInspectCheckpoint((prev) => (prev?.seq === cp.seq ? null : cp))
                  }
                >
                  <span>#{cp.seq}</span>
                  <span>{cp.node_name}</span>
                </button>
              </div>
            )
          })
        )}
      </div>

      {inspectCheckpoint && (
        <div className="orch-cp-drawer">
          <div className="orch-cp-drawer-info">
            <strong>
              Чекпоинт #{inspectCheckpoint.seq} · {inspectCheckpoint.node_name}
            </strong>
            <span>
              {inspectCheckpoint.summary} · {formatShortTime(inspectCheckpoint.created_at)}
            </span>
          </div>
          <div className="orch-cp-drawer-actions">
            <button
              type="button"
              className="orch-soft-btn"
              onClick={() => setInspectCheckpoint(null)}
            >
              Закрыть
            </button>
            <button
              type="button"
              className="orch-primary-btn"
              disabled={busy}
              onClick={async () => {
                await onRestoreCheckpoint(inspectCheckpoint.seq)
                setInspectCheckpoint(null)
              }}
            >
              <RotateCcw size={12} />
              <span>Откатиться к #{inspectCheckpoint.seq}</span>
            </button>
          </div>
        </div>
      )}

      <div className="orch-mission-stream">
        <div className="orch-goal-bubble">
          <span className="orch-goal-cmd">{missionModeShort(mission.mode)}</span>
          <p>{mission.goal}</p>
        </div>

        {mission.status === 'awaiting_review' && (
          <div className="orch-interrupt-banner">
            <div className="orch-interrupt-head">
              <ShieldAlert size={17} />
              <div>
                <strong>Пауза ревью (Interrupt Gate)</strong>
                <span>
                  {mission.summary ||
                    'Планировщик подготовил Implementation Plan и ждёт вашего подтверждения или inline-комментариев.'}
                </span>
              </div>
            </div>
            <div className="orch-interrupt-actions">
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onOpenSideArtifacts('plan')}
              >
                <FileText size={13} />
                <span>Ревью плана {openComments > 0 ? `(${openComments})` : ''}</span>
              </button>
              {openComments > 0 && (
                <button
                  type="button"
                  className="orch-soft-btn"
                  disabled={busy}
                  onClick={() => void onRequestChanges()}
                >
                  Пересобрать с правками ({openComments})
                </button>
              )}
              <button
                type="button"
                className="orch-approve-btn"
                disabled={busy}
                onClick={() => void onApprove()}
              >
                <Check size={14} />
                <span>Одобрить и запустить</span>
              </button>
            </div>
          </div>
        )}

        <section className="orch-phase-section">
          <div className="orch-phase-chip is-plan">
            <Compass size={13} />
            <span>Планировщик · Read-Only</span>
            <span className="orch-phase-model">{agentModelName(models, mission.planner_model)}</span>
          </div>

          <div className="orch-surface-card">
            <div className="orch-surface-card-head">
              <div className="orch-surface-title">
                <FileText size={14} />
                <strong>{planArtifact?.title || 'План реализации (Implementation Plan)'}</strong>
              </div>
              <span className={`orch-status-badge tone-${planArtifact?.status === 'approved' ? 'green' : 'amber'}`}>
                {planArtifact?.status === 'approved' ? 'Одобрено' : 'На ревью'}
              </span>
            </div>

            {planArtifact ? (
              <div className="orch-plan-preview">
                {(planArtifact.sections || []).slice(0, 4).map((sec) => (
                  <div key={sec.id} className="orch-plan-row">
                    <span className={`orch-plan-dot ${mission.status === 'completed' ? 'done' : ''}`} />
                    <div className="orch-plan-row-text">
                      <strong>{sec.title}</strong>
                      <span>{sec.body}</span>
                    </div>
                    {sec.owner && <span className="orch-owner-tag">{sec.owner}</span>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="orch-card-muted">Идёт чтение кодовой базы и декомпозиция задачи...</p>
            )}

            <div className="orch-surface-card-foot">
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onOpenSideArtifacts('plan')}
              >
                <MessageSquare size={12} />
                <span>
                  Inline-комментарии {comments.length > 0 ? `(${comments.length})` : ''}
                </span>
              </button>
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onOpenSideArtifacts('tasks')}
              >
                Список задач
              </button>
            </div>
          </div>
        </section>

        {mission.escalations > 0 && (
          <div className="orch-escalation-card">
            <AlertTriangle size={15} />
            <div>
              <strong>Авто-эскалация к Планировщику ({mission.escalations})</strong>
              <span>
                Исполнитель столкнулся с блокером — управление автоматически возвращалось
                Планировщику для корректировки шага.
              </span>
            </div>
          </div>
        )}

        <section className="orch-phase-section">
          <div className="orch-phase-chip is-execute">
            <Zap size={13} />
            <span>
              {mission.mode === 'swarm' ? 'Рой · Fan-out / Fan-in' : 'Исполнение'}
            </span>
            <span className="orch-phase-model">
              {agentModelName(models, mission.executor_model)} · {missionStatusLabel(mission.status)}
            </span>
          </div>

          <div className="orch-surface-card">
            <div className="orch-surface-card-head">
              <div className="orch-surface-title">
                <Hexagon size={14} />
                <strong>Участники и живой статус роя</strong>
              </div>
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onOpenSideSwarm('graph')}
              >
                Открыть Улей (Hive)
              </button>
            </div>

            <div className="orch-member-chips">
              {(mission.members || []).map((member) => (
                <button
                  type="button"
                  key={member.id}
                  className={`orch-member-chip is-${member.status}`}
                  title={`${member.name} · ${memberStatusLabel(member.status)}`}
                  onClick={() => {
                    if (onInspectMember) onInspectMember(member.slug)
                    else onOpenSideSwarm('members')
                  }}
                >
                  <span className="orch-chip-dot" />
                  <span className="orch-mono-strong">{member.name}</span>
                  <span className="orch-chip-status">{memberStatusLabel(member.status)}</span>
                </button>
              ))}
            </div>

            {blackboard.length > 0 && (
              <div className="orch-board-preview">
                {blackboard.slice(-3).map((entry) => (
                  <div key={entry.id} className="orch-board-preview-line">
                    <span className="orch-mono-strong">{entry.from_agent_name}:</span>
                    <span>{entry.payload}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="orch-surface-card-foot">
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onOpenSideSwarm('board')}
              >
                Открыть Доску ({blackboard.length})
              </button>
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onOpenSideSwarm('members')}
              >
                Написать воркеру лично
              </button>
            </div>
          </div>
        </section>

        {walkthroughArtifact && (
          <section className="orch-phase-section">
            <div className="orch-phase-chip is-verify">
              <CheckCircle2 size={13} />
              <span>Верификация и Walkthrough</span>
              <span className="orch-phase-model">{agentModelName(models, mission.verifier_model)}</span>
            </div>

            <div className="orch-surface-card is-success">
              <div className="orch-surface-card-head">
                <div className="orch-surface-title">
                  <Sparkles size={14} />
                  <strong>{walkthroughArtifact.title}</strong>
                </div>
                <span className="orch-status-badge tone-green">VERDICT: PASS</span>
              </div>
              <p className="orch-card-body">{mission.summary || walkthroughArtifact.content.slice(0, 280)}</p>
              <div className="orch-surface-card-foot">
                <button
                  type="button"
                  className="orch-soft-btn"
                  onClick={() => onOpenSideArtifacts('walkthrough')}
                >
                  Открыть полный Walkthrough
                </button>
              </div>
            </div>
          </section>
        )}

        {mission.last_error && (
          <div className="orch-error-card">
            <AlertTriangle size={15} />
            <span>{mission.last_error}</span>
          </div>
        )}
      </div>

      <footer className="orch-mission-composer">
        <div className="orch-composer-box">
          <textarea
            className="orch-composer-input"
            rows={1}
            value={input}
            placeholder="Напишите на доску роя или укажите @worker-ui чтобы направить воркера..."
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void handleSend()
              }
            }}
          />
          <div className="orch-composer-row">
            <div className="orch-composer-left">
              <button
                type="button"
                className="orch-pill-btn orch-models-pill is-accent"
                title={plannerPairLabel}
                onClick={onOpenSettings}
              >
                <Sparkles size={12} />
                <span className="orch-models-pill-text">{plannerPairLabel}</span>
              </button>
              {(mission.members || [])
                .filter((m) => m.role === 'worker')
                .slice(0, 3)
                .map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    className="orch-mention-pill"
                    title={`@${m.slug}`}
                    onClick={() => setInput((prev) => `@${m.slug} ${prev}`.trimStart())}
                  >
                    @{m.slug}
                  </button>
                ))}
            </div>
            <button
              type="button"
              className="orch-send-icon-btn"
              disabled={!input.trim() || sending}
              onClick={() => void handleSend()}
              aria-label="Отправить сообщение"
            >
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </footer>
    </div>
  )
}
