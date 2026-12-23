import { stepActivity } from './runTimeline'
import { useMemo, useState } from 'react'
import { Bot, Plus, Search } from 'lucide-react'
import type {
  BlackboardEntry,
  CustomAgentRun,
  UpdateCustomAgentInput
} from '../../../../shared/customAgents'
import {
  agentRoleLabel,
  agentStatusMeta,
  isActiveRunStatus,
  type RoleFilter
} from '../customAgents/presentation'
import { AgentLiveWorkspace } from './AgentLiveWorkspace'
import type { WorkflowDirectory } from './workflowDirectory'
import { describeSchedule } from './chainHelpers'
import { CardsSkeleton, PanelLoadingState } from '../../components/LoadingState'

export function AllAgentsDirectory({
  directory: { workflow, agents, selected },
  runs,
  blackboard,
  loading = false,
  active = true,
  onSelectAgent,
  onRunAgent,
  onCancelRun,
  onPostBlackboard,
  onOpenAgentSettings,
  onUpdateAgent,
  onCreateAgent
}: {
  directory: WorkflowDirectory
  runs: CustomAgentRun[]
  blackboard: BlackboardEntry[]
  loading?: boolean
  active?: boolean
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

  return (
    <div className="ah-directory">
      <aside className="ah-directory-list" aria-label="Агенты цепочки">
        {workflow && (
          <strong className="ah-chain-title" title={workflow.name}>
            {workflow.name}
          </strong>
        )}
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
          <button
            type="button"
            className="ah-btn-primary"
            disabled={!workflow}
            onClick={onCreateAgent}
          >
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
          ) : agents.length === 0 ? null : filtered.length === 0 ? (
            <div className="ah-no-runs-box">
              <p>Агенты по фильтру не найдены.</p>
            </div>
          ) : (
            filtered.map((item) => {
              const latest = latestRunByAgent.get(item.id)
              const active = latest ? isActiveRunStatus(latest.status) : item.status === 'running'
              const status = agentStatusMeta(item.status)
              const lastStep = latest?.steps?.[latest.steps.length - 1]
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
                    <span>{describeSchedule(item)}</span>
                  </div>
                  {lastStep && (
                    <div className="ah-roster-card-step">
                      {active ? 'Сейчас: ' : 'Шаг: '}
                      {stepActivity(lastStep)}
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
        ) : !selected ? (
          <div className="ah-agent-empty">
            <Bot size={26} />
            <h3>{workflow ? 'В этой цепочке пока нет агентов.' : 'Выберите цепочку'}</h3>
          </div>
        ) : (
          <AgentLiveWorkspace
            agent={selected}
            runs={runs}
            blackboard={blackboard}
            active={active}
            workflowName={workflow?.name || ''}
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
