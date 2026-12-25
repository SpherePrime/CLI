import { ease } from './camera'

export function intro(ctx: CanvasRenderingContext2D, progress: number, closing = false) {
  ctx.save()
  ctx.globalAlpha = closing ? ease(progress / 0.2) : 1 - ease((progress - 0.72) / 0.28)
  const glow = ctx.createRadialGradient(550 + progress * 380, 715, 0, 720, 690, 850)
  glow.addColorStop(0, '#553025')
  glow.addColorStop(0.58, '#201a1c')
  glow.addColorStop(1, '#111116')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 1440, 810)
  ctx.save()
  ctx.translate(433, 360)
  ctx.scale(2.7, 2.7)
  ctx.translate(8, 2)
  ctx.transform(1, 0, -0.364, 1, 0, 0)
  for (let i = 0; i < 3; i++) {
    const t = ease((progress - i * 0.055) / 0.24)
    ctx.fillStyle = ['#ff9158', '#ffac7a', '#ffd1ae'][i]
    ctx.beginPath()
    ctx.roundRect(
      i * 11,
      (i === 1 ? 0 : 7) + (1 - t) * 8,
      7,
      (i === 1 ? 32 : 22) * (0.35 + 0.65 * t),
      2
    )
    ctx.fill()
  }
  ctx.restore()
  const reveal = ease(progress / 0.35)
  ctx.globalAlpha *= 0.5 + 0.5 * reveal
  if (closing) {
    ctx.fillStyle = '#ffae7e'
    ctx.beginPath()
    ctx.roundRect(720 - 140 * reveal, 493, 280 * reveal, 4, 2)
    ctx.fill()
  }
  ctx.fillStyle = '#fffbf7'
  ctx.font = '650 64px Inter, Arial'
  ctx.fillText('Prime Desktop', 560, 427 + 16 * (1 - reveal))
  ctx.restore()
}
