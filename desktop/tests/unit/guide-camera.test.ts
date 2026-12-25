import { expect, it } from 'vitest'
import { camera } from '../../src/renderer/src/features/onboarding/camera'
import { frames } from '../../src/renderer/src/features/onboarding/frames'
import { lessons } from '../../src/renderer/src/features/onboarding/lessons'

it('keeps the complete desktop visible and moves between real targets without rebooting the cursor', () => {
  const start = camera('openFolder', 0, 'addProject')
  const end = camera('addProject', 1)
  expect(start.cursorX).toBeCloseTo(end.cursorX)
  expect(start.cursorY).toBeCloseTo(end.cursorY)
  expect(camera('openFolder', 0.6).cursorX).toBeCloseTo(frames.openFolder.x * 14.4)
})

it('keeps focus anchored to the control at its native size', () => {
  for (const { target } of lessons(false).flatMap((chapter) => chapter.steps)) {
    for (const progress of [0, 0.2, 0.45, 0.75, 1]) {
      const view = camera(target, progress)
      expect(view.detail, target).toEqual(camera(target, 0).detail)
      for (const { x, y, w, h } of [view.detail]) {
        expect(Math.min(x, y), target).toBeGreaterThanOrEqual(0)
        expect(x + w, target).toBeLessThanOrEqual(1440.01)
        expect(y + h, target).toBeLessThanOrEqual(810.01)
      }
      if (progress >= 0.45) {
        const { x, y, w, h } = view.detail
        expect(view.cursorX, target).toBeGreaterThanOrEqual(x)
        expect(view.cursorX, target).toBeLessThanOrEqual(x + w)
        expect(view.cursorY, target).toBeGreaterThanOrEqual(y)
        expect(view.cursorY, target).toBeLessThanOrEqual(y + h)
      }
    }
  }
})

it('starts on Prime and completes the main tour within a minute', () => {
  const [main, ...extra] = lessons(false)
  expect(main.steps.reduce((sum, step) => sum + step.seconds, 0)).toBeLessThanOrEqual(60)
  expect(main.steps[0].target).toBe('intro')
  for (const chapter of [main, ...extra])
    for (const step of chapter.steps) {
      expect(step.seconds).toBeLessThanOrEqual(3)
      expect(step.seconds).toBeGreaterThanOrEqual(2)
    }
})
