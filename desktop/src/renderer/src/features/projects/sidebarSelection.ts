import { isPendingSessionId } from '../../../../shared/pendingSession'

export type SidebarItem = { path: string; id?: string }

export function isSelected(items: SidebarItem[], target: SidebarItem) {
  return items.some((item) => item.path === target.path && item.id === target.id)
}

export function toggleSelection(items: SidebarItem[], target: SidebarItem) {
  if (isPendingSessionId(target.id)) return items
  if ((items[0]?.id === undefined) !== (target.id === undefined)) return [target]
  return isSelected(items, target)
    ? items.filter((item) => item.path !== target.path || item.id !== target.id)
    : [...items, target]
}

export async function deleteSelection<Item extends SidebarItem>(
  items: Item[],
  remove: (item: Item) => Promise<void>
) {
  const failures: { item: Item; error: unknown }[] = []
  for (const item of items) {
    try {
      await remove(item)
    } catch (error) {
      failures.push({ item, error })
    }
  }
  return failures
}
