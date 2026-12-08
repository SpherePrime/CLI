import type {
  BlackboardEntry,
  CustomAgent,
  CustomAgentRun,
  CustomAgentsRequest,
  CustomWorkflow,
  GlobalMemoryDoc,
  InboxSummary,
  ModelOption,
  OrchestratorMission
} from '../../../../shared/customAgents'

export type CustomAgentsSnapshot = {
  hydrated: boolean
  agents: CustomAgent[]
  workflows: CustomWorkflow[]
  runs: CustomAgentRun[]
  blackboard: BlackboardEntry[]
  models: ModelOption[]
  globalMemory: GlobalMemoryDoc | null
}

export type OrchestratorCenterSnapshot = {
  hydrated: boolean
  missions: OrchestratorMission[]
  inbox: InboxSummary
}

const emptyInbox: InboxSummary = {
  needs_review: [],
  running: [],
  completed: [],
  total_unread: 0
}

const agentsCache: CustomAgentsSnapshot = {
  hydrated: false,
  agents: [],
  workflows: [],
  runs: [],
  blackboard: [],
  models: [],
  globalMemory: null
}

const orchestratorCache: OrchestratorCenterSnapshot = {
  hydrated: false,
  missions: [],
  inbox: emptyInbox
}

const inFlight = new Map<string, Promise<unknown>>()

export function getCustomAgentsCache(): CustomAgentsSnapshot {
  return agentsCache
}

export function updateCustomAgentsCache(patch: Partial<CustomAgentsSnapshot>) {
  Object.assign(agentsCache, patch)
}

export function getOrchestratorCenterCache(): OrchestratorCenterSnapshot {
  return orchestratorCache
}

export function updateOrchestratorCenterCache(patch: Partial<OrchestratorCenterSnapshot>) {
  Object.assign(orchestratorCache, patch)
}

export function callCustomAgentsDeduped<T>(
  key: string,
  request: CustomAgentsRequest
): Promise<T> {
  const existing = inFlight.get(key)
  if (existing) return existing as Promise<T>
  const task = (window.prime.customAgents(request) as Promise<T>).finally(() => {
    if (inFlight.get(key) === task) inFlight.delete(key)
  })
  inFlight.set(key, task)
  return task
}
