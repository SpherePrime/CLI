import { useEffect, useMemo, useState } from 'react'
import { Hexagon, Network, Pause, Play, RotateCcw } from 'lucide-react'
import type { MissionGraphStep, MissionMember } from '../../../../shared/customAgents'

interface PositionedNode {
  member: MissionMember
  hx: number
  hy: number
  mx: number
  my: number
}

function shortModelTag(model: string, role: string): string {
  const clean = (model || '').split('/').pop() || ''
  if (!clean) return role
  return clean
    .replace(/^claude-/i, '')
    .replace(/^gemini-/i, 'gem-')
    .replace(/^gpt-/i, 'gpt-')
    .slice(0, 10)
}

function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = []
  for (let i = 0; i < 6; i++) {
    const angle = ((60 * i - 30) * Math.PI) / 180
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`)
  }
  return pts.join(' ')
}

function layoutNodes(members: MissionMember[]): PositionedNode[] {
  const safe = members.length
    ? members
    : [
        {
          id: 'coord',
          slug: 'coordinator',
          name: '@coordinator',
          role: 'orchestrator',
          model: 'planner',
          status: 'active',
          track: 'Координация',
          token_overhead: 1,
          progress: 50
        }
      ]
  const coord = safe.find((m) => m.role === 'orchestrator' || m.id === 'coord') || safe[0]
  const others = safe.filter((m) => m.id !== coord.id)

  const positioned: PositionedNode[] = [
    { member: coord, hx: 190, hy: 138, mx: 190, my: 46 }
  ]

  const orbitR = others.length <= 3 ? 96 : 104
  others.forEach((member, idx) => {
    const angle = ((-145 + (360 / Math.max(others.length, 1)) * idx) * Math.PI) / 180
    const hx = 190 + Math.cos(angle) * orbitR
    const hy = 138 + Math.sin(angle) * 76
    const cols = Math.min(others.length, 3)
    const row = Math.floor(idx / cols)
    const col = idx % cols
    const spacingX = cols === 1 ? 0 : 240 / (cols - 1)
    const mx = cols === 1 ? 190 : 70 + col * spacingX
    const my = row === 0 ? 156 : 234
    positioned.push({ member, hx, hy, mx, my })
  })

  return positioned
}

export function SwarmHiveGraph({
  members,
  steps,
  onSelectMember
}: {
  members: MissionMember[]
  steps: MissionGraphStep[]
  onSelectMember?: (member: MissionMember) => void
}) {
  const [graphMode, setGraphMode] = useState<'hive' | 'mentions'>('hive')
  const [stepIdx, setStepIdx] = useState(() => Math.max(0, steps.length - 1))
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    setStepIdx(Math.max(0, steps.length - 1))
  }, [steps.length])

  useEffect(() => {
    if (!playing || steps.length <= 1) return
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= steps.length - 1) {
          setPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 1050)
    return () => window.clearInterval(timer)
  }, [playing, steps.length])

  const nodes = useMemo(() => layoutNodes(members), [members])
  const nodeMap = useMemo(
    () => Object.fromEntries(nodes.map((n) => [n.member.id, n])),
    [nodes]
  )

  const currentStep: MissionGraphStep = steps[stepIdx] || {
    seq: 1,
    title: 'Ожидание шагов оркестрации',
    phase: 'plan',
    active_ids: members.filter((m) => m.status === 'active').map((m) => m.id),
    done_ids: members.filter((m) => m.status === 'done').map((m) => m.id),
    parked_ids: members.filter((m) => m.status === 'parked').map((m) => m.id),
    edges: [],
    timestamp: 0
  }

  function resolveState(id: string): 'active' | 'done' | 'parked' | 'idle' {
    if (currentStep.active_ids?.includes(id)) return 'active'
    if (currentStep.done_ids?.includes(id)) return 'done'
    if (currentStep.parked_ids?.includes(id)) return 'parked'
    return 'idle'
  }

  function handleTogglePlay() {
    if (steps.length <= 1) return
    if (playing) {
      setPlaying(false)
      return
    }
    if (stepIdx >= steps.length - 1) {
      setStepIdx(0)
    }
    setPlaying(true)
  }

  return (
    <div className="orch-graph-wrap">
      <div className="orch-graph-toolbar">
        <div className="orch-mini-seg">
          <button
            type="button"
            className={graphMode === 'hive' ? 'active' : ''}
            onClick={() => setGraphMode('hive')}
          >
            <Hexagon size={13} />
            <span>Улей (Hive)</span>
          </button>
          <button
            type="button"
            className={graphMode === 'mentions' ? 'active' : ''}
            onClick={() => setGraphMode('mentions')}
          >
            <Network size={13} />
            <span>Граф связей</span>
          </button>
        </div>
        <button
          type="button"
          className="orch-ghost-btn"
          title="Сбросить на последний шаг"
          onClick={() => {
            setPlaying(false)
            setStepIdx(Math.max(0, steps.length - 1))
          }}
        >
          <RotateCcw size={13} />
        </button>
      </div>

      <div className="orch-graph-stage">
        <svg viewBox="0 0 380 278" className="orch-graph-svg" role="img" aria-label="Топология роя">
          <defs>
            <radialGradient id="orchHiveGlow" cx="50%" cy="50%" r="54%">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.20" />
              <stop offset="65%" stopColor="var(--accent)" stopOpacity="0.04" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </radialGradient>
            <marker
              id="orchArrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
            </marker>
          </defs>

          <circle cx="190" cy="138" r="126" fill="url(#orchHiveGlow)" />

          {graphMode === 'hive' ? (
            <>
              {nodes.slice(1).map((n) => (
                <line
                  key={`base-${n.member.id}`}
                  x1={nodes[0].hx}
                  y1={nodes[0].hy}
                  x2={n.hx}
                  y2={n.hy}
                  className="orch-edge-base"
                />
              ))}

              {(currentStep.edges || []).map((edge, idx) => {
                const a = nodeMap[edge.from]
                const b = nodeMap[edge.to]
                if (!a || !b) return null
                return (
                  <line
                    key={`edge-${edge.from}-${edge.to}-${idx}`}
                    x1={a.hx}
                    y1={a.hy}
                    x2={b.hx}
                    y2={b.hy}
                    className="orch-edge-flow"
                  />
                )
              })}

              {nodes.map((n) => {
                const state = resolveState(n.member.id)
                const isCoord = n.member.id === nodes[0].member.id
                const radius = isCoord ? 41 : 35
                const shortName = n.member.name.replace(/^@/, '').replace(/^worker-/, '')
                return (
                  <g
                    key={n.member.id}
                    className={`orch-hex-node is-${state}`}
                    onClick={() => onSelectMember?.(n.member)}
                  >
                    {state === 'active' && (
                      <polygon
                        points={hexPoints(n.hx, n.hy, radius + 7)}
                        className="orch-hex-halo"
                      />
                    )}
                    <polygon points={hexPoints(n.hx, n.hy, radius)} className="orch-hex-shape" />
                    <polygon
                      points={hexPoints(n.hx, n.hy, radius - 4)}
                      className="orch-hex-inner"
                    />
                    <text x={n.hx} y={n.hy - 3} textAnchor="middle" className="orch-node-title">
                      {shortName.slice(0, 11)}
                    </text>
                    <text x={n.hx} y={n.hy + 12} textAnchor="middle" className="orch-node-sub">
                      {state === 'parked' ? '0 tok' : shortModelTag(n.member.model, n.member.role)}
                    </text>
                  </g>
                )
              })}
            </>
          ) : (
            <>
              {(currentStep.edges || []).map((edge, idx) => {
                const a = nodeMap[edge.from]
                const b = nodeMap[edge.to]
                if (!a || !b) return null
                const mx = (a.mx + b.mx) / 2
                const my = (a.my + b.my) / 2 - 14
                return (
                  <g key={`m-edge-${edge.from}-${edge.to}-${idx}`}>
                    <path
                      d={`M ${a.mx} ${a.my} Q ${mx} ${my} ${b.mx} ${b.my}`}
                      className="orch-edge-curve"
                      markerEnd="url(#orchArrow)"
                    />
                    <circle cx={mx} cy={my} r="9" className="orch-edge-badge-bg" />
                    <text x={mx} y={my + 3} textAnchor="middle" className="orch-edge-badge-txt">
                      {edge.count || idx + 1}
                    </text>
                  </g>
                )
              })}

              {nodes.map((n) => {
                const state = resolveState(n.member.id)
                const shortName = n.member.name.replace(/^@/, '')
                return (
                  <g
                    key={n.member.id}
                    className={`orch-rect-node is-${state}`}
                    onClick={() => onSelectMember?.(n.member)}
                  >
                    <rect
                      x={n.mx - 48}
                      y={n.my - 20}
                      width={96}
                      height={40}
                      rx={11}
                      className="orch-rect-shape"
                    />
                    <text x={n.mx} y={n.my - 2} textAnchor="middle" className="orch-node-title">
                      {shortName.slice(0, 12)}
                    </text>
                    <text x={n.mx} y={n.my + 12} textAnchor="middle" className="orch-node-sub">
                      {state === 'parked' ? '0 tok' : n.member.role}
                    </text>
                  </g>
                )
              })}
            </>
          )}
        </svg>
      </div>

      <div className="orch-replay-box">
        <div className="orch-replay-head">
          <div className="orch-replay-caption">
            <span className="orch-replay-step-badge">
              Шаг {Math.min(stepIdx + 1, Math.max(steps.length, 1))}/{Math.max(steps.length, 1)}
            </span>
            <strong>{currentStep.title}</strong>
          </div>
          <button
            type="button"
            className="orch-soft-btn"
            disabled={steps.length <= 1}
            onClick={handleTogglePlay}
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
            <span>{playing ? 'Пауза' : 'Повтор'}</span>
          </button>
        </div>

        <input
          type="range"
          className="orch-replay-slider"
          min={0}
          max={Math.max(0, steps.length - 1)}
          value={Math.min(stepIdx, Math.max(0, steps.length - 1))}
          onChange={(e) => {
            setPlaying(false)
            setStepIdx(Number(e.target.value))
          }}
        />
        <div className="orch-replay-legend">
          <span>
            <i className="dot-accent" /> Активен
          </span>
          <span>
            <i className="dot-green" /> Готово
          </span>
          <span>
            <i className="dot-muted" /> Припаркован (0 tok)
          </span>
        </div>
      </div>
    </div>
  )
}
