import { expect, it } from 'vitest'
import { responseTarget } from '../../src/renderer/src/features/onboarding/drawScene'
import { lessons } from '../../src/renderer/src/features/onboarding/lessons'
import { frames } from '../../src/renderer/src/features/onboarding/frames'
import { camera, responses } from '../../src/renderer/src/features/onboarding/camera'

it('shows both permission changes independently of the following explanation', () => {
  const steps = lessons(false).flatMap(({ steps }) => steps)
  for (const target of ['fullAccess', 'confirmAccess']) {
    expect(
      steps.some((step) => step.target === target),
      target
    ).toBe(true)
    const result = responseTarget({ target, progress: 0.9, english: false })
    expect(result).toBeTruthy()
    expect(frames[result!].src).not.toBe(frames[target].src)
    expect(camera(target, 0.5).detail.w).toBeGreaterThan(270)
  }
})

it('maps each click to a different captured state and keeps informational stops still', () => {
  for (const { target } of lessons(false).flatMap(({ steps }) => steps)) {
    const result = responseTarget({ target, progress: 0.8, english: false })
    if (!result) {
      expect(responses[target], target).toBe('hover')
      expect(camera(target, 0.46).click, target).toBe(0)
    } else {
      expect(frames[result]?.src, target).toBeTruthy()
      expect(frames[result].src, target).not.toBe(frames[target].src)
      if (target !== 'draft') expect(camera(target, 0.46).click, target).toBeGreaterThan(0)
    }
  }
})

it('does not click through explanations or treat unrelated cuts as results', () => {
  expect(
    responseTarget({ target: 'openFolder', previousTarget: 'model', progress: 0.9, english: false })
  ).toBeUndefined()
  expect(camera('openFolder', 0.6).click).toBe(0)
})
