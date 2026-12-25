function ease(value: number) {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

export function camera(x: number, y: number, progress: number) {
  const zoom = ease((progress - 0.06) / 0.32) * ease((1 - progress) / 0.16)
  const scale = 1 + 1.15 * zoom
  const offset = (coordinate: number) =>
    Math.min(0, Math.max((1 - scale) * 100, 50 - coordinate * scale))
  const left = offset(x)
  const top = offset(y)
  const approach = ease(progress / 0.3)
  const ripple = ease((progress - 0.38) / 0.16)
  return {
    scale,
    left,
    top,
    cursorX: 50 + (x * scale + left - 50) * approach,
    cursorY: 52 + (y * scale + top - 52) * approach,
    highlight: ease(progress / 0.12) * ease((1 - progress) / 0.12),
    ripple
  }
}
