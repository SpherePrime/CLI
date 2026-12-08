import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Hexagon,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  Pause,
  Play,
  Plus,
  RotateCcw
} from 'lucide-react'
import type {
  BlackboardEntry,
  MissionGraphStep,
  MissionMember,
  MissionMemberStatus
} from '../../../../shared/customAgents'
import { SwarmBotAvatarSvg, SwarmBotBadge, avatarThemeFor } from './SwarmAvatars'
import { formatShortTime } from './orchestratorFormat'
import {
  computeHiveLayout,
  computeMentionEdgeCurve,
  computeMentionsLayout,
  truncateSlug,
  type NodeOffset
} from './swarmGraphLayout'
import './swarmStage.css'

type Props = {
  members: MissionMember[]
  steps: MissionGraphStep[]
  blackboard?: BlackboardEntry[]
  selectedSlug?: string | null
  onSelectMember?: (slug: string) => void
  fullscreen?: boolean
  onToggleFullscreen?: () => void
  initialMode?: 'hive' | 'mentions'
}

type DragState =
  | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
  | {
      kind: 'node'
      slug: string
      startX: number
      startY: number
      origDx: number
      origDy: number
      moved: boolean
    }

function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = []
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i)
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`)
  }
  return pts.join(' ')
}

function shortTaskTitle(member: MissionMember): string {
  if (member.slug === 'coordinator') return 'Coordinator'
  if (member.track && member.track.trim()) {
    return member.track.trim().slice(0, 26)
  }
  return member.name.replace(/^@/, '').slice(0, 24)
}

function splitTwoLines(text: string, maxChars = 15): [string, string] {
  if (text.length <= maxChars) return [text, '']
  const words = text.split(/\s+/)
  let line1 = ''
  let line2 = ''
  for (const w of words) {
    if (!line1) {
      line1 = w.length > maxChars ? w.slice(0, maxChars - 1) + '…' : w
    } else if ((line1 + ' ' + w).length <= maxChars) {
      line1 += ' ' + w
    } else {
      line2 = line2 ? `${line2} ${w}` : w
    }
  }
  if (line2.length > maxChars + 2) {
    line2 = line2.slice(0, maxChars + 1) + '…'
  }
  return [line1, line2]
}

export function SwarmGraphStage({
  members,
  steps,
  blackboard = [],
  selectedSlug,
  onSelectMember,
  fullscreen = false,
  onToggleFullscreen,
  initialMode = 'hive'
}: Props) {
  const [mode, setMode] = useState<'hive' | 'mentions'>(initialMode)
  const [stepIdx, setStepIdx] = useState(Math.max(0, steps.length - 1))
  const [playing, setPlaying] = useState(false)
  const [hideInactive, setHideInactive] = useState(false)
  const [expandAll, setExpandAll] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [nodeOffsets, setNodeOffsets] = useState<Record<string, NodeOffset>>({})
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<DragState | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setStepIdx(Math.max(0, steps.length - 1))
  }, [steps.length])

  useEffect(() => {
    if (!playing || steps.length <= 1) return
    const timer = window.setInterval(() => {
      if (document.hidden) return
      setStepIdx((prev) => {
        if (prev >= steps.length - 1) {
          setPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 950)
    return () => window.clearInterval(timer)
  }, [playing, steps.length])

  const effectiveMembers = useMemo<MissionMember[]>(() => {
    if (members.length > 0) return members
    return [
      {
        id: 'coordinator',
        slug: 'coordinator',
        name: '@coordinator',
        role: 'coordinator',
        model: 'opus',
        status: 'active',
        track: 'Координация',
        token_overhead: 1,
        progress: 50
      }
    ]
  }, [members])

  const currentStep = steps[stepIdx] || null
  const isLive = steps.length === 0 || stepIdx === steps.length - 1

  const activeSet = useMemo(() => new Set(currentStep?.active_ids || []), [currentStep])
  const doneSet = useMemo(() => new Set(currentStep?.done_ids || []), [currentStep])
  const parkedSet = useMemo(() => new Set(currentStep?.parked_ids || []), [currentStep])

  const memberState = useCallback(
    (slug: string, fallback: MissionMemberStatus | string): MissionMemberStatus => {
      const fb = (fallback || 'parked') as MissionMemberStatus
      if (!currentStep) return fb
      if (doneSet.has(slug)) return 'done'
      if (activeSet.has(slug)) return slug.includes('verif') ? 'verifying' : 'active'
      if (parkedSet.has(slug)) return 'parked'
      return fb === 'done' ? 'parked' : fb
    },
    [currentStep, doneSet, activeSet, parkedSet]
  )

  const visibleMembers = useMemo(() => {
    if (!hideInactive) return effectiveMembers
    return effectiveMembers.filter((m) => {
      const st = memberState(m.slug, m.status)
      return m.slug === 'coordinator' || st === 'active' || st === 'verifying' || st === 'done'
    })
  }, [effectiveMembers, hideInactive, memberState])

  const hiveLayout = useMemo(
    () => computeHiveLayout(visibleMembers, fullscreen, nodeOffsets),
    [visibleMembers, fullscreen, nodeOffsets]
  )

  const mentionsLayout = useMemo(
    () =>
      computeMentionsLayout(
        visibleMembers,
        steps,
        stepIdx,
        currentStep,
        expandAll,
        nodeOffsets
      ),
    [visibleMembers, steps, stepIdx, currentStep, expandAll, nodeOffsets]
  )

  const activeBounds = mode === 'hive' ? hiveLayout.bounds : mentionsLayout.bounds
  const centerX = activeBounds.minX + activeBounds.width / 2
  const centerY = activeBounds.minY + activeBounds.height / 2

  const resetViewport = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  useEffect(() => {
    resetViewport()
  }, [mode, resetViewport])

  const activeHiveEdges = useMemo(() => {
    const map = new Map(hiveLayout.nodes.map((n) => [n.member.slug, n]))
    const raw = currentStep?.edges || []
    return raw
      .map((e, i) => {
        const a = map.get(e.from)
        const b = map.get(e.to)
        if (!a || !b) return null
        const waiting = e.label?.toLowerCase().includes('wait') || b.member.status === 'parked'
        return { key: `${e.from}-${e.to}-${i}`, a, b, label: e.label, waiting }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
  }, [hiveLayout.nodes, currentStep])

  const doneWorkersCount = useMemo(() => {
    return effectiveMembers.filter(
      (m) => m.slug !== 'coordinator' && memberState(m.slug, m.status) === 'done'
    ).length
  }, [effectiveMembers, memberState])

  const totalWorkersCount = Math.max(
    1,
    effectiveMembers.filter((m) => m.slug !== 'coordinator').length
  )

  const currentPost = useMemo(() => {
    if (!blackboard.length) return null
    const idx = Math.min(blackboard.length - 1, Math.max(0, stepIdx))
    return blackboard[idx] || blackboard[blackboard.length - 1]
  }, [blackboard, stepIdx])

  const visibleStepMarkers = useMemo(() => {
    if (steps.length <= 28) {
      return steps.map((st, idx) => ({ st, idx }))
    }
    const bucket = (steps.length - 1) / 27
    const picked: { st: MissionGraphStep; idx: number }[] = []
    for (let i = 0; i < 28; i++) {
      const idx = Math.round(i * bucket)
      if (!picked.some((p) => p.idx === idx) && steps[idx]) {
        picked.push({ st: steps[idx], idx })
      }
    }
    return picked
  }, [steps])

  function exportSvg() {
    if (!svgRef.current) return
    const xml = new XMLSerializer().serializeToString(svgRef.current)
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `prime-swarm-${mode}.svg`
    link.click()
    URL.revokeObjectURL(url)
  }

  function svgScaleFactor(): number {
    const svg = svgRef.current
    if (!svg) return 1
    const rect = svg.getBoundingClientRect()
    if (!rect.width || !rect.height) return 1
    const scaleX = activeBounds.width / rect.width
    const scaleY = activeBounds.height / rect.height
    return Math.max(scaleX, scaleY) / Math.max(0.25, zoom)
  }

  function handleCanvasPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.button !== 1) return
    if ((e.target as Element)?.closest('.orch-pill-node, .orch-hive-cell')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      kind: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y
    }
    setDragging(true)
  }

  function handleNodePointerDown(e: React.PointerEvent<SVGGElement>, slug: string) {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const cur = nodeOffsets[slug] || { dx: 0, dy: 0 }
    dragRef.current = {
      kind: 'node',
      slug,
      startX: e.clientX,
      startY: e.clientY,
      origDx: cur.dx,
      origDy: cur.dy,
      moved: false
    }
    setDragging(true)
  }

  function handleCanvasPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current
    if (!drag) return
    const dxPx = e.clientX - drag.startX
    const dyPx = e.clientY - drag.startY
    const factor = svgScaleFactor()
    if (drag.kind === 'pan') {
      setPan({
        x: drag.origPanX + dxPx * factor * zoom,
        y: drag.origPanY + dyPx * factor * zoom
      })
      return
    }
    if (!drag.moved && Math.hypot(dxPx, dyPx) > 4) {
      drag.moved = true
    }
    if (drag.moved) {
      setNodeOffsets((prev) => ({
        ...prev,
        [drag.slug]: {
          dx: drag.origDx + dxPx * factor,
          dy: drag.origDy + dyPx * factor
        }
      }))
    }
  }

  function handleCanvasPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    setDragging(false)
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (drag.kind === 'node' && !drag.moved) {
      onSelectMember?.(drag.slug)
    }
  }

  const hasStage = members.length > 0 || steps.length > 0

  useEffect(() => {
    if (!hasStage) return
    const el = frameRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return
      e.preventDefault()
      const delta = e.deltaY > 0 ? -0.1 : 0.1
      setZoom((z) => Math.max(0.35, Math.min(2.4, Number((z + delta).toFixed(2)))))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [hasStage])

  if (members.length === 0 && steps.length === 0) {
    return (
      <div className={`orch-graph-stage ${fullscreen ? 'is-fullscreen' : ''}`}>
        <div className="orch-empty-stage">
          <div className="orch-empty-stage-icon">
            <Hexagon size={22} />
          </div>
          <h3>Граф связей и Улей пока пусты</h3>
          <p>
            Агенты ещё не запускались в этом чате. Отправьте задачу с <code>/swarm</code>,{' '}
            <code>/boost</code>, <code>/teamwork</code> или <code>/plan</code> — здесь в реальном
            времени появятся участники, связи, соты Улья и хронология шагов.
          </p>
        </div>
      </div>
    )
  }

  const hasCustomOffsets = Object.keys(nodeOffsets).length > 0
  const worldTransform = `translate(${centerX + pan.x}, ${centerY + pan.y}) scale(${zoom}) translate(${-centerX}, ${-centerY})`

  return (
    <div className={`orch-graph-stage ${fullscreen ? 'is-fullscreen' : ''}`}>
      <div className="orch-timeline-bar">
        <div className="orch-timeline-nav">
          <button
            type="button"
            className="orch-ghost-btn"
            title="Предыдущий шаг"
            disabled={stepIdx <= 0}
            onClick={() => {
              setPlaying(false)
              setStepIdx((v) => Math.max(0, v - 1))
            }}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="orch-timeline-step-badge"
            title="Пошаговое воспроизведение"
            disabled={steps.length <= 1}
            onClick={() => {
              if (stepIdx >= steps.length - 1) setStepIdx(0)
              setPlaying((v) => !v)
            }}
          >
            {playing ? <Pause size={11} /> : <Play size={11} />}
            <span>
              Шаг {Math.min(Math.max(1, steps.length), stepIdx + 1)}/{Math.max(1, steps.length)}
            </span>
          </button>
          <button
            type="button"
            className="orch-ghost-btn"
            title="Следующий шаг"
            disabled={stepIdx >= steps.length - 1}
            onClick={() => {
              setPlaying(false)
              setStepIdx((v) => Math.min(Math.max(0, steps.length - 1), v + 1))
            }}
          >
            <ChevronRight size={14} />
          </button>
        </div>

        <div className="orch-timeline-track" role="tablist" aria-label="Хронология шагов миссии">
          {visibleStepMarkers.length === 0 ? (
            <span className="orch-timeline-empty">Ожидание событий…</span>
          ) : (
            visibleStepMarkers.map(({ st, idx }) => {
              const isCurrent = idx === stepIdx
              const isPast = idx < stepIdx
              return (
                <button
                  key={`${st.seq}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  className={`orch-timeline-seg ${isCurrent ? 'is-current' : isPast ? 'is-past' : ''}`}
                  title={`Шаг ${idx + 1}: ${st.title}${st.timestamp ? ` (${formatShortTime(st.timestamp)})` : ''}`}
                  onClick={() => {
                    setPlaying(false)
                    setStepIdx(idx)
                  }}
                />
              )
            })
          )}
        </div>

        <div className="orch-timeline-meta">
          {currentStep?.timestamp && (
            <span className="orch-timeline-time">{formatShortTime(currentStep.timestamp)}</span>
          )}
          <button
            type="button"
            className={`orch-live-pill ${isLive ? 'is-live' : ''}`}
            onClick={() => {
              setPlaying(false)
              setStepIdx(Math.max(0, steps.length - 1))
            }}
          >
            <span className="orch-live-dot" />
            <span>{isLive ? 'Live' : 'В Live'}</span>
          </button>
        </div>
      </div>

      <div className="orch-graph-controls">
        <div className="orch-graph-controls-left">
          <div className="orch-mini-seg">
            <button
              type="button"
              className={mode === 'hive' ? 'active' : ''}
              onClick={() => setMode('hive')}
            >
              <Hexagon size={13} />
              <span>Улей</span>
            </button>
            <button
              type="button"
              className={mode === 'mentions' ? 'active' : ''}
              onClick={() => setMode('mentions')}
            >
              <Network size={13} />
              <span>Граф связей</span>
            </button>
          </div>

          {fullscreen && (
            <>
              <label className="orch-switch-inline">
                <input
                  type="checkbox"
                  checked={hideInactive}
                  onChange={(e) => setHideInactive(e.target.checked)}
                />
                <span>Скрыть неактивных</span>
              </label>
              <label className="orch-switch-inline">
                <input
                  type="checkbox"
                  checked={expandAll}
                  onChange={(e) => setExpandAll(e.target.checked)}
                />
                <span>Раскрыть @all</span>
              </label>
            </>
          )}
        </div>

        <div className="orch-graph-controls-right">
          <span className="orch-zoom-readout">{Math.round(zoom * 100)}%</span>
          <div className="orch-zoom-group">
            <button
              type="button"
              className="orch-ghost-btn"
              title="Уменьшить"
              onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
            >
              <Minus size={13} />
            </button>
            <button
              type="button"
              className="orch-ghost-btn"
              title="Увеличить"
              onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="orch-ghost-btn"
              title="По центру (вместить карту)"
              onClick={resetViewport}
            >
              <Crosshair size={12} />
            </button>
            {hasCustomOffsets && (
              <button
                type="button"
                className="orch-ghost-btn"
                title="Сбросить перетащенные узлы"
                onClick={() => {
                  setNodeOffsets({})
                  resetViewport()
                }}
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>
          {fullscreen && (
            <button type="button" className="orch-export-btn" onClick={exportSvg}>
              <Download size={13} />
              <span>Экспорт SVG</span>
            </button>
          )}
          {onToggleFullscreen && (
            <button
              type="button"
              className="orch-ghost-btn is-active"
              title={fullscreen ? 'Свернуть сцену' : 'Открыть граф отдельно на весь экран'}
              onClick={onToggleFullscreen}
            >
              {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          )}
        </div>
      </div>

      <div
        ref={frameRef}
        className={`orch-stage-canvas-frame ${dragging ? 'is-dragging' : ''}`}
      >
        {mode === 'hive' ? (
          <svg
            ref={svgRef}
            className="orch-stage-svg"
            viewBox={`${hiveLayout.bounds.minX} ${hiveLayout.bounds.minY} ${hiveLayout.bounds.width} ${hiveLayout.bounds.height}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label="Улей роя агентов"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
          >
            <defs>
              <radialGradient id="orchStageGlow" cx="50%" cy="48%" r="54%">
                <stop offset="0%" stopColor="rgba(255, 173, 133, 0.13)" />
                <stop offset="55%" stopColor="rgba(108, 178, 255, 0.04)" />
                <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
              </radialGradient>
              <pattern id="orchDotGrid" width="26" height="26" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" fill="rgba(255,255,255,0.06)" />
              </pattern>
              <marker
                id="hiveBlueArrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#7cb7ff" />
              </marker>
              <marker
                id="hiveAmberArrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f5b762" />
              </marker>
            </defs>

            <rect
              x={hiveLayout.bounds.minX - 2000}
              y={hiveLayout.bounds.minY - 2000}
              width={hiveLayout.bounds.width + 4000}
              height={hiveLayout.bounds.height + 4000}
              fill="url(#orchDotGrid)"
            />
            <rect
              x={hiveLayout.bounds.minX - 2000}
              y={hiveLayout.bounds.minY - 2000}
              width={hiveLayout.bounds.width + 4000}
              height={hiveLayout.bounds.height + 4000}
              fill="url(#orchStageGlow)"
            />

            <g transform={worldTransform}>
              {hiveLayout.nodes.map((node) => {
                const state = memberState(node.member.slug, node.member.status)
                const isSelected = selectedSlug === node.member.slug
                const [l1, l2] = splitTwoLines(shortTaskTitle(node.member), 16)
                const subText = node.isCoord
                  ? `${doneWorkersCount} из ${totalWorkersCount} готово`
                  : state === 'done'
                    ? '1/1'
                    : state === 'active' || state === 'verifying'
                      ? '0/1 · в работе'
                      : '0/1'

                return (
                  <g
                    key={node.member.slug}
                    className={`orch-hive-cell state-${state} ${isSelected ? 'is-selected' : ''}`}
                    onPointerDown={(e) => handleNodePointerDown(e, node.member.slug)}
                  >
                    <title>{`@${node.member.slug}`}</title>
                    <polygon
                      points={hexPoints(node.x, node.y, hiveLayout.radius + 3)}
                      className="orch-hive-halo"
                    />
                    <polygon
                      points={hexPoints(node.x, node.y, hiveLayout.radius)}
                      className="orch-hive-hex"
                    />
                    <text x={node.x} y={node.y - 36} textAnchor="middle" className="orch-hive-title">
                      {l1}
                    </text>
                    {l2 && (
                      <text x={node.x} y={node.y - 23} textAnchor="middle" className="orch-hive-title">
                        {l2}
                      </text>
                    )}
                    <SwarmBotAvatarSvg
                      slug={node.member.slug}
                      role={node.member.role}
                      cx={node.x}
                      cy={node.y + 8}
                      scale={fullscreen ? 1.05 : 0.94}
                      status={state}
                    />
                    <text x={node.x} y={node.y + 44} textAnchor="middle" className="orch-hive-count">
                      {subText}
                    </text>
                  </g>
                )
              })}

              {activeHiveEdges.map((edge) => {
                const dx = edge.b.x - edge.a.x
                const dy = edge.b.y - edge.a.y
                const dist = Math.max(1, Math.hypot(dx, dy))
                const ux = dx / dist
                const uy = dy / dist
                const rOffset = hiveLayout.radius * 0.72
                const x1 = edge.a.x + ux * rOffset
                const y1 = edge.a.y + uy * rOffset
                const x2 = edge.b.x - ux * (rOffset + 4)
                const y2 = edge.b.y - uy * (rOffset + 4)
                const cx = (x1 + x2) / 2 - uy * 20
                const cy = (y1 + y2) / 2 + ux * 20

                return (
                  <g key={edge.key}>
                    <path
                      d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                      className={`orch-hive-ray ${edge.waiting ? 'is-waiting' : 'is-sent'}`}
                      markerEnd={edge.waiting ? 'url(#hiveAmberArrow)' : 'url(#hiveBlueArrow)'}
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={3.5}
                      fill={edge.waiting ? '#f5b762' : '#7cb7ff'}
                      className="orch-ray-pulse"
                    />
                  </g>
                )
              })}
            </g>
          </svg>
        ) : (
          <svg
            ref={svgRef}
            className="orch-stage-svg"
            viewBox={`${mentionsLayout.bounds.minX} ${mentionsLayout.bounds.minY} ${mentionsLayout.bounds.width} ${mentionsLayout.bounds.height}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label="Граф связей между агентами"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
          >
            <defs>
              <radialGradient id="orchMentionsGlow" cx="50%" cy="22%" r="60%">
                <stop offset="0%" stopColor="rgba(255, 173, 133, 0.1)" />
                <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
              </radialGradient>
              <pattern id="orchDotGridM" width="26" height="26" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" fill="rgba(255,255,255,0.05)" />
              </pattern>
              <marker
                id="mentionArrowActive"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="#ffad85" />
              </marker>
              <marker
                id="mentionArrowSoft"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="rgba(255,255,255,0.45)" />
              </marker>
            </defs>

            <rect
              x={mentionsLayout.bounds.minX - 2000}
              y={mentionsLayout.bounds.minY - 2000}
              width={mentionsLayout.bounds.width + 4000}
              height={mentionsLayout.bounds.height + 4000}
              fill="url(#orchDotGridM)"
            />
            <rect
              x={mentionsLayout.bounds.minX - 2000}
              y={mentionsLayout.bounds.minY - 2000}
              width={mentionsLayout.bounds.width + 4000}
              height={mentionsLayout.bounds.height + 4000}
              fill="url(#orchMentionsGlow)"
            />

            <g transform={worldTransform}>
              {mentionsLayout.edges.map((edge) => {
                const curve = computeMentionEdgeCurve(
                  edge.from,
                  edge.to,
                  mentionsLayout.positions,
                  mentionsLayout.widths
                )
                if (!curve) return null
                const { startX, startY, endX, endY, cx, cy, labelX, labelY } = curve
                const strokeWidth = Math.min(4.2, 1.4 + edge.count * 0.55)

                return (
                  <g key={edge.key}>
                    <path
                      d={`M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`}
                      className={`orch-mention-curve ${edge.active ? 'is-active' : ''} ${edge.isAll ? 'is-all' : ''}`}
                      strokeWidth={strokeWidth}
                      markerEnd={edge.active ? 'url(#mentionArrowActive)' : 'url(#mentionArrowSoft)'}
                    />
                    <g transform={`translate(${labelX.toFixed(1)}, ${labelY.toFixed(1)})`}>
                      <rect x={-11} y={-9} width={22} height={17} rx={8.5} className="orch-edge-pill" />
                      <text x={0} y={3} textAnchor="middle" className="orch-edge-count">
                        {edge.count}
                      </text>
                    </g>
                  </g>
                )
              })}

              {mentionsLayout.nodes.map(({ member, pos, pillW }) => {
                const state = memberState(member.slug, member.status)
                const isSelected = selectedSlug === member.slug
                const labelSlug = truncateSlug(member.slug)
                const pillH = 42
                const theme = avatarThemeFor(member.slug, member.role)

                return (
                  <g
                    key={member.slug}
                    className={`orch-pill-node state-${state} ${isSelected ? 'is-selected' : ''}`}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onPointerDown={(e) => handleNodePointerDown(e, member.slug)}
                  >
                    <title>{`@${member.slug}`}</title>
                    <rect
                      x={-pillW / 2 - 2}
                      y={-pillH / 2 - 2}
                      width={pillW + 4}
                      height={pillH + 4}
                      rx={23}
                      fill="none"
                      stroke={theme.glow}
                      strokeWidth={isSelected ? 2 : 0}
                    />
                    <rect
                      x={-pillW / 2}
                      y={-pillH / 2}
                      width={pillW}
                      height={pillH}
                      rx={21}
                      className="orch-pill-rect"
                    />
                    <SwarmBotAvatarSvg
                      slug={member.slug}
                      role={member.role}
                      cx={-pillW / 2 + 24}
                      cy={1}
                      scale={0.84}
                      status={state}
                    />
                    <text
                      x={-pillW / 2 + 46}
                      y={4}
                      textAnchor="start"
                      className="orch-pill-label"
                    >
                      {labelSlug}
                    </text>
                  </g>
                )
              })}
            </g>
          </svg>
        )}
        <div className="orch-canvas-hint">Перетаскивание фона и узлов · Колесо — масштаб</div>
      </div>

      <div className="orch-stage-legend">
        {mode === 'hive' ? (
          <>
            <span>
              <i className="leg-line leg-done" /> Задачи выполнены
            </span>
            <span>
              <i className="leg-line leg-sent" /> Сообщение отправлено
            </span>
            <span>
              <i className="leg-line leg-wait" /> Ожидает
            </span>
          </>
        ) : (
          <>
            <span>
              <i className="leg-arrow">→</i> @упоминание, толщина = число
            </span>
            <span>
              <i className="leg-line leg-wait" /> через @all
            </span>
            <span>
              <i className="leg-dot-ring" /> без упоминаний
            </span>
          </>
        )}
      </div>

      {(currentPost || currentStep) && (
        <div className="orch-stage-post-card">
          <div className="orch-stage-post-head">
            <div className="orch-stage-post-author">
              <SwarmBotBadge
                slug={(currentPost?.from_agent_id || 'coordinator').replace(/^@/, '')}
                size={18}
              />
              <strong>{currentPost?.from_agent_name || '@coordinator'}</strong>
              <span className="orch-post-arrow">→</span>
              <span className="orch-post-topic">{currentPost?.topic || currentStep?.title}</span>
            </div>
            <span className="orch-post-time">
              {formatShortTime(currentPost?.created_at || currentStep?.timestamp || 0)}
            </span>
          </div>
          <p className="orch-stage-post-body">
            {currentPost?.payload || currentStep?.title || 'Ожидание событий роя…'}
          </p>
        </div>
      )}
    </div>
  )
}
