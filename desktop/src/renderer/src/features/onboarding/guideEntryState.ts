import type { UpdateStatus } from '../../../../shared/updates'

const sessionSeen = new Set<string>()

export function guideStorageKey(email: string) {
  const account = email.trim().toLowerCase()
  return account ? `prime:onboarding:${encodeURIComponent(account)}` : null
}

export function hasSeenGuide(key: string, storage?: Pick<Storage, 'getItem'>) {
  try {
    return sessionSeen.has(key) || (storage ?? window.localStorage).getItem(`${key}.seen`) === '1'
  } catch {
    return sessionSeen.has(key)
  }
}

export function markGuideSeen(key: string, storage?: Pick<Storage, 'setItem'>) {
  try {
    ;(storage ?? window.localStorage).setItem(`${key}.seen`, '1')
  } catch {
    sessionSeen.add(key)
  }
}

export function canOfferGuide(state: {
  native: boolean
  previewFlag: string | null
  ready: boolean
  needsInput: boolean
  offline: boolean
  update: UpdateStatus['state']
}) {
  if (!state.ready || state.needsInput) return false
  if (!state.native && state.previewFlag !== '1') return false
  if (state.update === 'idle') return !state.native || state.offline
  return ['current', 'unavailable', 'error'].includes(state.update)
}
