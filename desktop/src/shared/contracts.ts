export type Json = any
export type AccountAction =
  | 'status'
  | 'restore'
  | 'login'
  | 'logout'
  | 'limits'
  | 'refreshLimits'
export interface PrimeAILimitWindow {
  usedTokens: number
  limitTokens: number
  usedRequests: number
  limitRequests: number
  percent: number
  resetAt?: string
  resetInSeconds: number
}
export interface PrimeAILimits {
  available: boolean
  planName?: string
  cacheWeightPercent: number
  fiveHour?: PrimeAILimitWindow
  weekly?: PrimeAILimitWindow
  updatedAt?: string
  error?: string
}
export type AccountState = {
  signedIn: boolean
  offline?: boolean
  waiting: boolean
  checking: boolean
  email: string
  loginUrl: string
  error: string
  networkError: boolean
  hasStoredSession: boolean
}
export type BrowserState = {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  activeTab?: string
  tabs?: { id: string; url: string; title: string; loading: boolean; owner?: string; viewport?: number }[]
  offscreenViewport?: number
}
export type BrowserLog = {
  level: 'error' | 'warning' | 'info'
  message: string
  source?: string
  line?: number
  url: string
  time: number
}
export type PickedElementResult = {
  element: {
    selector: string
    tag: string
    text: string
    html: string
    url: string
    rect: { x: number; y: number; width: number; height: number }
    styles: Record<string, string>
  }
  attachmentId?: string
  image?: string
}
export type QueuedPrompt = { id: string; prompt: string; attachments: number; steering?: boolean }
export type Session = {
  id: string
  title: string
  parent_session_id?: string
  is_busy?: boolean
  cost?: number
  prompt_tokens?: number
  completion_tokens?: number
  created_at?: number
  updated_at?: number
  todos?: Json[]
}
export type OrchestratorPhase = 'plan' | 'execute' | 'review'
export type OrchestratorRoleConfig = {
  provider: string
  model: string
  reasoning_mode?: string
  context_window?: number
}
export type OrchestratorReviewPolicy = 'request_review' | 'agent_decides' | 'always_proceed'
export type OrchestratorExecutionMode = 'planning' | 'fast'
export type OrchestratorConfig = {
  enabled?: boolean
  planner?: OrchestratorRoleConfig
  executor?: OrchestratorRoleConfig
  verifier?: OrchestratorRoleConfig
  final_review?: boolean
  review_policy?: OrchestratorReviewPolicy
  execution_mode?: OrchestratorExecutionMode
  worktree_isolation?: boolean
  zero_token_parking?: boolean
  checkpoints_enabled?: boolean
}
export type WorkspaceConfig = {
  options?: {
    game_dev?: boolean
    strict_verify?: boolean
    [key: string]: Json
  }
  orchestrator?: OrchestratorConfig
  session_orchestrator?: Record<string, boolean>
  session_game_dev?: Record<string, boolean>
  session_strict_verify?: Record<string, boolean>
  [key: string]: Json
}
export type SendOperationArgs = {
  sessionId: string
  runId?: string
  reasoningMode?: ChatReasoningMode
  prompt: string
  attachments?: string[]
  attachmentIds?: string[]
  gameDev?: boolean
  strictVerify?: boolean
}
export type Message = {
  id: string
  session_id: string
  role: string
  parts: { type: string; data: Json }[]
  is_summary_message?: boolean
  model?: string
  provider?: string
  orchestrator_phase?: OrchestratorPhase
  created_at?: number
  updated_at?: number
}
export type MessagePage = {
  messages: Message[]
  before?: string
  after?: string
  has_more: boolean
  has_before: boolean
  has_after: boolean
  timing: { started_at?: number; completed?: Record<string, number> }
}
export type Project = {
  remote?: {
    profileId: string
    name: string
    host: string
    port: number
    user: string
    root: string
  }
  kind?: 'chat' | 'project' | 'designer'
  id: string
  path: string
  clientId: string
  connection: string
  currentSessionId?: string
  channels?: string[]
}
export type DesktopEvent =
  | { workspaceId: string; type: string; payload: Json }
  | { workspaceId: string; kind: 'customAgents'; data: import('./customAgents').CustomAgentEvent }
export type ChatReasoningMode = 'off' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'default'
export type Preferences = {
  theme: 'dark' | 'light' | 'system'
  language: 'ru' | 'en'
  recent: string[]
  projectOrder?: string[]
  sessionOrder?: Record<string, string[]>
  pinned: string[]
  favoriteModels?: { provider: string; model: string }[]
  recentModels?: { provider: string; model: string }[]
  reasoningBySession?: Record<string, ChatReasoningMode>
  lastReasoningMode?: ChatReasoningMode
  skipMaxReasoningNotice?: boolean
  autoResumeAfterLimit?: boolean
  agentMode?: 'general' | 'plan'
  drafts: Record<string, string>
  sidebarWidth: number
  inspectorWidth: number
  workbenchHeight?: number
  density?: 'comfortable' | 'compact'
  reduceMotion?: boolean
  sidebarVisible?: boolean
  speechVoice?: string
  speechSpeed?: number
  speechAutoSend?: boolean
  micDeviceId?: string
  speakerDeviceId?: string
  inspectorVisible?: boolean
  keybindings?: Record<string, string>
  agentContexts?: Record<string, import('./agentContext').AgentContext>
  skipBySession?: Record<string, boolean>
  defaultSkip?: boolean
  activeProject?: string
  activeSessions?: Record<string, string>
  projectChannels?: Record<string, string[]>
}
export type Operation =
  | 'channelMessages'
  | 'sessions'
  | 'createSession'
  | 'renameSession'
  | 'deleteSession'
  | 'messages'
  | 'messagePage'
  | 'messageSearch'
  | 'history'
  | 'goal'
  | 'setGoal'
  | 'clearGoal'
  | 'context'
  | 'agent'
  | 'agentWorkers'
  | 'agentWorkerMessages'
  | 'agentWorkerSend'
  | 'agentWorkerStop'
  | 'init'
  | 'send'
  | 'cancel'
  | 'mode'
  | 'queue'
  | 'clearQueue'
  | 'editQueuedPrompt'
  | 'runQueuedNow'
  | 'summarize'
  | 'shell'
  | 'permission'
  | 'skip'
  | 'getSkip'
  | 'answer'
  | 'cancelQuestion'
  | 'config'
  | 'providers'
  | 'configSet'
  | 'configRemove'
  | 'model'
  | 'orchestrator'
  | 'gamedev'
  | 'strictVerify'
  | 'providerKey'
  | 'providerSave'
  | 'reasoning'
  | 'models'
  | 'mcp'
  | 'lsp'
  | 'skills'
  | 'readSkill'
  | 'restart'
  | 'mcpPrompts'
  | 'mcpPrompt'
  | 'mcpResource'
  | 'mcpRefresh'
  | 'mcpAuth'
  | 'mcpAuthUrl'
  | 'lspStart'
  | 'lspStop'
  | 'diagnostics'
  | 'dockerEnable'
  | 'dockerDisable'
  | 'plugins'
  | 'pluginEnable'
  | 'pluginDisable'
  | 'pluginTasks'
  | 'stt'
  | 'sttSelect'
  | 'voice'
  | 'pending'
  | 'runs'
  | 'commands'
  | 'jobs'
  | 'currentSession'
  | 'importCopilot'
  | 'refreshOAuth'
export interface InspectedPath {
  exists: boolean
  kind: 'image' | 'video' | 'dir' | 'file' | 'missing'
  mime?: string
  name?: string
  path?: string
  size?: number
  extension?: string
  previewable?: boolean
  revealable?: boolean
}

export interface DesktopApi {
  automation(
    workspaceId: string,
    request: import('./automations').AutomationRequest
  ): Promise<import('./automations').AutomationResponse>
  launch(
    workspaceId: string,
    request: import('./launch').LaunchRequest
  ): Promise<import('./launch').LaunchResponse>
  browserLogs(clear?: boolean): Promise<BrowserLog[]>
  speech(request: import('./speech').SpeechRequest): Promise<any>
  asr(request: import('./stt').AsrRequest): Promise<any>
  github(workspaceId: string, request: import('./github').GithubRequest): Promise<any>
  windows(workspaceId: string, request: import('./computer').WindowRequest): Promise<any>
  appTesting(
    workspaceId: string,
    request: import('./appTesting').AppUiRequest
  ): Promise<import('./appTesting').AppUiResponse>
  appPick(workspaceId: string, sessionId: string): Promise<import('./appTesting').PickedAppElement>
  appPickCancel(): Promise<void>
  jobs(request: import('./jobs').JobRequest): Promise<import('./jobs').Job[]>
  browserPick(): Promise<PickedElementResult[] | null>
  browserPickCancel(): Promise<void>
  team(
    workspaceId: string,
    request: import('./teams').TeamRequest
  ): Promise<import('./teams').TeamResponse>
  terminal(
    workspaceId: string,
    request: import('./terminal').TerminalRequest
  ): Promise<import('./terminal').TerminalResponse>
  changes(workspaceId: string): Promise<{ path: string; status: string; originalPath?: string }[]>
  info(): Promise<Json>
  projects(): Promise<Project[]>
  projectSessions(paths: string[]): Promise<Record<string, Session[]>>
  personalSessions(): Promise<Session[]>
  openChat(): Promise<Project>
  openDesigner(): Promise<Project>
  projectCreationBase(): Promise<string>
  projectCreationNextName(defaultName: string): Promise<string>
  createProject(name: string): Promise<Project>
  openProject(path?: string): Promise<Project | null>
  cancelProjectWait(): Promise<void>
  openRemote(profileId: string): Promise<Project>
  remote(request: import('./remote').RemoteRequest): Promise<import('./remote').RemoteSnapshot>
  remoteKey(): Promise<string | undefined>
  sudoPassword(
    request: { action: 'status' } | { action: 'set'; password: string } | { action: 'remove' }
  ): Promise<{ hasPassword: boolean; storageAvailable: boolean }>
  deleteProject(path: string): Promise<Json>
  call(workspaceId: string, operation: Operation, args?: Json): Promise<Json>
  files(workspaceId: string, path?: string): Promise<Json[]>
  searchFiles(
    workspaceId: string,
    query?: string,
    limit?: number
  ): Promise<{ name: string; path: string; directory: boolean }[]>
  saveFile(
    workspaceId: string,
    path: string,
    content: string,
    revision: string
  ): Promise<{ revision: string }>
  editorDirty(dirty: boolean): Promise<void>
  readFile(workspaceId: string, path: string): Promise<Json>
  mediaUrl(workspaceId: string, path: string): Promise<{ url: string; mime?: string; name?: string }>
  inspectPath(workspaceId: string, path: string): Promise<InspectedPath>
  diff(
    workspaceId: string,
    sessionId: string,
    path: string,
    source: 'session' | 'git'
  ): Promise<Json>
  attachments(): Promise<Json[]>
  importImages(
    images: import('./attachments').ImageUpload[]
  ): Promise<import('./attachments').Attachment[]>
  importAttachments(
    files: import('./attachments').AttachmentUpload[]
  ): Promise<import('./attachments').Attachment[]>
  releaseAttachments(ids: string[]): Promise<void>
  preferences(patch?: Partial<Preferences>): Promise<Preferences>
  openExternal(url: string): Promise<void>
  windowDimmed(dimmed: boolean): Promise<void>
  reveal(workspaceId: string, path?: string): Promise<void>
  openPath(workspaceId: string, path: string): Promise<void>
  createEntry(workspaceId: string, path: string, kind: 'file' | 'folder'): Promise<{ path: string }>
  trashEntry(workspaceId: string, path: string): Promise<void>
  openWith(workspaceId: string, path: string, target: 'default' | 'vscode'): Promise<void>
  browserShow(bounds: { x: number; y: number; width: number; height: number }): Promise<void>
  browserHide(): Promise<void>
  browserTab(action: 'new' | 'select' | 'close', id?: string, url?: string): Promise<BrowserState>
  browserState(): Promise<BrowserState>
  browserNavigate(url: string): Promise<BrowserState>
  browserCommand(command: 'back' | 'forward' | 'reload' | 'fit'): Promise<BrowserState>
  browserOpenExternal(): Promise<void>
  browserView(sessionId?: string | null, inspectorOpen?: boolean): Promise<BrowserState>
  browserPreview?(): Promise<string>
  update(action: 'check' | 'readiness' | 'install', force?: boolean): Promise<Json>
  appearance(): Promise<{ newYearMode: boolean }>
  account(action: 'status' | 'restore' | 'login' | 'logout'): Promise<AccountState>
  account(action: 'limits' | 'refreshLimits'): Promise<PrimeAILimits>
  account(action: AccountAction): Promise<AccountState | PrimeAILimits>
  billing(request: { action: 'plans' }): Promise<import('./billing').BillingPlansResponse>
  billing(request: {
    action: 'checkout'
    planId: string
    months: number
    method: import('./billing').BillingPaymentMethod
  }): Promise<import('./billing').BillingCheckoutResponse>
  billing(request: {
    action: 'requisites'
    orderId: string
  }): Promise<import('./billing').BillingRequisitesResponse>
  billing(request: {
    action: 'status'
    orderId: string
  }): Promise<import('./billing').BillingStatusResponse>
  billing(request: import('./billing').BillingRequest): Promise<Json>
  customAgents(request: import('./customAgents').CustomAgentsRequest): Promise<any>
  onEvent(listener: (event: DesktopEvent) => void): () => void
}
declare global {
  interface Window {
    prime: DesktopApi
  }
}
