import { expect, it, vi } from 'vitest'
import { watchAppearance, watchWinterMotion } from '../../src/renderer/src/features/newYear/watchAppearance'

it('pauses winter motion outside the active window and removes listeners on disable', () => {
  const page = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => focused })
  const view = new EventTarget()
  let focused = true
  const apply = vi.fn()
  const stop = watchWinterMotion(page, view, apply)
  expect(apply).toHaveBeenLastCalledWith('active')
  focused = false
  view.dispatchEvent(new Event('blur'))
  expect(apply).toHaveBeenLastCalledWith('paused')
  page.hidden = true
  focused = true
  view.dispatchEvent(new Event('focus'))
  expect(apply).toHaveBeenLastCalledWith('paused')
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  expect(apply).toHaveBeenLastCalledWith('active')
  stop()
  apply.mockClear()
  view.dispatchEvent(new Event('blur'))
  page.dispatchEvent(new Event('visibilitychange'))
  expect(apply).not.toHaveBeenCalled()
})

it('follows changes while visible, retaining the last good mode across outages', async () => {
  vi.useFakeTimers()
  const page = Object.assign(new EventTarget(), { hidden: false })
  const read = vi
    .fn()
    .mockResolvedValueOnce({ newYearMode: true })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ newYearMode: false })
  const changes: boolean[] = []
  const stop = watchAppearance(page, read, (enabled) => changes.push(enabled))
  try {
    await vi.advanceTimersByTimeAsync(60000)
    expect(changes).toEqual([true])
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(120000)
    expect(read).toHaveBeenCalledTimes(2)
    page.hidden = false
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(changes).toEqual([true, false])
  } finally {
    stop()
    vi.useRealTimers()
  }
})
