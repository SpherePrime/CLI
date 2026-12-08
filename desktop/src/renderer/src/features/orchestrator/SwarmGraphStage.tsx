import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Hexagon,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipBack
} from 'lucide-react'
import type {
  BlackboardEntry,
  MissionGraphStep,
  MissionMember,
  MissionMemberStatus
} from '../../../../shared/customAgents'
import { SwarmBotAvatarSvg, SwarmBotBadge, avatarThemeFor } from './SwarmAvatars'
import { formatShortTime } from './orchestratorFormat'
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

type MentionEdge = {
  key: string
  from: string
  to: string
  count: number
  isAll: boolean
  active: boolean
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
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1)
  const [hideInactive, setHideInactive] = useState(false)
  const [expandAll, setExpandAll] = useState(false)
  const [zoom, setZoom] = useState(1)
  const svgRef = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    setStepIdx(Math.max(0, steps.length - 1))
  }, [steps.length])

  useEffect(() => {
    if (!playing || steps.length <= 1) return
    const ms = Math.round(1150 / speed)
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= steps.length - 1) {
          setPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, ms)
    return () => window.clearInterval(timer)
  }, [playing, steps.length, speed])

  const effectiveMembers = useMemo<MissionMember[]>(() => {
    if (members.length > 0) return members
    return [
      {
        id: 'coordinator',
        slug: 'coordinator',
        name: '@coordinator',
        role: 'coordinator',
        model: 'opus-4.6',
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

  function memberState(slug: string, fallback: MissionMemberStatus | string): MissionMemberStatus {
    const fb = (fallback || 'parked') as MissionMemberStatus
    if (!currentStep) return fb
    if (doneSet.has(slug)) return 'done'
    if (activeSet.has(slug)) return slug.includes('verif') ? 'verifying' : 'active'
    if (parkedSet.has(slug)) return 'parked'
    return fb === 'done' ? 'parked' : fb
  }

  const visibleMembers = useMemo(() => {
    if (!hideInactive) return effectiveMembers
    return effectiveMembers.filter((m) => {
      const st = memberState(m.slug, m.status)
      return m.slug === 'coordinator' || st === 'active' || st === 'verifying' || st === 'done'
    })
  }, [effectiveMembers, hideInactive, currentStep])

  const hiveLayout = useMemo(() => {
    const cx = 360
    const cy = 228
    const radius = fullscreen ? 76 : 68
    const dx = radius * 1.62
    const dy = radius * 0.96

    const coord =
      visibleMembers.find((m) => m.slug === 'coordinator' || m.role === 'coordinator') ||
      visibleMembers[0]
    const others = visibleMembers.filter((m) => m.slug !== coord.slug)

    const hexSlots = [
      { x: cx - dx, y: cy - dy },
      { x: cx + dx, y: cy - dy },
      { x: cx - dx, y: cy + dy },
      { x: cx + dx, y: cy + dy },
      { x: cx, y: cy - dy * 2 },
      { x: cx, y: cy + dy * 2 },
      { x: cx - dx * 2, y: cy },
      { x: cx + dx * 2, y: cy }
    ]

    const nodes = [
      { member: coord, x: cx, y: cy, isCoord: true },
      ...others.map((m, idx) => {
        const slot = hexSlots[idx] || {
          x: cx + Math.cos((idx / Math.max(1, others.length)) * Math.PI * 2) * dx * 1.7,
          y: cy + Math.sin((idx / Math.max(1, others.length)) * Math.PI * 2) * dy * 2.1
        }
        return { member: m, x: slot.x, y: slot.y, isCoord: false }
      })
    ]
    return { nodes, radius, width: 720, height: 456 }
  }, [visibleMembers, fullscreen])

  const mentionsLayout = useMemo(() => {
    const width = 760
    const height = 430
    const coord =
      visibleMembers.find((m) => m.slug === 'coordinator' || m.role === 'coordinator') ||
      visibleMembers[0]
    const others = visibleMembers.filter((m) => m.slug !== coord.slug)

    const positions = new Map<string, { x: number; y: number }>()
    positions.set(coord.slug, { x: width / 2, y: 78 })

    const presets = [
      { x: 165, y: 185 },
      { x: width - 165, y: 185 },
      { x: 240, y: 332 },
      { x: width - 240, y: 332 },
      { x: width / 2, y: 248 },
      { x: 120, y: 310 }
    ]

    others.forEach((m, idx) => {
      const slot = presets[idx] || {
        x: 150 + ((idx * 170) % (width - 300)),
        y: 200 + Math.floor(idx / 3) * 120
      }
      positions.set(m.slug, slot)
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

    return {
      width,
      height,
      nodes: visibleMembers.map((m) => ({
        member: m,
        pos: positions.get(m.slug) || { x: width / 2, y: height / 2 }
      })),
      edges: Array.from(counts.values()),
      positions
    }
  }, [visibleMembers, steps, stepIdx, currentStep, expandAll])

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
  }, [effectiveMembers, currentStep])

  const totalWorkersCount = Math.max(
    1,
    effectiveMembers.filter((m) => m.slug !== 'coordinator').length
  )

  const currentPost = useMemo(() => {
    if (!blackboard.length) return null
    const idx = Math.min(blackboard.length - 1, Math.max(0, stepIdx))
    return blackboard[idx] || blackboard[blackboard.length - 1]
  }, [blackboard, stepIdx])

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
            времени появятся участники, связи, соты Улья и таймлайн.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={`orch-graph-stage ${fullscreen ? 'is-fullscreen' : ''}`}>
      <div className="orch-replay-bar">
        <div className="orch-replay-transport">
          <button
            type="button"
            className="orch-ghost-btn"
            title="В начало"
            onClick={() => {
              setPlaying(false)
              setStepIdx(0)
            }}
          >
            <SkipBack size={14} />
          </button>
          <button
            type="button"
            className="orch-ghost-btn"
            title="Предыдущий шаг"
            onClick={() => {
              setPlaying(false)
              setStepIdx((v) => Math.max(0, v - 1))
            }}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="orch-play-pill"
            title={playing ? 'Пауза' : 'Воспроизвести'}
            onClick={() => {
              if (stepIdx >= steps.length - 1) setStepIdx(0)
              setPlaying((v) => !v)
            }}
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            type="button"
            className="orch-ghost-btn"
            title="Следующий шаг"
            onClick={() => {
              setPlaying(false)
              setStepIdx((v) => Math.min(Math.max(0, steps.length - 1), v + 1))
            }}
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="orch-replay-scrubber-wrap">
          <input
            type="range"
            min={0}
            max={Math.max(0, steps.length - 1)}
            value={stepIdx}
            onChange={(e) => {
              setPlaying(false)
              setStepIdx(Number(e.target.value))
            }}
          />
        </div>

        <button
          type="button"
          className={`orch-live-pill ${isLive ? 'is-live' : ''}`}
          onClick={() => {
            setPlaying(false)
            setStepIdx(Math.max(0, steps.length - 1))
          }}
        >
          <span className="orch-live-dot" />
          <span>Live</span>
        </button>
      </div>

      <div className="orch-graph-controls">
        <div className="orch-graph-controls-left">
          <span className="orch-step-counter">
            <strong>{Math.min(steps.length, stepIdx + 1)}</strong> из {Math.max(1, steps.length)}
            {currentStep?.timestamp ? ` · ${formatShortTime(currentStep.timestamp)}` : ''}
          </span>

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
          <button
            type="button"
            className="orch-speed-btn"
            title="Скорость повтора"
            onClick={() => setSpeed((s) => (s === 1 ? 2 : s === 2 ? 0.5 : 1))}
          >
            {speed}×
          </button>
          <div className="orch-zoom-group">
            <button
              type="button"
              className="orch-ghost-btn"
              title="Уменьшить"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
            >
              <Minus size={13} />
            </button>
            <button
              type="button"
              className="orch-ghost-btn"
              title="Увеличить"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="orch-ghost-btn"
              title="Сбросить масштаб"
              onClick={() => setZoom(1)}
            >
              <RotateCcw size={12} />
            </button>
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

      <div className="orch-stage-canvas-frame">
        {mode === 'hive' ? (
          <svg
            ref={svgRef}
            className="orch-stage-svg"
            viewBox={`0 0 ${hiveLayout.width} ${hiveLayout.height}`}
            role="img"
            aria-label="Улей роя агентов"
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

            <rect width="100%" height="100%" fill="url(#orchDotGrid)" />
            <rect width="100%" height="100%" fill="url(#orchStageGlow)" />

            <g
              transform={`translate(${hiveLayout.width / 2}, ${hiveLayout.height / 2}) scale(${zoom}) translate(${-hiveLayout.width / 2}, ${-hiveLayout.height / 2})`}
            >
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
                    onClick={() => onSelectMember?.(node.member.slug)}
                  >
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
                      <text x={node.x} y={node.y - 22} textAnchor="middle" className="orch-hive-title">
                        {l2}
                      </text>
                    )}
                    <text
                      x={node.x}
                      y={l2 ? node.y - 7 : node.y - 18}
                      textAnchor="middle"
                      className="orch-hive-count"
                    >
                      {subText}
                    </text>
                    <SwarmBotAvatarSvg
                      slug={node.member.slug}
                      role={node.member.role}
                      cx={node.x}
                      cy={node.y + 27}
                      scale={node.isCoord ? 1.24 : 1.14}
                      status={state}
                      crown={node.isCoord}
                    />
                  </g>
                )
              })}

              {activeHiveEdges.map((edge) => (
                <g key={edge.key}>
                  <line
                    x1={edge.a.x}
                    y1={edge.a.y + 18}
                    x2={edge.b.x}
                    y2={edge.b.y + 18}
                    className={edge.waiting ? 'orch-hive-ray is-waiting' : 'orch-hive-ray is-sent'}
                    markerEnd={edge.waiting ? 'url(#hiveAmberArrow)' : 'url(#hiveBlueArrow)'}
                  />
                  <circle
                    cx={(edge.a.x + edge.b.x) / 2}
                    cy={(edge.a.y + edge.b.y) / 2 + 18}
                    r={3}
                    fill={edge.waiting ? '#f5b762' : '#7cb7ff'}
                    className="orch-ray-pulse"
                  />
                </g>
              ))}
            </g>
          </svg>
        ) : (
          <svg
            ref={svgRef}
            className="orch-stage-svg"
            viewBox={`0 0 ${mentionsLayout.width} ${mentionsLayout.height}`}
            role="img"
            aria-label="Граф связей и упоминаний роя"
          >
            <defs>
              <radialGradient id="orchMentionsGlow" cx="50%" cy="35%" r="58%">
                <stop offset="0%" stopColor="rgba(255, 173, 133, 0.1)" />
                <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
              </radialGradient>
              <pattern id="orchDotGridM" width="28" height="28" patternUnits="userSpaceOnUse">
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

            <rect width="100%" height="100%" fill="url(#orchDotGridM)" />
            <rect width="100%" height="100%" fill="url(#orchMentionsGlow)" />

            <g
              transform={`translate(${mentionsLayout.width / 2}, ${mentionsLayout.height / 2}) scale(${zoom}) translate(${-mentionsLayout.width / 2}, ${-mentionsLayout.height / 2})`}
            >
              {mentionsLayout.edges.map((edge) => {
                const p1 = mentionsLayout.positions.get(edge.from)
                const p2 = mentionsLayout.positions.get(edge.to)
                if (!p1 || !p2) return null

                const dx = p2.x - p1.x
                const dy = p2.y - p1.y
                const dist = Math.max(1, Math.hypot(dx, dy))
                const ux = dx / dist
                const uy = dy / dist
                const startX = p1.x + ux * 58
                const startY = p1.y + uy * 24
                const endX = p2.x - ux * 68
                const endY = p2.y - uy * 24

                const bend = Math.min(44, dist * 0.14)
                const cx = (startX + endX) / 2 - uy * bend
                const cy = (startY + endY) / 2 + ux * bend
                const strokeWidth = Math.min(4.2, 1.4 + edge.count * 0.55)
                const labelX = (startX + 2 * cx + endX) / 4
                const labelY = (startY + 2 * cy + endY) / 4 - 8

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

              {mentionsLayout.nodes.map(({ member, pos }) => {
                const state = memberState(member.slug, member.status)
                const isSelected = selectedSlug === member.slug
                const labelSlug =
                  member.slug.length > 22 ? `${member.slug.slice(0, 21)}…` : member.slug
                const pillW = Math.max(138, Math.min(236, labelSlug.length * 8.2 + 62))
                const pillH = 42
                const theme = avatarThemeFor(member.slug, member.role)

                return (
                  <g
                    key={member.slug}
                    className={`orch-pill-node state-${state} ${isSelected ? 'is-selected' : ''}`}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => onSelectMember?.(member.slug)}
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
