import { createContext } from 'react'
import type { CustomAgentRun, ModelOption } from '../../../../shared/customAgents'

type CatalogModel = Pick<ModelOption, 'provider_id' | 'provider_name' | 'model_id' | 'name'>
type ModelRun = Pick<CustomAgentRun, 'resolved_model' | 'resolved_provider' | 'auto_model_reason'>

export const AgentModelCatalog = createContext<readonly CatalogModel[]>([])

export function agentProviderName(model: CatalogModel): string {
  const name = model.provider_name?.trim()
  return name && name !== model.provider_id ? name : '—'
}

export function catalogModelName(model: CatalogModel): string {
  const name = model.name?.trim()
  if (!name || name === model.model_id || name === model.provider_id || name.includes('/')) return '—'
  return name
}

export function agentModelName(
  models: readonly CatalogModel[],
  spec?: string,
  provider?: string
): string {
  const key = spec?.trim()
  if (!key || key === 'auto') return 'Авто'
  const candidates = provider ? models.filter((m) => m.provider_id === provider) : models
  const match = candidates.find((m) => `${m.provider_id}/${m.model_id}` === key)
    ?? candidates.find((m) => m.model_id === key)
    ?? candidates.find((m) => m.name === key)
  return match ? catalogModelName(match) : '—'
}

export function agentModelReason(models: readonly CatalogModel[], run: ModelRun): string {
  const reason = run.auto_model_reason
  const prefix = 'Выбрана модель роли оркестратора: '
  if (reason.startsWith(prefix)) {
    return prefix + agentModelName(models, reason.slice(prefix.length), run.resolved_provider)
  }
  if (!run.resolved_model || !reason.includes(run.resolved_model)) return reason
  const name = agentModelName(models, run.resolved_model, run.resolved_provider)
  return reason.split(`${run.resolved_provider}/${run.resolved_model}`).join(name)
    .split(run.resolved_model).join(name)
}

export function withCurrentChoice(
  options: { value: string; label: string }[],
  value: string,
  label: string
) {
  return options.some((option) => option.value === value) ? options : [{ value, label }, ...options]
}
