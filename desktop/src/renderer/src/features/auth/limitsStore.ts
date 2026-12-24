import { useSyncExternalStore } from 'react'
import type { PrimeAILimits } from '../../../../shared/contracts'
import { isLimitExhausted } from './primeLimitsFormat'

export function createLimitsStore() {
  let snapshot: PrimeAILimits | null = null
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    getBlocked: () => (isLimitExhausted(snapshot) ? snapshot : null),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(next: PrimeAILimits | null) {
      if (next === snapshot) return
      snapshot = next
      listeners.forEach((listener) => listener())
    }
  }
}

export type LimitsStore = ReturnType<typeof createLimitsStore>

export function usePrimeLimits(store: LimitsStore) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}
