import { frames } from './frames'

const regions: Record<string, [number, number, number, number]> = {
  project: [76, 148, 240, 52],
  draft: [355, 667, 963, 113],
  composer: [355, 667, 963, 113],
  model: [1110, 728, 91, 42],
  modelMenu: [980, 636, 130, 35],
  modelChoice: [750, 357, 432, 51],
  confirmAccess: [539, 560, 311, 74],
  worker: [1040, 148, 324, 130],
  workerPrompt: [1038, 687, 328, 105],
  gitFile: [1035, 221, 334, 30],
  terminalTab: [342, 523, 112, 49],
  agentSettings: [89, 318, 216, 45],
  limit: [382, 551, 752, 42],
  agentList: [362, 58, 165, 42],
  newAgent: [262, 149, 101, 42],
  agentManual: [318, 145, 404, 41],
  agentPreset: [722, 197, 401, 79],
  agentName: [316, 362, 403, 66],
  agentRole: [721, 362, 403, 66],
  agentTrigger: [316, 433, 403, 64],
  agentModel: [721, 433, 403, 64],
  agentChain: [316, 501, 808, 67],
  agentDescription: [316, 477, 808, 65],
  agentPrompt: [316, 546, 808, 111],
  agentProject: [316, 657, 315, 31],
  agentCreate: [969, 691, 154, 41],
  automations: [541, 527, 136, 38],
  newAutomation: [1186, 105, 179, 39],
  autoName: [358, 270, 984, 65],
  autoPrompt: [358, 336, 984, 124],
  autoTrigger: [358, 460, 493, 69],
  autoTime: [851, 460, 492, 69],
  autoEnabled: [361, 571, 101, 33],
  autoSave: [362, 648, 92, 37]
}
export function ease(value: number) {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
export function camera(target: string, progress: number, previousTarget?: string) {
  const frame = frames[target],
    prev = frames[previousTarget ?? 'intro']
  const [x, y, w, h] = regions[target] ?? [frame.x * 14.4 - 18, frame.y * 8.1 - 18, 36, 36]
  const travel = ease(progress / 0.26)
  const dx = (frame.x - prev.x) * 14.4,
    dy = (frame.y - prev.y) * 8.1
  const arc = Math.sin(travel * Math.PI) * Math.min(42, Math.hypot(dx, dy) * 0.08)
  return {
    detail: { x, y, w, h },
    focus: ease((progress - 0.1) / 0.17) * ease((1 - progress) / 0.17),
    click: ease((progress - 0.48) / 0.2),
    cursorX: prev.x * 14.4 + dx * travel,
    cursorY: prev.y * 8.1 + dy * travel + arc * (frame.y > 50 ? -1 : 1)
  }
}
