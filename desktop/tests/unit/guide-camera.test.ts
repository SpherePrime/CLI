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

it('keeps both the original control and the enlarged detail within the full canvas', () => {
  for (const { target } of lessons(false).flatMap((chapter) => chapter.steps)) {
    for (const progress of [0, 0.2, 0.45, 0.75, 1]) {
      const view = camera(target, progress)
      for (const { x, y, w, h } of [view.source, view.detail]) {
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

it('shows the cart reacting to each click and the final total', () => {
  const keys = lessons(false)[0].steps.map((step) => step.target)
  const first = keys.indexOf('addAgain') - 1
  expect(keys.slice(first, first + 4)).toEqual(['result', 'addAgain', 'removeOne', 'total'])
  expect(new Set(keys.slice(first, first + 3).map((key) => frames[key].src)).size).toBe(3)
})
