import { describe, expect, it } from 'vitest'
import {
  automaticResumeTargets,
  canResume,
  isPrimeLimitError,
  resetDeadline
} from '../../src/renderer/src/features/chat/limitResume'

const window = {
  usedTokens: 10,
  limitTokens: 10,
  usedRequests: 0,
  limitRequests: 0,
  percent: 100,
  resetInSeconds: 30
}
const limits = { available: true, cacheWeightPercent: 0, fiveHour: window }

describe('Prime limit pause', () => {
  it('automatically queues only interrupted chats without existing or cancelled waits', () => {
    const interrupted = [
      { projectId: 'other', sessionId: 'background' },
      { projectId: 'current', sessionId: 'waiting' },
      { projectId: 'current', sessionId: 'cancelled', dismissed: true }
    ]
    const jobs = [{ sessionId: 'waiting' }]
    expect(automaticResumeTargets(interrupted, jobs, limits, undefined)).toEqual([interrupted[0]])
    expect(automaticResumeTargets(interrupted, jobs, limits, false)).toEqual([])
    expect(automaticResumeTargets([], jobs, limits, true)).toEqual([])
    expect(automaticResumeTargets(interrupted, jobs, null, true)).toEqual([])
    expect(
      automaticResumeTargets(
        interrupted,
        jobs,
        { ...limits, fiveHour: { ...window, percent: 5 } },
        true
      )
    ).toEqual([])
  })
  it('waits for the last exhausted window, not a partially used week', () => {
    const weekly = { ...window, resetAt: '2027-01-01T00:00:00Z' }
    expect(resetDeadline({ ...limits, weekly }, 1000)).toBe(1798761600000)
    expect(resetDeadline({ ...limits, weekly: { ...weekly, percent: 97 } }, 1000)).toBe(31000)
    expect(resetDeadline({ ...limits, updatedAt: '1970-01-01T00:00:02Z' }, 9000)).toBe(32000)
  })
  it('requires a healthy refresh covering the blocked windows', () => {
    const restored = { ...limits, fiveHour: { ...window, percent: 0 } }
    expect(canResume(restored, ['fiveHour'])).toBe(true)
    expect(canResume(restored, ['weekly'])).toBe(false)
    expect(canResume({ ...restored, error: 'offline' }, [])).toBe(false)
    expect(canResume(limits, [])).toBe(false)
    expect(
      canResume(
        { ...limits, fiveHour: { ...window, limitTokens: 0, limitRequests: 10, usedRequests: 10 } },
        []
      )
    ).toBe(false)
    expect(canResume(null, [])).toBe(false)
  })
  it('distinguishes quota errors from context and rate limits', () => {
    expect(isPrimeLimitError('5h limit reached')).toBe(true)
    expect(isPrimeLimitError('429 TARIFF_LIMIT_EXCEEDED')).toBe(true)
    expect(isPrimeLimitError('context limit exceeded')).toBe(false)
    expect(isPrimeLimitError('rate limit exceeded')).toBe(false)
  })
})
