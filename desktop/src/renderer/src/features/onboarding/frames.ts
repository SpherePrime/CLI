import { quickFrames } from './quickFrames'
import { extraFrames } from './extraFrames'
import { courseFrames } from './courseFrames'
import { teamFrames } from './teamRegions'

export const frames: Record<string, { src: string; x: number; y: number }> = {
  ...quickFrames,
  ...extraFrames,
  ...courseFrames,
  ...teamFrames
}
