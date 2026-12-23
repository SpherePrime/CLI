import type { CustomAgentRun, RunStep } from '../../../../shared/customAgents'
import { isActiveRunStatus } from './presentation'

export function appendRunStep(run: CustomAgentRun, step: RunStep): CustomAgentRun {
  const steps = run.steps || []
  if (!isActiveRunStatus(run.status) || (step.sequence && step.sequence <= steps.length)) return run
  return { ...run, steps: [...steps, step] }
}

export function mergeRunSnapshot(current: CustomAgentRun | undefined, next: CustomAgentRun) {
  if (!current || !isActiveRunStatus(next.status)) return next
  if (!isActiveRunStatus(current.status) || current.attempt > next.attempt) return current
  if ((current.steps?.length || 0) > (next.steps?.length || 0)) return current
  if (current.resolved_model && !next.resolved_model) return current
  return next
}

export function refreshRuns(current: CustomAgentRun[], incoming: CustomAgentRun[]) {
  const byId = new Map(current.map((run) => [run.id, run]))
  const seen = new Set(incoming.map((run) => run.id))
  const started = current.filter((run) => !seen.has(run.id) && isActiveRunStatus(run.status))
  return [...started, ...incoming.map((run) => mergeRunSnapshot(byId.get(run.id), run))]
}
