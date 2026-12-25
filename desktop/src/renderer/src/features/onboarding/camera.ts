import { frames } from './frames'

const regions: Record<string, [number, number, number, number]> = {
  addProject: [69, 54, 250, 44],
  openFolder: [69, 54, 250, 44],
  project: [76, 148, 240, 52],
  newChat: [77, 201, 238, 81],
  draft: [354, 665, 966, 117],
  composer: [354, 665, 966, 117],
  attach: [366, 728, 39, 43],
  model: [1110, 728, 91, 42],
  modelMenu: [896, 606, 304, 125],
  modelChoice: [750, 318, 439, 143],
  permissions: [527, 730, 35, 38],
  confirmAccess: [529, 514, 332, 216],
  send: [1265, 727, 44, 44],
  worker: [1040, 148, 324, 130],
  workerPrompt: [1038, 687, 328, 105],
  gitFile: [1035, 144, 334, 139],
  terminalTab: [342, 523, 112, 49],
  agentSettings: [89, 318, 216, 45],
  parallel: [382, 432, 753, 87],
  limit: [381, 524, 758, 124],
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
  const frame = frames[target]
  const prev = previousTarget ? frames[previousTarget] : frame
  const cartTargets = ['result', 'addAgain', 'removeOne', 'total']
  const cart = cartTargets.includes(target)
  const [x, y, w, h] = cart
    ? [1029, 146, 346, 655]
    : (regions[target] ?? [frame.x * 14.4 - 21, frame.y * 8.1 - 21, 42, 42])
  const focus = cart ? 1 : ease((progress - 0.13) / 0.18) * ease((1 - progress) / 0.18)
  const scale = 1 + (cart ? 0.13 : Math.min(1.7, 1260 / w - 1)) * focus
  const resize = (position: number, size: number, limit: number) => {
    const center = position + size / 2
    return Math.max(14, Math.min(limit - size * scale - 14, center - (size * scale) / 2))
  }
  const detail = { x: resize(x, w, 1440), y: resize(y, h, 810), w: w * scale, h: h * scale }
  const travel = ease(progress / 0.29)
  const fromCart = cart && previousTarget && cartTargets.includes(previousTarget)
  const startX = fromCart ? detail.x + (prev.x * 14.4 - x) * scale : prev.x * 14.4
  const startY = fromCart ? detail.y + (prev.y * 8.1 - y) * scale : prev.y * 8.1
  const dx = frame.x * 14.4 - startX
  const dy = frame.y * 8.1 - startY
  const arc = Math.sin(travel * Math.PI) * Math.min(65, Math.hypot(dx, dy) * 0.1)
  const click = ease((progress - 0.58) / 0.21)
  return {
    source: { x, y, w, h },
    detail,
    focus,
    click,
    cart,
    cursorX: startX + dx * travel,
    cursorY: startY + dy * travel + arc * (frame.y > 50 ? -1 : 1),
    tipX: detail.x + (frame.x * 14.4 - x) * scale,
    tipY: detail.y + (frame.y * 8.1 - y) * scale
  }
}
