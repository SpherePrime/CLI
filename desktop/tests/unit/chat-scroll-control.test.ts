import { describe, expect, it } from 'vitest'
import {
  detectScrolledUp,
  pagingThresholds,
  shouldAwaitPendingAnchor,
  shouldHoldLeavingBottom,
  type PagingAnchor
} from '../../src/renderer/src/features/chat/scrollControl'

describe('chat scroll control and paging anchor guards', () => {
  it('scales paging thresholds below maxScrollTop so short windows do not trigger on first scroll up', () => {
    expect(pagingThresholds(1100, 800)).toEqual({
      beforeThreshold: 120,
      afterThreshold: 120
    })
    expect(pagingThresholds(800, 800)).toEqual({
      beforeThreshold: 0,
      afterThreshold: 0
    })
    expect(pagingThresholds(4000, 800)).toEqual({
      beforeThreshold: 400,
      afterThreshold: 400
    })
  })

  it('keeps before anchor alive during pending load even when live updates change the tail message', () => {
    const anchor: PagingAnchor = {
      id: 'm-10',
      offsetTop: 24,
      offsetBottom: 120,
      scrollHeight: 2400,
      direction: 'before',
      first: 'm-10',
      last: 'm-80'
    }

    expect(shouldAwaitPendingAnchor(anchor, true, 'm-10', 'm-81')).toBe(true)
    expect(shouldAwaitPendingAnchor(anchor, true, 'm-1', 'm-81')).toBe(false)
    expect(shouldAwaitPendingAnchor(anchor, false, 'm-10', 'm-81')).toBe(false)
  })

  it('keeps after anchor alive during pending load even when older boundary changes', () => {
    const anchor: PagingAnchor = {
      id: 'm-80',
      offsetTop: 24,
      offsetBottom: 120,
      scrollHeight: 2400,
      direction: 'after',
      first: 'm-10',
      last: 'm-80'
    }

    expect(shouldAwaitPendingAnchor(anchor, true, 'm-12', 'm-80')).toBe(true)
    expect(shouldAwaitPendingAnchor(anchor, true, 'm-12', 'm-120')).toBe(false)
  })

  it('detects sub-pixel upward scroll while leaving bottom without snapping back', () => {
    expect(
      detectScrolledUp({
        top: 999.5,
        lastTop: 1000,
        maxScrollTop: 1000,
        lastMaxScrollTop: 1000,
        leavingBottom: true
      })
    ).toBe(true)

    expect(
      detectScrolledUp({
        top: 950,
        lastTop: 1000,
        maxScrollTop: 950,
        lastMaxScrollTop: 1000,
        leavingBottom: false
      })
    ).toBe(false)
  })

  it('holds leavingBottom near bottom until user scrolls back to bottom edge', () => {
    expect(
      shouldHoldLeavingBottom({
        leavingBottom: true,
        atBottom: true,
        scrolledUp: false,
        top: 990,
        maxScrollTop: 1000
      })
    ).toBe(true)

    expect(
      shouldHoldLeavingBottom({
        leavingBottom: true,
        atBottom: true,
        scrolledUp: false,
        top: 1000,
        maxScrollTop: 1000
      })
    ).toBe(false)
  })
})
