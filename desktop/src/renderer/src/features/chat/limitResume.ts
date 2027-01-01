import type { PrimeAILimits, Project } from '../../../../shared/contracts'
import { blockedWindows, hasPrimeLimitWindows, isLimitExhausted } from '../auth/primeLimitsFormat'

export type InterruptedChat = {
  projectId: string
  sessionId: string
  dismissed?: boolean
  previousLimits?: PrimeAILimits | null
}

export function automaticResumeTargets(
  paused: InterruptedChat[],
  jobs: { sessionId: string }[],
  limits: PrimeAILimits | null,
  enabled: boolean | undefined
) {
  if (enabled === false || !isLimitExhausted(limits)) return []
  return paused.filter(
    (chat) => !chat.dismissed && !jobs.some((job) => job.sessionId === chat.sessionId)
  )
}

export function resetDeadline(limits: PrimeAILimits | null, now: number) {
  const sampled = Date.parse(limits?.updatedAt || '')
  return Math.max(
    0,
    ...blockedWindows(limits).map((name) => {
      const item = limits![name]!
      const absolute = Date.parse(item.resetAt || '')
      if (Number.isFinite(absolute)) return absolute
      return item.resetInSeconds > 0
        ? (Number.isFinite(sampled) ? sampled : now) + item.resetInSeconds * 1000
        : 0
    })
  )
}

export function canResume(
  limits: PrimeAILimits | null,
  blocked: ReturnType<typeof blockedWindows>
) {
  return (
    hasPrimeLimitWindows(limits) &&
    !limits?.error &&
    !isLimitExhausted(limits) &&
    blocked.every((name) => Number.isFinite(limits?.[name]?.percent))
  )
}

export function isPrimeLimitError(message: string) {
  return /\b(?:(?:PLUGIN|TARIFF)_)?LIMIT_EXCEEDED\b|(?:primeai|5h|7d|weekly|tariff|usage).*limit (?:reached|exceeded)|^limit (?:reached|exceeded)|лимит (?:запросов )?исчерпан/i.test(
    message
  )
}

export async function resumeProject(path: string, kind: Project['kind'], projects: Project[]) {
  const existing = projects.find((item) => item.path === path && item.kind === kind)
  if (existing) return existing
  if (kind === 'chat') return window.prime.openChat()
  if (kind === 'designer') return window.prime.openDesigner()
  const prefs = await window.prime.preferences()
  if (!prefs.recent.includes(path)) return null
  return window.prime.openProject(path)
}
