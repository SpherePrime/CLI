import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { FileText, Hexagon, LayoutGrid, MessageSquare, Users, X } from 'lucide-react'
import type { MissionDetail } from '../../../../shared/customAgents'
import { SwarmGraphStage } from './SwarmGraphStage'
import { SwarmSidePane } from './SwarmSidePane'
import { ArtifactsSidePane, type ArtifactSubTab } from './ArtifactsSidePane'
import { missionModeShort, missionStatusLabel } from './orchestratorFormat'
import './orchestratorCenter.css'
import './swarmStage.css'

type Props = {
  detail: MissionDetail
  initialTab?: 'overview' | 'board' | 'members' | 'graph' | 'artifacts'
  busy?: boolean
  headerExtra?: ReactNode
  onClose: () => void
  onSendMessage: (body: string, targetSlug?: string) => Promise<void>
  onAddComment?: (artifactId: string, sectionId: string, body: string) => Promise<void>
  onRequestChanges?: (feedback: string) => Promise<void>
  onApprove?: () => Promise<void>
}

export function SwarmFullscreenModal({
  detail,
  initialTab = 'graph',
  busy = false,
  headerExtra,
  onClose,
  onSendMessage,
  onAddComment,
  onRequestChanges,
  onApprove
}: Props) {
  const [tab, setTab] = useState<'overview' | 'board' | 'members' | 'graph' | 'artifacts'>(
    initialTab
  )
  const [artifactTab, setArtifactTab] = useState<ArtifactSubTab>('plan')
  const [selectedMemberSlug, setSelectedMemberSlug] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const mission = detail.mission

  return (
    <div className="orch-fullscreen-backdrop" role="dialog" aria-modal="true" aria-label="Сцена роя и графа связей">
      <div className="orch-fullscreen-window">
        <header className="orch-fullscreen-topbar">
          <div className="orch-fullscreen-title-group">
            <span className="orch-mode-pill">
              <Hexagon size={13} />
              <span>{missionModeShort(mission.mode)}</span>
            </span>
            <h2>{mission.title}</h2>
            <span className="orch-fullscreen-status">{missionStatusLabel(mission.status)}</span>
          </div>

          <div className="orch-fullscreen-tabs">
            <button
              type="button"
              className={tab === 'overview' ? 'active' : ''}
              onClick={() => setTab('overview')}
            >
              <LayoutGrid size={13} />
              <span>Обзор</span>
            </button>
            <button
              type="button"
              className={tab === 'board' ? 'active' : ''}
              onClick={() => setTab('board')}
            >
              <MessageSquare size={13} />
              <span>Доска</span>
              <span className="orch-tab-count">{detail.blackboard.length}</span>
            </button>
            <button
              type="button"
              className={tab === 'members' ? 'active' : ''}
              onClick={() => setTab('members')}
            >
              <Users size={13} />
              <span>Участники</span>
              <span className="orch-tab-count">{(mission.members || []).length}</span>
            </button>
            <button
              type="button"
              className={tab === 'graph' ? 'active' : ''}
              onClick={() => setTab('graph')}
            >
              <Hexagon size={13} />
              <span>Граф и Улей</span>
            </button>
            <button
              type="button"
              className={tab === 'artifacts' ? 'active' : ''}
              onClick={() => setTab('artifacts')}
            >
              <FileText size={13} />
              <span>Артефакты</span>
              <span className="orch-tab-count">{detail.artifacts.length}</span>
            </button>
          </div>

          <div className="orch-fullscreen-right">
            {headerExtra}
            <span className="orch-live-pill is-live">
              <span className="orch-live-dot" />
              <span>Live</span>
            </span>
            <button type="button" className="orch-ghost-btn" title="Закрыть (Esc)" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="orch-fullscreen-body">
          {tab === 'graph' ? (
            <SwarmGraphStage
              members={mission.members || []}
              steps={mission.graph_steps || []}
              blackboard={detail.blackboard}
              selectedSlug={selectedMemberSlug}
              onSelectMember={(slug) => {
                setSelectedMemberSlug(slug)
                setTab('members')
              }}
              fullscreen
              onToggleFullscreen={onClose}
              initialMode="mentions"
            />
          ) : tab === 'artifacts' ? (
            <div className="orch-fullscreen-centered">
              <ArtifactsSidePane
                detail={detail}
                activeTab={artifactTab}
                busy={busy}
                onTabChange={setArtifactTab}
                onAddComment={async (a, s, b) => {
                  if (onAddComment) await onAddComment(a, s, b)
                }}
                onRequestChanges={async () => {
                  if (onRequestChanges) await onRequestChanges('')
                }}
                onApproveMission={async () => {
                  if (onApprove) await onApprove()
                }}
              />
            </div>
          ) : (
            <div className="orch-fullscreen-centered">
              <SwarmSidePane
                detail={detail}
                activeTab={tab}
                onTabChange={(next) => setTab(next)}
                selectedMemberSlug={selectedMemberSlug}
                onSelectMember={setSelectedMemberSlug}
                onSendMessage={onSendMessage}
                busy={busy}
                hideTabs
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
