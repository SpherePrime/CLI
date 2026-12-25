import { camera, ease, responses } from './camera'
import { intro } from './intro'

export type SceneProps = {
  english: boolean
  target: string
  progress: number
  previousTarget?: string
}

export function responseTarget({ target }: SceneProps) {
  const result = responses[target]
  return result === 'hover' ? undefined : result
}

function pointer(ctx: CanvasRenderingContext2D, x: number, y: number, click: number) {
  ctx.save()
  ctx.translate(x, y)
  if (click > 0 && click < 1) {
    ctx.strokeStyle = `rgba(255,172,114,${1 - click})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, 0, 6 + 26 * click, 0, Math.PI * 2)
    ctx.stroke()
  }
  const scale = 0.8 - 0.15 * Math.sin(click * Math.PI)
  ctx.scale(scale, scale)
  ctx.shadowColor = '#080812ac'
  ctx.shadowBlur = 5
  ctx.shadowOffsetY = 3
  ctx.fillStyle = 'white'
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#16171d'
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(9, 34)
  ctx.lineTo(15, 22)
  ctx.lineTo(23, 34)
  ctx.lineTo(29, 30)
  ctx.lineTo(21, 18)
  ctx.lineTo(34, 17)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

function highlight(
  ctx: CanvasRenderingContext2D,
  view: ReturnType<typeof camera>,
  opacity: number,
  label: string
) {
  const { x, y, w, h } = view.detail
  ctx.save()
  ctx.globalAlpha = opacity
  ctx.beginPath()
  ctx.rect(0, 0, 1440, 810)
  ctx.roundRect(x, y, w, h, Math.min(14, h / 4))
  ctx.fillStyle = '#06081259'
  ctx.fill('evenodd')
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, Math.min(14, h / 4))
  ctx.strokeStyle = '#ffae7e'
  ctx.shadowColor = '#ff894b99'
  ctx.shadowBlur = 12
  ctx.lineWidth = 2.5
  ctx.stroke()
  if (label) {
    ctx.font = '600 20px Inter, Arial'
    const width = ctx.measureText(label).width + 32
    const left = Math.max(16, Math.min(1424 - width, x + (w - width) / 2))
    const top = y > 100 ? y - 57 : y + h + 14
    ctx.shadowColor = '#0007'
    ctx.fillStyle = '#ffbb90'
    ctx.beginPath()
    ctx.roundRect(left, top, width, 41, 12)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = '#251810'
    ctx.fillText(label, left + 16, top + 28)
  }
  ctx.restore()
}
const labels: Record<string, [string, string]> = {
  addProject: ['Новый проект', 'New project'],
  openFolder: ['Открыть папку', 'Open folder'],
  newChat: ['Новый чат', 'New chat'],
  attach: ['Прикрепить', 'Attach'],
  permissions: ['Доступ', 'Permissions'],
  workspace: ['Рабочая область', 'Workspace'],
  files: ['Файлы', 'Files'],
  git: ['Изменения', 'Changes'],
  chatAgents: ['Агенты', 'Agents'],
  quickTerminal: ['Терминал', 'Terminal'],
  quickWorkspace: ['Рабочая область', 'Workspace'],
  fullShield: ['Полный доступ', 'Full access'],
  tools: ['Инструменты', 'Tools'],
  agents: ['Агенты', 'Agents'],
  settings: ['Настройки', 'Settings'],
  workerStop: ['Остановить', 'Stop']
}
export function drawScene(
  ctx: CanvasRenderingContext2D,
  props: SceneProps,
  image: HTMLImageElement,
  response?: HTMLImageElement
) {
  const { target, progress, previousTarget, english } = props
  ctx.save()
  ctx.scale(ctx.canvas.width / 1440, ctx.canvas.height / 810)
  ctx.drawImage(image, 0, 0, 1440, 810)
  if (target === 'intro' || target === 'outro') {
    intro(ctx, progress, target === 'outro')
    ctx.restore()
    return
  }
  const view = camera(target, progress, previousTarget)
  const reveal = response ? ease((progress - 0.46) / 0.09) : 0
  if (response && target === 'draft') {
    const prompt = 'Запусти тесты проекта.'
    const typed = Math.floor(prompt.length * ease((progress - 0.27) / 0.56))
    const text = prompt.slice(0, typed)
    ctx.font = '500 14px Inter, Arial'
    const caret = 378 + ctx.measureText(text).width
    if (typed) {
      ctx.drawImage(response, 590, 680, 220, 40, 368, 680, 220, 40)
      ctx.fillStyle = '#ebe9e6'
      ctx.fillText(text, 378, 706)
    }
    ctx.fillStyle = '#ffae7e'
    ctx.fillRect(caret, 691, 2, 20)
    if (progress >= 0.83) ctx.drawImage(response, 0, 0, 1440, 810)
  } else if (response && reveal) {
    ctx.globalAlpha = reveal
    ctx.drawImage(response, 0, 0, 1440, 810)
    ctx.globalAlpha = 1
  }
  highlight(
    ctx,
    view,
    view.focus * (target === 'draft' ? 1 : 1 - reveal),
    labels[target]?.[english ? 1 : 0] ?? ''
  )
  pointer(ctx, view.cursorX, view.cursorY, view.click)
  ctx.restore()
}
