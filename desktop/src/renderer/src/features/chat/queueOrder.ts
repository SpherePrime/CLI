import type { QueuedPrompt } from '../../../../shared/contracts'

export function queueDisplayOrder(previous: string[], entries: QueuedPrompt[]) {
  const remaining = new Map(entries.map((entry) => [entry.id, entry]))
  const ordered: QueuedPrompt[] = []
  for (const id of previous) {
    const entry = remaining.get(id)
    if (!entry) continue
    ordered.push(entry)
    remaining.delete(id)
  }
  return ordered.concat([...remaining.values()])
}
