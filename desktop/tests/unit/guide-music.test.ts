import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGuideMusic } from '../../src/renderer/src/features/onboarding/useGuideMusic'

const initial = { time: 0, speed: 1, end: 100, playing: true, muted: false, seekId: 0 }

function setup(response: Promise<Response> = Promise.resolve(new Response('track'))) {
  const seek = vi.fn()
  const track = Object.assign(new EventTarget(), {
    src: '',
    volume: 1,
    muted: false,
    playbackRate: 1,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    removeAttribute: vi.fn(),
    load: vi.fn()
  })
  Object.defineProperty(track, 'currentTime', { get: () => 0, set: seek })
  vi.stubGlobal(
    'Audio',
    class {
      constructor() {
        return track
      }
    }
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(() => response)
  )
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:guide')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const fail = vi.fn()
  const music = createGuideMusic(fail)
  return { track, seek, create, revoke, fail, music }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('guide music', () => {
  it('fetches a single complete MP3 blob and revokes it on close', async () => {
    const { music, track, create, revoke } = setup()
    music.update(initial)
    await vi.waitFor(() => expect(track.src).toBe('blob:guide'))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0]).toMatchObject({ type: 'audio/mpeg', size: 5 })
    music.dispose()
    expect(track.pause).toHaveBeenCalled()
    expect(revoke).toHaveBeenCalledWith('blob:guide')
  })

  it('never chases a stalled audio clock on ordinary frames or speed changes', async () => {
    const { music, track, seek } = setup()
    music.update(initial)
    await vi.waitFor(() => expect(track.play).toHaveBeenCalledOnce())
    for (let frame = 1; frame <= 240; frame++) music.update({ ...initial, time: frame / 60 })
    music.update({ ...initial, time: 4, speed: 2, muted: true })
    expect(track.playbackRate).toBe(2)
    expect(track.muted).toBe(true)
    expect(seek).not.toHaveBeenCalled()
    expect(track.play).toHaveBeenCalledOnce()
    music.update({ ...initial, time: 99, seekId: 1 })
    expect(seek).toHaveBeenCalledExactlyOnceWith(99)
    expect(track.volume).toBeCloseTo(0.3)
    music.update({ ...initial, time: 100, seekId: 1, playing: false })
    expect(track.pause).toHaveBeenCalled()
    expect(track.volume).toBe(0)
    music.dispose()
  })

  it('uses the latest chapter position when loading finishes and honors paused seeks', async () => {
    const { music, track, seek } = setup()
    music.update(initial)
    music.update({ ...initial, time: 30, seekId: 1, playing: false })
    await vi.waitFor(() => expect(seek).toHaveBeenCalledWith(30))
    expect(track.play).not.toHaveBeenCalled()
    music.update({ ...initial, time: 42, seekId: 2, playing: false })
    expect(seek).toHaveBeenLastCalledWith(42)
    music.update({ ...initial, time: 42, seekId: 2 })
    expect(track.play).toHaveBeenCalledOnce()
    music.dispose()
  })

  it('does not fetch twice across synchronous StrictMode cleanup and remount', async () => {
    const { music, track, create, fail } = setup()
    music.update(initial)
    music.dispose()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fetch).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(track.play).not.toHaveBeenCalled()
    expect(fail).not.toHaveBeenCalled()
    const remount = createGuideMusic(fail)
    remount.update(initial)
    await vi.waitFor(() => expect(track.play).toHaveBeenCalledOnce())
    expect(fetch).toHaveBeenCalledOnce()
    remount.dispose()
  })

  it('aborts in-flight downloads and ignores late responses', async () => {
    const { music, track, create, fail } = setup()
    music.update(initial)
    await Promise.resolve()
    expect(fetch).toHaveBeenCalledOnce()
    music.dispose()
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(create).not.toHaveBeenCalled()
    expect(track.play).not.toHaveBeenCalled()
    expect(fail).not.toHaveBeenCalled()
  })

  it.each([new Response(null), new Response('missing', { status: 404 })])(
    'reports unusable responses without playback',
    async (response) => {
      const { music, track, fail } = setup(Promise.resolve(response))
      music.update(initial)
      await vi.waitFor(() => expect(fail).toHaveBeenCalledOnce())
      expect(track.play).not.toHaveBeenCalled()
      music.dispose()
    }
  )

  it('reports playback rejection without repeated play attempts', async () => {
    const { music, track, fail, revoke } = setup()
    track.play.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
    music.update(initial)
    await vi.waitFor(() => expect(fail).toHaveBeenCalledOnce())
    music.update({ ...initial, time: 4 })
    expect(track.play).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledWith('blob:guide')
    music.dispose()
  })

  it('reports decode failures once and stops retrying on each frame', async () => {
    const { music, track, fail } = setup()
    music.update(initial)
    await vi.waitFor(() => expect(track.play).toHaveBeenCalledOnce())
    track.dispatchEvent(new Event('error'))
    music.update({ ...initial, time: 3 })
    expect(fail).toHaveBeenCalledOnce()
    expect(track.play).toHaveBeenCalledOnce()
    music.dispose()
  })
})
