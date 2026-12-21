import { expect, it, vi } from 'vitest'
import { watchAppearance } from '../../src/renderer/src/features/newYear/watchAppearance'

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
