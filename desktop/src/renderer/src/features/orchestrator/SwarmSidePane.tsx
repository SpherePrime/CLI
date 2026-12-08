import { useState } from 'react'
import {
  Activity,
  GitBranch,
  Hexagon,
  LayoutGrid,
  MessageSquare,
  Send,
  ShieldCheck,
  Users
} from 'lucide-react'
import type {
  BlackboardEntry,
  MissionDetail,
  MissionMember
} from '../../../../shared/customAgents'
import { SwarmHiveGraph } from './SwarmHiveGraph'
import { formatShortTime, memberStatusLabel } from './orchestratorFormat'

export type SwarmSubTab = 'overview' | 'board' | 'members' | 'graph'

export function SwarmSidePane({
  detail,
  activeTab,
  onTabChange,
  onSendMessage,
  onOpenCheckpoints
}: {
  detail: MissionDetail
  activeTab: SwarmSubTab
  onTabChange: (tab: SwarmSubTab) => void
  onSendMessage: (body: string, targetMember?: string) => Promise<void>
  onOpenCheckpoints: () => void
}) {
  const [boardDraft, setBoardDraft] = useState('')
  const [selectedMember, setSelectedMember] = useState<MissionMember | null>(null)
  const [directDraft, setDirectDraft] = useState('')
  const [sending, setSending] = useState(false)

  const { mission, blackboard, checkpoints } = detail
  const members = mission.members || []
  const activeCount = members.filter(
    (m) => m.status === 'active' || m.status === 'verifying'
  ).length
  const parkedCount = members.filter((m) => m.status === 'parked').length
  const doneCount = members.filter((m) => m.status === 'done').length

  async function handleBoardSend() {
    const trimmed = boardDraft.trim()
    if (!trimmed || sending) return
    setSending(true)
    try {
      await onSendMessage(trimmed)
      setBoardDraft('')
    } finally {
      setSending(false)
    }
  }

  async function handleDirectSend() {
    const trimmed = directDraft.trim()
    if (!trimmed || !selectedMember || sending) return
    setSending(true)
    try {
      const slug = selectedMember.slug || selectedMember.id
      const text = trimmed.startsWith('@') ? trimmed : `@${slug} ${trimmed}`
      await onSendMessage(text, slug)
      setDirectDraft('')
    } finally {
      setSending(false)
    }
  }

  const memberFeed: BlackboardEntry[] = selectedMember
    ? blackboard.filter(
        (b) =>
          b.from_agent_id === selectedMember.id ||
          b.to_agent_id === selectedMember.slug ||
          b.to_agent_id === selectedMember.id ||
          b.payload.includes(selectedMember.name)
      )
    : []

  return (
    <div className="orch-side-body">
      <div className="orch-subtabs">
        <button
          type="button"
          className={activeTab === 'overview' ? 'active' : ''}
          onClick={() => onTabChange('overview')}
        >
          <LayoutGrid size={12} />
          <span>Обзор</span>
        </button>
        <button
          type="button"
          className={activeTab === 'board' ? 'active' : ''}
          onClick={() => onTabChange('board')}
        >
          <MessageSquare size={12} />
          <span>Доска</span>
        </button>
        <button
          type="button"
          className={activeTab === 'members' ? 'active' : ''}
          onClick={() => onTabChange('members')}
        >
          <Users size={12} />
          <span>Участники</span>
        </button>
        <button
          type="button"
          className={activeTab === 'graph' ? 'active' : ''}
          onClick={() => onTabChange('graph')}
        >
          <Hexagon size={12} />
          <span>Граф</span>
        </button>
      </div>

      {activeTab === 'overview' && (
        <div className="orch-pane-scroll">
          <div className="orch-kpi-grid">
            <div className="orch-kpi-card">
              <span className="orch-kpi-label">Агенты</span>
              <strong className="orch-kpi-value">
                {activeCount} / {members.length}
              </strong>
              <span className="orch-kpi-sub">{parkedCount} на парковке (0 tok)</span>
            </div>
            <div className="orch-kpi-card">
              <span className="orch-kpi-label">Готово</span>
              <strong className="orch-kpi-value tone-green">
                {doneCount} / {members.length}
              </strong>
              <span className="orch-kpi-sub">эскалаций: {mission.escalations}</span>
            </div>
            <div className="orch-kpi-card">
              <span className="orch-kpi-label">Чекпоинты</span>
              <strong className="orch-kpi-value tone-accent">#{mission.current_checkpoint_seq}</strong>
              <span className="orch-kpi-sub">всего {checkpoints.length} в SQLite</span>
            </div>
          </div>

          <div className="orch-side-card">
            <div className="orch-side-card-head">
              <strong>Топология выполнения</strong>
              <span className="orch-chip-mini">
                {mission.worktree_isolation ? 'Worktree' : 'Shared'}
              </span>
            </div>
            <p className="orch-side-text">
              {mission.summary ||
                'Координатор ведёт треки параллельно, паркует завершивших агентов без расхода токенов и прогоняет верификацию до слияния.'}
            </p>
            <div className="orch-side-btn-row">
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onTabChange('board')}
              >
                Открыть Доску
              </button>
              <button
                type="button"
                className="orch-soft-btn"
                onClick={() => onTabChange('graph')}
              >
                Открыть Улей
              </button>
            </div>
          </div>

          <div className="orch-side-card">
            <div className="orch-side-card-head">
              <strong>Прогресс участников</strong>
              <Activity size={13} className="orch-muted-icon" />
            </div>
            <div className="orch-mini-members">
              {members.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  className="orch-mini-member-row"
                  onClick={() => {
                    setSelectedMember(m)
                    onTabChange('members')
                  }}
                >
                  <div className="orch-mini-member-top">
                    <span className="orch-mono-strong">{m.name}</span>
                    <span className={`orch-member-pill is-${m.status}`}>
                      {memberStatusLabel(m.status)}
                    </span>
                  </div>
                  <div className="orch-progress-bar">
                    <div
                      className={`orch-progress-fill is-${m.status}`}
                      style={{ width: `${Math.max(6, m.progress)}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="orch-side-card">
            <div className="orch-side-card-head">
              <strong>Durable Checkpoints</strong>
              <ShieldCheck size={13} className="orch-green-icon" />
            </div>
            <p className="orch-side-text">
              Состояние графа сохранено на каждом узле. Можно откатиться к любому чекпоинту в
              верхней ленте миссии.
            </p>
            <button type="button" className="orch-soft-btn full" onClick={onOpenCheckpoints}>
              Перейти к чекпоинтам ({checkpoints.length})
            </button>
          </div>
        </div>
      )}

      {activeTab === 'board' && (
        <div className="orch-board-wrap">
          <div className="orch-board-feed">
            {blackboard.length === 0 ? (
              <div className="orch-side-empty">
                Доска роя пока пуста. Сообщения координатора, воркеров и ваши @упоминания
                появятся здесь.
              </div>
            ) : (
              blackboard.map((entry) => (
                <div
                  key={entry.id}
                  className={`orch-board-msg ${entry.from_agent_id === 'user' ? 'is-user' : ''}`}
                >
                  <div className="orch-board-msg-head">
                    <span className="orch-board-author">{entry.from_agent_name || entry.from_agent_id}</span>
                    <span className="orch-board-topic">{entry.topic}</span>
                    <span className="orch-board-time">{formatShortTime(entry.created_at)}</span>
                  </div>
                  <div className="orch-board-msg-body">{entry.payload}</div>
                </div>
              ))
            )}
          </div>

          <div className="orch-board-composer">
            <input
              type="text"
              value={boardDraft}
              placeholder="Написать в доску или @worker-ui ..."
              onChange={(e) => setBoardDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleBoardSend()
                }
              }}
            />
            <button
              type="button"
              className="orch-primary-icon-btn"
              disabled={!boardDraft.trim() || sending}
              onClick={() => void handleBoardSend()}
              aria-label="Отправить на доску"
            >
              <Send size={13} />
            </button>
          </div>
        </div>
      )}

      {activeTab === 'members' && (
        <div className="orch-pane-scroll">
          {selectedMember ? (
            <div className="orch-direct-panel">
              <div className="orch-direct-head">
                <button
                  type="button"
                  className="orch-ghost-btn"
                  onClick={() => setSelectedMember(null)}
                >
                  ← Все участники
                </button>
                <span className={`orch-member-pill is-${selectedMember.status}`}>
                  {memberStatusLabel(selectedMember.status)}
                </span>
              </div>

              <div className="orch-direct-profile">
                <strong>{selectedMember.name}</strong>
                <span>{selectedMember.track}</span>
                <div className="orch-direct-tags">
                  <span>Модель: {selectedMember.model}</span>
                  {selectedMember.worktree && (
                    <span>
                      <GitBranch size={11} /> {selectedMember.worktree}
                    </span>
                  )}
                </div>
              </div>

              <div className="orch-direct-log">
                {memberFeed.length === 0 ? (
                  <div className="orch-side-empty">
                    Отправьте адресную инструкцию — если воркер припаркован (0 tok), он сразу
                    проснётся и подхватит правку.
                  </div>
                ) : (
                  memberFeed.map((entry) => (
                    <div key={entry.id} className="orch-board-msg">
                      <div className="orch-board-msg-head">
                        <span className="orch-board-author">{entry.from_agent_name}</span>
                        <span className="orch-board-time">{formatShortTime(entry.created_at)}</span>
                      </div>
                      <div className="orch-board-msg-body">{entry.payload}</div>
                    </div>
                  ))
                )}
              </div>

              <div className="orch-board-composer">
                <input
                  type="text"
                  value={directDraft}
                  placeholder={`Инструкция для ${selectedMember.name}...`}
                  onChange={(e) => setDirectDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleDirectSend()
                    }
                  }}
                />
                <button
                  type="button"
                  className="orch-primary-icon-btn"
                  disabled={!directDraft.trim() || sending}
                  onClick={() => void handleDirectSend()}
                >
                  <Send size={13} />
                </button>
              </div>
            </div>
          ) : (
            <div className="orch-members-list">
              {members.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  className="orch-member-card"
                  onClick={() => setSelectedMember(m)}
                >
                  <div className="orch-member-top">
                    <span className="orch-mono-strong">{m.name}</span>
                    <span className={`orch-member-pill is-${m.status}`}>
                      {memberStatusLabel(m.status)}
                    </span>
                  </div>
                  <p className="orch-member-track">{m.track}</p>
                  <div className="orch-member-foot">
                    <span>{m.model}</span>
                    {m.worktree && (
                      <span className="orch-wt-badge">
                        <GitBranch size={11} />
                        {m.worktree}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'graph' && (
        <div className="orch-pane-scroll">
          <SwarmHiveGraph
            members={members}
            steps={mission.graph_steps || []}
            onSelectMember={(member) => {
              setSelectedMember(member)
              onTabChange('members')
            }}
          />
        </div>
      )}
    </div>
  )
}
