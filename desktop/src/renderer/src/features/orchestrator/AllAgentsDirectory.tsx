import { useMemo, useState } from 'react'
import { Bot, Plus, Search } from 'lucide-react'
import type {
  BlackboardEntry,
  CustomAgent,
  CustomAgentRun,
  CustomWorkflow,
  UpdateCustomAgentInput
} from '../../../../shared/customAgents'
import {
  agentRoleLabel,
  agentStatusMeta,
  isActiveRunStatus,
  type RoleFilter
} from '../customAgents/presentation'
import { AgentLiveWorkspace } from './AgentLiveWorkspace'
import { describeSchedule } from './chainHelpers'
import { CardsSkeleton, PanelLoadingState } from '../../components/LoadingState'

export function AllAgentsDirectory({
  agents,
  workflows,
  runs,
  blackboard,
  loading = false,
  active = true,
  selectedAgentId,
  onSelectAgent,
  onRunAgent,
  onCancelRun,
  onPostBlackboard,
  onOpenAgentSettings,
  onUpdateAgent,
  onCreateAgent
}: {
  agents: CustomAgent[]
  workflows: CustomWorkflow[]
  runs: CustomAgentRun[]
  blackboard: BlackboardEntry[]
  loading?: boolean
  active?: boolean
  selectedAgentId: string
  onSelectAgent: (agentId: string) => void
  onRunAgent: (agentId: string, prompt: string, chainId?: string) => Promise<unknown>
  onCancelRun: (agentId: string, runId: string) => Promise<unknown>
  onPostBlackboard: (chainId: string, toAgentId: string, payload: string) => Promise<unknown>
  onOpenAgentSettings: (agentId: string) => void
  onUpdateAgent: (agentId: string, patch: UpdateCustomAgentInput) => Promise<unknown>
  onCreateAgent: () => void
}) {
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')

  const workflowById = useMemo(() => {
    const map = new Map<string, string>()
    for (const wf of workflows) map.set(wf.id, wf.name)
    return map
  }, [workflows])

  const latestRunByAgent = useMemo(() => {
    const map = new Map<string, CustomAgentRun>()
    const sorted = runs.slice().sort((a, b) => b.started_at - a.started_at)
    for (const r of sorted) {
      if (!map.has(r.agent_id)) map.set(r.agent_id, r)
    }
    return map
  }, [runs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return agents.filter((a) => {
      if (roleFilter !== 'all' && a.role !== roleFilter) return false
      if (!q) return true
      return (
        a.name.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
      )
    })
  }, [agents, roleFilter, query])

  const selected =
    agents.find((a) => a.id === selectedAgentId) || filtered[0] || agents[0] || null

  return (
    <div className="ah-directory">
      <aside className="ah-directory-list" aria-label="Список всех агентов">
        <div className="ah-directory-head">
          <div className="ah-search-box full">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Найти агента…"
              aria-label="Найти агента"
            />
          </div>
          <button type="button" className="ah-btn-primary" onClick={onCreateAgent}>
            <Plus size={14} />
            <span>Создать</span>
          </button>
        </div>

        <div className="ah-role-pills">
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'orchestrator', label: 'Координаторы' },
              { id: 'worker', label: 'Воркеры' },
              { id: 'verifier', label: 'Верификаторы' }
            ] as const
          ).map((r) => (
            <button
              type="button"
              key={r.id}
              className={`ah-role-pill ${roleFilter === r.id ? 'active' : ''}`}
              onClick={() => setRoleFilter(r.id)}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="ah-roster-list">
          {loading && agents.length === 0 ? (
            <PanelLoadingState variant="panel" label="Загрузка агентов…" />
          ) : filtered.length === 0 ? (
            <div className="ah-no-runs-box">
              <p>Агенты по фильтру не найдены.</p>
            </div>
          ) : (
            filtered.map((item) => {
              const latest = latestRunByAgent.get(item.id)
              const active = latest ? isActiveRunStatus(latest.status) : item.status === 'running'
              const status = agentStatusMeta(item.status)
              const lastStep = latest?.steps?.[latest.steps.length - 1]
              const wfName = workflowById.get(item.workflow_id || 'default') || ''
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`ah-roster-card ${selected?.id === item.id ? 'selected' : ''} ${
                    active ? 'is-running' : ''
                  }`}
                  onClick={() => onSelectAgent(item.id)}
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
                    {wfName && <span>{wfName}</span>}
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
            })
          )}
        </div>
      </aside>

      <section className="ah-directory-workspace">
        {loading && !selected ? (
          <CardsSkeleton count={3} />
        ) : (
          <AgentLiveWorkspace
            agent={selected}
            runs={runs}
            blackboard={blackboard}
            active={active}
            workflowName={
              selected ? workflowById.get(selected.workflow_id || 'default') || '' : ''
            }
            onRunAgent={onRunAgent}
            onCancelRun={onCancelRun}
            onPostBlackboard={onPostBlackboard}
            onOpenSettings={onOpenAgentSettings}
            onUpdateAgent={onUpdateAgent}
          />
        )}
      </section>
    </div>
  )
}
