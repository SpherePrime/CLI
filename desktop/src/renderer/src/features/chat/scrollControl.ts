import type { PageDirection } from './messageWindow'

export type PagingAnchor = {
  id: string
  offsetTop: number
  offsetBottom: number
  scrollHeight: number
  direction: PageDirection
  first?: string
  last?: string
}

export function pagingThresholds(scrollHeight: number, clientHeight: number) {
  const maxScrollTop = Math.max(0, scrollHeight - clientHeight)
  const threshold = Math.min(400, maxScrollTop * 0.4)
  return { beforeThreshold: threshold, afterThreshold: threshold }
}

export function shouldAwaitPendingAnchor(
  anchor: PagingAnchor,
  pending: boolean,
  firstId?: string,
  lastId?: string
): boolean {
  if (!pending) return false
  if (anchor.direction === 'before') return anchor.first === firstId
  if (anchor.direction === 'after') return anchor.last === lastId
  return false
}

export function detectScrolledUp({
  top,
  lastTop,
  maxScrollTop,
  lastMaxScrollTop,
  leavingBottom
}: {
  top: number
  lastTop: number
  maxScrollTop: number
  lastMaxScrollTop: number
  leavingBottom: boolean
}): boolean {
  const clampedByShrink = maxScrollTop < lastMaxScrollTop - 1 && top >= maxScrollTop - 2
  if (clampedByShrink) return false
  return top < lastTop - 1 || (leavingBottom && top < lastTop - 0.1)
}

export function shouldHoldLeavingBottom({
  leavingBottom,
  atBottom,
  scrolledUp,
  top,
  maxScrollTop
}: {
  leavingBottom: boolean
  atBottom: boolean
  scrolledUp: boolean
  top: number
  maxScrollTop: number
}): boolean {
  return leavingBottom && atBottom && (scrolledUp || top < maxScrollTop - 2)
}
