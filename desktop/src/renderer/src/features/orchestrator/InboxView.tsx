import { useState } from 'react'
import {
  CheckCircle2,
  Clock,
  Inbox as InboxIcon,
  MessageSquare,
  PlayCircle,
  ShieldAlert
} from 'lucide-react'
import type { InboxItem, InboxSummary } from '../../../../shared/customAgents'
import {
  formatShortTime,
  missionModeShort,
  missionStatusLabel,
  missionStatusTone,
  workspaceBaseName
} from './orchestratorFormat'

type InboxFilter = 'all' | 'needs_review' | 'running' | 'completed'

export function InboxView({
  inbox,
  busy,
  onOpenMission,
  onApproveMission,
  onStartNew
}: {
  inbox: InboxSummary
  busy: boolean
  onOpenMission: (missionId: string, openArtifacts?: boolean) => void
  onApproveMission: (missionId: string) => Promise<void>
  onStartNew: () => void
}) {
  const [filter, setFilter] = useState<InboxFilter>('all')

  const allItems: InboxItem[] = [
    ...inbox.needs_review,
    ...inbox.running,
    ...inbox.completed
  ]

  const visible =
    filter === 'all'
      ? allItems
      : filter === 'needs_review'
        ? inbox.needs_review
        : filter === 'running'
          ? inbox.running
          : inbox.completed

  return (
    <div className="orch-inbox-stage">
      <div className="orch-inbox-head">
        <div>
          <h1>Входящие миссии (Inbox)</h1>
          <p>
            Единая очередь всех планов, ворот вех, активных роёв и готовых Walkthrough по всем
            воркспейсам.
          </p>
        </div>
        <button type="button" className="orch-primary-btn" onClick={onStartNew}>
          Новая миссия
        </button>
      </div>

      <div className="orch-filter-bar">
        <button
          type="button"
          className={`orch-filter-pill ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          Все ({allItems.length})
        </button>
        <button
          type="button"
          className={`orch-filter-pill ${filter === 'needs_review' ? 'active' : ''}`}
          onClick={() => setFilter('needs_review')}
        >
          <ShieldAlert size={13} />
          <span>Ждут ревью ({inbox.needs_review.length})</span>
        </button>
        <button
          type="button"
          className={`orch-filter-pill ${filter === 'running' ? 'active' : ''}`}
          onClick={() => setFilter('running')}
        >
          <PlayCircle size={13} />
          <span>В работе ({inbox.running.length})</span>
        </button>
        <button
          type="button"
          className={`orch-filter-pill ${filter === 'completed' ? 'active' : ''}`}
          onClick={() => setFilter('completed')}
        >
          <CheckCircle2 size={13} />
          <span>Готово ({inbox.completed.length})</span>
        </button>
      </div>

      <div className="orch-inbox-list">
        {visible.length === 0 ? (
          <div className="orch-empty-state">
            <InboxIcon size={28} />
            <strong>Очередь чиста</strong>
            <p>Запустите новую миссию в режиме /swarm, /boost, /teamwork или /plan.</p>
          </div>
        ) : (
          visible.map((item) => {
            const m = item.mission
            const tone = missionStatusTone(m.status)
            return (
              <article key={m.id} className={`orch-inbox-card tone-border-${tone}`}>
                <div className="orch-inbox-card-main">
                  <div className="orch-inbox-meta">
                    <span className={`orch-status-badge tone-${tone}`}>
                      {missionStatusLabel(m.status)}
                    </span>
                    <span className="orch-mono-meta">
                      {m.is_playground ? 'Песочница' : workspaceBaseName(m.workspace_path)}
                    </span>
                    <span className="orch-mono-meta">·</span>
                    <span className="orch-mono-meta">{missionModeShort(m.mode)}</span>
                    {item.open_comments > 0 && (
                      <span className="orch-comment-count">
                        <MessageSquare size={11} />
                        {item.open_comments}
                      </span>
                    )}
                    <span className="orch-time-meta">
                      <Clock size={11} />
                      {formatShortTime(m.updated_at)}
                    </span>
                  </div>

                  <h3>{m.title}</h3>
                  <p>{m.summary || m.goal}</p>
                </div>

                <div className="orch-inbox-actions">
                  <button
                    type="button"
                    className="orch-soft-btn"
                    onClick={() => onOpenMission(m.id, item.category === 'needs_review')}
                  >
                    {item.category === 'needs_review' ? 'Открыть план' : 'Открыть'}
                  </button>
                  {item.category === 'needs_review' && (
                    <button
                      type="button"
                      className="orch-approve-btn"
                      disabled={busy}
                      onClick={() => void onApproveMission(m.id)}
                    >
                      {item.action_label}
                    </button>
                  )}
                </div>
              </article>
            )
          })
        )}
      </div>
    </div>
  )
}
