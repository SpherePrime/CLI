import type { Message } from '../../../../shared/contracts'
import type { RunStep } from '../../../../shared/customAgents'

import { toolTitle } from '../chat/toolTitle'

export function stepActivity(step: RunStep): string {
  if (step.kind === 'assistant_text') return 'Ответ агента'
  if (step.kind === 'llm_step') return 'Шаг завершён'
  if (step.kind === 'tool_result')
    return step.status === 'failed' ? 'Ошибка инструмента' : 'Получен результат'
  if (step.kind !== 'tool_call') return step.title
  let input: unknown
  try {
    input = JSON.parse(step.detail)
  } catch {
    input = null
  }
  const { label, detail } = toolTitle(step.title, input, (source) => source)
  return detail ? `${label} · ${detail}` : label
}

type ToolPart = Message['parts'][number]
type TimelineItem =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; part: ToolPart }
  | { kind: 'event'; step: RunStep }

export function runTimeline(steps: RunStep[], output: string): TimelineItem[] {
  const items: TimelineItem[] = []
  const pending = new Map<string, ToolPart[]>()
  let lastMessage: string | undefined
  for (const step of steps) {
    if (step.kind === 'llm_step') continue
    if (step.kind === 'assistant_text') {
      const previous = items.at(-1)
      if (previous?.kind === 'text') {
        previous.text += step.detail
        lastMessage = previous.text
      } else {
        items.push({ kind: 'text', text: step.detail })
        lastMessage = step.detail
      }
      continue
    }
    const key = step.call_id ? `id:${step.call_id}` : `name:${step.title}`
    if (step.kind === 'tool_call') {
      const part = { type: 'tool_call', data: { name: step.title, input: step.detail } }
      const queue = pending.get(key) || []
      queue.push(part)
      pending.set(key, queue)
      items.push({ kind: 'tool', part })
    } else if (step.kind === 'tool_result') {
      const call = pending.get(key)?.shift()
      const result = { content: step.detail, is_error: step.status === 'failed' }
      if (call) call.data.result = result
      else
        items.push({
          kind: 'tool',
          part: { type: 'tool_result', data: { name: step.title, ...result } }
        })
    } else {
      items.push({ kind: 'event', step })
    }
  }
  if (output && output.trim() !== lastMessage?.trim()) items.push({ kind: 'text', text: output })
  return items
}
