import { camera, ease } from './camera'
import { frames } from './frames'

export type SceneProps = {
  english: boolean
  target: string
  progress: number
  previousTarget?: string
  nextTarget?: string
}

const outputs: Record<string, string> = {
  model: 'modelMenu',
  modelMenu: 'modelChoice',
  permissions: 'confirmAccess',
  workspace: 'chatAgents',
  chatAgents: 'worker',
  worker: 'workerPrompt',
  terminal: 'terminalTab',
  git: 'gitFile',
  browser: 'result',
  agents: 'agentList',
  agentList: 'newAgent',
  newAgent: 'agentManual',
  settings: 'agentSettings',
  agentSettings: 'parallel',
  tools: 'automations',
  automations: 'newAutomation',
  newAutomation: 'autoName',
  result: 'addAgain',
  addAgain: 'removeOne',
  removeOne: 'total'
}

export function responseTarget({ target, nextTarget }: SceneProps) {
  return nextTarget && outputs[target] === nextTarget ? nextTarget : undefined
}

function round(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function pointer(ctx: CanvasRenderingContext2D, x: number, y: number, click: number) {
  ctx.save()
  ctx.translate(x, y)
  if (click > 0 && click < 1) {
    ctx.strokeStyle = `rgba(255,164,101,${1 - click})`
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.arc(0, 0, 9 + 46 * click, 0, Math.PI * 2)
    ctx.stroke()
  }
  const size = 1 - 0.21 * Math.sin(click * Math.PI)
  ctx.scale(x > 1400 ? -size : size, y > 770 ? -size : size)
  ctx.shadowColor = '#080812b0'
  ctx.shadowBlur = 6
  ctx.shadowOffsetY = 3
  ctx.fillStyle = 'white'
  ctx.lineWidth = 2.2
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#16171d'
  ctx.beginPath()
  ctx.moveTo(0, 0)
  for (const [a, b] of [
    [10, 35],
    [16, 23],
    [24, 35],
    [30, 31],
    [22, 19],
    [35, 18]
  ])
    ctx.lineTo(a, b)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  props: SceneProps,
  image: HTMLImageElement,
  response?: HTMLImageElement
) {
  const { target, progress, previousTarget } = props
  const view = camera(target, progress, previousTarget)
  const { source, detail, cart, click } = view
  const reveal = response ? ease((progress - 0.66) / 0.105) : 0
  const alpha = view.focus * (cart ? 1 : 1 - reveal)
  ctx.save()
  ctx.scale(ctx.canvas.width / 1440, ctx.canvas.height / 810)
  ctx.drawImage(image, 0, 0, 1440, 810)
  const typed = ease((progress - 0.18) / 0.61)
  const caret = 378 + 342 * typed
  if (target === 'draft') ctx.drawImage(image, 760, 690, 10, 24, caret, 690, 721 - caret, 24)
  if (response && reveal) {
    ctx.globalAlpha = reveal
    ctx.drawImage(response, 0, 0, 1440, 810)
    ctx.globalAlpha = 1
  }
  ctx.fillStyle = `rgba(6,7,12,${alpha * (cart ? 0.76 : 0.51)})`
  if (cart) {
    const glow = ctx.createRadialGradient(
      940 + (target === 'result' && !previousTarget ? progress * 60 : 0),
      300,
      30,
      820,
      320,
      900
    )
    glow.addColorStop(0, '#663926')
    glow.addColorStop(0.52, '#2c1e21')
    glow.addColorStop(1, '#11101a')
    ctx.fillStyle = glow
  }
  ctx.fillRect(0, 0, 1440, 810)
  const { x, y, w, h } = detail
  ctx.save()
  ctx.globalAlpha = alpha
  round(ctx, x, y, w, h, Math.min(18, h / 5))
  ctx.shadowColor = '#000b'
  ctx.shadowBlur = 30
  ctx.shadowOffsetY = 12
  ctx.fillStyle = '#1b1b20'
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.clip()
  const paint = (img: HTMLImageElement) =>
    ctx.drawImage(img, source.x, source.y, source.w, source.h, x, y, w, h)
  paint(image)
  if (cart && response && reveal) {
    ctx.globalAlpha = reveal
    paint(response)
  }
  if (target === 'draft') {
    const scale = w / source.w
    const left = x + (caret - source.x) * scale
    ctx.drawImage(image, 760, 690, 10, 24, left, y + 25 * scale, (721 - caret) * scale, 24 * scale)
    ctx.fillStyle = '#ffa36d'
    ctx.fillRect(left, y + 26 * scale, 2, 20 * scale)
  }
  ctx.restore()
  ctx.strokeStyle = `rgba(255,164,109,${alpha * 0.94})`
  ctx.lineWidth = 3
  ctx.stroke()
  if (cart) {
    const opening = target === 'result' && !previousTarget
    const count = target === 'removeOne' ? 2 : target === 'result' ? 0 : 1
    const amount = reveal > 0.5 ? (target === 'removeOne' ? 1 : count + 1) : count
    const en = props.english
    const entrance = opening ? ease(progress / 0.24) : 1
    ctx.save()
    ctx.translate(0, 42 * (1 - entrance))
    ctx.globalAlpha = 0.45 + 0.55 * entrance
    ctx.fillStyle = '#ffae7e'
    ctx.fillRect(115, 247, 110 * entrance, 5)
    ctx.font = '600 28px Inter, sans-serif'
    ctx.fillText(
      opening ? 'PRIME DESKTOP' : en ? 'CAPPUCCINO    /    ₽220' : 'КАПУЧИНО    /    220 ₽',
      115,
      314
    )
    ctx.fillStyle = 'white'
    ctx.font = '700 76px Inter, sans-serif'
    ctx.fillText(
      opening ? (en ? 'Zyorna Coffee' : 'Кофейня «Зёрна»') : `${amount} × 220 = ${amount * 220} ₽`,
      110,
      410
    )
    ctx.font = '500 33px Inter, sans-serif'
    ctx.fillStyle = '#f0d7c8'
    const subtitle = opening
      ? en
        ? 'From first prompt to first order'
        : 'От запроса до первого заказа'
      : target === 'total'
        ? en
          ? 'Total verified'
          : 'Сумма верна'
        : en
          ? 'Checking the cart'
          : 'Проверка корзины'
    ctx.fillText(subtitle, 115, 480 + 22 * (1 - entrance))
    ctx.restore()
  }
  if (previousTarget && target !== 'total') {
    const move = ease(progress / 0.29)
    const follow = move * (cart ? 1 : 1 - reveal)
    const cursorX = view.cursorX + (view.tipX - frames[target].x * 14.4) * follow
    const cursorY = view.cursorY + (view.tipY - frames[target].y * 8.1) * follow
    pointer(ctx, cursorX, cursorY, click)
  }
  ctx.restore()
}
