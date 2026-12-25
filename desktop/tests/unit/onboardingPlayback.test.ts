import { describe, expect, it } from 'vitest'
import {
  trackWatch,
  advance,
  buildTimeline,
  clock,
  frameAt,
  resumeTime
} from '../../src/renderer/src/features/onboarding/playback'

const timeline = buildTimeline([
  {
    title: 'Workspace',
    steps: [
      { target: 'project', caption: 'Open', seconds: 4 },
      { target: 'composer', caption: 'Type', seconds: 6 }
    ]
  },
  { title: 'Tools', steps: [{ target: 'browser', caption: 'Browse', seconds: 5 }] }
])

describe('guide playback', () => {
  it('indexes each chapter by its exact seek position and duration', () => {
    expect(timeline.duration).toBe(15)
    expect(timeline.chapters).toEqual([
      { title: 'Workspace', start: 0, duration: 10 },
      { title: 'Tools', start: 10, duration: 5 }
    ])
    expect(clock(122.9)).toBe('2:02')
  })

  it('switches caption, scene and step controls together at boundaries', () => {
    expect(frameAt(timeline, 7)).toMatchObject({
      step: { target: 'composer', caption: 'Type', chapter: 0 },
      progress: 0.5,
      previous: 0,
      next: 10
    })
    expect(frameAt(timeline, 10)).toMatchObject({
      step: { target: 'browser', chapter: 1 },
      progress: 0,
      previous: 4,
      next: 15
    })
    expect(frameAt(timeline, 0).previous).toBe(0)
  })

  it('respects playback rate, clamps seek and holds the last frame at completion', () => {
    expect(advance(3, 500, 1.5, timeline.duration)).toBe(3.75)
    expect(advance(14, 2000, 2, timeline.duration)).toBe(15)
    expect(frameAt(timeline, -1).progress).toBe(0)
    expect(frameAt(timeline, 18).progress).toBe(1)
  })

  it('holds the final caption when playing just one chapter', () => {
    expect(frameAt(timeline, 10, 10)).toMatchObject({
      step: { target: 'composer', chapter: 0 },
      progress: 1
    })
  })

  it('only credits continuous watching, including across chapter boundaries', () => {
    const watched = [0, 0]
    trackWatch(timeline, watched, 8, 10)
    expect(watched).toEqual([0, 0])
    trackWatch(timeline, watched, 0, 9)
    trackWatch(timeline, watched, 9, 10.25)
    expect(watched).toEqual([10, 0.25])
    trackWatch(timeline, watched, 10, 15)
    expect(watched).toEqual([10, 5])
  })

  it('resumes unfinished guides only and rejects stale or damaged storage', () => {
    expect(resumeTime('7.3', timeline.duration)).toBe(7.3)
    for (const saved of [null, 'bad', '-2', '15', '999', 'Infinity']) {
      expect(resumeTime(saved, timeline.duration)).toBe(0)
    }
  })
})
