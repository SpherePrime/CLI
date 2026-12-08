import type {
  CustomAgent,
  CustomAgentRun,
  CustomWorkflow
} from '../../../../shared/customAgents'
import { isActiveRunStatus } from '../customAgents/presentation'

export type WorkflowRuntimeState = 'running' | 'scheduled' | 'error' | 'paused' | 'idle'

export function getEntryAgent(
  workflow: CustomWorkflow,
  workflowAgents: CustomAgent[]
): CustomAgent | null {
  if (workflowAgents.length === 0) return null
  if (workflow.entry_agent_id) {
    const direct = workflowAgents.find(
      (a) => a.id === workflow.entry_agent_id || a.slug === workflow.entry_agent_id
    )
    if (direct) return direct
  }
  const incoming = new Set<string>()
  for (const a of workflowAgents) {
    if (a.next_agent_id && a.next_agent_id !== a.id) incoming.add(a.next_agent_id)
  }
  return (
    workflowAgents.find((a) => !incoming.has(a.id) && a.role !== 'verifier') ||
    workflowAgents.find((a) => !incoming.has(a.id)) ||
    workflowAgents[0]
  )
}

export function buildOrderedWorkflowNodes(
  workflow: CustomWorkflow,
  allAgents: CustomAgent[]
): CustomAgent[] {
  const byId = new Map(allAgents.map((a) => [a.id, a]))
  const primary = allAgents.filter((a) => (a.workflow_id || 'default') === workflow.id)
  const primarySet = new Set(primary.map((a) => a.id))
  const entry = getEntryAgent(workflow, primary)
  const ordered: CustomAgent[] = []
  const visited = new Set<string>()

  const pushNode = (node: CustomAgent | undefined) => {
    if (!node || visited.has(node.id)) return
    visited.add(node.id)
    ordered.push(node)
    if (node.verifier_agent_id) {
      const verifier = byId.get(node.verifier_agent_id)
      if (verifier && !visited.has(verifier.id)) {
        visited.add(verifier.id)
        ordered.push(verifier)
      }
    }
    if (node.next_agent_id) {
      pushNode(byId.get(node.next_agent_id))
    }
  }

  if (entry) pushNode(entry)
  for (const a of primary) {
    if (primarySet.has(a.id) && !visited.has(a.id)) {
      pushNode(a)
    }
  }
  return ordered
}

export function getLatestWorkflowChainRuns(
  workflow: CustomWorkflow,
  nodes: CustomAgent[],
  runs: CustomAgentRun[]
): { chainId: string; runsByAgent: Map<string, CustomAgentRun>; activeRun: CustomAgentRun | null } {
  const nodeIds = new Set(nodes.map((n) => n.id))
  const prefix = `wf-${workflow.slug}-`
  const wfTrigger = `workflow:${workflow.slug}`

  const matchingRuns = runs
    .filter(
      (r) =>
        nodeIds.has(r.agent_id) ||
        r.chain_id.startsWith(prefix) ||
        r.trigger_reason === wfTrigger
    )
    .slice()
    .sort((a, b) => b.started_at - a.started_at)

  const activeRun = matchingRuns.find((r) => isActiveRunStatus(r.status)) || null
  const preferredChainId =
    activeRun?.chain_id ||
    matchingRuns.find((r) => r.chain_id.startsWith(prefix) || r.trigger_reason === wfTrigger)
      ?.chain_id ||
    matchingRuns[0]?.chain_id ||
    ''

  const runsByAgent = new Map<string, CustomAgentRun>()
  if (preferredChainId) {
    for (const r of matchingRuns) {
      if (r.chain_id === preferredChainId && !runsByAgent.has(r.agent_id)) {
        runsByAgent.set(r.agent_id, r)
      }
    }
  }
  for (const r of matchingRuns) {
    if (!runsByAgent.has(r.agent_id)) {
      runsByAgent.set(r.agent_id, r)
    }
  }

  return { chainId: preferredChainId, runsByAgent, activeRun }
}

export function getWorkflowRuntimeState(
  workflow: CustomWorkflow,
  entryAgent: CustomAgent | null,
  nodes: CustomAgent[],
  runsByAgent: Map<string, CustomAgentRun>,
  activeRun: CustomAgentRun | null
): WorkflowRuntimeState {
  if (activeRun || nodes.some((n) => n.status === 'running')) {
    return 'running'
  }
  if (!workflow.enabled) return 'paused'
  for (const n of nodes) {
    const run = runsByAgent.get(n.id)
    if (run?.status === 'failed' || n.status === 'error') return 'error'
  }
  if (
    entryAgent &&
    entryAgent.enabled &&
    (entryAgent.trigger_type === 'interval' ||
      entryAgent.trigger_type === 'cron' ||
      entryAgent.trigger_type === 'monitor')
  ) {
    return 'scheduled'
  }
  return 'idle'
}

export function formatShortTime(unixSec?: number): string {
  if (!unixSec) return '—'
  try {
    return new Date(unixSec * 1000).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return '—'
  }
}

export function formatRelativeNextRun(unixSec?: number): string {
  if (!unixSec) return ''
  const diff = unixSec - Math.floor(Date.now() / 1000)
  if (diff <= 0) return 'скоро'
  if (diff < 60) return `через ${diff} с`
  const mins = Math.round(diff / 60)
  if (mins < 60) return `через ${mins} мин`
  const hours = Math.round(mins / 60)
  return `через ${hours} ч`
}

export function describeSchedule(entry: CustomAgent | null): string {
  if (!entry) return 'Вручную'
  if (entry.trigger_type === 'interval') {
    const mins = entry.interval_minutes || 15
    if (mins >= 60 && mins % 60 === 0) {
      const h = mins / 60
      return h === 1 ? 'Каждый час' : `Каждые ${h} ч`
    }
    return `Каждые ${mins} мин`
  }
  if (entry.trigger_type === 'cron') {
    return entry.cron_expr ? `Cron: ${entry.cron_expr}` : 'По Cron'
  }
  if (entry.trigger_type === 'monitor') {
    const mins = entry.interval_minutes || 5
    return `Мониторинг (${mins} мин)`
  }
  return 'Вручную'
}
