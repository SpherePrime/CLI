import type { Message } from '../../../../shared/contracts'
import { applyMessage } from '../../../../shared/messages'
import { consolidateToolMessages } from '../../../../shared/toolMessages'
import { isConversationPrompt } from './conversationTiming'
import { mergeConsecutiveToolMessages } from './toolGroupMerge'

export type HistoryTiming = { started_at?: number; completed: Record<string, number> }
export type MessagePage = {
  messages: Message[]
  has_before: boolean
  has_after: boolean
  timing: HistoryTiming
}
export type PageDirection = 'latest' | 'before' | 'after'
export const historyWindowLimit = 180
const maxRawHistoryMessages = 2400

function trimHistoryWindow(
  messages: Message[],
  keepFrom: 'start' | 'end'
): { messages: Message[]; trimmed: boolean } {
  if (messages.length <= historyWindowLimit) {
    return { messages, trimmed: false }
  }

  const visible = mergeConsecutiveToolMessages(consolidateToolMessages(messages))
  if (visible.length > historyWindowLimit) {
    if (keepFrom === 'start') {
      const boundary = visible[historyWindowLimit - 1]
      const lastId = boundary._mergedIds?.at(-1) ?? boundary.id
      let endIndex = messages.findIndex((item) => item.id === lastId)
      if (endIndex >= 0) {
        while (messages[endIndex + 1]?.role === 'tool') {
          endIndex += 1
        }
        const bounded = messages.slice(0, endIndex + 1)
        const result =
          bounded.length > maxRawHistoryMessages
            ? bounded.slice(0, maxRawHistoryMessages)
            : bounded
        return { messages: result, trimmed: result.length < messages.length }
      }
    } else {
      const boundary = visible[visible.length - historyWindowLimit]
      const firstId = boundary._mergedIds?.[0] ?? boundary.id
      const startIndex = messages.findIndex((item) => item.id === firstId)
      if (startIndex >= 0) {
        const bounded = messages.slice(startIndex)
        const result =
          bounded.length > maxRawHistoryMessages
            ? bounded.slice(-maxRawHistoryMessages)
            : bounded
        return { messages: result, trimmed: result.length < messages.length }
      }
    }
  }

  if (messages.length > maxRawHistoryMessages) {
    const result =
      keepFrom === 'start'
        ? messages.slice(0, maxRawHistoryMessages)
        : messages.slice(-maxRawHistoryMessages)
    return { messages: result, trimmed: true }
  }

  return { messages, trimmed: false }
}

export function mergeMessagePage(
  current: MessagePage | undefined,
  page: MessagePage,
  direction: PageDirection
): MessagePage {
  const existing = current?.messages || []
  const incoming = new Map(page.messages.map((message) => [message.id, message]))
  const overlap = existing.some((message) => incoming.has(message.id))
  const historicalRefresh = direction === 'latest' && current?.has_after
  if (direction === 'latest' && current && !historicalRefresh && existing.length && !overlap && page.has_before) {
    if ((existing.at(-1)?.created_at ?? 0) > (page.messages.at(-1)?.created_at ?? 0)) return current
    return mergeMessagePage(undefined, page, 'latest')
  }
  let messages: Message[]
  if (!current) messages = page.messages
  else if (historicalRefresh && !overlap) messages = existing
  else if (direction === 'before')
    messages = [
      ...page.messages.filter((message) => !existing.some((item) => item.id === message.id)),
      ...existing.map((message) => incoming.get(message.id) || message)
    ]
  else if (direction === 'latest' && current.has_after)
    messages = existing.map((message) => incoming.get(message.id) || message)
  else
    messages = [
      ...existing.map((message) => incoming.get(message.id) || message),
      ...page.messages.filter((message) => !existing.some((item) => item.id === message.id))
    ]
  const trimmedResult = trimHistoryWindow(messages, direction === 'before' ? 'start' : 'end')
  messages = trimmedResult.messages
  const trimmed = trimmedResult.trimmed
  const completed = { ...current?.timing.completed, ...page.timing?.completed }
  const retained = new Set(messages.map((message) => message.id))
  return {
    messages,
    has_before:
      direction === 'before' || !current ? page.has_before : Boolean(current.has_before || trimmed),
    has_after:
      direction === 'before'
        ? Boolean(current?.has_after || trimmed)
        : historicalRefresh
          ? true
          : page.has_after,
    timing: {
      started_at: page.timing?.started_at,
      completed: Object.fromEntries(Object.entries(completed).filter(([id]) => retained.has(id)))
    }
  }
}

export function updateHistoryMessage(
  window: MessagePage,
  message: Message,
  action: string
): MessagePage {
  const exists = window.messages.some((item) => item.id === message.id)
  if (!exists && (window.has_after || action === 'deleted')) return window
  if (
    !exists &&
    message.created_at &&
    window.messages[0]?.created_at &&
    (message.created_at < window.messages[0].created_at! ||
      (action !== 'created' &&
        window.has_before &&
        message.created_at === window.messages[0].created_at!))
  )
    return window
  const messages =
    action === 'deleted'
      ? window.messages.filter((item) => item.id !== message.id)
      : applyMessage(window.messages, message)
  const timing = { ...window.timing, completed: { ...window.timing.completed } }
  if (
    !exists &&
    isConversationPrompt(message) &&
    message.created_at &&
    Number.isFinite(message.created_at)
  )
    timing.started_at = message.created_at
  const finish =
    message.role === 'assistant' &&
    [...(message.parts || [])]
      .reverse()
      .find((part) => part.type === 'finish' && part.data?.reason !== 'tool_use')?.data
  if (
    finish &&
    finish.reason !== 'tool_use' &&
    timing.started_at &&
    Number.isFinite(finish.time) &&
    timing.completed[message.id] === undefined
  ) {
    timing.completed[message.id] = Math.max(0, Math.floor(finish.time - timing.started_at))
  }
  const { messages: retained, trimmed } = trimHistoryWindow(messages, 'end')
  const retainedIds = new Set(retained.map((item) => item.id))
  timing.completed = Object.fromEntries(
    Object.entries(timing.completed).filter(([id]) => retainedIds.has(id))
  )
  return {
    ...window,
    timing,
    messages: retained,
    has_before: window.has_before || trimmed
  }
}
