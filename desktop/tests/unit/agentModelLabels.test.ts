import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { CustomAgent, CustomAgentRun } from '../../src/shared/customAgents'
import { AgentLiveWorkspace } from '../../src/renderer/src/features/orchestrator/AgentLiveWorkspace'
import {
  AgentModelCatalog,
  agentModelName,
  agentModelReason,
  agentProviderName,
  withCurrentChoice
} from '../../src/renderer/src/features/customAgents/modelLabels'

const model = { provider_id: 'p-1', provider_name: 'Studio', model_id: 'vendor/m-1', name: 'Atlas Pro' }
const models = [model, { ...model, provider_id: 'p-2', name: 'Atlas Lite' }]

describe('Agents model labels', () => {
  it('renders the live workspace without leaking identifiers while the catalog loads', () => {
    const agent = { id: 'a', name: 'Worker', slug: 'worker', role: 'worker', status: 'idle' } as CustomAgent
    const run: CustomAgentRun = {
      id: 'r', agent_id: agent.id, agent_name: agent.name, agent_role: agent.role,
      chain_id: '', parent_run_id: '', trigger_reason: '', input_prompt: '',
      status: 'running', attempt: 1, steps: [], started_at: 1, finished_at: 0,
      resolved_provider: 'p-2', resolved_model: model.model_id, resolved_reasoning: '',
      auto_model_reason: `Выбрана модель роли оркестратора: ${model.model_id}`,
      output_text: '', verifier_verdict: '', verifier_feedback: '',
      deterministic_report: '', monitor_diff: '', error: ''
    }
    const workspace = createElement(AgentLiveWorkspace, {
      agent, runs: [run], blackboard: [],
      onRunAgent: async () => undefined, onCancelRun: async () => undefined
    })
    for (const value of [[], models]) {
      const markup = renderToStaticMarkup(createElement(AgentModelCatalog.Provider, { value }, workspace))
      expect(markup).toContain(value.length ? 'Atlas Lite' : '—')
      expect(markup).not.toContain(run.resolved_provider)
      expect(markup).not.toContain(run.resolved_model)
    }
  })

  it('resolves qualified, nested and separate IDs without exposing the provider', () => {
    expect(agentModelName(models, 'p-2/vendor/m-1')).toBe('Atlas Lite')
    expect(agentModelName(models, 'vendor/m-1', 'p-2')).toBe('Atlas Lite')
    expect(agentModelName(models, 'vendor/m-1')).toBe('Atlas Pro')
    expect(agentModelName(models, 'Atlas Lite')).toBe('Atlas Lite')
    expect(agentProviderName(model)).toBe('Studio')
  })

  it('does not echo stale IDs or catalog names copied from IDs', () => {
    expect(agentModelName([], 'p-1/vendor/m-1')).toBe('—')
    expect(agentModelName(models, 'vendor/m-1', 'missing')).toBe('—')
    for (const name of ['', model.model_id, 'p-1/vendor/m-1']) {
      expect(agentModelName([{ ...model, name }], model.model_id)).toBe('—')
    }
    expect(agentProviderName({ ...model, provider_name: model.provider_id })).toBe('—')
  })

  it('keeps stale settings selectable without Select falling back to the raw value', () => {
    const options = [{ value: 'p-1', label: 'Studio' }]
    expect(withCurrentChoice(options, 'removed', '—')).toEqual([{ value: 'removed', label: '—' }, ...options])
    expect(withCurrentChoice(options, 'p-1', '—')).toEqual(options)
  })

  it('removes model identifiers embedded by the mission runtime in selection reasons', () => {
    const run = { resolved_provider: 'p-2', resolved_model: model.model_id, auto_model_reason: `Выбрана модель роли оркестратора: ${model.model_id}` }
    expect(agentModelReason(models, run)).toBe('Выбрана модель роли оркестратора: Atlas Lite')
    expect(agentModelReason([], run)).not.toContain(model.model_id)
    expect(agentModelReason(models, { ...run, auto_model_reason: 'Manual' })).toBe('Manual')
  })
})
