import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  History,
  LoaderCircle,
  MessageSquare,
  Play,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  TriangleAlert
} from 'lucide-react'
import type {
  BlackboardEntry,
  CustomAgent,
  CustomAgentRun,
  UpdateCustomAgentInput
} from '../../../../shared/customAgents'
import {
  agentRoleLabel,
  agentStatusMeta,
  formatDuration,
  formatTimestamp,
  isActiveRunStatus,
  runStatusMeta,
  triggerLabel
} from '../customAgents/presentation'
import { describeSchedule } from './chainHelpers'

type InspectorSubTab = 'live' | 'history' | 'config'

export function AgentLiveWorkspace({
  agent,
  runs,
  blackboard,
  preferredChainId = '',
  workflowName = '',
  active = true,
  onRunAgent,
  onCancelRun,
  onPostBlackboard,
  onOpenSettings,
  onUpdateAgent
}: {
  agent: CustomAgent | null
  runs: CustomAgentRun[]
  blackboard: BlackboardEntry[]
  preferredChainId?: string
  workflowName?: string
  active?: boolean
  onRunAgent: (agentId: string, prompt: string, chainId?: string) => Promise<unknown>
  onCancelRun: (agentId: string, runId: string) => Promise<unknown>
  onPostBlackboard?: (chainId: string, toAgentId: string, payload: string) => Promise<unknown>
  onOpenSettings?: (agentId: string) => void
  onUpdateAgent?: (agentId: string, patch: UpdateCustomAgentInput) => Promise<unknown>
}) {
  const [subTab, setSubTab] = useState<InspectorSubTab>('live')
  const [selectedRunId, setSelectedRunId] = useState('')
  const [promptInput, setPromptInput] = useState('')
  const [sending, setSending] = useState(false)
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))
  const feedEndRef = useRef<HTMLDivElement>(null)

  const agentRuns = useMemo(() => {
    if (!agent) return []
    return runs
      .filter((r) => r.agent_id === agent.id)
      .slice()
      .sort((a, b) => b.started_at - a.started_at)
  }, [agent, runs])

  const defaultRun = useMemo(() => {
    if (agentRuns.length === 0) return null
    const active = agentRuns.find((r) => isActiveRunStatus(r.status))
    if (active) return active
    if (preferredChainId) {
      const inChain = agentRuns.find((r) => r.chain_id === preferredChainId)
      if (inChain) return inChain
    }
    return agentRuns[0]
  }, [agentRuns, preferredChainId])

  useEffect(() => {
    setSelectedRunId('')
    setSubTab('live')
  }, [agent?.id])

  const activeRun =
    (selectedRunId ? agentRuns.find((r) => r.id === selectedRunId) : null) || defaultRun

  const isRunning = activeRun ? isActiveRunStatus(activeRun.status) : false

  useEffect(() => {
    if (!isRunning || !active) return
    const timer = window.setInterval(() => {
      if (document.hidden) return
      setNowSec(Math.floor(Date.now() / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [active, isRunning])

  useEffect(() => {
    if (subTab === 'live') {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [activeRun?.steps?.length, activeRun?.output_text, subTab])

  const relatedBoard = useMemo(() => {
    if (!agent) return []
    const targetChain = activeRun?.chain_id || preferredChainId
    return blackboard
      .filter(
        (b) =>
          (!targetChain || b.chain_id === targetChain) &&
          (b.from_agent_id === agent.id ||
            b.to_agent_id === agent.id ||
            b.from_agent_name === agent.name ||
            b.payload.includes(`@${agent.slug}`))
      )
      .slice()
      .sort((a, b) => a.created_at - b.created_at)
  }, [agent, activeRun?.chain_id, preferredChainId, blackboard])

  if (!agent) {
    return (
      <div className="ah-agent-empty">
        <Bot size={26} />
        <h3>Выберите агента</h3>
        <p>Нажмите на любого агента слева или на этап цепочки, чтобы посмотреть ход работы и написать ему.</p>
      </div>
    )
  }

  const aStatus = agentStatusMeta(agent.status)
  const rStatus = activeRun ? runStatusMeta(activeRun.status) : null

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = promptInput.trim()
    if (!text || sending) return
    setSending(true)
    try {
      if (isRunning && activeRun && onPostBlackboard) {
        await onPostBlackboard(activeRun.chain_id, agent.id, text)
      } else {
        await onRunAgent(agent.id, text, preferredChainId || activeRun?.chain_id || undefined)
      }
      setPromptInput('')
      setSubTab('live')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="ah-agent-ws">
      <header className="ah-agent-ws-head">
        <div className="ah-agent-ws-title">
          <span className={`ah-agent-avatar role-${agent.role}`}>
            <Bot size={16} />
          </span>
          <div className="ah-agent-ws-meta">
            <div className="ah-agent-ws-name-row">
              <strong>{agent.name}</strong>
              <span className="ah-slug-pill">@{agent.slug}</span>
              <span className={`ah-status-tag ${aStatus.tone}`}>{aStatus.label}</span>
            </div>
            <div className="ah-agent-ws-sub">
              <span>{agentRoleLabel(agent.role)}</span>
              {workflowName && <span>· Цепь: {workflowName}</span>}
              <span>· {describeSchedule(agent)}</span>
            </div>
          </div>
        </div>

        <div className="ah-agent-ws-actions">
          {isRunning && activeRun ? (
            <button
              type="button"
              className="ah-btn-danger"
              onClick={() => void onCancelRun(agent.id, activeRun.id)}
            >
              <Square size={12} />
              <span>Остановить</span>
            </button>
          ) : (
            <button
              type="button"
              className="ah-btn-primary"
              disabled={sending}
              onClick={() => void onRunAgent(agent.id, promptInput.trim() || '')}
            >
              <Play size={12} />
              <span>Запустить</span>
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="ah-btn-soft"
              onClick={() => onOpenSettings(agent.id)}
            >
              <SlidersHorizontal size={13} />
              <span>Параметры</span>
            </button>
          )}
        </div>
      </header>

      <div className="ah-agent-ws-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'live'}
          className={`ah-subtab ${subTab === 'live' ? 'active' : ''}`}
          onClick={() => setSubTab('live')}
        >
          <Activity size={13} />
          <span>Живой ход и чат</span>
          {isRunning && <span className="ah-live-dot" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'history'}
          className={`ah-subtab ${subTab === 'history' ? 'active' : ''}`}
          onClick={() => setSubTab('history')}
        >
          <History size={13} />
          <span>Запуски ({agentRuns.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'config'}
          className={`ah-subtab ${subTab === 'config' ? 'active' : ''}`}
          onClick={() => setSubTab('config')}
        >
          <Settings2 size={13} />
          <span>Роль и промпт</span>
        </button>
      </div>

      {subTab === 'live' && (
        <div className="ah-agent-ws-body">
          <div className="ah-live-feed">
            {activeRun ? (
              <>
                <div className={`ah-run-summary ${rStatus?.tone || ''}`}>
                  <div className="ah-run-summary-top">
                    <span className={`ah-run-badge ${rStatus?.tone || ''}`}>
                      {isRunning && <LoaderCircle size={12} className="ca-spin" />}
                      <span>{rStatus?.label || activeRun.status}</span>
                    </span>
                    <span className="ah-chip-muted">Попытка #{activeRun.attempt || 1}</span>
                    <span className="ah-chip-muted">
                      <Clock size={11} />
                      {formatDuration(
                        activeRun.started_at,
                        activeRun.finished_at || (isRunning ? nowSec : 0)
                      )}
                    </span>
                  </div>
                  {(activeRun.resolved_model || activeRun.auto_model_reason) && (
                    <div className="ah-run-model-row">
                      <Cpu size={12} />
                      <code>
                        {activeRun.resolved_provider
                          ? `${activeRun.resolved_provider}/${activeRun.resolved_model}`
                          : activeRun.resolved_model || 'auto'}
                      </code>
                      {activeRun.resolved_reasoning && (
                        <span className="ah-chip-muted">{activeRun.resolved_reasoning}</span>
                      )}
                    </div>
                  )}
                  {activeRun.auto_model_reason && (
                    <p className="ah-run-reason">{activeRun.auto_model_reason}</p>
                  )}
                </div>

                {activeRun.input_prompt && (
                  <div className="ah-msg-bubble is-user">
                    <div className="ah-msg-label">Задача агенту</div>
                    <div className="ah-msg-text">{activeRun.input_prompt}</div>
                  </div>
                )}

                <div className="ah-steps-block">
                  <div className="ah-section-caption">
                    <span>Действия и шаги ({activeRun.steps?.length || 0})</span>
                    {activeRun.started_at > 0 && (
                      <span>Старт: {formatTimestamp(activeRun.started_at)}</span>
                    )}
                  </div>
                  {activeRun.steps && activeRun.steps.length > 0 ? (
                    <div className="ah-steps-list">
                      {activeRun.steps.map((step, idx) => (
                        <div
                          key={`${step.timestamp}-${idx}`}
                          className={`ah-step-item is-${step.status || 'ok'}`}
                        >
                          <span className="ah-step-kind">{step.kind || 'step'}</span>
                          <div className="ah-step-main">
                            <strong>{step.title}</strong>
                            {step.detail && <p>{step.detail}</p>}
                          </div>
                          <span className="ah-step-time">{formatTimestamp(step.timestamp)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="ah-steps-empty">
                      {isRunning
                        ? 'Агент выполняет задачу, ожидаем следующие шаги…'
                        : 'Пошаговый лог не зафиксирован'}
                    </div>
                  )}
                </div>

                {activeRun.verifier_verdict && (
                  <div
                    className={`ah-verdict-box ${
                      activeRun.verifier_verdict === 'PASS' ? 'pass' : 'fail'
                    }`}
                  >
                    <div className="ah-verdict-head">
                      <ShieldCheck size={14} />
                      <strong>Проверка: {activeRun.verifier_verdict}</strong>
                    </div>
                    {activeRun.verifier_feedback && <p>{activeRun.verifier_feedback}</p>}
                  </div>
                )}

                {activeRun.error && (
                  <div className="ah-error-box">
                    <TriangleAlert size={14} />
                    <div>
                      <strong>Ошибка выполнения</strong>
                      <p>{activeRun.error}</p>
                    </div>
                  </div>
                )}

                {activeRun.output_text && (
                  <div className="ah-msg-bubble is-agent">
                    <div className="ah-msg-label">
                      <CheckCircle2 size={12} />
                      <span>Ответ агента</span>
                    </div>
                    <pre className="ah-msg-pre">{activeRun.output_text}</pre>
                  </div>
                )}
              </>
            ) : (
              <div className="ah-no-runs-box">
                <Bot size={22} />
                <p>
                  Агент «{agent.name}» ещё не запускался. Напишите ему задачу ниже или нажмите «Запустить».
                </p>
              </div>
            )}

            {relatedBoard.length > 0 && (
              <div className="ah-board-block">
                <div className="ah-section-caption">
                  <span>
                    <MessageSquare size={12} /> Сообщения и передача контекста ({relatedBoard.length})
                  </span>
                </div>
                <div className="ah-board-list">
                  {relatedBoard.map((entry) => (
                    <div key={entry.id} className="ah-board-card">
                      <div className="ah-board-head">
                        <strong>{entry.from_agent_name || entry.from_agent_id}</strong>
                        <span className="ah-board-topic">{entry.topic}</span>
                        <span>{formatTimestamp(entry.created_at)}</span>
                      </div>
                      <p>{entry.payload}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div ref={feedEndRef} />
          </div>

          <form className="ah-agent-composer" onSubmit={(e) => void handleSend(e)}>
            <input
              type="text"
              className="ah-agent-input"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder={
                isRunning
                  ? `Написать сообщение работающему @${agent.slug}…`
                  : `Поставить задачу и запустить @${agent.slug}…`
              }
            />
            <button
              type="submit"
              className="ah-send-btn"
              disabled={sending || !promptInput.trim()}
              title={isRunning ? 'Отправить на доску' : 'Запустить агента с задачей'}
            >
              <Send size={14} />
              <span>{isRunning ? 'Отправить' : 'Запустить'}</span>
            </button>
          </form>
        </div>
      )}

      {subTab === 'history' && (
        <div className="ah-history-list">
          {agentRuns.length === 0 ? (
            <div className="ah-no-runs-box">
              <p>История запусков пока пуста.</p>
            </div>
          ) : (
            agentRuns.map((run) => {
              const st = runStatusMeta(run.status)
              return (
                <button
                  type="button"
                  key={run.id}
                  className={`ah-history-row ${activeRun?.id === run.id ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedRunId(run.id)
                    setSubTab('live')
                  }}
                >
                  <span className={`ah-run-badge ${st.tone}`}>{st.label}</span>
                  <span className="ah-history-prompt">
                    {run.input_prompt || run.trigger_reason || 'Запуск по расписанию'}
                  </span>
                  <span className="ah-history-meta">
                    {run.steps?.length || 0} шаг. · {formatTimestamp(run.started_at)}
                  </span>
                </button>
              )
            })
          )}
        </div>
      )}

      {subTab === 'config' && (
        <div className="ah-config-summary">
          <div className="ah-config-row">
            <span>Статус в системе</span>
            {onUpdateAgent ? (
              <button
                type="button"
                className={`ah-power-pill ${agent.enabled ? 'is-on' : 'is-off'}`}
                onClick={() => void onUpdateAgent(agent.id, { enabled: !agent.enabled })}
              >
                {agent.enabled ? 'Включён' : 'На паузе'}
              </button>
            ) : (
              <strong>{agent.enabled ? 'Включён' : 'На паузе'}</strong>
            )}
          </div>
          <div className="ah-config-row">
            <span>Триггер запуска</span>
            <strong>{triggerLabel(agent)}</strong>
          </div>
          <div className="ah-config-row">
            <span>Модель</span>
            <strong>
              {agent.model_mode === 'manual' && agent.model_id
                ? `${agent.provider_id}/${agent.model_id}`
                : 'Автоподбор по задаче'}
            </strong>
          </div>
          {agent.description && (
            <div className="ah-config-block">
              <div className="ah-section-caption">Описание</div>
              <p>{agent.description}</p>
            </div>
          )}
          <div className="ah-config-block">
            <div className="ah-section-caption">Системная инструкция</div>
            <pre className="ah-msg-pre">{agent.system_prompt || 'Не задана'}</pre>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              className="ah-btn-primary"
              onClick={() => onOpenSettings(agent.id)}
            >
              <SlidersHorizontal size={13} />
              <span>Открыть полный редактор агента</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
