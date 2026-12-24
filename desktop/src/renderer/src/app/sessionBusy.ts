import type { Message } from '../../../shared/contracts'

export type ObservedBusy = {
  projectId: string
  sessionId: string
  busy: boolean
} | null

export type SessionBusySnapshot = {
  projectId: string
  sessionId: string
  isBusy: boolean
}

const maxCompletedMessageIds = 200

export function recordCompletedMessageId(completedIds: Set<string>, messageId?: string) {
  if (!messageId) return
  completedIds.delete(messageId)
  completedIds.add(messageId)
  while (completedIds.size > maxCompletedMessageIds) {
    const oldest = completedIds.values().next().value
    if (oldest === undefined) break
    completedIds.delete(oldest)
  }
}

export function shouldMarkBusyFromMessage(
  message: Message | undefined,
  action: string | undefined,
  completedIds: Set<string>
): boolean {
  if (!message || message.role !== 'assistant' || action === 'deleted') return false
  const parts = message.parts || []
  const hasTerminalFinish = parts.some(
    (part) => part.type === 'finish' && part.data?.reason !== 'tool_use'
  )
  if (hasTerminalFinish) {
    recordCompletedMessageId(completedIds, message.id)
    return false
  }
  if (completedIds.has(message.id)) return false
  return !parts.some((part) => part.type === 'finish')
}

export function observeSessionBusy(previous: ObservedBusy, next: NonNullable<ObservedBusy>) {
  return previous?.projectId === next.projectId &&
    previous.sessionId === next.sessionId &&
    previous.busy === next.busy
    ? previous
    : next
}

export function reconcileObservedBusy(
  observed: ObservedBusy,
  snapshot: SessionBusySnapshot
): ObservedBusy {
  if (!observed) return null
  if (observed.projectId !== snapshot.projectId || observed.sessionId !== snapshot.sessionId)
    return observed
  return snapshot.isBusy ? observed : null
}
