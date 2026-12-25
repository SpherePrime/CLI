import { modeRegions, modeResponses } from './modeRegions'
import { extraRegions, extraResponses } from './extraRegions'
import { teamRegions, teamResponses } from './teamRegions'
import { quickRegions, quickResponses } from './quickFrames'
import { frames } from './frames'

const regions: Record<string, [number, number, number, number]> = {
  ...quickRegions,
  ...modeRegions,
  ...extraRegions,
  ...teamRegions
}
export const responses: Record<string, string> = {
  ...quickResponses,
  ...modeResponses,
  ...extraResponses,
  ...teamResponses
}
export function ease(value: number) {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
export function camera(target: string, progress: number, previousTarget?: string) {
  const frame = frames[target],
    prev = frames[previousTarget ?? 'intro']
  const [x, y, w, h] = regions[target]
  const travel = ease(progress / 0.27)
  const dx = (frame.x - prev.x) * 14.4,
    dy = (frame.y - prev.y) * 8.1
  const arc = Math.sin(travel * Math.PI) * Math.min(42, Math.hypot(dx, dy) * 0.08)
  return {
    detail: { x, y, w, h },
    focus: ease((progress - 0.19) / 0.1) * ease((1 - progress) / 0.17),
    click:
      responses[target] && responses[target] !== 'hover' && target !== 'draft'
        ? ease((progress - 0.38) / 0.16)
        : 0,
    cursorX: prev.x * 14.4 + dx * travel,
    cursorY: prev.y * 8.1 + dy * travel + arc * (frame.y > 50 ? -1 : 1)
  }
}
