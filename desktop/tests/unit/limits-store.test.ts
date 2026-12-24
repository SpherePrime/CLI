import { expect, it, vi } from 'vitest'
import { createLimitsStore } from '../../src/renderer/src/features/auth/limitsStore'

const sample = {
  available: true,
  cacheWeightPercent: 0,
  fiveHour: {
    usedTokens: 1,
    limitTokens: 10,
    usedRequests: 1,
    limitRequests: 10,
    percent: 10,
    resetInSeconds: 100
  }
}

it('publishes live usage without waking the workspace until limits block sending', () => {
  const store = createLimitsStore()
  const listener = vi.fn()
  const unsubscribe = store.subscribe(listener)
  store.set(sample)
  const initial = store.getBlocked()
  store.set({ ...sample, fiveHour: { ...sample.fiveHour, percent: 20 } })
  expect(store.getSnapshot()?.fiveHour?.percent).toBe(20)
  expect(store.getBlocked()).toBe(initial)
  store.set({ ...sample, fiveHour: { ...sample.fiveHour, percent: 100 } })
  expect(store.getBlocked()?.fiveHour?.percent).toBe(100)
  unsubscribe()
  store.set(null)
  expect(store.getBlocked()).toBeNull()
  expect(listener).toHaveBeenCalledTimes(3)
})
