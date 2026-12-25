import { expect, it } from 'vitest'
import { camera } from '../../src/renderer/src/features/onboarding/camera'

it('starts with the whole interface visible before moving toward the target', () => {
  expect(camera(85, 15, 0)).toMatchObject({ scale: 1, left: 0, top: 0 })
})

it('centers a control in the detail view and keeps the cursor aligned', () => {
  const view = camera(40, 60, 0.6)
  expect(view.scale).toBeGreaterThan(1.5)
  expect(view.cursorX).toBeCloseTo(50)
  expect(view.cursorY).toBeCloseTo(50)
})

it('never pans past the screenshot or loses a control at the edge', () => {
  for (const x of [1, 25, 50, 80, 99]) {
    for (const progress of [0, 0.2, 0.45, 0.75, 1]) {
      const view = camera(x, 100 - x, progress)
      for (const offset of [view.left, view.top]) {
        expect(offset).toBeLessThanOrEqual(0)
        expect(offset + view.scale * 100).toBeGreaterThanOrEqual(99.99)
      }
      if (progress >= 0.45) {
        expect(view.cursorX).toBeCloseTo(x * view.scale + view.left)
        expect(view.cursorY).toBeCloseTo((100 - x) * view.scale + view.top)
      }
    }
  }
})
