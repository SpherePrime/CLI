import { GuideEntry, useGuideUpdate } from '../features/onboarding/GuideEntry'
import { guideStorageKey } from '../features/onboarding/guideEntryState'
import { NewYear } from '../features/newYear/NewYear'
import { PanelBoundary } from '../components/PanelBoundary'
import { CreateProjectDialog } from '../features/projects/CreateProjectDialog'
import { chatCenterShift, panelGeometry, panelGutter, railWidth } from './panelGeometry'
import { useLayoutWidth } from './useLayoutWidth'
import { ProjectRail } from '../features/projects/ProjectRail'
import { projectName as projectLabel } from '../features/projects/projectName'
import { useDocuments } from '../features/files/useDocuments'
import { StartupScreen } from '../components/StartupScreen'
import { UpdateScreen } from '../features/updates/UpdateScreen'
import { Titlebar } from '../components/Titlebar'
import { AuthGate } from '../features/auth/AuthGate'
import { I18nProvider, translate, useI18n } from '../i18n'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ToastStack } from '../features/notifications/ToastStack'
import { notifyError } from '../features/notifications/notifications'
import { useWorkspace, type Workspace } from './useWorkspace'
import { Sidebar } from '../features/projects/Sidebar'
import { HistoryMessageList } from '../features/chat/HistoryMessageList'
import { WorkspaceMediaProvider } from '../features/chat/WorkspaceMediaContext'
import { Composer } from '../features/chat/Composer'
import { Approvals } from '../features/approvals/Approvals'
import { Inspector } from '../features/files/Inspector'
import { SettingsDialog } from '../features/settings/SettingsDialog'
import { PluginManager } from '../features/plugins/PluginManager'
import { Welcome } from '../features/projects/Welcome'
import { CommandPalette } from '../features/navigation/CommandPalette'
import { WorkbenchDock, type WorkbenchView } from '../features/workbench/WorkbenchDock'
import { RemoteDialog } from '../features/remote/RemoteDialog'
import { JobsCenter } from '../features/jobs/JobsCenter'
import { ProjectLockBanner } from '../features/projects/ProjectLockBanner'
import { WorkspaceTopbar } from './WorkspaceTopbar'
import { useQuickActions } from './useQuickActions'
import { usePanelResize } from './usePanelResize'
import { useWorkspaceShortcuts } from './useWorkspaceShortcuts'
import { useModalWindowChrome } from './useModalWindowChrome'
import { applyShortcuts } from '../features/shortcuts/shortcutStore'
import {
  consumeAgentRequestState,
  openAgentEvent,
  type AgentRequest
} from '../features/agents/openAgent'
import { isForViewedChat, useBrowserView } from '../features/browser/useBrowserView'
import { isInspectorOpen, shouldActivateBrowserTab } from '../features/browser/browserActivation'
import { realSessionId } from '../../../shared/pendingSession'
import { DesignHandoffDialog } from '../features/designer/DesignHandoffDialog'
import {
  PrimeBillingOverlay,
  type BillingOverlayReason
} from '../features/billing/PrimeBillingOverlay'
import { extractDesignFromMessage, type DesignPayload } from '../features/designer/designHandoff'
import { OrchestratorView } from '../features/orchestrator/OrchestratorView'
import { ChatOrchestratorModal } from '../features/chat/ChatOrchestratorModal'
import { TooltipHost } from '../components/TooltipHost'
import { PanelLoadingState } from '../components/LoadingState'

const FileEditor = lazy(() => import('../features/files/FileEditor'))

export function App() {
  const w = useWorkspace()
  const guideUpdate = useGuideUpdate()
  const languageRef = useRef(w.preferences.language)
  languageRef.current = w.preferences.language
  useEffect(() => {
    const handleHostError = (event: Event) => {
      const detail: unknown = (event as CustomEvent<unknown>).detail
      w.errorHandler(
        detail instanceof Error
          ? detail
          : new Error(
              typeof detail === 'string'
                ? detail
                : (detail as { message?: string })?.message ||
                    translate(languageRef.current, 'Ошибка окна')
            )
      )
    }
    window.addEventListener('prime:host-error', handleHostError)
    return () => window.removeEventListener('prime:host-error', handleHostError)
  }, [w.errorHandler])
  useEffect(() => {
    if (!w.error) return
    notifyError(w.error)
    w.setError('')
  }, [w.error])
  useEffect(() => {
    if (w.info.error) notifyError(w.info.error)
  }, [w.info.error])
  const [started, setStarted] = useState(false)
  const failed = Boolean(w.error || w.info.error || w.info.runtime === 'failed')
  const startupNeedsInput = w.questions.length > 0 || w.permissions.length > 0
  const ready = started || w.startupReady || startupNeedsInput
  useEffect(() => {
    if (ready || failed) setStarted(true)
  }, [ready, failed])
  const runtimeReady = w.info.runtime === 'ready'
  const canEnterWorkspace = w.accountLoaded && w.account.signedIn
  const showAuthGate = runtimeReady && w.accountLoaded && !canEnterWorkspace
  return (
    <I18nProvider language={w.preferences.language}>
      {runtimeReady && <NewYear />}
      <ToastStack
        openProviders={() =>
          window.dispatchEvent(new CustomEvent('prime:open-settings', { detail: { tab: 'providers' } }))
        }
      />
      {showAuthGate ? (
        <>
          <Titlebar />
          <AuthGate
            account={w.account}
            onLogin={w.loginAccount}
            onCancelLogin={() => w.logoutAccount().catch(() => {})}
            onRetryRestore={w.retryAccountRestore}
          />
        </>
      ) : (
        <StartupScreen
          ready={canEnterWorkspace && ready}
          failed={failed && (!runtimeReady || canEnterWorkspace)}
        >
          {canEnterWorkspace || (failed && !runtimeReady) ? (
            <WorkspaceView workspace={w} guideUpdate={guideUpdate} />
          ) : null}
        </StartupScreen>
      )}
      <UpdateScreen
        ready={w.account.signedIn && !w.account.offline && runtimeReady}
      />
    </I18nProvider>
  )
}

function WorkspaceView({
  workspace: w,
  guideUpdate
}: {
  workspace: Workspace
  guideUpdate: ReturnType<typeof useGuideUpdate>
}) {
  const { t } = useI18n()
  const workspaceIds = useMemo(() => w.projects.map((item) => item.id), [w.projects])
  const documents = useDocuments(w.errorHandler, workspaceIds)
  useLayoutEffect(() => applyShortcuts(w.preferences.keybindings), [w.preferences.keybindings])
  useModalWindowChrome()
  const [editorFraction, setEditorFraction] = useState(1.2)
  const [modal, setModal] = useState('')
  const guideKey = w.accountLoaded && w.account.signedIn ? guideStorageKey(w.account.email) : null
  const openGuide = useCallback(() => setModal('guide'), [])
  const [settingsTab, setSettingsTab] = useState('appearance')
  const [billingOverlay, setBillingOverlay] = useState<BillingOverlayReason | null>(null)
  const openBillingModal = useCallback(() => setBillingOverlay('manual'), [])
  useEffect(() => {
    const openSettings = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: string }>).detail?.tab
      setSettingsTab(tab || 'appearance')
      setModal('settings')
    }
    const openBilling = (event: Event) => {
      const reason = (event as CustomEvent<{ reason?: BillingOverlayReason }>).detail?.reason
      setBillingOverlay(reason === 'exhausted' ? 'exhausted' : 'manual')
    }
    window.addEventListener('prime:open-settings', openSettings)
    window.addEventListener('prime:open-billing', openBilling)
    return () => {
      window.removeEventListener('prime:open-settings', openSettings)
      window.removeEventListener('prime:open-billing', openBilling)
    }
  }, [])
  const [collapsed, setCollapsedState] = useState({ sidebar: true, inspector: true })
  const [inspector, setInspector] = useState(true)
  const [focusMode, setFocusMode] = useState(false)
  const [compactPanelOpen, setCompactPanelOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [workbench, setWorkbench] = useState(false)
  const [workbenchExpanded, setWorkbenchExpanded] = useState(false)
  const [workbenchView, setWorkbenchView] = useState<WorkbenchView>('terminal')
  const [pendingDesign, setPendingDesign] = useState<DesignPayload | null>(null)
  const [activeView, setActiveView] = useState<'workspace' | 'custom-agents'>('workspace')
  const [orchestratorMounted, setOrchestratorMounted] = useState(false)
  const [chatOrchestratorOpen, setChatOrchestratorOpen] = useState(false)
  const isCustomAgents = activeView === 'custom-agents'
  const closeSearch = useCallback(() => setSearchOpen(false), [])
  useEffect(() => {
    if (isCustomAgents) setOrchestratorMounted(true)
  }, [isCustomAgents])
  useEffect(() => {
    const onOpenGraph = () => setChatOrchestratorOpen(true)
    const onOpenCenter = () => {
      setChatOrchestratorOpen(false)
      setActiveView('custom-agents')
    }
    const onToggleOrchestrator = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'e' || e.key === 'E' || e.key === 'у' || e.key === 'У')) {
        const target = e.target as HTMLElement | null
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
          return
        }
        e.preventDefault()
        setActiveView((current) => (current === 'custom-agents' ? 'workspace' : 'custom-agents'))
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 's' || e.key === 'S' || e.key === 'ы' || e.key === 'Ы')) {
        if (activeView === 'workspace') {
          e.preventDefault()
          setChatOrchestratorOpen((prev) => !prev)
        }
      }
    }
    window.addEventListener('prime:open-chat-orchestrator', onOpenGraph)
    window.addEventListener('prime:open-orchestrator-center', onOpenCenter)
    window.addEventListener('keydown', onToggleOrchestrator)
    return () => {
      window.removeEventListener('prime:open-chat-orchestrator', onOpenGraph)
      window.removeEventListener('prime:open-orchestrator-center', onOpenCenter)
      window.removeEventListener('keydown', onToggleOrchestrator)
    }
  }, [activeView])
  const isDesigner = w.project?.kind === 'designer'
  const handleImplementDesign = useMemo(
    () =>
      isDesigner
        ? (
            message: Parameters<typeof extractDesignFromMessage>[0],
            allMessages: Parameters<typeof extractDesignFromMessage>[1],
            preferredImage: Parameters<typeof extractDesignFromMessage>[2]
          ) => setPendingDesign(extractDesignFromMessage(message, allMessages, preferredImage))
        : undefined,
    [isDesigner]
  )
  const isDesignerRef = useRef(isDesigner)
  isDesignerRef.current = isDesigner
  const showSidebar = !focusMode && !isCustomAgents
  const showRail = !focusMode || isCustomAgents
  const showInspector = inspector && !focusMode && !isDesigner && !isCustomAgents
  const showEditor = documents.documents.length > 0 && !focusMode && !isDesigner && !isCustomAgents
  useEffect(() => setSearchOpen(false), [w.session?.id])
  useEffect(() => {
    if (isDesigner) {
      setCompactPanelOpen(false)
      setWorkbench(false)
    } else {
      setPendingDesign(null)
    }
  }, [isDesigner])
  function setCollapsed(which: 'sidebar' | 'inspector', value: boolean, persist = false) {
    setCollapsedState((current) =>
      current[which] === value ? current : { ...current, [which]: value }
    )
    if (persist) {
      void w
        .savePreferences({ [which === 'sidebar' ? 'sidebarVisible' : 'inspectorVisible']: !value })
        .catch(w.errorHandler)
    }
  }
  function expandSidebar() {
    if (focusMode) setFocusMode(false)
    if (!layout.sidebarOpen) {
      const nextInspector = Math.min(widths.inspector, layout.inspectorWithSidebarMax)
      const nextSidebar = Math.min(widths.sidebar, 256)
      const projected = panelGeometry(
        layoutWidth - panelGutter * 2,
        nextSidebar,
        nextInspector,
        showSidebar,
        showInspector,
        false,
        collapsed.inspector,
        showEditor
      )
      if (!projected.sidebarOpen) {
        window.dispatchEvent(new Event('prime:projects-flyout'))
        return
      }
      setWidths((value) => ({
        sidebar: Math.min(value.sidebar, nextSidebar),
        inspector: Math.min(value.inspector, layout.inspectorWithSidebarMax)
      }))
      setCollapsed('sidebar', false, true)
    }
  }
  function toggleSidebar() {
    if (focusMode) return setFocusMode(false)
    if (layout.compact) return window.dispatchEvent(new Event('prime:projects-flyout'))
    if (!layout.sidebarOpen) {
      expandSidebar()
      return
    }
    setCollapsed('sidebar', !collapsed.sidebar, true)
  }
  function keepSidebarBesideInspector() {
    const current = layoutRef.current
    if (!current.sidebarOpen) return
    setWidths((value) =>
      value.inspector <= current.inspectorWithSidebarMax
        ? value
        : { ...value, inspector: current.inspectorWithSidebarMax }
    )
  }
  function toggleInspector() {
    if (isDesignerRef.current) return
    if (focusMode) return setFocusMode(false)
    setInspector(true)
    if (layout.compact) {
      setCompactPanelOpen((value) => !value)
      return
    }
    if (collapsed.inspector) keepSidebarBesideInspector()
    setCollapsed('inspector', !collapsed.inspector, true)
  }
  function openTools(view: WorkbenchView) {
    if (isDesignerRef.current) return
    setWorkbenchView(view)
    setWorkbench(true)
    setFocusMode(false)
  }
  function toggleTerminal() {
    if (isDesignerRef.current) return
    setWorkbench((value) => (workbenchView === 'terminal' ? !value : true))
    setWorkbenchView('terminal')
  }
  const toggleFocus = () => setFocusMode((value) => !value)
  const [widths, setWidths] = useState({ sidebar: 256, inspector: 334 })
  const [zoom, setZoom] = useState(1)
  const shell = useRef<HTMLDivElement>(null)
  const layoutWidth = useLayoutWidth(shell, zoom)
  const layout = panelGeometry(
    layoutWidth - panelGutter * 2,
    widths.sidebar,
    widths.inspector,
    showSidebar,
    showInspector,
    collapsed.sidebar,
    collapsed.inspector,
    showEditor
  )
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  useEffect(() => {
    if (showEditor) keepSidebarBesideInspector()
  }, [showEditor])
  const centerShift = chatCenterShift(layout, showSidebar, showInspector, showEditor)
  const inspectorOpen = isInspectorOpen(
    layout.compact,
    compactPanelOpen,
    showInspector,
    collapsed.inspector
  )
  const inspectorOpenRef = useRef(inspectorOpen)
  inspectorOpenRef.current = inspectorOpen
  const [browserRequest, setBrowserRequest] = useState(0)
  const [appRequest, setAppRequest] = useState(0)
  const viewedChat = useBrowserView(w.session, inspectorOpen)
  const [agentRequest, setAgentRequest] = useState<AgentRequest>()
  const agentSequenceRef = useRef(0)
  const consumeAgentRequest = useCallback(
    (sequence: number) =>
      setAgentRequest((current) => consumeAgentRequestState(current, sequence)),
    []
  )
  const sessionRef = useRef(w.session)
  sessionRef.current = w.session
  useEffect(() => {
    setAgentRequest(undefined)
  }, [w.session?.id])
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ workerId?: string; sessionId?: string }>).detail
      if (!detail?.workerId) return
      setFocusMode(false)
      setInspector(true)
      agentSequenceRef.current += 1
      setAgentRequest({
        workerId: detail.workerId,
        sessionId: detail.sessionId ?? realSessionId(sessionRef.current),
        sequence: agentSequenceRef.current
      })
    }
    window.addEventListener(openAgentEvent, open)
    return () => window.removeEventListener(openAgentEvent, open)
  }, [])
  useEffect(
    () =>
      window.prime.onEvent((event) => {
        if (!('type' in event)) return
        if (
          event.type === 'workbench' &&
          event.payload?.action === 'activate' &&
          event.workspaceId === w.project?.id &&
          ['terminal', 'automations', 'teams', 'launch', 'github', 'windows'].includes(
            event.payload.view
          )
        )
          openTools(event.payload.view as WorkbenchView)
        if (
          event.type === 'windows' &&
          event.payload?.request &&
          event.workspaceId === w.project?.id
        )
          openTools('windows')
        if (
          event.type === 'appui' &&
          event.payload?.activate &&
          event.workspaceId === w.project?.id &&
          isForViewedChat(event.payload.sessionId, viewedChat.current)
        ) {
          setInspector(true)
          keepSidebarBesideInspector()
          setCollapsed('inspector', false)
          setFocusMode(false)
          setAppRequest(Date.now())
        }
        if (
          event.type === 'browser' &&
          shouldActivateBrowserTab(event.payload, viewedChat.current, inspectorOpenRef.current)
        ) {
          setBrowserRequest(Date.now())
        }
      }),
    [w.project?.id]
  )
  const panels = usePanelResize({
    workspace: w,
    widths,
    setWidths,
    collapsed,
    setCollapsed,
    inspectorMax: layout.sidebarOpen
      ? Math.min(layout.inspectorMax, layout.inspectorWithSidebarMax)
      : layout.inspectorMax,
    zoom,
    beginInspectorResize: () => {
      const chatWidth = shell.current?.querySelector<HTMLElement>('.main-workspace')?.offsetWidth
      const editorWidth = shell.current?.querySelector<HTMLElement>('.file-editor')?.offsetWidth
      const inspectorWidth = layout.inspector
      return (next) => {
        if (!showEditor || layout.compact || !chatWidth || !editorWidth) return
        const releasedGutter = (inspectorWidth > 0 ? panelGutter : 0) - (next > 0 ? panelGutter : 0)
        setEditorFraction(
          Math.max(300, editorWidth + inspectorWidth - next + releasedGutter) / chatWidth
        )
      }
    }
  })
  useEffect(() => {
    const setup = () => setModal('providers')
    window.addEventListener('prime:providers', setup)
    return () => window.removeEventListener('prime:providers', setup)
  }, [])
  useEffect(() => {
    setWidths({ sidebar: w.preferences.sidebarWidth, inspector: w.preferences.inspectorWidth })
  }, [w.preferences.sidebarWidth, w.preferences.inspectorWidth])
  useEffect(() => {
    setCollapsedState((current) => ({
      sidebar:
        w.preferences.sidebarVisible === undefined ? current.sidebar : !w.preferences.sidebarVisible,
      inspector:
        w.preferences.inspectorVisible === undefined
          ? current.inspector
          : !w.preferences.inspectorVisible
    }))
  }, [w.preferences.sidebarVisible, w.preferences.inspectorVisible])
  useWorkspaceShortcuts({
    workspace: w,
    setModal,
    toggleTerminal,
    toggleFocus,
    openSearch: () => setSearchOpen(true),
    setZoom
  })
  const projectName = isDesigner
    ? t('Дизайнер')
    : w.project?.kind === 'chat'
      ? t('Личные чаты')
      : projectLabel(w.project)
  const isEmpty = !w.messages.length && !w.busy && w.messagesReady
  const openRemoteDialog = useCallback(() => setModal('remote'), [])
  const navWorkspace = useMemo<Workspace>(() => ({
    ...w,
    selectProject: async (selected) => {
      setActiveView('workspace')
      return w.selectProject(selected)
    },
    openProject: async (path) => {
      setActiveView('workspace')
      return w.openProject(path)
    },
    openProjectSession: async (path, selected, known) => {
      setActiveView('workspace')
      return w.openProjectSession(path, selected, known)
    },
    openProjectNewChat: async (path) => {
      setActiveView('workspace')
      return w.openProjectNewChat(path)
    },
    openFolder: async () => {
      setActiveView('workspace')
      return w.openFolder()
    },
    createProject: async (name) => {
      setActiveView('workspace')
      return w.createProject(name)
    },
    openRemote: async (profileId) => {
      setActiveView('workspace')
      return w.openRemote(profileId)
    },
    createSession: async () => {
      setActiveView('workspace')
      return w.createSession()
    },
    selectSession: async (selected) => {
      setActiveView('workspace')
      return w.selectSession(selected)
    },
    openSession: async (target, selected, known) => {
      setActiveView('workspace')
      return w.openSession(target, selected, known)
    },
    openChat: async () => {
      setActiveView('workspace')
      return w.openChat()
    },
    openPersonalSession: async (selected, known) => {
      setActiveView('workspace')
      return w.openPersonalSession(selected, known)
    },
    newPersonalChat: async () => {
      setActiveView('workspace')
      return w.newPersonalChat()
    },
    openDesigner: async () => {
      setActiveView('workspace')
      return w.openDesigner()
    },
    newDesignerChat: async () => {
      setActiveView('workspace')
      return w.newDesignerChat()
    }
  }), [w])
  const quickActions = useQuickActions({
    workspace: navWorkspace,
    openTools: (view) => {
      setActiveView('workspace')
      openTools(view)
    },
    setModal,
    openSearch: () => setSearchOpen(true),
    focusMode,
    toggleFocus,
    sidebarVisible: showSidebar && layout.sidebarOpen,
    toggleSidebar,
    inspectorVisible: isDesigner ? false : inspectorOpen,
    toggleInspector
  })
  const sidebarPanel = (
    <Sidebar
      workspace={navWorkspace}
      onSettings={() => {
        setSettingsTab('appearance')
        setModal('settings')
      }}
      onPlugins={() => setModal('plugins')}
      onRemote={openRemoteDialog}
      onJobs={() => setModal('jobs')}
      onWorkbench={() => {
        setActiveView('workspace')
        openTools(workbenchView)
      }}
    />
  )
  return (
    <>
      {w.projectCreationOpen && <CreateProjectDialog workspace={navWorkspace} />}
      {pendingDesign && (
        <DesignHandoffDialog
          workspace={navWorkspace}
          design={pendingDesign}
          close={() => setPendingDesign(null)}
        />
      )}
      <Titlebar>
        <WorkspaceTopbar
          workspace={navWorkspace}
          projectName={projectName || ''}
          sidebarVisible={showSidebar && layout.sidebarOpen}
          toggleSidebar={toggleSidebar}
          inspectorVisible={isDesigner ? false : inspectorOpen}
          toggleInspector={toggleInspector}
          focusMode={focusMode}
          toggleFocus={toggleFocus}
          searchOpen={searchOpen}
          toggleSearch={() => setSearchOpen((value) => !value)}
          toolsOpen={workbench && !isDesigner}
          toggleTools={toggleTerminal}
          openCommands={() => setModal('commands')}
          openBilling={openBillingModal}
          customAgentsOpen={isCustomAgents}
        />
      </Titlebar>
      <ProjectLockBanner />
      <WorkspaceMediaProvider workspaceId={w.project?.id || ''}>
        <div
        ref={shell}
        className={`app-shell ${showSidebar ? '' : 'hide-sidebar'} ${showInspector ? '' : 'hide-inspector'} ${showEditor ? 'has-editor' : ''} ${focusMode ? 'focus-mode' : ''} ${isDesigner ? 'designer-mode' : ''} ${isCustomAgents ? 'custom-agents-mode' : ''} ${layout.compact ? 'compact-layout' : ''}`}
        style={
          {
            '--sidebar-width': widths.sidebar + 'px',
            '--editor-fraction': `${editorFraction}fr`,
            '--inspector-width': widths.inspector + 'px',
            '--center-shift': centerShift + 'px',
            '--layout-zoom': zoom,
            zoom,
            gridTemplateColumns: isCustomAgents
              ? `${railWidth + panelGutter}px minmax(0, 1fr)`
              : layout.columns +
                (showEditor && !layout.compact
                  ? ` ${panelGutter}px minmax(0, var(--editor-fraction))`
                  : '')
          } as React.CSSProperties
        }
      >
        {showRail && (
          <>
            <ProjectRail
              workspace={navWorkspace}
              onGuide={guideKey ? openGuide : undefined}
              onCommands={() => setModal('commands')}
              onSettings={() => {
                setSettingsTab('appearance')
                setModal('settings')
              }}
              onJobs={() => setModal('jobs')}
              onTools={() => {
                setActiveView('workspace')
                openTools(workbenchView)
              }}
              onPlugins={() => setModal('plugins')}
              customAgentsOpen={isCustomAgents}
              onCustomAgents={() =>
                setActiveView((current) => (current === 'custom-agents' ? 'workspace' : 'custom-agents'))
              }
              compact={layout.compact}
              expanded={!isCustomAgents && layout.sidebarOpen}
              onToggle={
                layout.compact
                  ? undefined
                  : () => {
                      if (isCustomAgents) {
                        setActiveView('workspace')
                        expandSidebar()
                      } else {
                        toggleSidebar()
                      }
                    }
              }
              onExpandSidebar={layout.compact ? undefined : expandSidebar}
            >
              {sidebarPanel}
            </ProjectRail>
            {showSidebar && layout.sidebarOpen && sidebarPanel}
            {showSidebar && layout.sidebarResizable && (
              <div {...panels.separator('sidebar', t('Ширина панели проектов'), layout.sidebar)} />
            )}
          </>
        )}
        {(orchestratorMounted || isCustomAgents) && (
          <OrchestratorView
            workspace={navWorkspace}
            active={isCustomAgents}
            onOpenEditor={() => setActiveView('workspace')}
            onOpenSettings={() => {
              setSettingsTab('orchestrator')
              setModal('settings')
            }}
          />
        )}
        <main
          className="main-workspace"
          data-workbench-expanded={workbench && !isDesigner && workbenchExpanded}
        >
              <PanelBoundary resetKey={w.session?.id} compact={layout.compact}>
                {isEmpty ? (
                  <Welcome workspace={w} openCommands={() => setModal('commands')} />
                ) : (
                  <HistoryMessageList
                    key={w.session?.id || 'new'}
                    history={w.history}
                    busy={w.busy}
                    canceling={w.canceling}
                    retrying={w.retrying && w.busy}
                    historyLoading={Boolean(w.history.loading) || (!w.messagesReady && !w.history.error)}
                    historyError={w.history.error}
                    loadHistory={w.loadHistory}
                    searchMessages={w.searchMessages}
                    revealMessage={w.revealMessage}
                    searchOpen={searchOpen}
                    closeSearch={closeSearch}
                    waiting={
                      w.permissions.some((item) => item.session_id === w.session?.id) ||
                      w.questions.some((item) => item.session_id === w.session?.id)
                    }
                    onImplementDesign={handleImplementDesign}
                  />
                )}
              </PanelBoundary>
              <Approvals workspace={w} />
              <Composer workspace={w} />
              {workbench && !isDesigner && (
                <WorkbenchDock
                  view={workbenchView}
                  setView={setWorkbenchView}
                  workspace={w}
                  expanded={workbenchExpanded}
                  setExpanded={setWorkbenchExpanded}
                  close={() => setWorkbench(false)}
                />
              )}
            </main>
            {showInspector && (
              <>
                {layout.inspectorResizable && (
                  <div
                    {...panels.separator('inspector', t('Ширина рабочей области'), layout.inspector)}
                  />
                )}
                <Inspector
                  compact={layout.compact}
                  compactOpen={compactPanelOpen}
                  setCompactOpen={setCompactPanelOpen}
                  expanded={layout.inspectorOpen}
                  setExpanded={(open) => {
                    if (open) keepSidebarBesideInspector()
                    setCollapsed('inspector', !open, true)
                  }}
                  workspace={w}
                  openDocument={documents.open}
                  browserRequest={browserRequest}
                  appRequest={appRequest}
                  agentRequest={agentRequest}
                  onConsumeAgentRequest={consumeAgentRequest}
                />
              </>
            )}
            {documents.documents.length > 0 && (
              <>
                <div
                  className="resizer editor-divider"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('Ширина редактора')}
                  aria-valuemin={10}
                  aria-valuemax={90}
                  aria-valuenow={Math.round((editorFraction / (1 + editorFraction)) * 100)}
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                    event.preventDefault()
                    const editorWidth =
                      shell.current?.querySelector<HTMLElement>('.file-editor')?.offsetWidth
                    const mainWidth =
                      shell.current?.querySelector<HTMLElement>('.main-workspace')?.offsetWidth
                    if (!editorWidth || !mainWidth) return
                    const available = editorWidth + mainWidth
                    const step = event.shiftKey ? 50 : 10
                    const targetWidth =
                      event.key === 'Home'
                        ? 300
                        : event.key === 'End'
                          ? available - 300
                          : editorWidth + (event.key === 'ArrowLeft' ? step : -step)
                    const width = Math.max(300, Math.min(available - 300, targetWidth))
                    setEditorFraction(width / Math.max(300, available - width))
                  }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    const editorEl = shell.current?.querySelector<HTMLElement>('.file-editor')
                    const mainEl = shell.current?.querySelector<HTMLElement>('.main-workspace')
                    if (!editorEl || !mainEl) return
                    event.preventDefault()
                    const target = event.currentTarget
                    const pointerId = event.pointerId
                    target.setPointerCapture?.(pointerId)
                    const start = event.clientX
                    const editorWidth = editorEl.offsetWidth
                    const available = editorWidth + mainEl.offsetWidth
                    if (available <= 600) return
                    const move = (event: PointerEvent) => {
                      const width = Math.max(
                        300,
                        Math.min(available - 300, editorWidth - (event.clientX - start) / zoom)
                      )
                      setEditorFraction(width / Math.max(300, available - width))
                    }
                    const stop = () => {
                      window.removeEventListener('pointermove', move)
                      window.removeEventListener('pointerup', stop)
                      window.removeEventListener('pointercancel', stop)
                      if (target.hasPointerCapture?.(pointerId))
                        target.releasePointerCapture(pointerId)
                    }
                    window.addEventListener('pointermove', move)
                    window.addEventListener('pointerup', stop)
                    window.addEventListener('pointercancel', stop)
                  }}
                />
                <Suspense
                  fallback={
                    <div className="editor-loading">
                      <PanelLoadingState variant="page" label={t('Открываем редактор…')} />
                    </div>
                  }
                >
                  <FileEditor
                    state={documents}
                    theme={w.preferences.theme}
                    enabled={!focusMode && !isDesigner && !isCustomAgents}
                  />
                </Suspense>
              </>
            )}
        </div>
        <PanelBoundary resetKey={modal}>
          {guideKey && (
            <GuideEntry
              storageKey={guideKey}
              ready={w.startupReady && w.info.runtime === 'ready' && !w.info.error && !w.error}
              needsInput={
                !!modal ||
                !!billingOverlay ||
                !!pendingDesign ||
                w.projectCreationOpen ||
                chatOrchestratorOpen ||
                w.questions.length > 0 ||
                w.permissions.length > 0
              }
              offline={!!w.account.offline}
              update={guideUpdate}
              open={modal === 'guide'}
              onOpen={openGuide}
              onClose={() => setModal('')}
            />
          )}
          {modal === 'commands' && (
            <CommandPalette
              actions={quickActions}
              sessions={w.sessions}
              selectSession={(session) => {
                setActiveView('workspace')
                void w.selectSession(session).catch(w.errorHandler)
              }}
              close={() => setModal('')}
            />
          )}
          {(modal === 'settings' || modal === 'providers') && (
            <SettingsDialog
              workspace={w}
              close={() => setModal('')}
              initial={modal === 'providers' ? 'providers' : settingsTab}
            />
          )}
          {modal === 'plugins' && <PluginManager workspace={w} close={() => setModal('')} />}
          {modal === 'remote' && <RemoteDialog workspace={w} close={() => setModal('')} />}
          {modal === 'jobs' && (
            <JobsCenter workspace={w} close={() => setModal('')} openTools={openTools} />
          )}
        </PanelBoundary>
        <PrimeBillingOverlay
          open={billingOverlay !== null}
          reason={billingOverlay ?? 'manual'}
          limitsStore={w.limitsStore}
          onClose={() => setBillingOverlay(null)}
          onLimitsUpdated={async () => {
            await w.refreshPrimeLimits(true)
          }}
        />
        {chatOrchestratorOpen && !isCustomAgents && (
          <ChatOrchestratorModal
            workspace={w}
            onClose={() => setChatOrchestratorOpen(false)}
          />
        )}
        <TooltipHost />
      </WorkspaceMediaProvider>
    </>
  )
}
