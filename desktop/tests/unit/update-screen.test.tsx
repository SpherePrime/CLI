import { afterEach, describe, expect, it, vi } from 'vitest'
import { scheduleRestart } from '../../src/renderer/src/features/updates/restart'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nProvider } from '../../src/renderer/src/i18n'
import {
  shouldShowUpdateScreen,
  UpdateScreen
} from '../../src/renderer/src/features/updates/UpdateScreen'

describe('UpdateScreen', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('only restarts after five uninterrupted idle seconds, even with terminals', async () => {
    vi.useFakeTimers()
    const host = { busy: true, dirty: false, terminals: 1 }
    const install = vi.fn(async () => {})
    const show = vi.fn()
    scheduleRestart(async () => host, install, show)
    await vi.advanceTimersByTimeAsync(8000)
    expect(show).toHaveBeenLastCalledWith({ phase: 'waiting', terminals: 1 })
    host.busy = false
    await vi.advanceTimersByTimeAsync(5000)
    host.dirty = true
    await vi.advanceTimersByTimeAsync(1000)
    expect(show).toHaveBeenLastCalledWith({ phase: 'saving', terminals: 1 })
    host.dirty = false
    await vi.advanceTimersByTimeAsync(5999)
    expect(install).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(7000)
    expect(install).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('only forces on explicit request and protects unsaved edits', async () => {
    vi.useFakeTimers()
    const host = { busy: true, dirty: true, terminals: 0 }
    const install = vi.fn(async () => {})
    const job = scheduleRestart(async () => host, install, vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    job.force()
    await vi.advanceTimersByTimeAsync(0)
    expect(install).not.toHaveBeenCalled()
    host.dirty = false
    job.force()
    await vi.advanceTimersByTimeAsync(0)
    expect(install).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('rechecks after failures and cleans up on unmount', async () => {
    vi.useFakeTimers()
    const inspect = vi.fn(async () => ({ busy: false, dirty: false, terminals: 0 }))
    inspect.mockRejectedValueOnce(new Error('offline'))
    const install = vi.fn(async () => {})
    const job = scheduleRestart(inspect, install, vi.fn())
    await vi.advanceTimersByTimeAsync(7000)
    expect(inspect.mock.calls.length).toBeGreaterThan(1)
    job.stop()
    await vi.advanceTimersByTimeAsync(10000)
    expect(install).not.toHaveBeenCalled()
  })

  it('renders nothing before ready', () => {
    const markup = renderToStaticMarkup(
      <I18nProvider language="ru">
        <UpdateScreen ready={false} />
      </I18nProvider>
    )
    expect(markup).toBe('')
  })

  it('shows downloaded and error states even when error omits version', () => {
    expect(shouldShowUpdateScreen(false, { state: 'downloaded', version: '0.4.115' })).toBe(false)
    expect(shouldShowUpdateScreen(true, { state: 'downloaded', version: '0.4.115' })).toBe(true)
    expect(shouldShowUpdateScreen(true, { state: 'error', message: 'failed' })).toBe(true)
    expect(shouldShowUpdateScreen(true, { state: 'current', version: '0.4.115' })).toBe(false)
  })
})
