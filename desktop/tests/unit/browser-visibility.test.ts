import { expect, it } from 'vitest'
import { createBrowserVisibility } from '../../src/renderer/src/features/browser/browserVisibility'

const rect = { x: 100, y: 80, width: 650, height: 720 }

it('restores the viewport after a delayed lightbox hide, even across remounts', async () => {
  const completed: unknown[] = []
  let finishHide!: () => void
  const hidden = new Promise<void>((resolve) => { finishHide = resolve })
  const update = createBrowserVisibility(async (bounds) => {
    if (!bounds) await hidden
    completed.push(bounds)
  })
  await update(rect)
  const hiding = update(null)
  await Promise.resolve()
  const showing = update(rect)
  finishHide()
  await Promise.all([hiding, showing])
  expect(completed).toEqual([rect, null, rect])
})

it('allows a failed show to be retried at identical bounds', async () => {
  let attempts = 0
  const update = createBrowserVisibility(async () => {
    if (++attempts === 1) throw new Error('not ready')
  })
  await expect(update(rect)).rejects.toThrow('not ready')
  await update(rect)
  await update(rect)
  expect(attempts).toBe(2)
})
