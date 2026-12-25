import { expect, it } from 'vitest'
import { lessons } from '../../src/renderer/src/features/onboarding/lessons'
import { frames } from '../../src/renderer/src/features/onboarding/frames'

it('keeps saved playback positions valid when switching languages', () => {
  const ru = lessons(false)
  const en = lessons(true)
  expect(ru.length).toBeGreaterThanOrEqual(4)
  expect(en).toHaveLength(ru.length)
  for (const [index, chapter] of ru.entries()) {
    const translated = en[index]
    expect(translated.title).not.toBe(chapter.title)
    expect(translated.steps).toHaveLength(chapter.steps.length)
    for (const [step, { target, seconds, caption }] of chapter.steps.entries()) {
      expect(translated.steps[step]).toMatchObject({ target, seconds })
      expect(translated.steps[step].caption).not.toBe(caption)
      expect(seconds).toBeGreaterThan(0)
      const frame = frames[target]
      expect(frame, target).toBeDefined()
      expect(frame.src).toBeTruthy()
      for (const coordinate of [frame.x, frame.y]) {
        expect(coordinate).toBeGreaterThan(0)
        expect(coordinate).toBeLessThan(100)
      }
    }
  }
})
