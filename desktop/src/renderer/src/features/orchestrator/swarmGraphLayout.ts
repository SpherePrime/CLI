import type { MissionGraphStep, MissionMember } from '../../../../shared/customAgents'

export type NodeOffset = { dx: number; dy: number }

export type MentionEdge = {
  key: string
  from: string
  to: string
  count: number
  isAll: boolean
  active: boolean
}

export type LayoutBounds = {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
}

export function truncateSlug(slug: string, maxLen = 22): string {
  if (slug.length <= maxLen) return slug
  return `${slug.slice(0, maxLen - 1)}…`
}

export function computePillWidth(slug: string): number {
  const label = truncateSlug(slug)
  return Math.max(146, Math.min(242, label.length * 8.2 + 64))
}

export function computeHiveLayout(
  visibleMembers: MissionMember[],
  fullscreen: boolean,
  nodeOffsets: Record<string, NodeOffset>
) {
  const radius = fullscreen ? 76 : 68
  const coord =
    visibleMembers.find((m) => m.slug === 'coordinator' || m.role === 'coordinator') ||
    visibleMembers[0]
  const others = visibleMembers.filter((m) => m.slug !== coord.slug)

  const ringCaps = [6, 12, 18]
  const ringRadii = [radius * 2.25, radius * 4.05, radius * 5.85]

  const basePos = new Map<string, { x: number; y: number }>()
  basePos.set(coord.slug, { x: 0, y: 0 })

  let cursor = 0
  for (let ringIdx = 0; ringIdx < ringCaps.length && cursor < others.length; ringIdx++) {
    const cap = ringCaps[ringIdx]
    const count = Math.min(cap, others.length - cursor)
    const dist = ringRadii[ringIdx]
    const phase = ringIdx % 2 === 1 ? Math.PI / count : -Math.PI / 2
    for (let i = 0; i < count; i++) {
      const m = others[cursor + i]
      const angle = phase + (i / count) * Math.PI * 2
      basePos.set(m.slug, {
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist * 0.92
      })
    }
    cursor += count
  }

  while (cursor < others.length) {
    const m = others[cursor]
    const angle = (cursor / Math.max(1, others.length)) * Math.PI * 2
    const dist = radius * 7.5
    basePos.set(m.slug, {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist * 0.92
    })
    cursor += 1
  }

  const nodes = visibleMembers.map((m) => {
    const base = basePos.get(m.slug) || { x: 0, y: 0 }
    const off = nodeOffsets[m.slug] || { dx: 0, dy: 0 }
    return {
      member: m,
      x: base.x + off.dx,
      y: base.y + off.dy,
      isCoord: m.slug === coord.slug
    }
  })

  const pad = radius + 28
  let minX = -pad
  let maxX = pad
  let minY = -pad
  let maxY = pad
  for (const pos of basePos.values()) {
    minX = Math.min(minX, pos.x - pad)
    maxX = Math.max(maxX, pos.x + pad)
    minY = Math.min(minY, pos.y - pad)
    maxY = Math.max(maxY, pos.y + pad)
  }

  const bounds: LayoutBounds = {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(360, maxX - minX),
    height: Math.max(260, maxY - minY)
  }

  return { nodes, radius, bounds }
}

export function computeMentionsLayout(
  visibleMembers: MissionMember[],
  steps: MissionGraphStep[],
  stepIdx: number,
  currentStep: MissionGraphStep | null,
  expandAll: boolean,
  nodeOffsets: Record<string, NodeOffset>
) {
  const coord =
    visibleMembers.find((m) => m.slug === 'coordinator' || m.role === 'coordinator') ||
    visibleMembers[0]
  const others = visibleMembers.filter((m) => m.slug !== coord.slug)

  const positions = new Map<string, { x: number; y: number }>()
  const widths = new Map<string, number>()

  const basePositions = new Map<string, { x: number; y: number }>()
  basePositions.set(coord.slug, { x: 0, y: 0 })
  widths.set(coord.slug, computePillWidth(coord.slug))
  const offCoord = nodeOffsets[coord.slug] || { dx: 0, dy: 0 }
  positions.set(coord.slug, { x: offCoord.dx, y: offCoord.dy })

  const cols = others.length <= 3 ? Math.max(1, others.length) : others.length <= 8 ? 3 : 4
  const colGap = 274
  const rowGap = 114
  const firstRowY = 132

  others.forEach((m, idx) => {
    const row = Math.floor(idx / cols)
    const col = idx % cols
    const remaining = others.length - row * cols
    const rowCount = Math.min(cols, remaining)
    const rowWidth = (rowCount - 1) * colGap
    const stagger = row % 2 === 1 && rowCount >= 2 ? 42 : 0
    const baseX = -rowWidth / 2 + col * colGap + stagger
    const baseY = firstRowY + row * rowGap
    basePositions.set(m.slug, { x: baseX, y: baseY })
    const off = nodeOffsets[m.slug] || { dx: 0, dy: 0 }
    positions.set(m.slug, { x: baseX + off.dx, y: baseY + off.dy })
    widths.set(m.slug, computePillWidth(m.slug))
  })

  const counts = new Map<string, MentionEdge>()
  const uptoSteps = steps.slice(0, stepIdx + 1)

  for (const st of uptoSteps) {
    const isCur = currentStep && st.seq === currentStep.seq
    for (const edge of st.edges || []) {
      const from = edge.from
      const to = edge.to
      if (!positions.has(from) || !positions.has(to) || from === to) continue
      const key = `${from}->${to}`
      const existing = counts.get(key)
      if (existing) {
        existing.count += 1
        if (isCur) existing.active = true
      } else {
        counts.set(key, {
          key,
          from,
          to,
          count: 1,
          isAll: false,
          active: Boolean(isCur)
        })
      }
    }
  }

  if (expandAll) {
    for (const other of others) {
      const key = `${coord.slug}->${other.slug}:all`
      if (!counts.has(`${coord.slug}->${other.slug}`)) {
        counts.set(key, {
          key,
          from: coord.slug,
          to: other.slug,
          count: 1,
          isAll: true,
          active: false
        })
      }
    }
  }

  if (counts.size === 0 && others.length > 0) {
    for (const other of others) {
      counts.set(`${coord.slug}->${other.slug}`, {
        key: `${coord.slug}->${other.slug}`,
        from: coord.slug,
        to: other.slug,
        count: 1,
        isAll: false,
        active: true
      })
    }
  }

  const nodes = visibleMembers.map((m) => ({
    member: m,
    pos: positions.get(m.slug) || { x: 0, y: 0 },
    pillW: widths.get(m.slug) || 160
  }))

  let minX = -220
  let maxX = 220
  let minY = -60
  let maxY = 120
  for (const m of visibleMembers) {
    const base = basePositions.get(m.slug) || { x: 0, y: 0 }
    const hw = (widths.get(m.slug) || 160) / 2 + 28
    const hh = 42
    minX = Math.min(minX, base.x - hw)
    maxX = Math.max(maxX, base.x + hw)
    minY = Math.min(minY, base.y - hh)
    maxY = Math.max(maxY, base.y + hh)
  }

  const bounds: LayoutBounds = {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(440, maxX - minX),
    height: Math.max(240, maxY - minY)
  }

  return {
    nodes,
    edges: Array.from(counts.values()),
    positions,
    widths,
    bounds
  }
}

export function computeMentionEdgeCurve(
  from: string,
  to: string,
  positions: Map<string, { x: number; y: number }>,
  widths: Map<string, number>
) {
  const p1 = positions.get(from)
  const p2 = positions.get(to)
  if (!p1 || !p2) return null
  const w1 = widths.get(from) || 160
  const w2 = widths.get(to) || 160

  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const dist = Math.max(1, Math.hypot(dx, dy))
  const pillH = 42
  const outScale = Math.min(
    (w1 / 2 + 4) / Math.max(0.001, Math.abs(dx)),
    (pillH / 2 + 4) / Math.max(0.001, Math.abs(dy))
  )
  const inScale = Math.min(
    (w2 / 2 + 7) / Math.max(0.001, Math.abs(dx)),
    (pillH / 2 + 7) / Math.max(0.001, Math.abs(dy))
  )
  const startX = p1.x + dx * Math.min(0.45, outScale)
  const startY = p1.y + dy * Math.min(0.45, outScale)
  const endX = p2.x - dx * Math.min(0.45, inScale)
  const endY = p2.y - dy * Math.min(0.45, inScale)

  const segDx = endX - startX
  const segDy = endY - startY
  const segLenSq = Math.max(1, segDx * segDx + segDy * segDy)
  const segLen = Math.sqrt(segLenSq)
  const nx = -segDy / segLen
  const ny = segDx / segLen

  let requiredBend = Math.min(44, dist * 0.14)
  let side = 1
  for (const [slug, pos] of positions.entries()) {
    if (slug === from || slug === to) continue
    const t = ((pos.x - startX) * segDx + (pos.y - startY) * segDy) / segLenSq
    if (t <= 0.12 || t >= 0.88) continue
    const projX = startX + t * segDx
    const projY = startY + t * segDy
    const halfW = (widths.get(slug) || 160) / 2
    const signedPerp = (pos.x - projX) * nx + (pos.y - projY) * ny
    const absPerp = Math.abs(signedPerp)
    const verticalClear = Math.abs(pos.y - projY)
    if (absPerp < halfW + 18 && verticalClear < 40) {
      side = signedPerp >= 0 ? -1 : 1
      const clearance = halfW + 32 - absPerp
      requiredBend = Math.max(requiredBend, clearance * 2)
    }
  }

  const cx = (startX + endX) / 2 + nx * side * requiredBend
  const cy = (startY + endY) / 2 + ny * side * requiredBend
  const labelX = (startX + 2 * cx + endX) / 4
  const labelY = (startY + 2 * cy + endY) / 4 - 8

  return { startX, startY, endX, endY, cx, cy, labelX, labelY }
}
