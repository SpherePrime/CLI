type Step = { target: string; caption: string; seconds: number }
type Timeline = ReturnType<typeof buildTimeline>

export function buildTimeline(lessons: { title: string; steps: Step[] }[]) {
  const steps: (Step & { chapter: number; start: number })[] = []
  let duration = 0
  const chapters = lessons.map((lesson, chapter) => {
    const start = duration
    for (const step of lesson.steps) {
      steps.push({ ...step, chapter, start: duration })
      duration += step.seconds
    }
    return { title: lesson.title, start, duration: duration - start }
  })
  return { steps, chapters, duration }
}

export function frameAt({ steps, duration }: Timeline, time: number, end = duration) {
  const index = Math.max(
    0,
    steps.findLastIndex((step) => step.start <= time && step.start < end)
  )
  const step = steps[index]
  return {
    step,
    progress: Math.max(0, Math.min(1, (time - step.start) / step.seconds)),
    previous: steps[index - 1]?.start ?? 0,
    next: steps[index + 1]?.start ?? duration
  }
}

export function advance(time: number, elapsedMs: number, speed: number, end: number) {
  return Math.min(end, time + (elapsedMs * speed) / 1000)
}

export function trackWatch({ chapters }: Timeline, watched: number[], from: number, to: number) {
  chapters.forEach(({ start, duration }, index) => {
    if (from <= start + watched[index] && to > start) {
      watched[index] = Math.max(watched[index], Math.min(duration, to - start))
    }
  })
}

export function resumeTime(saved: string | null, duration: number) {
  const time = Number(saved)
  return time > 0 && time < duration ? time : 0
}

export function clock(time: number) {
  return `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`
}
