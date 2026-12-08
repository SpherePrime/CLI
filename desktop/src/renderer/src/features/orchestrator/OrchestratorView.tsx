import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, FileText, Hexagon, Maximize2, X } from 'lucide-react'
import type { Workspace } from '../../app/useWorkspace'
import { GlobalMemoryDialog } from '../customAgents/GlobalMemoryDialog'
import { MissionSidebar, type OrchestratorCenterView } from './MissionSidebar'
import { StartMissionView } from './StartMissionView'
import { InboxView } from './InboxView'
import { MissionWorkspace } from './MissionWorkspace'
import { SwarmSidePane, type SwarmSubTab } from './SwarmSidePane'
import { ArtifactsSidePane, type ArtifactSubTab } from './ArtifactsSidePane'
import { SwarmFullscreenModal } from './SwarmFullscreenModal'
import { useOrchestratorCenter } from './useOrchestratorCenter'
import { resolveRoleDisplay } from '../models/orchestrator'
import { projectName } from '../projects/projectName'
import type { MissionReviewPolicy } from '../../../../shared/customAgents'
import './orchestratorCenter.css'

const CustomAgentsView = lazy(() =>
  import('../customAgents/CustomAgentsView').then((m) => ({ default: m.CustomAgentsView }))
)

export function OrchestratorView({
  workspace: w,
  onOpenEditor,
  onOpenSettings
}: {
  workspace: Workspace
  onOpenEditor: () => void
  onOpenSettings: () => void
}) {
  const state = useOrchestratorCenter()
  const [centerView, setCenterView] = useState<OrchestratorCenterView>('mission')
  const [studioMode, setStudioMode] = useState(false)
  const [sideOpen, setSideOpen] = useState(true)
  const [sideMode, setSideMode] = useState<'swarm' | 'artifacts'>('swarm')
  const [swarmTab, setSwarmTab] = useState<SwarmSubTab>('graph')
  const [artifactTab, setArtifactTab] = useState<ArtifactSubTab>('plan')
  const [selectedMemberSlug, setSelectedMemberSlug] = useState<string | null>(null)
  const [fullscreenTab, setFullscreenTab] = useState<SwarmSubTab | 'artifacts' | null>(null)
  const [startWorkspacePath, setStartWorkspacePath] = useState('')
  const [startPlayground, setStartPlayground] = useState(false)
  const [startFocusKey, setStartFocusKey] = useState(0)
  const [memoryOpen, setMemoryOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 's' || e.key === 'S' || e.key === 'ы' || e.key === 'Ы')) {
        e.preventDefault()
        setSideOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!state.loading && state.missions.length === 0 && centerView === 'mission') {
      setCenterView('start')
    }
  }, [state.loading, state.missions.length, centerView])

  const workspaces = useMemo(() => {
    const out: Array<{ id: string; name: string; path: string }> = []
    const seen = new Set<string>()
    for (const p of w.projects || []) {
      if (p.kind === 'chat' || p.kind === 'designer') continue
      const path = p.path || ''
      if (!path || seen.has(path)) continue
      seen.add(path)
      out.push({
        id: p.id,
        name: projectName(p) || path.split(/[\\/]/).filter(Boolean).pop() || path,
        path
      })
    }
    if (w.project?.path && !seen.has(w.project.path)) {
      out.unshift({
        id: w.project.id,
        name:
          projectName(w.project) ||
          w.project.path.split(/[\\/]/).filter(Boolean).pop() ||
          w.project.path,
        path: w.project.path
      })
    }
    return out
  }, [w.projects, w.project])

  const plannerDisplay = resolveRoleDisplay('planner', w.config, w.session?.id, [])
  const executorDisplay = resolveRoleDisplay('executor', w.config, w.session?.id, [])
  const verifierDisplay = resolveRoleDisplay('verifier', w.config, w.session?.id, [])
  const plannerPairLabel = `${plannerDisplay.name || 'Planner'} → ${executorDisplay.name || 'Executor'}`
  const plannerModelSpec = plannerDisplay.ref
    ? `${plannerDisplay.ref.provider}/${plannerDisplay.ref.model}`
    : ''
  const executorModelSpec = executorDisplay.ref
    ? `${executorDisplay.ref.provider}/${executorDisplay.ref.model}`
    : ''
  const verifierModelSpec = verifierDisplay.ref
    ? `${verifierDisplay.ref.provider}/${verifierDisplay.ref.model}`
    : ''
  const defaultReviewPolicy = (w.config?.orchestrator?.review_policy ||
    'request_review') as MissionReviewPolicy
  const worktreeIsolation = w.config?.orchestrator?.worktree_isolation !== false
  const zeroTokenParking = w.config?.orchestrator?.zero_token_parking !== false

  if (studioMode) {
    return (
      <div className="orch-studio-wrapper">
        <div className="orch-studio-return-bar">
          <button
            type="button"
            className="orch-soft-btn"
            onClick={() => setStudioMode(false)}
          >
            <ArrowLeft size={14} />
            <span>Вернуться в Центр оркестрации</span>
          </button>
          <span className="orch-studio-hint">Студия автономных агентов и графов цепочек</span>
        </div>
        <div className="orch-studio-body">
          <Suspense fallback={<div className="orch-loading">Загрузка студии агентов...</div>}>
            <CustomAgentsView workspace={w} />
          </Suspense>
        </div>
      </div>
    )
  }

  const effectiveView: OrchestratorCenterView =
    centerView === 'mission' && !state.activeDetail ? 'start' : centerView
  const showSidePane = sideOpen && Boolean(state.activeDetail) && effectiveView === 'mission'

  return (
    <div className={`orch-shell ${showSidePane ? 'has-side' : ''}`}>
      <MissionSidebar
        missions={state.missions}
        workspaces={workspaces}
        inboxUnread={state.inbox.total_unread}
        activeView={effectiveView}
        selectedMissionId={state.selectedMissionId}
        onSelectView={(view) => {
          setStartPlayground(false)
          if (view === 'start') setStartFocusKey((k) => k + 1)
          setCenterView(view)
        }}
        onSelectMission={(id) => {
          void state.selectMission(id)
          setCenterView('mission')
        }}
        onStartInWorkspace={(path) => {
          setStartWorkspacePath(path)
          setStartPlayground(false)
          setStartFocusKey((k) => k + 1)
          setCenterView('start')
        }}
        onStartPlayground={() => {
          setStartPlayground(true)
          setStartFocusKey((k) => k + 1)
          setCenterView('start')
        }}
        onOpenMemory={() => setMemoryOpen(true)}
        onOpenSettings={onOpenSettings}
        onOpenStudio={() => setStudioMode(true)}
        onOpenEditor={onOpenEditor}
      />

      <section className="orch-center">
        {state.error && (
          <div className="orch-toast-error">
            <span>{state.error}</span>
            <button type="button" onClick={() => state.setError('')}>
              <X size={13} />
            </button>
          </div>
        )}

        {effectiveView === 'start' && (
          <StartMissionView
            workspaces={workspaces}
            defaultWorkspacePath={startWorkspacePath || w.project?.path || ''}
            defaultPlayground={startPlayground}
            defaultReviewPolicy={defaultReviewPolicy}
            plannerPairLabel={plannerPairLabel}
            plannerModelSpec={plannerModelSpec}
            executorModelSpec={executorModelSpec}
            verifierModelSpec={verifierModelSpec}
            worktreeIsolation={worktreeIsolation}
            zeroTokenParking={zeroTokenParking}
            focusKey={startFocusKey}
            inboxUnread={state.inbox.total_unread}
            busy={state.busy}
            onSubmit={async (input) => {
              const created = await state.createMission(input)
              if (created) {
                setCenterView('mission')
                setSideOpen(true)
                setSideMode(
                  created.mission.status === 'awaiting_review' ? 'artifacts' : 'swarm'
                )
              }
            }}
            onOpenInbox={() => setCenterView('inbox')}
            onOpenEditor={onOpenEditor}
            onOpenSettings={onOpenSettings}
          />
        )}

        {effectiveView === 'inbox' && (
          <InboxView
            inbox={state.inbox}
            busy={state.busy}
            onOpenMission={(missionId, openArtifacts) => {
              void state.selectMission(missionId)
              setCenterView('mission')
              if (openArtifacts) {
                setSideOpen(true)
                setSideMode('artifacts')
                setArtifactTab('plan')
              }
            }}
            onApproveMission={async (missionId) => {
              await state.approveMission(missionId)
              await state.selectMission(missionId)
              setCenterView('mission')
              setSideOpen(true)
              setSideMode('swarm')
              setSwarmTab('graph')
            }}
            onStartNew={() => setCenterView('start')}
          />
        )}

        {effectiveView === 'mission' && state.activeDetail && (
          <MissionWorkspace
            detail={state.activeDetail}
            busy={state.busy}
            sideOpen={showSidePane}
            plannerPairLabel={plannerPairLabel}
            defaultWorkspacePath={w.project?.path || workspaces[0]?.path || ''}
            onToggleSide={() => setSideOpen((prev) => !prev)}
            onOpenSideSwarm={(tab) => {
              setSideOpen(true)
              setSideMode('swarm')
              setSwarmTab(tab)
            }}
            onInspectMember={(slug) => {
              setSelectedMemberSlug(slug)
              setSideOpen(true)
              setSideMode('swarm')
              setSwarmTab('members')
            }}
            onOpenSideArtifacts={(tab) => {
              setSideOpen(true)
              setSideMode('artifacts')
              setArtifactTab(tab)
            }}
            onApprove={async (note) => {
              await state.approveMission(state.activeDetail!.mission.id, note)
              setSideOpen(true)
              setSideMode('swarm')
              setSwarmTab('graph')
            }}
            onRequestChanges={async (feedback) => {
              await state.requestMissionChanges(state.activeDetail!.mission.id, feedback)
            }}
            onSendMessage={async (body) => {
              await state.sendMessage(state.activeDetail!.mission.id, body)
            }}
            onCancel={async () => {
              await state.cancelMission(state.activeDetail!.mission.id)
            }}
            onDelete={async () => {
              await state.deleteMission(state.activeDetail!.mission.id)
              setCenterView('inbox')
            }}
            onRestoreCheckpoint={async (seq) => {
              await state.restoreCheckpoint(state.activeDetail!.mission.id, seq)
            }}
            onPromotePlayground={async (path) => {
              await state.promoteMission(state.activeDetail!.mission.id, path)
            }}
            onOpenSettings={onOpenSettings}
          />
        )}
      </section>

      {showSidePane && state.activeDetail && (
        <aside className="orch-side" aria-label="Панель роя и артефактов">
          <div className="orch-side-header">
            <div className="orch-side-seg">
              <button
                type="button"
                className={sideMode === 'swarm' ? 'active' : ''}
                onClick={() => setSideMode('swarm')}
              >
                <Hexagon size={13} />
                <span>Рой (Swarm)</span>
              </button>
              <button
                type="button"
                className={sideMode === 'artifacts' ? 'active' : ''}
                onClick={() => setSideMode('artifacts')}
              >
                <FileText size={13} />
                <span>Артефакты</span>
              </button>
            </div>
            <div className="orch-side-top-actions">
              <button
                type="button"
                className="orch-ghost-btn"
                title="Открыть граф и рой отдельно на весь экран"
                onClick={() =>
                  setFullscreenTab(sideMode === 'artifacts' ? 'artifacts' : swarmTab)
                }
              >
                <Maximize2 size={14} />
              </button>
              <button
                type="button"
                className="orch-ghost-btn"
                title="Скрыть панель (Alt+S)"
                onClick={() => setSideOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {sideMode === 'swarm' ? (
            <SwarmSidePane
              detail={state.activeDetail}
              activeTab={swarmTab}
              onTabChange={setSwarmTab}
              selectedMemberSlug={selectedMemberSlug}
              onSelectMember={setSelectedMemberSlug}
              onOpenFullscreen={(t) => setFullscreenTab(t)}
              busy={state.busy}
              onSendMessage={async (body, targetMember) => {
                await state.sendMessage(state.activeDetail!.mission.id, body, targetMember)
              }}
            />
          ) : (
            <ArtifactsSidePane
              detail={state.activeDetail}
              activeTab={artifactTab}
              busy={state.busy}
              onTabChange={setArtifactTab}
              onAddComment={async (artifactId, sectionId, body) => {
                await state.addComment(
                  state.activeDetail!.mission.id,
                  artifactId,
                  sectionId,
                  body
                )
              }}
              onRequestChanges={async () => {
                await state.requestMissionChanges(state.activeDetail!.mission.id)
              }}
              onApproveMission={async () => {
                await state.approveMission(state.activeDetail!.mission.id)
              }}
            />
          )}
        </aside>
      )}

      {fullscreenTab && state.activeDetail && (
        <SwarmFullscreenModal
          detail={state.activeDetail}
          initialTab={fullscreenTab}
          busy={state.busy}
          onClose={() => setFullscreenTab(null)}
          onSendMessage={async (body, targetSlug) => {
            await state.sendMessage(state.activeDetail!.mission.id, body, targetSlug)
          }}
          onAddComment={async (artifactId, sectionId, body) => {
            await state.addComment(state.activeDetail!.mission.id, artifactId, sectionId, body)
          }}
          onRequestChanges={async (feedback) => {
            await state.requestMissionChanges(state.activeDetail!.mission.id, feedback)
          }}
          onApprove={async () => {
            await state.approveMission(state.activeDetail!.mission.id)
          }}
        />
      )}

      {memoryOpen && (
        <GlobalMemoryDialog
          doc={state.globalMemory}
          onLoad={state.loadGlobalMemory}
          onSave={state.saveGlobalMemory}
          close={() => setMemoryOpen(false)}
        />
      )}
    </div>
  )
}
