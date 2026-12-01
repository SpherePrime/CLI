import type { Message } from './contracts'
function hasTerminalFinish(message: Message): boolean {
  return (message.parts || []).some(
    (part) => part.type === 'finish' && part.data?.reason !== 'tool_use'
  )
}

export function applyMessage(messages: Message[], message: Message): Message[] {
  const index = messages.findIndex((item) => item.id === message.id)
  if (index < 0) {
    if (typeof message.created_at === 'number') {
      const insertAt = messages.findIndex(
        (item) => typeof item.created_at === 'number' && item.created_at > message.created_at!
      )
      if (insertAt >= 0) {
        return [...messages.slice(0, insertAt), message, ...messages.slice(insertAt)]
      }
    }
    return [...messages, message]
  }
  const existing = messages[index]
  if (
    typeof existing.updated_at === 'number' &&
    typeof message.updated_at === 'number' &&
    message.updated_at < existing.updated_at
  ) {
    return messages
  }
  if (
    hasTerminalFinish(existing) &&
    !hasTerminalFinish(message) &&
    (typeof existing.updated_at !== 'number' ||
      typeof message.updated_at !== 'number' ||
      message.updated_at <= existing.updated_at)
  ) {
    return messages
  }
  return messages.map((item, position) => (position === index ? message : item))
}
export function visibleMessageText(text: string, role: string): string {
  if (role !== 'user') return text
  return text.replace(
    /\n\n<working-context>\n(?=(?:Task goal:|Constraints:|Acceptance criteria:|Source:))[\s\S]*\n<\/working-context>$/,
    ''
  )
}
export function textContent(message: Message): string {
  return (message.parts || [])
    .filter((part) => part.type === 'text' && !part.data.hidden)
    .map((part) => visibleMessageText(part.data.text || '', message.role))
    .join('\n')
}
