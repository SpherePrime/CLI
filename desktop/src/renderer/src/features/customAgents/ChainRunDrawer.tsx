import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  LoaderCircle,
  MessageSquare,
  Play,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  TriangleAlert,
  X
} from 'lucide-react'
import type {
  BlackboardEntry,
  CustomAgent,
  CustomAgentRun
} from '../../../../shared/customAgents'
import { useI18n } from '../../i18n'
import {
  agentRoleLabel,
  formatDuration,
  formatTimestamp,
  isActiveRunStatus,
  runStatusMeta
} from './presentation'

export function ChainRunDrawer({
  agent,
  run,
  chainRuns,
  blackboard,
  onSelectAgent,
  onRunAgent,
  onCancelRun,
  onConfigureAgent,
  onClose
}: {
  agent: CustomAgent
  run: CustomAgentRun | null
  chainRuns: CustomAgentRun[]
  blackboard: BlackboardEntry[]
  onSelectAgent: (agentId: string) => void
  onRunAgent: (agentId: string) => void
  onCancelRun: (agentId: string, runId: string) => void
  onConfigureAgent: (agentId: string) => void
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const stepsEndRef = useRef<HTMLDivElement>(null)
  const [tick, setTick] = useState(() => Math.floor(Date.now() / 1000))

  const isRunning = Boolean(run && isActiveRunStatus(run.status))

  useEffect(() => {
    if (!isRunning) return
    setTick(Math.floor(Date.now() / 1000))
    const timer = window.setInterval(() => {
      setTick(Math.floor(Date.now() / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isRunning])

  useEffect(() => {
    if (isRunning && stepsEndRef.current) {
      stepsEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [isRunning, run?.steps?.length])

  const relatedBoard = useMemo(() => {
    const chainId = run?.chain_id
    return blackboard
      .filter(
        (b) =>
          (!chainId || b.chain_id === chainId) &&
          (b.from_agent_id === agent.id ||
            b.to_agent_id === agent.id ||
            b.from_agent_id === agent.slug ||
            b.to_agent_id === agent.slug)
      )
      .slice(0, 8)
  }, [blackboard, run?.chain_id, agent.id, agent.slug])

  const statusMeta = run ? runStatusMeta(run.status) : null
  const liveDuration = run
    ? formatDuration(run.started_at, run.finished_at || (isRunning ? tick : 0), t)
    : ''

  return (
    <aside className="ca-live-drawer" aria-label={t('Ход выполнения агента')}>
      <header className="ca-live-drawer-head">
        <div className="ca-live-drawer-title">
          <span className={`ca-wf-role-icon role-${agent.role}`}>
            {agent.role === 'orchestrator' ? (
              <Sparkles size={14} />
            ) : agent.role === 'verifier' ? (
              <ShieldCheck size={14} />
            ) : (
              <Bot size={14} />
            )}
          </span>
          <div className="ca-live-drawer-copy">
            <strong>{agent.name}</strong>
            <span>
              @{agent.slug} · {t(agentRoleLabel(agent.role))}
            </span>
          </div>
        </div>
        <div className="ca-live-drawer-head-actions">
          <button
            type="button"
            className="ca-mini-btn"
            onClick={() => onConfigureAgent(agent.id)}
            title={t('Открыть настройки агента')}
          >
            <Settings2 size={12} />
            <span>{t('Параметры')}</span>
          </button>
          <button
            type="button"
            className="icon small"
            aria-label={t('Закрыть')}
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </header>

      {chainRuns.length > 1 && (
        <div className="ca-live-chain-pills">
          {chainRuns.map((item) => {
            const meta = runStatusMeta(item.status)
            const active = item.agent_id === agent.id
            return (
              <button
                key={item.id}
                type="button"
                className={`ca-live-chain-pill ${active ? 'active' : ''} tone-${meta.tone}`}
                onClick={() => onSelectAgent(item.agent_id)}
              >
                <span className="ca-status-dot" />
                <span>{item.agent_name || item.agent_id}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="ca-live-drawer-body">
        {!run ? (
          <div className="ca-empty-card">
            <Activity size={20} />
            <p>
              {t(
                'Этот агент ещё не запускался в текущей цепочке. Запустите всю цепь или только этого агента.'
              )}
            </p>
            <button
              type="button"
              className="primary ca-mini-btn"
              onClick={() => onRunAgent(agent.id)}
            >
              <Play size={12} />
              <span>{t('Запустить агента')}</span>
            </button>
          </div>
        ) : (
          <>
            <div className="ca-live-status-card">
              <div className="ca-live-status-row">
                {statusMeta && (
                  <span className={`ca-status-badge tone-${statusMeta.tone}`}>
                    {isRunning ? (
                      <LoaderCircle size={11} className="spin" />
                    ) : (
                      <span className="ca-status-dot" />
                    )}
                    <span>{t(statusMeta.label)}</span>
                  </span>
                )}
                <span className="ca-chip ca-chip-muted">
                  {t('Попытка #{count}', { count: run.attempt || 1 })}
                </span>
                {liveDuration && (
                  <span className="ca-live-time">
                    <Clock size={11} />
                    <span>{liveDuration}</span>
                  </span>
                )}
              </div>

              {(run.resolved_model || run.auto_model_reason) && (
                <div className="ca-live-model-row">
                  {run.resolved_model && (
                    <code>
                      {run.resolved_provider
                        ? `${run.resolved_provider}/${run.resolved_model}`
                        : run.resolved_model}
                    </code>
                  )}
                  {run.resolved_reasoning && (
                    <span className="ca-chip ca-chip-muted">{run.resolved_reasoning}</span>
                  )}
                </div>
              )}
              {run.auto_model_reason && (
                <p className="ca-live-reason">{run.auto_model_reason}</p>
              )}

              <div className="ca-live-run-actions">
                {isRunning ? (
                  <button
                    type="button"
                    className="danger ca-mini-btn"
                    onClick={() => onCancelRun(agent.id, run.id)}
                  >
                    <Square size={12} />
                    <span>{t('Остановить')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ca-mini-btn"
                    onClick={() => onRunAgent(agent.id)}
                  >
                    <Play size={12} />
                    <span>{t('Перезапустить узел')}</span>
                  </button>
                )}
              </div>
            </div>

            {run.input_prompt && (
              <div className="ca-block">
                <span className="ca-block-label">{t('Задание узлу')}</span>
                <p className="ca-prompt-preview">{run.input_prompt}</p>
              </div>
            )}

            <div className="ca-block">
              <span className="ca-block-label">
                {t('Действия и шаги ({count})', { count: run.steps?.length || 0 })}
              </span>
              {!run.steps || run.steps.length === 0 ? (
                <div className="ca-live-empty-steps">
                  {isRunning ? (
                    <>
                      <LoaderCircle size={13} className="spin" />
                      <span>{t('Модель выполняет запрос, ожидаем шаги…')}</span>
                    </>
                  ) : (
                    <span>{t('Детальные шаги инструментов не зафиксированы')}</span>
                  )}
                </div>
              ) : (
                <ul className="ca-steps-list">
                  {run.steps.map((step, index) => (
                    <li
                      key={`${step.timestamp}-${index}`}
                      className={`ca-step-item status-${step.status}`}
                    >
                      <span className="ca-step-kind">{step.kind}</span>
                      <div className="ca-step-body">
                        <strong>{step.title}</strong>
                        {step.detail && <span>{step.detail}</span>}
                      </div>
                      <span className="ca-time">{formatTimestamp(step.timestamp, locale)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div ref={stepsEndRef} />
            </div>

            {run.verifier_verdict && (
              <div
                className={`ca-verdict-banner ${run.verifier_verdict === 'PASS' ? 'pass' : 'fail'}`}
              >
                <div className="ca-verdict-head">
                  {run.verifier_verdict === 'PASS' ? (
                    <CheckCircle2 size={14} />
                  ) : (
                    <TriangleAlert size={14} />
                  )}
                  <strong>{`VERDICT: ${run.verifier_verdict}`}</strong>
                </div>
                {run.verifier_feedback && (
                  <pre className="ca-verdict-text">{run.verifier_feedback}</pre>
                )}
              </div>
            )}

            {run.output_text && (
              <div className="ca-block">
                <span className="ca-block-label">{t('Итог узла')}</span>
                <pre className="ca-output-box">{run.output_text}</pre>
              </div>
            )}

            {run.error && (
              <div className="ca-error-banner" role="alert">
                <TriangleAlert size={14} />
                <span>{run.error}</span>
              </div>
            )}

            {relatedBoard.length > 0 && (
              <div className="ca-block">
                <span className="ca-block-label">
                  <MessageSquare size={11} /> {t('Передача контекста (Blackboard)')}
                </span>
                <div className="ca-live-board-mini">
                  {relatedBoard.map((entry) => (
                    <div key={entry.id} className="ca-live-board-item">
                      <div className="ca-live-board-meta">
                        <strong>{entry.from_agent_name || entry.from_agent_id}</strong>
                        <span>{entry.topic}</span>
                      </div>
                      <p>{entry.payload}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
