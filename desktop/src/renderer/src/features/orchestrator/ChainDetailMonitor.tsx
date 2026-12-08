import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  GitBranch,
  LoaderCircle,
  Play,
  Square,
  TriangleAlert
} from 'lucide-react'
import type {
  BlackboardEntry,
  CustomAgent,
  CustomAgentRun,
  CustomWorkflow,
  UpdateCustomAgentInput,
  UpdateWorkflowPatch
} from '../../../../shared/customAgents'
import {
  agentRoleLabel,
  agentStatusMeta,
  isActiveRunStatus,
  runStatusMeta
} from '../customAgents/presentation'
import { AgentLiveWorkspace } from './AgentLiveWorkspace'
import {
  buildOrderedWorkflowNodes,
  describeSchedule,
  getEntryAgent,
  getLatestWorkflowChainRuns,
  getWorkflowRuntimeState
} from './chainHelpers'
import { ChainScheduleControl } from './ChainScheduleControl'

export function ChainDetailMonitor({
  workflow,
  allWorkflows,
  agents,
  runs,
  blackboard,
  initialAgentId = '',
  onBack,
  onRunWorkflow,
  onRunAgent,
  onCancelRun,
  onPostBlackboard,
  onUpdateWorkflow,
  onUpdateAgent,
  onOpenGraph,
  onOpenAgentSettings
}: {
  workflow: CustomWorkflow
  allWorkflows: CustomWorkflow[]
  agents: CustomAgent[]
  runs: CustomAgentRun[]
  blackboard: BlackboardEntry[]
  initialAgentId?: string
  onBack: () => void
  onRunWorkflow: (workflowId: string, prompt?: string) => Promise<unknown>
  onRunAgent: (agentId: string, prompt: string, chainId?: string) => Promise<unknown>
  onCancelRun: (agentId: string, runId: string) => Promise<unknown>
  onPostBlackboard: (chainId: string, toAgentId: string, payload: string) => Promise<unknown>
  onUpdateWorkflow: (id: string, patch: UpdateWorkflowPatch) => Promise<unknown>
  onUpdateAgent: (id: string, patch: UpdateCustomAgentInput) => Promise<unknown>
  onOpenGraph: (workflowId: string) => void
  onOpenAgentSettings: (agentId: string) => void
}) {
  const nodes = useMemo(() => buildOrderedWorkflowNodes(workflow, agents), [workflow, agents])
  const entryAgent = useMemo(() => getEntryAgent(workflow, nodes), [workflow, nodes])
  const { chainId, runsByAgent, activeRun } = useMemo(
    () => getLatestWorkflowChainRuns(workflow, nodes, runs),
    [workflow, nodes, runs]
  )
  const runtimeState = getWorkflowRuntimeState(workflow, entryAgent, nodes, runsByAgent, activeRun)

  const [selectedAgentId, setSelectedAgentId] = useState(
    () => initialAgentId || entryAgent?.id || nodes[0]?.id || ''
  )
  const [agentScope, setAgentScope] = useState<'chain' | 'all'>('chain')
  const [prompt, setPrompt] = useState('')
  const [launching, setLaunching] = useState(false)

  const workflowNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const wf of allWorkflows) map.set(wf.id, wf.name)
    return map
  }, [allWorkflows])

  const visibleList = agentScope === 'chain' ? nodes : agents
  const activeAgent =
    agents.find((a) => a.id === selectedAgentId) || entryAgent || nodes[0] || null

  const activeRuns = useMemo(() => {
    const nodeIds = new Set(nodes.map((n) => n.id))
    return runs.filter(
      (r) =>
        isActiveRunStatus(r.status) &&
        ((chainId && r.chain_id === chainId) || nodeIds.has(r.agent_id))
    )
  }, [runs, nodes, chainId])

  const handleRunChain = async (e: React.FormEvent) => {
    e.preventDefault()
    if (launching || nodes.length === 0) return
    setLaunching(true)
    try {
      await onRunWorkflow(workflow.id, prompt.trim() || undefined)
      setPrompt('')
    } finally {
      setLaunching(false)
    }
  }

  const handleStopChain = async () => {
    for (const run of activeRuns) {
      await onCancelRun(run.agent_id, run.id).catch(() => {})
    }
  }

  const stateBadgeLabel =
    runtimeState === 'running'
      ? 'Выполняется'
      : runtimeState === 'scheduled'
        ? 'По расписанию'
        : runtimeState === 'error'
          ? 'Есть ошибка'
          : runtimeState === 'paused'
            ? 'Отключена'
            : 'Ожидает'

  return (
    <div className="ah-detail">
      <header className="ah-detail-head">
        <div className="ah-detail-head-left">
          <button type="button" className="ah-btn-soft" onClick={onBack}>
            <ArrowLeft size={14} />
            <span>Все цепочки</span>
          </button>
          <div className="ah-detail-title-wrap">
            <div className="ah-detail-title-row">
              <h2>{workflow.name}</h2>
              <span className={`ah-state-badge is-${runtimeState}`}>
                {runtimeState === 'running' && <LoaderCircle size={12} className="ca-spin" />}
                <span>{stateBadgeLabel}</span>
              </span>
            </div>
            {workflow.description && <p className="ah-detail-desc">{workflow.description}</p>}
          </div>
        </div>

        <div className="ah-detail-head-right">
          <ChainScheduleControl
            workflow={workflow}
            entryAgent={entryAgent}
            compact
            onUpdateWorkflow={onUpdateWorkflow}
            onUpdateAgent={onUpdateAgent}
          />

          <form className="ah-detail-launch" onSubmit={(e) => void handleRunChain(e)}>
            <input
              type="text"
              className="ah-detail-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Задача для запуска цепочки…"
            />
            {activeRuns.length > 0 ? (
              <button type="button" className="ah-btn-danger" onClick={() => void handleStopChain()}>
                <Square size={12} />
                <span>Остановить</span>
              </button>
            ) : (
              <button
                type="submit"
                className="ah-btn-primary"
                disabled={launching || !workflow.enabled || nodes.length === 0}
              >
                <Play size={12} />
                <span>{launching ? 'Запуск…' : 'Запустить'}</span>
              </button>
            )}
          </form>

          <button
            type="button"
            className="ah-btn-soft"
            onClick={() => onOpenGraph(workflow.id)}
          >
            <GitBranch size={13} />
            <span>Граф</span>
          </button>
        </div>
      </header>

      <div className="ah-stage-strip" aria-label="Этапы цепочки">
        {nodes.length === 0 ? (
          <div className="ah-stage-empty">
            В этой цепочке пока нет узлов. Откройте граф, чтобы добавить и связать агентов.
          </div>
        ) : (
          nodes.map((node, index) => {
            const run = runsByAgent.get(node.id)
            const rMeta = run ? runStatusMeta(run.status) : null
            const isNodeActive = run ? isActiveRunStatus(run.status) : node.status === 'running'
            const isSelected = activeAgent?.id === node.id
            const lastStep = run?.steps?.[run.steps.length - 1]
            return (
              <div key={node.id} className="ah-stage-wrap">
                <button
                  type="button"
                  className={`ah-stage-node ${isSelected ? 'selected' : ''} ${
                    isNodeActive
                      ? 'is-active'
                      : run?.status === 'passed'
                        ? 'is-passed'
                        : run?.status === 'failed'
                          ? 'is-failed'
                          : ''
                  }`}
                  onClick={() => setSelectedAgentId(node.id)}
                >
                  <div className="ah-stage-node-top">
                    <span className="ah-stage-idx">Этап {index + 1}</span>
                    <span className={`ah-stage-pill ${rMeta?.tone || ''}`}>
                      {isNodeActive && <LoaderCircle size={11} className="ca-spin" />}
                      {run?.status === 'passed' && <CheckCircle2 size={11} />}
                      {run?.status === 'failed' && <TriangleAlert size={11} />}
                      <span>{rMeta?.label || agentStatusMeta(node.status).label}</span>
                    </span>
                  </div>
                  <strong className="ah-stage-name">{node.name}</strong>
                  <span className="ah-stage-sub">
                    {lastStep ? lastStep.title : agentRoleLabel(node.role)}
                  </span>
                </button>
                {index < nodes.length - 1 && (
                  <ArrowRight size={15} className="ah-stage-arrow" aria-hidden="true" />
                )}
              </div>
            )
          })
        )}
      </div>

      <div className="ah-detail-split">
        <aside className="ah-detail-roster" aria-label="Агенты">
          <div className="ah-roster-tabs">
            <button
              type="button"
              className={agentScope === 'chain' ? 'active' : ''}
              onClick={() => setAgentScope('chain')}
            >
              Эта цепь ({nodes.length})
            </button>
            <button
              type="button"
              className={agentScope === 'all' ? 'active' : ''}
              onClick={() => setAgentScope('all')}
            >
              Все агенты ({agents.length})
            </button>
          </div>

          <div className="ah-roster-list">
            {visibleList.map((item) => {
              const run = runsByAgent.get(item.id)
              const active = run ? isActiveRunStatus(run.status) : item.status === 'running'
              const status = agentStatusMeta(item.status)
              const lastStep = run?.steps?.[run.steps.length - 1]
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`ah-roster-card ${activeAgent?.id === item.id ? 'selected' : ''} ${
                    active ? 'is-running' : ''
                  }`}
                  onClick={() => setSelectedAgentId(item.id)}
                >
                  <div className="ah-roster-card-top">
                    <span className={`ah-agent-avatar small role-${item.role}`}>
                      <Bot size={13} />
                    </span>
                    <div className="ah-roster-card-title">
                      <strong>{item.name}</strong>
                      <span>@{item.slug}</span>
                    </div>
                    <span className={`ah-status-dot ${active ? 'running' : status.tone}`} />
                  </div>
                  <div className="ah-roster-card-meta">
                    <span>{agentRoleLabel(item.role)}</span>
                    <span>{describeSchedule(item)}</span>
                  </div>
                  {lastStep && (
                    <div className="ah-roster-card-step">
                      {active ? 'Сейчас: ' : 'Шаг: '}
                      {lastStep.title}
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </aside>

        <section className="ah-detail-workspace">
          <AgentLiveWorkspace
            agent={activeAgent}
            runs={runs}
            blackboard={blackboard}
            preferredChainId={chainId}
            workflowName={
              activeAgent ? workflowNameById.get(activeAgent.workflow_id || 'default') || workflow.name : workflow.name
            }
            onRunAgent={onRunAgent}
            onCancelRun={onCancelRun}
            onPostBlackboard={onPostBlackboard}
            onOpenSettings={onOpenAgentSettings}
            onUpdateAgent={onUpdateAgent}
          />
        </section>
      </div>
    </div>
  )
}
