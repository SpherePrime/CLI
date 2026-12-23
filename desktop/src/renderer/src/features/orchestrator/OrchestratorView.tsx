import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Bot,
  Brain,
  Code2,
  FileText,
  GitBranch,
  Hexagon,
  Layers,
  Maximize2,
  Settings2,
  Users,
  X
} from 'lucide-react'
import type { Workspace } from '../../app/useWorkspace'
import { CreateAgentDialog } from '../customAgents/CreateAgentDialog'
import { CreateWorkflowDialog } from '../customAgents/CreateWorkflowDialog'
import { GlobalMemoryDialog } from '../customAgents/GlobalMemoryDialog'
import { isActiveRunStatus } from '../customAgents/presentation'
import { useCustomAgents } from '../customAgents/useCustomAgents'
import { AgentModelCatalog, agentModelName } from '../customAgents/modelLabels'
import { resolveRoleConfig } from '../models/orchestrator'
import { projectName } from '../projects/projectName'
import type { MissionReviewPolicy } from '../../../../shared/customAgents'
import { workflowDirectory } from './workflowDirectory'
import { AllAgentsDirectory } from './AllAgentsDirectory'
import { ArtifactsSidePane, type ArtifactSubTab } from './ArtifactsSidePane'
import {
  buildOrderedWorkflowNodes,
  getEntryAgent,
  getLatestWorkflowChainRuns,
  getWorkflowRuntimeState
} from './chainHelpers'
import { ChainDetailMonitor } from './ChainDetailMonitor'
import { ChainMonitorView } from './ChainMonitorView'
import { InboxView } from './InboxView'
import { MissionSidebar, type OrchestratorCenterView } from './MissionSidebar'
import { MissionWorkspace } from './MissionWorkspace'
import { StartMissionView } from './StartMissionView'
import { SwarmFullscreenModal } from './SwarmFullscreenModal'
import { SwarmSidePane, type SwarmSubTab } from './SwarmSidePane'
import { useOrchestratorCenter } from './useOrchestratorCenter'
import { PanelLoadingState } from '../../components/LoadingState'
import './agentsHub.css'
import './orchestratorCenter.css'

const CustomAgentsView = lazy(() =>
  import('../customAgents/CustomAgentsView').then((m) => ({ default: m.CustomAgentsView }))
)

type AgentsHubTab = 'chains' | 'agents' | 'studio' | 'missions'

export function OrchestratorView({
  workspace: w,
  active = true,
  onOpenEditor,
  onOpenSettings
}: {
  workspace: Workspace
  active?: boolean
  onOpenEditor: () => void
  onOpenSettings: () => void
}) {
  const agentsState = useCustomAgents({ active })
  const state = useOrchestratorCenter({ active })

  const [hubTab, setHubTab] = useState<AgentsHubTab>('chains')
  const [openChainId, setOpenChainId] = useState<string | null>(null)
  const [studioInspectorAgentId, setStudioInspectorAgentId] = useState('')
  const [createWorkflowOpen, setCreateWorkflowOpen] = useState(false)
  const [createAgentOpen, setCreateAgentOpen] = useState(false)
  const [memoryOpen, setMemoryOpen] = useState(false)

  const [centerView, setCenterView] = useState<OrchestratorCenterView>('mission')
  const [sideOpen, setSideOpen] = useState(true)
  const [sideMode, setSideMode] = useState<'swarm' | 'artifacts'>('swarm')
  const [swarmTab, setSwarmTab] = useState<SwarmSubTab>('graph')
  const [artifactTab, setArtifactTab] = useState<ArtifactSubTab>('plan')
  const [selectedMemberSlug, setSelectedMemberSlug] = useState<string | null>(null)
  const [fullscreenTab, setFullscreenTab] = useState<SwarmSubTab | 'artifacts' | null>(null)
  const [startWorkspacePath, setStartWorkspacePath] = useState('')
  const [startPlayground, setStartPlayground] = useState(false)
  const [startFocusKey, setStartFocusKey] = useState(0)

  useEffect(() => {
    if (hubTab === 'chains' || hubTab === 'agents') {
      void agentsState.refresh()
    }
  }, [hubTab])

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

  const { activeWorkflow } = agentsState
  const directory = useMemo(
    () => workflowDirectory(agentsState.agents, activeWorkflow, agentsState.selectedAgentId),
    [agentsState.agents, activeWorkflow, agentsState.selectedAgentId]
  )

  const hubStats = useMemo(() => {
    let runningChains = 0
    let scheduledChains = 0
    for (const wf of agentsState.workflows) {
      const nodes = buildOrderedWorkflowNodes(wf, agentsState.agents)
      const entry = getEntryAgent(wf, nodes)
      const { runsByAgent, activeRun } = getLatestWorkflowChainRuns(wf, nodes, agentsState.runs)
      const st = getWorkflowRuntimeState(wf, entry, nodes, runsByAgent, activeRun)
      if (st === 'running') runningChains += 1
      if (st === 'scheduled') scheduledChains += 1
    }
    const activeAgentsCount = agentsState.agents.filter(
      (a) =>
        a.status === 'running' ||
        agentsState.runs.some((r) => r.agent_id === a.id && isActiveRunStatus(r.status))
    ).length
    return {
      runningChains,
      scheduledChains,
      activeAgentsCount,
      totalChains: agentsState.workflows.length
    }
  }, [agentsState.workflows, agentsState.agents, agentsState.runs])

  const openWorkflow = useMemo(
    () =>
      openChainId
        ? agentsState.workflows.find((wf) => wf.id === openChainId) || null
        : null,
    [openChainId, agentsState.workflows]
  )

  const planner = resolveRoleConfig('planner', w.config, w.session?.id)
  const executor = resolveRoleConfig('executor', w.config, w.session?.id)
  const verifier = resolveRoleConfig('verifier', w.config, w.session?.id)
  const models = agentsState.models.length ? agentsState.models : state.models
  const plannerLabel = agentModelName(models, planner?.model, planner?.provider)
  const executorLabel = agentModelName(models, executor?.model, executor?.provider)
  const plannerPairLabel = `${plannerLabel} → ${executorLabel}`
  const plannerModelSpec = planner
    ? `${planner.provider}/${planner.model}`
    : ''
  const executorModelSpec = executor
    ? `${executor.provider}/${executor.model}`
    : ''
  const verifierModelSpec = verifier
    ? `${verifier.provider}/${verifier.model}`
    : ''
  const defaultReviewPolicy = (w.config?.orchestrator?.review_policy ||
    'request_review') as MissionReviewPolicy
  const worktreeIsolation = w.config?.orchestrator?.worktree_isolation !== false
  const zeroTokenParking = w.config?.orchestrator?.zero_token_parking !== false

  const selectWorkflow = (workflowId: string, agentId?: string) => {
    const workflow = agentsState.workflows.find((item) => item.id === workflowId)
    if (!workflow) return
    const preferredId = agentId || agentsState.selectedAgentId
    const { selected } = workflowDirectory(agentsState.agents, workflow, preferredId)
    agentsState.setActiveWorkflowId(workflowId)
    agentsState.setSelectedAgentId(selected?.id || '')
  }

  const openGraphForWorkflow = (workflowId: string) => {
    agentsState.setActiveWorkflowId(workflowId)
    setStudioInspectorAgentId('')
    setHubTab('studio')
  }

  const openEditorForAgent = (agentId: string) => {
    const target = agentsState.agents.find((a) => a.id === agentId)
    if (target) agentsState.setActiveWorkflowId(target.workflow_id || 'default')
    setStudioInspectorAgentId(agentId)
    setHubTab('studio')
  }

  const effectiveView: OrchestratorCenterView =
    centerView === 'mission' && !state.activeDetail ? 'start' : centerView
  const showSidePane = sideOpen && Boolean(state.activeDetail) && effectiveView === 'mission'

  return (
    <AgentModelCatalog.Provider value={models}>
    <div className="ah-shell">
      <header className="ah-topbar">
        <div className="ah-topbar-left">
          <div className="ah-brand">
            <span className="ah-brand-ico">
              <Bot size={16} />
            </span>
            <h1>Агенты</h1>
          </div>

          <nav className="ah-nav-tabs" aria-label="Разделы агентов">
            <button
              type="button"
              className={`ah-nav-tab ${hubTab === 'chains' ? 'active' : ''}`}
              onClick={() => {
                setHubTab('chains')
                setOpenChainId(null)
              }}
            >
              <Activity size={14} />
              <span>Монитор цепей</span>
              <span className="ah-tab-badge">{hubStats.totalChains}</span>
            </button>
            <button
              type="button"
              className={`ah-nav-tab ${hubTab === 'agents' ? 'active' : ''}`}
              onClick={() => setHubTab('agents')}
            >
              <Users size={14} />
              <span>Список агентов</span>
              <span className="ah-tab-badge">{directory.agents.length}</span>
            </button>
            <button
              type="button"
              className={`ah-nav-tab ${hubTab === 'studio' ? 'active' : ''}`}
              onClick={() => openGraphForWorkflow(agentsState.activeWorkflowId)}
            >
              <GitBranch size={14} />
              <span>Конструктор</span>
            </button>
            <button
              type="button"
              className={`ah-nav-tab ${hubTab === 'missions' ? 'active' : ''}`}
              onClick={() => setHubTab('missions')}
            >
              <Layers size={14} />
              <span>Миссии чата</span>
              {state.inbox.total_unread > 0 && (
                <span className="ah-tab-badge">{state.inbox.total_unread}</span>
              )}
            </button>
          </nav>
        </div>

        <div className="ah-topbar-right">
          <div className="ah-metrics-strip">
            <span className={`ah-metric-pill ${hubStats.runningChains > 0 ? 'is-live' : ''}`}>
              В работе: {hubStats.runningChains}
            </span>
            <span className="ah-metric-pill">
              По расписанию: {hubStats.scheduledChains}
            </span>
          </div>

          <button type="button" className="ah-btn-soft" onClick={() => setMemoryOpen(true)}>
            <Brain size={14} />
            <span>Память</span>
          </button>
          <button type="button" className="ah-btn-soft" onClick={onOpenSettings}>
            <Settings2 size={14} />
            <span>Настройки</span>
          </button>
          <button type="button" className="ah-btn-soft" onClick={onOpenEditor}>
            <Code2 size={14} />
            <span>В чат</span>
          </button>
        </div>
      </header>

      <div className="ah-body">
        {(state.error || agentsState.error) && (
          <div className="orch-toast-error">
            <span>{agentsState.error || state.error}</span>
            <button
              type="button"
              onClick={() => {
                state.setError('')
                agentsState.clearError()
              }}
            >
              <X size={13} />
            </button>
          </div>
        )}

        {hubTab === 'chains' &&
          (openWorkflow ? (
            <ChainDetailMonitor
              workflow={openWorkflow}
              agents={agentsState.agents}
              runs={agentsState.runs}
              blackboard={agentsState.blackboard}
              selectedAgentId={agentsState.selectedAgentId}
              onSelectAgent={agentsState.setSelectedAgentId}
              onBack={() => setOpenChainId(null)}
              onRunWorkflow={agentsState.runWorkflow}
              onRunAgent={async (agentId, prompt, chainId) =>
                agentsState.runAgent({ agentId, prompt, chainId })
              }
              onCancelRun={async (agentId, runId) => agentsState.cancelRun(agentId, runId)}
              onPostBlackboard={async (chainId, toAgentId, payload) =>
                agentsState.postBlackboard({
                  chain_id: chainId,
                  topic: 'note',
                  payload,
                  to_agent_id: toAgentId
                })
              }
              onUpdateWorkflow={async (id, patch) => agentsState.updateWorkflow(id, patch)}
              onUpdateAgent={async (id, patch) => agentsState.updateAgent(id, patch)}
              onOpenGraph={openGraphForWorkflow}
              onOpenAgentSettings={openEditorForAgent}
            />
          ) : (
            <ChainMonitorView
              workflows={agentsState.workflows}
              agents={agentsState.agents}
              runs={agentsState.runs}
              loading={agentsState.loading}
              busy={agentsState.busy}
              onOpenAgents={(workflowId, agentId) => {
                selectWorkflow(workflowId, agentId)
                setHubTab('agents')
              }}
              onOpenChain={(workflowId, agentId) => {
                selectWorkflow(workflowId, agentId)
                setOpenChainId(workflowId)
              }}
              onOpenGraph={openGraphForWorkflow}
              onRunWorkflow={async (workflowId, prompt) => agentsState.runWorkflow(workflowId, prompt)}
              onCancelRun={async (agentId, runId) => agentsState.cancelRun(agentId, runId)}
              onUpdateWorkflow={async (id, patch) => agentsState.updateWorkflow(id, patch)}
              onUpdateAgent={async (id, patch) => agentsState.updateAgent(id, patch)}
              onCreateWorkflow={() => setCreateWorkflowOpen(true)}
            />
          ))}

        {hubTab === 'agents' && (
          <AllAgentsDirectory
            key={activeWorkflow?.id}
            directory={directory}
            runs={agentsState.runs}
            blackboard={agentsState.blackboard}
            loading={agentsState.loading}
            active={active}
            onSelectAgent={agentsState.setSelectedAgentId}
            onRunAgent={async (agentId, prompt, chainId) =>
              agentsState.runAgent({ agentId, prompt, chainId })
            }
            onCancelRun={async (agentId, runId) => agentsState.cancelRun(agentId, runId)}
            onPostBlackboard={async (chainId, toAgentId, payload) =>
              agentsState.postBlackboard({
                chain_id: chainId,
                topic: 'note',
                payload,
                to_agent_id: toAgentId
              })
            }
            onOpenAgentSettings={openEditorForAgent}
            onUpdateAgent={async (id, patch) => agentsState.updateAgent(id, patch)}
            onCreateAgent={() => setCreateAgentOpen(true)}
          />
        )}

        {hubTab === 'studio' && (
          <div className="orch-studio-body">
            <Suspense
              fallback={<PanelLoadingState variant="page" label="Загрузка конструктора…" />}
            >
              <CustomAgentsView
                workspace={w}
                initialInspectorAgentId={studioInspectorAgentId}
                sharedState={agentsState}
              />
            </Suspense>
          </div>
        )}

        {hubTab === 'missions' && (
          <div className="ah-missions-embed">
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
                onOpenStudio={() => openGraphForWorkflow(agentsState.activeWorkflowId)}
                onOpenEditor={onOpenEditor}
              />

              <section className="orch-center">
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
            </div>
          </div>
        )}
      </div>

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

      {createWorkflowOpen && (
        <CreateWorkflowDialog
          close={() => setCreateWorkflowOpen(false)}
          onCreate={async (input) => {
            const created = await agentsState.createWorkflow(input)
            setCreateWorkflowOpen(false)
            openGraphForWorkflow(created.id)
            return created
          }}
          onUpdate={async (workflowId, patch) => agentsState.updateWorkflow(workflowId, patch)}
        />
      )}

      {createAgentOpen && activeWorkflow && (
        <CreateAgentDialog
          key={activeWorkflow.id}
          agents={directory.agents}
          workflows={[activeWorkflow]}
          activeWorkflowId={activeWorkflow.id}
          workspacePath={workspacePathFallback(w)}
          close={() => setCreateAgentOpen(false)}
          onCreate={async (input) => {
            const created = await agentsState.createAgent({
              ...input,
              workflow_id: activeWorkflow.id
            })
            agentsState.setSelectedAgentId(created.id)
            setCreateAgentOpen(false)
            setHubTab('agents')
            return created
          }}
          onDispatchOrchestrator={async (orchestratorId, prompt) => {
            await agentsState.runAgent({
              agentId: orchestratorId,
              prompt
            })
            setCreateAgentOpen(false)
            setHubTab('agents')
          }}
        />
      )}

      {memoryOpen && (
        <GlobalMemoryDialog
          doc={agentsState.globalMemory}
          onLoad={agentsState.loadGlobalMemory}
          onSave={agentsState.saveGlobalMemory}
          close={() => setMemoryOpen(false)}
        />
      )}
    </div>
    </AgentModelCatalog.Provider>
  )
}

function workspacePathFallback(w: Workspace): string {
  return w.project?.kind === 'project' ? w.project.path || '' : ''
}
