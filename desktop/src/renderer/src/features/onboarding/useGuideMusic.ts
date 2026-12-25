import { useLayoutEffect, useRef, useState } from 'react'
import soundtrack from './soundtrack.mp3'

type MusicState = {
  time: number
  end: number
  playing: boolean
  speed: number
}

export function useGuideMusic({ time, end, playing, speed }: MusicState) {
  const audio = useRef<HTMLAudioElement>(null)
  const [muted, setMuted] = useState(false)

  useLayoutEffect(() => {
    const track = new Audio()
    track.preload = 'metadata'
    track.src = soundtrack
    audio.current = track
    return () => {
      audio.current = null
      track.pause()
      track.removeAttribute('src')
      track.load()
    }
  }, [])

  useLayoutEffect(() => {
    const track = audio.current!
    const volume = 0.6 * Math.min(1, Math.max(0, (end - time) / 2))
    if (track.volume !== volume) track.volume = volume
    if (track.playbackRate !== speed) track.playbackRate = speed
    if (track.muted !== muted) track.muted = muted
    if (Math.abs(track.currentTime - time) > (playing && !track.paused ? 0.2 : 0.01)) {
      track.currentTime = time
    }
  }, [time, end, speed, playing, muted])

  useLayoutEffect(() => {
    const track = audio.current!
    if (!playing) {
      track.pause()
      return
    }
    if (track.paused) {
      track.play().catch((error) => {
        if (error.name !== 'AbortError' && audio.current === track) {
          console.warn('Cannot play guide music', error)
          setMuted(true)
        }
      })
    }
  }, [playing, muted])

  return { muted, toggleMute: () => setMuted((value) => !value) }
}
