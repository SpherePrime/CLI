import { isPrimeAIAutomaticModel, type ModelCapability } from './useModelCapabilities'

export type ModelReference = { provider: string; model: string }

export type ModelGroup = {
  id: string
  kind: 'recent' | 'favorites' | 'provider'
  name: string
  models: ModelCapability[]
}

export function modelIdentity(reference: ModelReference) {
  return JSON.stringify([reference.provider, reference.model])
}

function uniqueReferences(references: ModelReference[], limit: number) {
  const identities = new Set<string>()
  return references.filter((reference) => {
    if (!reference?.provider || !reference?.model || identities.size >= limit) return false
    const identity = modelIdentity(reference)
    if (identities.has(identity)) return false
    identities.add(identity)
    return true
  })
}

export function recordRecentModel(current: ModelReference[] | undefined, model: ModelReference) {
  return uniqueReferences([model, ...(current || [])], 8)
}

export function toggleFavoriteModel(current: ModelReference[] | undefined, model: ModelReference) {
  const favorites = uniqueReferences(current || [], 100)
  const identity = modelIdentity(model)
  return favorites.some((reference) => modelIdentity(reference) === identity)
    ? favorites.filter((reference) => modelIdentity(reference) !== identity)
    : uniqueReferences([...favorites, model], 100)
}

const PRIMEAI_PROVIDER_ID = 'primeai'

export function isBuiltinPrimeProvider(providerId: string | undefined, providerType?: string) {
  return providerId === PRIMEAI_PROVIDER_ID || providerType === PRIMEAI_PROVIDER_ID
}

export function buildModelGroups(
  models: ModelCapability[],
  recent: ModelReference[] | undefined,
  favorites: ModelReference[] | undefined,
  query: string
): ModelGroup[] {
  const search = query.trim().toLowerCase()
  const available = new Map<string, ModelCapability>()
  for (const model of models) {
    if (isPrimeAIAutomaticModel(model)) continue
    const searchable = `${model.name || ''} ${model.model_id} ${model.provider_id} ${model.provider_name || ''}`
    if (searchable.toLowerCase().includes(search)) {
      available.set(modelIdentity({ provider: model.provider_id, model: model.model_id }), model)
    }
  }
  const buildReferenceGroup = (
    kind: 'favorites' | 'recent',
    references: ModelReference[] | undefined,
    limit: number
  ): ModelGroup | null => {
    const group: ModelGroup = { id: kind, kind, name: '', models: [] }
    for (const reference of uniqueReferences(references || [], limit)) {
      const identity = modelIdentity(reference)
      const model = available.get(identity)
      if (model) {
        group.models.push(model)
      }
    }
    return group.models.length ? group : null
  }

  const providers = new Map<string, ModelGroup>()
  const otherProviders: ModelGroup[] = []
  let primeProvider: ModelGroup | null = null
  for (const model of available.values()) {
    const providerKey = model.provider_id || 'unknown'
    let group = providers.get(providerKey)
    if (!group) {
      group = {
        id: JSON.stringify(['provider', providerKey]),
        kind: 'provider',
        name: model.provider_name || model.provider_id || providerKey,
        models: []
      }
      providers.set(providerKey, group)
      if (isBuiltinPrimeProvider(providerKey)) {
        primeProvider = group
      } else {
        otherProviders.push(group)
      }
    }
    group.models.push(model)
  }

  const groups: ModelGroup[] = []
  const favoritesGroup = buildReferenceGroup('favorites', favorites, 100)
  if (favoritesGroup) groups.push(favoritesGroup)
  if (primeProvider) groups.push(primeProvider)
  const recentGroup = buildReferenceGroup('recent', recent, 8)
  if (recentGroup) groups.push(recentGroup)
  groups.push(...otherProviders)
  return groups
}
