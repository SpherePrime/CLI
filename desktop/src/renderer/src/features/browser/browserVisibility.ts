import type { RectBounds } from './overlayCoverage'

export function createBrowserVisibility(apply: (bounds: RectBounds | null) => Promise<void>) {
  let requested = ''
  let pending = Promise.resolve()
  return (bounds: RectBounds | null) => {
    const next = JSON.stringify(bounds)
    if (requested === next) return pending
    requested = next
    const run = () => apply(bounds)
    const operation = pending.then(run, run).catch((error) => {
      if (pending === operation) requested = ''
      throw error
    })
    pending = operation
    return operation
  }
}

export const updateBrowserVisibility = createBrowserVisibility((bounds) =>
  bounds ? window.prime.browserShow(bounds) : window.prime.browserHide()
)
