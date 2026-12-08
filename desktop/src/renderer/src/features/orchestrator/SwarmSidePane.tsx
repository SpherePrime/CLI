import { useState, useMemo } from 'react'
import {
  CheckCircle2,
  ChevronRight,
  GitBranch,
  Hexagon,
  LayoutGrid,
  LoaderCircle,
  MessageSquare,
  Send,
  Users
} from 'lucide-react'
import type { MissionDetail, MissionMember } from '../../../../shared/customAgents'
import { SwarmGraphStage } from './SwarmGraphStage'
import { SwarmBotBadge } from './SwarmAvatars'
import { formatShortTime } from './orchestratorFormat'

export type SwarmPaneTab = 'overview' | 'board' | 'members' | 'graph'
export type SwarmSubTab = SwarmPaneTab

type Props = {
  detail: MissionDetail
  activeTab: SwarmPaneTab
  onTabChange: (tab: SwarmPaneTab) => void
  selectedMemberSlug: string | null
  onSelectMember: (slug: string | null) => void
  onSendMessage: (body: string, targetSlug?: string) => Promise<void>
  onOpenFullscreen?: (tab: SwarmPaneTab) => void
  hideTabs?: boolean
  busy: boolean
}

function memberStatusBadge(m: MissionMember) {
  if (m.status === 'active') return { text: 'Работает', cls: 'tone-active' }
  if (m.status === 'verifying') return { text: 'Проверка', cls: 'tone-warn' }
  if (m.status === 'done') return { text: 'Готово', cls: 'tone-done' }
  if (m.status === 'parked') return { text: '0 tok', cls: 'tone-muted' }
  return { text: 'Ошибка', cls: 'tone-err' }
}

export function SwarmSidePane({
  detail,
  activeTab,
  onTabChange,
  selectedMemberSlug,
  onSelectMember,
  onSendMessage,
  onOpenFullscreen,
  hideTabs = false,
  busy
}: Props) {
  const [boardDraft, setBoardDraft] = useState('')
  const [dmDraft, setDmDraft] = useState('')

  const members = detail.mission.members || []
  const graphSteps = detail.mission.graph_steps || []
  const workers = members.filter((m) => m.slug !== 'coordinator')
  const trackMembers = workers.length > 0 ? workers : members
  const runningMembers = members.filter((m) => m.status === 'active' || m.status === 'verifying')
  const doneMembers = trackMembers.filter((m) => m.status === 'done')
  const parkedMembers = trackMembers.filter((m) => m.status === 'parked')

  const selectedMember = members.find((m) => m.slug === selectedMemberSlug) || null
  const memberMessages = selectedMember
    ? detail.blackboard.filter(
        (b) =>
          b.from_agent_id === selectedMember.slug ||
          b.from_agent_name.includes(selectedMember.slug) ||
          b.payload.includes(`@${selectedMember.slug}`)
      )
    : []

  const memberRun = useMemo(() => {
    if (!selectedMember) return null
    const allRuns = (detail.runs || []).slice().sort((a, b) => b.started_at - a.started_at)
    const slugLower = selectedMember.slug.toLowerCase()
    return (
      allRuns.find((r) => {
        if (
          r.agent_id === selectedMember.id ||
          r.agent_id === selectedMember.slug ||
          r.agent_id.endsWith(`-${selectedMember.slug}`) ||
          r.agent_name === selectedMember.name ||
          r.agent_name.toLowerCase().includes(slugLower)
        ) {
          return true
        }
        if (selectedMember.role === 'coordinator' || slugLower === 'coordinator') {
          return (
            r.trigger_reason === 'mission:plan' ||
            r.agent_role === 'coordinator' ||
            r.agent_id.startsWith('mission-planner-')
          )
        }
        if (selectedMember.role === 'executor' || slugLower === 'executor') {
          return (
            r.trigger_reason === 'mission:execute' ||
            r.agent_id.startsWith('mission-executor-')
          )
        }
        if (selectedMember.role === 'verifier' || slugLower === 'verifier') {
          return (
            r.trigger_reason === 'mission:verify' ||
            r.agent_role === 'verifier' ||
            r.agent_id.startsWith('mission-verifier-')
          )
        }
        return false
      }) || null
    )
  }, [detail.runs, selectedMember])

  async function submitBoard() {
    const clean = boardDraft.trim()
    if (!clean || busy) return
    setBoardDraft('')
    await onSendMessage(clean)
  }

  async function submitDirect() {
    if (!selectedMember) return
    const clean = dmDraft.trim()
    if (!clean || busy) return
    setDmDraft('')
    await onSendMessage(clean, selectedMember.slug)
  }

  return (
    <div className="orch-side-inner">
      {!hideTabs && (
        <div className="orch-subtabs">
          <button
            type="button"
            className={activeTab === 'overview' ? 'active' : ''}
            onClick={() => onTabChange('overview')}
          >
            <LayoutGrid size={13} />
            <span>Обзор</span>
          </button>
          <button
            type="button"
            className={activeTab === 'board' ? 'active' : ''}
            onClick={() => onTabChange('board')}
          >
            <MessageSquare size={13} />
            <span>Доска</span>
            <span className="orch-tab-count">{detail.blackboard.length}</span>
          </button>
          <button
            type="button"
            className={activeTab === 'members' ? 'active' : ''}
            onClick={() => onTabChange('members')}
          >
            <Users size={13} />
            <span>Участники</span>
            <span className="orch-tab-count">{members.length}</span>
          </button>
          <button
            type="button"
            className={activeTab === 'graph' ? 'active' : ''}
            onClick={() => onTabChange('graph')}
          >
            <Hexagon size={13} />
            <span>Граф</span>
          </button>
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="orch-side-scroll">
          <div className="orch-ag-card">
            <div className="orch-ag-eyebrow">ЦЕЛЬ (GOAL)</div>
            <div className="orch-ag-goal-title">{detail.mission.title}</div>
            <p className="orch-ag-goal-desc">{detail.mission.goal}</p>
          </div>

          {members.length === 0 ? (
            <div className="orch-empty-stage">
              <div className="orch-empty-stage-icon">
                <Hexagon size={20} />
              </div>
              <h3>Оркестрация ещё не запускалась</h3>
              <p>
                Отправьте задачу в чат с <code>/swarm</code>, <code>/boost</code>,{' '}
                <code>/teamwork</code> или <code>/plan</code> — здесь появятся реальные агенты,
                треки и прогресс выполнения.
              </p>
            </div>
          ) : (
            <>
              <div className="orch-ag-card">
                <div className="orch-ag-card-head">
                  <span className="orch-ag-running-dot" />
                  <strong>В работе</strong>
                  <span className="orch-ag-count">{runningMembers.length}</span>
                </div>
            {runningMembers.length === 0 ? (
              <div className="orch-ag-empty-row">Нет активно работающих агентов в данный момент</div>
            ) : (
              <div className="orch-ag-task-list">
                {runningMembers.map((w) => (
                  <button
                    key={w.slug}
                    type="button"
                    className="orch-ag-task-row"
                    onClick={() => {
                      onSelectMember(w.slug)
                      onTabChange('members')
                    }}
                  >
                    <LoaderCircle size={14} className="orch-spin-blue" />
                    <span className="orch-ag-task-copy">
                      <strong>{w.track || w.name}</strong>
                      <small>{w.model || w.role}</small>
                    </span>
                    <span className="orch-ag-worker-pill">
                      <SwarmBotBadge slug={w.slug} role={w.role} status={w.status} size={16} />
                      <span>{w.slug}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="orch-ag-card">
            <div className="orch-ag-card-head">
              <CheckCircle2 size={14} className="orch-done-icon" />
              <strong>
                {doneMembers.length} из {Math.max(1, trackMembers.length)} задач готово
              </strong>
              <span className="orch-ag-muted-right">{trackMembers.length} треков</span>
            </div>

            {doneMembers.length > 0 && (
              <div className="orch-ag-done-list">
                {doneMembers.map((w) => (
                  <div key={w.slug} className="orch-ag-done-row">
                    <span>{w.track || w.name}</span>
                    <span className="orch-ag-worker-pill">
                      <SwarmBotBadge slug={w.slug} role={w.role} status="done" size={15} />
                      <span>{w.slug}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            {parkedMembers.length > 0 && (
              <div className="orch-ag-upnext">
                <div className="orch-ag-eyebrow">ДАЛЕЕ (UP NEXT · {parkedMembers.length})</div>
                {parkedMembers.map((w) => (
                  <button
                    key={w.slug}
                    type="button"
                    className="orch-ag-task-row"
                    onClick={() => {
                      onSelectMember(w.slug)
                      onTabChange('members')
                    }}
                  >
                    <span className="orch-dashed-circle" />
                    <span className="orch-ag-task-copy">
                      <strong>{w.track || w.name}</strong>
                      <small>Припаркован · 0 tok</small>
                    </span>
                    <span className="orch-ag-worker-pill">
                      <SwarmBotBadge slug={w.slug} role={w.role} status="parked" size={15} />
                      <span>{w.slug}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="orch-ag-threads-head">
            <span>Треки (Threads)</span>
            {onOpenFullscreen && (
              <button
                type="button"
                className="orch-link-btn"
                onClick={() => onOpenFullscreen('graph')}
              >
                Открыть граф отдельно
              </button>
            )}
          </div>
          <div className="orch-ag-threads">
            {trackMembers.map((w) => (
              <button
                key={w.slug}
                type="button"
                className="orch-ag-thread-card"
                onClick={() => {
                  onSelectMember(w.slug)
                  onTabChange('members')
                }}
              >
                <div className="orch-ag-thread-top">
                  <div className="orch-ag-thread-title">
                    <span className={`orch-status-dot tone-${w.status === 'done' ? 'done' : w.status === 'active' || w.status === 'verifying' ? 'active' : 'muted'}`} />
                    <strong>{w.track || w.name}</strong>
                  </div>
                  <div className="orch-ag-thread-right">
                    <span className="orch-ag-thread-bar">
                      <i style={{ width: `${Math.max(8, w.progress || (w.status === 'done' ? 100 : 40))}%` }} />
                    </span>
                    <span className="orch-ag-thread-frac">{w.status === 'done' ? '1/1' : '0/1'}</span>
                    <ChevronRight size={13} />
                  </div>
                </div>
                <div className="orch-ag-thread-sub">
                  <span>@{w.slug}</span>
                  {w.worktree && <code>{w.worktree}</code>}
                </div>
              </button>
            ))}
          </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'board' && (
        <div className="orch-board-wrap">
          <div className="orch-board-feed">
            {detail.blackboard.length === 0 ? (
              <div className="orch-empty-mini">Доска пока пуста — сообщения агентов появятся здесь.</div>
            ) : (
              detail.blackboard.map((entry, idx) => (
                <div key={entry.id || idx} className="orch-board-post">
                  <div className="orch-board-post-head">
                    <span className="orch-board-author">
                      <SwarmBotBadge
                        slug={(entry.from_agent_id || 'coordinator').replace(/^@/, '')}
                        size={17}
                      />
                      <strong>{entry.from_agent_name || entry.from_agent_id}</strong>
                      <span className="orch-board-topic">#{idx + 1} · {entry.topic}</span>
                    </span>
                    <span className="orch-board-time">{formatShortTime(entry.created_at)}</span>
                  </div>
                  <div className="orch-board-payload">{entry.payload}</div>
                </div>
              ))
            )}
          </div>
          <div className="orch-board-composer">
            <input
              type="text"
              value={boardDraft}
              placeholder="Написать на доску или @worker-ui ..."
              onChange={(e) => setBoardDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void submitBoard()
                }
              }}
            />
            <button
              type="button"
              className="orch-primary-icon-btn"
              disabled={busy || !boardDraft.trim()}
              onClick={() => void submitBoard()}
              title="Отправить на доску"
            >
              <Send size={14} />
            </button>
          </div>
        </div>
      )}

      {activeTab === 'members' && (
        <div className="orch-side-scroll">
          {selectedMember ? (
            <div className="orch-dm-view">
              <button
                type="button"
                className="orch-back-link"
                onClick={() => onSelectMember(null)}
              >
                ← Все участники ({members.length})
              </button>
              <div className="orch-dm-header">
                <div className="orch-dm-title-row">
                  <SwarmBotBadge
                    slug={selectedMember.slug}
                    role={selectedMember.role}
                    status={selectedMember.status}
                    size={26}
                  />
                  <div>
                    <strong>@{selectedMember.slug}</strong>
                    <div className="orch-dm-meta">
                      <span>{selectedMember.model || selectedMember.role}</span>
                      {selectedMember.worktree && (
                        <span>
                          <GitBranch size={11} /> {selectedMember.worktree}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <span className={`orch-pill-tag ${memberStatusBadge(selectedMember).cls}`}>
                  {memberStatusBadge(selectedMember).text}
                </span>
              </div>
              {selectedMember.track && (
                <div className="orch-dm-track">{selectedMember.track}</div>
              )}
              {memberRun && (
                <div className="orch-dm-run-box">
                  <div className="orch-dm-run-head">
                    <strong>Ход работы агента</strong>
                    <span>
                      {memberRun.resolved_model || selectedMember.model || 'auto'}
                      {memberRun.resolved_reasoning ? ` · ${memberRun.resolved_reasoning}` : ''}
                    </span>
                  </div>
                  {memberRun.steps && memberRun.steps.length > 0 && (
                    <ul className="orch-dm-steps">
                      {memberRun.steps.map((st, idx) => (
                        <li key={`${st.timestamp}-${idx}`} className={`status-${st.status}`}>
                          <span className="orch-dm-step-kind">{st.kind}</span>
                          <div>
                            <strong>{st.title}</strong>
                            {st.detail && <small>{st.detail}</small>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {memberRun.output_text && (
                    <pre className="orch-dm-output">{memberRun.output_text}</pre>
                  )}
                  {memberRun.error && (
                    <div className="orch-dm-error">{memberRun.error}</div>
                  )}
                </div>
              )}
              <div className="orch-dm-feed">
                {memberMessages.length === 0 ? (
                  <div className="orch-empty-mini">
                    У агента пока нет сообщений. Напишите ниже, чтобы пробудить или скорректировать его напрямую.
                  </div>
                ) : (
                  memberMessages.map((msg) => (
                    <div key={msg.id} className="orch-board-post">
                      <div className="orch-board-post-head">
                        <span className="orch-board-author">{msg.from_agent_name}</span>
                        <span className="orch-board-time">{formatShortTime(msg.created_at)}</span>
                      </div>
                      <div className="orch-board-payload">{msg.payload}</div>
                    </div>
                  ))
                )}
              </div>
              <div className="orch-board-composer">
                <input
                  type="text"
                  value={dmDraft}
                  placeholder={`Приватная правка для @${selectedMember.slug}...`}
                  onChange={(e) => setDmDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void submitDirect()
                    }
                  }}
                />
                <button
                  type="button"
                  className="orch-primary-icon-btn"
                  disabled={busy || !dmDraft.trim()}
                  onClick={() => void submitDirect()}
                  title="Отправить агенту"
                >
                  <Send size={14} />
                </button>
              </div>
            </div>
          ) : members.length === 0 ? (
            <div className="orch-empty-stage">
              <div className="orch-empty-stage-icon">
                <Users size={20} />
              </div>
              <h3>Нет активных участников</h3>
              <p>Как только координатор запустит воркеров или верификаторов, они появятся здесь.</p>
            </div>
          ) : (
            <div className="orch-members-list">
              {members.map((m) => {
                const badge = memberStatusBadge(m)
                return (
                  <button
                    key={m.slug}
                    type="button"
                    className="orch-member-card"
                    onClick={() => onSelectMember(m.slug)}
                  >
                    <div className="orch-member-head">
                      <div className="orch-member-name">
                        <SwarmBotBadge slug={m.slug} role={m.role} status={m.status} size={22} />
                        <strong>@{m.slug}</strong>
                        <span className="orch-member-role">{m.role}</span>
                      </div>
                      <span className={`orch-pill-tag ${badge.cls}`}>{badge.text}</span>
                    </div>
                    {m.track && <div className="orch-member-track">{m.track}</div>}
                    <div className="orch-member-foot">
                      <span>{m.model || 'auto'}</span>
                      {m.worktree && (
                        <span>
                          <GitBranch size={11} /> {m.worktree}
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'graph' && (
        <div className="orch-side-scroll">
          <SwarmGraphStage
            members={members}
            steps={graphSteps}
            blackboard={detail.blackboard}
            selectedSlug={selectedMemberSlug}
            onSelectMember={(slug) => {
              onSelectMember(slug)
              onTabChange('members')
            }}
            onToggleFullscreen={onOpenFullscreen ? () => onOpenFullscreen('graph') : undefined}
          />
        </div>
      )}
    </div>
  )
}
