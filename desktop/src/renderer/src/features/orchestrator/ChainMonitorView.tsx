import { stepActivity } from './runTimeline'
import { useMemo, useState } from 'react'
import {
  Activity,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  GitBranch,
  LoaderCircle,
  Play,
  Plus,
  Search,
  Square,
  TriangleAlert
} from 'lucide-react'
import type {
  CustomAgent,
  CustomAgentRun,
  CustomWorkflow,
  UpdateCustomAgentInput,
  UpdateWorkflowPatch
} from '../../../../shared/customAgents'
import { isActiveRunStatus, runStatusMeta } from '../customAgents/presentation'
import {
  buildOrderedWorkflowNodes,
  getEntryAgent,
  getLatestWorkflowChainRuns,
  getWorkflowRuntimeState,
  type WorkflowRuntimeState
} from './chainHelpers'
import { ChainScheduleControl } from './ChainScheduleControl'
import { CardsSkeleton } from '../../components/LoadingState'

type ChainFilter = 'all' | WorkflowRuntimeState

export function ChainMonitorView({
  workflows,
  agents,
  runs,
  loading = false,
  busy,
  onOpenAgents,
  onOpenChain,
  onOpenGraph,
  onRunWorkflow,
  onCancelRun,
  onUpdateWorkflow,
  onUpdateAgent,
  onCreateWorkflow
}: {
  workflows: CustomWorkflow[]
  agents: CustomAgent[]
  runs: CustomAgentRun[]
  loading?: boolean
  busy: boolean
  onOpenAgents: (workflowId: string, agentId?: string) => void
  onOpenChain: (workflowId: string, agentId?: string) => void
  onOpenGraph: (workflowId: string) => void
  onRunWorkflow: (workflowId: string, prompt?: string) => Promise<unknown>
  onCancelRun: (agentId: string, runId: string) => Promise<unknown>
  onUpdateWorkflow: (id: string, patch: UpdateWorkflowPatch) => Promise<unknown>
  onUpdateAgent: (id: string, patch: UpdateCustomAgentInput) => Promise<unknown>
  onCreateWorkflow: () => void
}) {
  const [filter, setFilter] = useState<ChainFilter>('all')
  const [query, setQuery] = useState('')
  const [runningId, setRunningId] = useState('')

  const items = useMemo(() => {
    return workflows.map((workflow) => {
      const nodes = buildOrderedWorkflowNodes(workflow, agents)
      const entryAgent = getEntryAgent(workflow, nodes)
      const { chainId, runsByAgent, activeRun } = getLatestWorkflowChainRuns(workflow, nodes, runs)
      const state = getWorkflowRuntimeState(workflow, entryAgent, nodes, runsByAgent, activeRun)
      return {
        workflow,
        nodes,
        entryAgent,
        chainId,
        runsByAgent,
        activeRun,
        state
      }
    })
  }, [workflows, agents, runs])

  const counts = useMemo(() => {
    const c = { all: items.length, running: 0, scheduled: 0, idle: 0, paused: 0, error: 0 }
    for (const item of items) c[item.state] += 1
    return c
  }, [items])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((item) => {
      if (filter !== 'all' && item.state !== filter) return false
      if (!q) return true
      return (
        item.workflow.name.toLowerCase().includes(q) ||
        item.workflow.description.toLowerCase().includes(q) ||
        item.nodes.some(
          (n) => n.name.toLowerCase().includes(q) || n.slug.toLowerCase().includes(q)
        )
      )
    })
  }, [items, filter, query])

  const handleQuickRun = async (e: React.MouseEvent, workflowId: string) => {
    e.stopPropagation()
    if (runningId) return
    setRunningId(workflowId)
    try {
      await onRunWorkflow(workflowId)
    } finally {
      setRunningId('')
    }
  }

  const handleStopChain = async (
    e: React.MouseEvent,
    nodes: CustomAgent[],
    chainId: string
  ) => {
    e.stopPropagation()
    const nodeIds = new Set(nodes.map((n) => n.id))
    const active = runs.filter(
      (r) =>
        isActiveRunStatus(r.status) &&
        ((chainId && r.chain_id === chainId) || nodeIds.has(r.agent_id))
    )
    for (const r of active) {
      await onCancelRun(r.agent_id, r.id).catch(() => {})
    }
  }

  return (
    <div className="ah-monitor">
      <div className="ah-toolbar">
        <div className="ah-filter-pills" role="tablist" aria-label="Фильтр цепочек">
          {(
            [
              { id: 'all', label: `Все (${counts.all})` },
              { id: 'running', label: `В работе (${counts.running})` },
              { id: 'scheduled', label: `По расписанию (${counts.scheduled})` },
              { id: 'idle', label: `Ожидают (${counts.idle})` },
              { id: 'paused', label: `Выключены (${counts.paused})` },
              { id: 'error', label: `Ошибки (${counts.error})` }
            ] as const
          ).map((f) => (
            <button
              type="button"
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              className={`ah-filter-pill is-${f.id} ${filter === f.id ? 'active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="ah-toolbar-right">
          <div className="ah-search-box">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Найти цепочку или агента…"
              aria-label="Найти цепочку или агента"
            />
          </div>
          <button type="button" className="ah-btn-primary" onClick={onCreateWorkflow}>
            <Plus size={14} />
            <span>Новая цепь</span>
          </button>
        </div>
      </div>

      {loading && workflows.length === 0 ? (
        <CardsSkeleton count={4} />
      ) : filtered.length === 0 ? (
        <div className="ah-empty-state">
          <GitBranch size={26} />
          <h3>Цепочки не найдены</h3>
          <p>
            {workflows.length === 0
              ? 'Создайте первую цепочку агентов и настройте расписание или ручной запуск.'
              : 'Попробуйте изменить фильтр или поисковый запрос.'}
          </p>
          <button type="button" className="ah-btn-primary" onClick={onCreateWorkflow}>
            <Plus size={14} />
            <span>Создать цепочку</span>
          </button>
        </div>
      ) : (
        <div className="ah-chain-list">
          {filtered.map(({ workflow, nodes, entryAgent, chainId, runsByAgent, activeRun, state }) => {
            const activeNode = activeRun
              ? nodes.find((n) => n.id === activeRun.agent_id) || null
              : null
            const activeStep = activeRun?.steps?.[activeRun.steps.length - 1] || null
            const stateLabel =
              state === 'running'
                ? activeNode
                  ? `В работе · ${activeNode.name}`
                  : 'Выполняется'
                : state === 'scheduled'
                  ? 'По расписанию'
                  : state === 'error'
                    ? 'Ошибка'
                    : state === 'paused'
                      ? 'Отключена'
                      : 'Ожидает'

            return (
              <article
                key={workflow.id}
                className={`ah-chain-card is-${state}`}
                onClick={() => onOpenAgents(workflow.id)}
              >
                <div className="ah-chain-card-main">
                  <div className="ah-chain-card-head">
                    <span className={`ah-state-badge is-${state}`}>
                      {state === 'running' && <LoaderCircle size={12} className="ca-spin" />}
                      {state === 'scheduled' && <CalendarClock size={12} />}
                      {state === 'error' && <TriangleAlert size={12} />}
                      <span>{stateLabel}</span>
                    </span>
                    <h3 className="ah-chain-title">{workflow.name}</h3>
                    <span className="ah-node-count">{nodes.length} узл.</span>
                  </div>

                  {workflow.description && (
                    <p className="ah-chain-desc">{workflow.description}</p>
                  )}

                  {activeStep && (
                    <div className="ah-chain-live-line">
                      <span className="ah-live-dot" />
                      <span>
                        Сейчас: <strong>{stepActivity(activeStep)}</strong>
                      </span>
                    </div>
                  )}

                  <div className="ah-chain-steps-row">
                    {nodes.length === 0 ? (
                      <span className="ah-chain-no-nodes">
                        Узлы не добавлены — откройте граф для настройки
                      </span>
                    ) : (
                      nodes.map((node, idx) => {
                        const run = runsByAgent.get(node.id)
                        const nodeActive = run ? isActiveRunStatus(run.status) : node.status === 'running'
                        const rMeta = run ? runStatusMeta(run.status) : null
                        return (
                          <div key={node.id} className="ah-mini-step-wrap">
                            <button
                              type="button"
                              className={`ah-mini-step ${
                                nodeActive
                                  ? 'is-running'
                                  : run?.status === 'passed'
                                    ? 'is-passed'
                                    : run?.status === 'failed'
                                      ? 'is-failed'
                                      : ''
                              }`}
                              title={`${node.name} · ${rMeta?.label || 'Ожидает'}`}
                              onClick={(event) => {
                                event.stopPropagation()
                                onOpenAgents(workflow.id, node.id)
                              }}
                            >
                              {nodeActive && <LoaderCircle size={11} className="ca-spin" />}
                              {!nodeActive && run?.status === 'passed' && <CheckCircle2 size={11} />}
                              {!nodeActive && run?.status === 'failed' && <TriangleAlert size={11} />}
                              <span>{node.name}</span>
                            </button>
                            {idx < nodes.length - 1 && (
                              <ArrowRight size={12} className="ah-mini-arrow" aria-hidden="true" />
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>

                <div className="ah-chain-card-side" onClick={(e) => e.stopPropagation()}>
                  <ChainScheduleControl
                    workflow={workflow}
                    entryAgent={entryAgent}
                    onUpdateWorkflow={onUpdateWorkflow}
                    onUpdateAgent={onUpdateAgent}
                  />

                  <div className="ah-chain-card-actions">
                    <button
                      type="button"
                      className="ah-btn-soft"
                      onClick={() => onOpenAgents(workflow.id)}
                    >
                      <span>Открыть</span>
                    </button>
                    {state === 'running' ? (
                      <button
                        type="button"
                        className="ah-btn-danger"
                        onClick={(e) => void handleStopChain(e, nodes, chainId)}
                      >
                        <Square size={12} />
                        <span>Стоп</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ah-btn-primary"
                        disabled={
                          busy ||
                          runningId === workflow.id ||
                          !workflow.enabled ||
                          nodes.length === 0
                        }
                        onClick={(e) => void handleQuickRun(e, workflow.id)}
                      >
                        <Play size={12} />
                        <span>{runningId === workflow.id ? 'Запуск…' : 'Запустить'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="ah-btn-icon"
                      title="Монитор цепочки"
                      aria-label="Монитор цепочки"
                      onClick={() => onOpenChain(workflow.id, activeNode?.id || entryAgent?.id)}
                    >
                      <Activity size={14} />
                    </button>
                    <button
                      type="button"
                      className="ah-btn-icon"
                      title="Открыть граф цепочки"
                      aria-label="Открыть граф цепочки"
                      onClick={() => onOpenGraph(workflow.id)}
                    >
                      <GitBranch size={14} />
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
