import { useLayoutEffect, useRef, useState } from 'react'
import { advance, buildTimeline, frameAt, resumeTime, trackWatch } from './playback'

type Timeline = ReturnType<typeof buildTimeline>

function load(key: string, timeline: Timeline) {
  let time = 0
  let watched: unknown
  try {
    time = resumeTime(localStorage.getItem(`${key}.progress`), timeline.duration)
    watched = JSON.parse(localStorage.getItem(`${key}.watched`) ?? '[]')
  } catch (error) {
    console.warn('Cannot restore guide progress', error)
  }
  return {
    time,
    courseTime: time,
    watched: timeline.chapters.map(({ duration }, index) => {
      const seconds = Array.isArray(watched) && watched[index]
      return typeof seconds === 'number' && seconds > 0 && seconds <= duration ? seconds : 0
    })
  }
}

export function usePlayback(key: string, timeline: Timeline) {
  const [record] = useState(() => load(key, timeline))
  const [time, setTime] = useState(record.time)
  const [seekId, setSeekId] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [chapter, setChapter] = useState<number | null>(null)
  const selected = chapter === null ? null : timeline.chapters[chapter]
  const start = selected?.start ?? 0
  const end = start + (selected?.duration ?? timeline.duration)
  const ended = time >= end
  const frame = frameAt(timeline, time, end)
  const savedSecond = useRef(Math.floor(time))

  function moveTo(position: number, index: number | null) {
    record.time = position
    if (index === null) record.courseTime = position
    setTime(position)
  }

  function seek(position: number) {
    setSeekId((id) => id + 1)
    moveTo(Math.max(start, Math.min(end, position)), chapter)
    if (record.time === end) setPlaying(false)
  }

  function play(index: number | null, position: number) {
    setSeekId((id) => id + 1)
    setChapter(index)
    moveTo(position, index)
    setPlaying(true)
  }

  function returnToCourse() {
    setPlaying(false)
    setChapter(null)
    moveTo(record.courseTime, null)
  }

  function toggle() {
    if (ended) play(chapter, start)
    else setPlaying(!playing)
  }

  useLayoutEffect(() => {
    function save() {
      try {
        localStorage.setItem(`${key}.progress`, String(record.courseTime))
        localStorage.setItem(`${key}.watched`, JSON.stringify(record.watched))
      } catch (error) {
        console.warn('Cannot save guide progress', error)
      }
    }
    if (!playing) save()
    function pauseWhenHidden() {
      if (document.hidden) setPlaying(false)
    }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', pauseWhenHidden)
    let request = 0
    let last = performance.now()
    function tick(now: number) {
      const from = record.time
      const next = advance(from, Math.max(0, Math.min(now - last, 250)), speed, end)
      last = now
      trackWatch(timeline, record.watched, from, next)
      moveTo(next, chapter)
      if (Math.floor(next) !== savedSecond.current) {
        savedSecond.current = Math.floor(next)
        save()
      }
      if (next >= end) setPlaying(false)
      else request = requestAnimationFrame(tick)
    }
    if (playing) request = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(request)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', pauseWhenHidden)
      save()
    }
  }, [key, record, timeline, chapter, end, speed, playing])

  return {
    time,
    start,
    end,
    chapter,
    frame,
    ended,
    playing,
    speed,
    setSpeed,
    toggle,
    seekId,
    seek,
    play,
    returnToCourse,
    watched: record.watched
  }
}
