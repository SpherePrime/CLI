import { useLayoutEffect, useRef, useState } from 'react'
import soundtrack from './soundtrack.mp3?url'

type MusicState = {
  time: number
  end: number
  playing: boolean
  speed: number
  seekId: number
}

type TrackState = MusicState & { muted: boolean }

export function createGuideMusic(onFailure: (error: unknown) => void) {
  const track = new Audio()
  const request = new AbortController()
  let url: string | undefined
  let latest: TrackState | undefined
  let applied: TrackState | undefined

  function dispose() {
    if (request.signal.aborted) return
    request.abort()
    track.removeEventListener('error', decodeError)
    track.pause()
    track.removeAttribute('src')
    track.load()
    if (url) URL.revokeObjectURL(url)
    url = undefined
  }

  function fail(error: unknown) {
    if (request.signal.aborted) return
    dispose()
    onFailure(error)
  }

  function decodeError() {
    fail(track.error ?? new Error('Cannot decode guide music'))
  }

  function update(state: TrackState) {
    latest = state
    if (!url) return
    const previous = applied
    applied = state
    const { time, end, speed, muted, playing, seekId } = state
    try {
      const volume = 0.6 * Math.min(1, Math.max(0, (end - time) / 2))
      if (track.volume !== volume) track.volume = volume
      if (previous?.speed !== speed) track.playbackRate = speed
      if (previous?.muted !== muted) track.muted = muted
      if (previous ? previous.seekId !== seekId : time > 0) track.currentTime = time
      if (playing && !previous?.playing) {
        track.play().catch((error) => {
          if (error.name !== 'AbortError') fail(error)
        })
      } else if (!playing && previous?.playing) track.pause()
    } catch (error) {
      fail(error)
    }
  }

  async function load() {
    const response = await fetch(soundtrack, { signal: request.signal })
    if (!response.ok) throw new Error(`Guide music: HTTP ${response.status}`)
    const bytes = await response.arrayBuffer()
    if (request.signal.aborted) return
    if (!bytes.byteLength) throw new Error('Empty guide soundtrack')
    url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }))
    track.addEventListener('error', decodeError)
    track.preload = 'auto'
    track.src = url
    if (latest) update(latest)
  }

  queueMicrotask(() => {
    if (!request.signal.aborted) void load().catch(fail)
  })
  return { update, dispose }
}

export function useGuideMusic({ time, end, playing, speed, seekId }: MusicState) {
  const music = useRef<ReturnType<typeof createGuideMusic> | null>(null)
  const [muted, setMuted] = useState(false)

  useLayoutEffect(() => {
    if (!music.current && !muted) {
      music.current = createGuideMusic((error) => {
        console.warn('Cannot play guide music', error)
        music.current = null
        setMuted(true)
      })
    }
    music.current?.update({ time, end, playing, speed, seekId, muted })
  }, [time, end, playing, speed, seekId, muted])

  useLayoutEffect(() => {
    return () => {
      music.current?.dispose()
      music.current = null
    }
  }, [])

  return { muted, toggleMute: () => setMuted((value) => !value) }
}
