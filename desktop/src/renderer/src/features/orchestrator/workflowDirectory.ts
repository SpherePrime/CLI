import type { CustomAgent, CustomWorkflow } from '../../../../shared/customAgents'
import { buildOrderedWorkflowNodes } from './chainHelpers'

export function workflowDirectory(
  allAgents: CustomAgent[],
  workflow: CustomWorkflow | null,
  selectedAgentId: string
) {
  const agents = workflow ? buildOrderedWorkflowNodes(workflow, allAgents) : []
  const selected = agents.find((agent) => agent.id === selectedAgentId) ?? agents[0] ?? null
  return { workflow, agents, selected }
}

export type WorkflowDirectory = ReturnType<typeof workflowDirectory>
