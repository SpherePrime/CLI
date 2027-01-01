import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  AccountState,
  Json,
  Message,
  ChatReasoningMode,
  Operation,
  OrchestratorRoleConfig,
  Preferences,
  PrimeAILimits,
  QueuedPrompt,
  Project,
  Session,
  WorkspaceConfig
} from '../../../shared/contracts'
import { translate } from '../i18n'
import { useAgentContext } from '../features/context/useAgentContext'
import { buildAgentPrompt } from '../../../shared/agentContext'
import { isRemoteWorkspace } from '../../../shared/remoteWorkspace'
import {
  keepPendingSessions,
  isPendingSessionId,
  newPendingSession,
  pendingSessionsOfProject
} from '../../../shared/pendingSession'
import { recordRecentModel } from '../features/models/modelPreferences'
import { resolveGameDevEnabled } from '../features/chat/gamedev'
import { resolveStrictVerifyEnabled } from '../features/chat/strictVerify'
import { useLimitResume } from '../features/chat/useLimitResume'
import { isPrimeLimitError } from '../features/chat/limitResume'
import { useChatPermissions } from '../features/chat/useChatPermissions'
import { watchProjectSessions } from '../features/projects/projectSessionEvents'
import { useMessageHistory } from '../features/chat/useMessageHistory'
import { mergeMessagePage, updateHistoryMessage, type MessagePage } from '../features/chat/messageWindow'
import { createLimitsStore } from '../features/auth/limitsStore'
import { hasPrimeLimitWindows, mergePrimeLimits } from '../features/auth/primeLimitsFormat'
import { queueMessageEvent, type SequencedMessageEvent } from '../features/chat/messageEvents'
import { createResourceRefresh, resourceEvents, resourceOperations } from './resourceRefresh'
import { createWorkspaceRecoveryTracker, isMissingWorkspaceError } from './workspaceRecovery'
import {
  observeSessionBusy,
  reconcileObservedBusy,
  recordCompletedMessageId,
  shouldMarkBusyFromMessage,
  type ObservedBusy
} from './sessionBusy'
import {
  base64ToUint8Array,
  buildDesignImplementationPrompt,
  isRegularProject,
  isSupportedUploadImage,
  type DesignPayload
} from '../features/designer/designHandoff'

const resolvedLimit = 1000

const initialAccountState: AccountState = {
  signedIn: false,
  offline: false,
  waiting: false,
  checking: true,
  email: '',
  loginUrl: '',
  error: '',
  networkError: false,
  hasStoredSession: false
}

function cleanHostError(error: unknown) {
  return String((error as Error)?.message || error).replace(
    /^Error invoking remote method '[^']+': Error: /,
    ''
  )
}

function upsertSession(items: Session[], session: Session) {
  return [session, ...items.filter((item) => item.id !== session.id)]
}

function rememberResolved(keys: Set<string>, key: string) {
  keys.add(key)
  if (keys.size <= resolvedLimit) return
  for (const oldest of keys) {
    keys.delete(oldest)
    if (keys.size <= resolvedLimit) break
  }
}

function messageHasResponseProgress(message: Message | null | undefined): boolean {
  if (!message) return false
  if (message.role === 'tool') return true
  if (message.role !== 'assistant') return false
  return (message.parts || []).some(
    (part) =>
      (part.type === 'text' && !part.data?.hidden && Boolean(part.data?.text?.trim())) ||
      (part.type === 'reasoning' && Boolean(part.data?.thinking?.trim())) ||
      part.type === 'tool_call' ||
      part.type === 'tool_result' ||
      part.type === 'shell_command' ||
      part.type === 'binary' ||
      part.type === 'image_url'
  )
}

export function useWorkspace() {
  const [info, setInfo] = useState<Json>({ runtime: 'starting' })
  const [startupReady, setStartupReady] = useState(false)
  const startupRestore = useRef<Promise<void> | null>(null)
  const restoreWorkspaceRef = useRef<(() => Promise<void>) | null>(null)
  const workspaceRecoveryTracker = useRef(createWorkspaceRecoveryTracker())
  const recoverWorkspaceRef = useRef<(lost: Project, cause: unknown) => void>(() => {})
  const [account, setAccount] = useState<AccountState>(initialAccountState)
  const [accountLoaded, setAccountLoaded] = useState(false)
  const [limitsStore] = useState(createLimitsStore)
  const accountRestoreRef = useRef<Promise<AccountState> | null>(null)
  const accountSignedInRef = useRef(account.signedIn)
  accountSignedInRef.current = account.signedIn
  const limitsRequestRef = useRef<Promise<PrimeAILimits | null> | null>(null)
  const limitsSeqRef = useRef(0)
  const [preferences, setPreferences] = useState<Preferences>({
    theme: 'dark',
    language: 'ru',
    recent: [],
    pinned: [],
    drafts: {},
    sidebarWidth: 256,
    inspectorWidth: 350,
    workbenchHeight: 340
  })
  const [projectCreationOpen, setProjectCreationOpen] = useState(false)
  const [projects, setProjects] = useState<Project[]>([])
  const language = useRef(preferences.language)
  const preferenceWrite = useRef(0)
  language.current = preferences.language
  const [project, setProject] = useState<Project | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [session, setSession] = useState<Session | null>(null)
  const [draftReasoningMode, setDraftReasoningMode] = useState<ChatReasoningMode | null>(null)
  const [draftOrchestrator, setDraftOrchestrator] = useState<boolean | null>(null)
  const [draftGameDev, setDraftGameDev] = useState<boolean | null>(null)
  const [draftStrictVerify, setDraftStrictVerify] = useState<boolean | null>(null)
  const history = useMessageHistory()
  const { messagesSessionId } = history
  const [permissions, setPermissions] = useState<Json[]>([])
  const [questions, setQuestions] = useState<Json[]>([])
  const [config, setConfig] = useState<WorkspaceConfig>({})
  const configRef = useRef<WorkspaceConfig>(config)
  configRef.current = config
  const [agent, setAgent] = useState<Json>({})
  const [queue, setQueue] = useState<QueuedPrompt[]>([])
  const [resources, setResources] = useState<Json>({ mcp: {}, lsp: {}, skills: [] })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cancelingSession, setCancelingSession] = useState<{
    projectId: string
    sessionId: string
  } | null>(null)
  const cancelingSessionRef = useRef(cancelingSession)
  cancelingSessionRef.current = cancelingSession
  const [retryNotice, setRetryNotice] = useState<{ sessionId: string; at: number } | null>(null)
  const [observedBusy, setObservedBusy] = useState<ObservedBusy>(null)
  const [pendingShell, setPendingShell] = useState<{ projectId: string; sessionId: string } | null>(
    null
  )
  const [loading, setLoading] = useState(false)
  const current = useRef({ project, session })
  const messageSequence = useRef(0)
  const messageEvents = useRef(new Map<string, SequencedMessageEvent>())
  const messageSnapshots = useRef(0)
  const completedMessageIds = useRef(new Set<string>())
  const resolvedPermissions = useRef(new Set<string>())
  const resolvedQuestions = useRef(new Set<string>())
  const requestSequence = useRef(0)
  const requestEvents = useRef<
    { sequence: number; workspaceId: string; type: string; data: any }[]
  >([])
  const requestSnapshots = useRef(0)
  current.current = { project, session }
  const sessionsRef = useRef<Session[]>([])
  sessionsRef.current = sessions
  // Chats the user asked for whose engine session is still being created, and
  // the workspace open that a personal chat is waiting for.
  const pendingSessions = useRef(new Map<string, Promise<Session | null>>())
  const pendingProjects = useRef(new Map<string, string>())
  const pendingReasoning = useRef(new Map<string, ChatReasoningMode>())
  const pendingOrchestrator = useRef(new Map<string, boolean>())
  const pendingGameDev = useRef(new Map<string, boolean>())
  const pendingStrictVerify = useRef(new Map<string, boolean>())
  const discardedSessions = useRef(new Set<string>())
  const pendingChatOpen = useRef<Promise<Project | null> | null>(null)
  // A refresh that lands while a chat is still materializing must not drop its
  // row from the sidebar, and a list built for another project must not keep it.
  const withPendingSessions = (items: Session[], projectId: string) =>
    keepPendingSessions(
      items,
      pendingSessionsOfProject(sessionsRef.current, pendingProjects.current, projectId).filter(
        (item) => !discardedSessions.current.has(item.id)
      )
    )
  useEffect(() => {
    if (!project) return
    const projectId = project.id
    return watchProjectSessions([projectId], window.prime, (id, snapshot) => {
      if (current.current.project?.id !== id) return
      setSessions(withPendingSessions(snapshot, id))
      const sessionId = current.current.session?.id
      if (!sessionId) return
      const selected = snapshot.find((item) => item.id === sessionId)
      if (selected) {
        setSession(selected)
        setObservedBusy((previous) =>
          observeSessionBusy(previous, { projectId: id, sessionId, busy: Boolean(selected.is_busy) })
        )
        if (
          !selected.is_busy &&
          cancelingSessionRef.current?.projectId === id &&
          cancelingSessionRef.current?.sessionId === sessionId
        ) {
          cancelingSessionRef.current = null
          setCancelingSession(null)
        }
      }
    })
  }, [project?.id])
  const errorHandler = useCallback(
    (error: unknown) =>
      setError(
        String((error as Error).message || error).replace(
          /^Error invoking remote method '[^']+': Error: /,
          ''
        )
      ),
    []
  )
  const call = useCallback(async (operation: Operation, args?: Json) => {
    const active = current.current.project
    if (!active?.id) throw new Error(translate(language.current, 'Сначала откройте проект'))
    try {
      if (operation === 'summarize' && args?.sessionId && history.getPage().has_after)
        await history.load(active.id, args.sessionId, 'latest')
      return await window.prime.call(active.id, operation, args)
    } catch (error) {
      if (operation === 'summarize' && args?.sessionId === current.current.session?.id)
        void history.load(active.id, args.sessionId, 'latest')
      if (isMissingWorkspaceError(error)) recoverWorkspaceRef.current(active, error)
      throw error
    }
  }, [history.getPage, history.load])
  const pendingFetches = useRef(new Map<string, Promise<void>>())
  const openingProject = useRef<Promise<Project | null> | null>(null)
  const workspaceSeq = useRef(0)
  const refreshPending = useCallback(async () => {
    const { project } = current.current
    if (!project) return
    const existing = pendingFetches.current.get(project.id)
    if (existing) return existing
    const requestSnapshotSequence = requestSequence.current
    const request = (async () => {
      try {
        const snapshot = await window.prime.call(project.id, 'pending')
        if (current.current.project?.id !== project.id) return
        let pendingPermissions: any[] = snapshot.permissions || []
        const q = snapshot.questions || snapshot.question
        let pendingQuestions: any[] = Array.isArray(q) ? q : q ? [q] : []
        for (const event of requestEvents.current) {
          if (event.sequence <= requestSnapshotSequence || event.workspaceId !== project.id) continue
          if (event.type === 'permission_request')
            pendingPermissions = [
              ...pendingPermissions.filter((item) => item.id !== event.data.id),
              event.data
            ]
          if (event.type === 'permission_notification' && (event.data.granted || event.data.denied))
            pendingPermissions = pendingPermissions.filter(
              (item) => item.tool_call_id !== event.data.tool_call_id
            )
          if (event.type === 'question_batch_request')
            pendingQuestions = [
              ...pendingQuestions.filter((item) => item.id !== event.data.id),
              event.data
            ]
          if (event.type === 'question_batch_notification')
            pendingQuestions = pendingQuestions.filter((item) => item.id !== event.data.batch_id)
        }
        setPermissions(
          pendingPermissions.filter(
            (item) => !resolvedPermissions.current.has(`${project.id}:${item.tool_call_id}`)
          )
        )
        setQuestions(
          pendingQuestions.filter(
            (item) => !resolvedQuestions.current.has(`${project.id}:${item.id}`)
          )
        )
      } catch (error) {
        if (isMissingWorkspaceError(error)) recoverWorkspaceRef.current(project, error)
        throw error
      }
    })()
    pendingFetches.current.set(project.id, request)
    requestSnapshots.current++
    try {
      await request
    } finally {
      pendingFetches.current.delete(project.id)
      if (--requestSnapshots.current === 0) requestEvents.current = []
    }
  }, [])
  const queueFetches = useRef(new Map<string, Promise<void>>())
  const refreshQueue = useCallback(async (afterMutation = false) => {
    const { project, session } = current.current
    if (!project || !session || isPendingSessionId(session.id)) return
    const key = `${project.id}:${session.id}`
    const existing = queueFetches.current.get(key)
    if (existing && !afterMutation) return existing
    const request = Promise.resolve().then(async () => {
      try {
        const entries = await window.prime.call(project.id, 'queue', { sessionId: session.id })
        if (
          queueFetches.current.get(key) === request &&
          current.current.project?.id === project.id &&
          current.current.session?.id === session.id
        )
          setQueue(Array.isArray(entries) ? entries : [])
      } catch (error) {
        if (isMissingWorkspaceError(error)) recoverWorkspaceRef.current(project, error)
        throw error
      }
    })
    queueFetches.current.set(key, request)
    try {
      await request
    } finally {
      if (queueFetches.current.get(key) === request) queueFetches.current.delete(key)
    }
  }, [])
  const loadWorkspace = useCallback(
    async (includeMessages: boolean, heavy = true) => {
      const { project, session } = current.current
      if (!project) return
      const tasks: [string, Promise<Json>][] = [
        ['sessions', window.prime.call(project.id, 'sessions')],
        ['pending', refreshPending()],
        ['queue', refreshQueue()]
      ]
      if (heavy)
        tasks.push(
          ['config', window.prime.call(project.id, 'config')],
          ['agent', window.prime.call(project.id, 'agent')],
          ['mcp', window.prime.call(project.id, 'mcp')],
          ['lsp', window.prime.call(project.id, 'lsp')],
          ['skills', window.prime.call(project.id, 'skills')],
          ['channels', window.prime.call(project.id, 'channelMessages')]
        )
      const snapshotSequence = messageSequence.current
      const messageRequest =
        includeMessages && session && !isPendingSessionId(session.id)
          ? (async () => {
              let page = (await window.prime.call(project.id, 'messagePage', {
                sessionId: session.id,
                limit: 48
              })) as MessagePage
              let extraPages = 0
              while (
                extraPages < 1 &&
                page.has_before &&
                page.messages.length > 0 &&
                page.messages[0].role !== 'user' &&
                !page.messages[0].is_summary_message
              ) {
                const older = (await window.prime.call(project.id, 'messagePage', {
                  sessionId: session.id,
                  limit: 40,
                  before: page.messages[0].id
                })) as MessagePage
                if (!older.messages.length) break
                page = mergeMessagePage(page, older, 'before')
                extraPages += 1
              }
              return page
            })().then(
              (value) => ({ ok: true as const, value }),
              (reason: unknown) => ({ ok: false as const, reason })
            )
          : null
      if (messageRequest) messageSnapshots.current++
      const results = await Promise.allSettled(tasks.map(([, task]) => task))
      if (current.current.project?.id !== project.id) {
        if (messageRequest && --messageSnapshots.current === 0) messageEvents.current.clear()
        return
      }
      const missingResult = results.find(
        (result): result is PromiseRejectedResult =>
          result.status === 'rejected' && isMissingWorkspaceError(result.reason)
      )
      if (missingResult) {
        if (messageRequest && --messageSnapshots.current === 0) messageEvents.current.clear()
        recoverWorkspaceRef.current(project, missingResult.reason)
        return
      }
      const values: Record<string, Json> = {}
      tasks.forEach(([name], index) => {
        values[name] =
          results[index].status === 'fulfilled'
            ? (results[index] as PromiseFulfilledResult<Json>).value
            : undefined
      })
      if (values.sessions) setSessions(withPendingSessions(values.sessions, project.id))
      if (values.config) {
        configRef.current = values.config
        setConfig(values.config)
      }
      if (values.agent) setAgent(values.agent)
      if (heavy)
        setResources({
          mcp: values.mcp || {},
          lsp: values.lsp || {},
          skills: values.skills || [],
          channels: values.channels || []
        })
      if (!session) return
      const active: Session[] | undefined = values.sessions
      if (messageRequest) {
        try {
          const settled = await messageRequest
          if (
            current.current.project?.id !== project.id ||
            current.current.session?.id !== session.id
          )
            return
          if (settled.ok) {
            let reconciled = settled.value
            for (const entry of messageEvents.current.values())
              if (
                entry.sequence > snapshotSequence &&
                entry.workspaceId === project.id &&
                entry.message.session_id === session.id
              )
                reconciled = updateHistoryMessage(reconciled, entry.message, entry.action)
            history.accept(session.id, reconciled)
          } else history.fail(session.id, settled.reason)
        } finally {
          if (--messageSnapshots.current === 0) messageEvents.current.clear()
        }
      }
      if (current.current.project?.id !== project.id || current.current.session?.id !== session.id)
        return
      const selected = active?.find((item: Session) => item.id === session.id)
      if (selected) {
        setSession(selected)
        setBusy(Boolean(selected.is_busy))
        if (
          !selected.is_busy &&
          cancelingSessionRef.current?.projectId === project.id &&
          cancelingSessionRef.current?.sessionId === selected.id
        ) {
          cancelingSessionRef.current = null
          setCancelingSession(null)
        }
        setObservedBusy((observed) =>
          reconcileObservedBusy(observed, {
            projectId: project.id,
            sessionId: selected.id,
            isBusy: Boolean(selected.is_busy)
          })
        )
      }
    },
    [refreshPending, refreshQueue, history.accept]
  )
  const refreshState = useRef<{
    running: Promise<void> | null
    queued: Promise<void> | null
    queuedMessages: boolean
    queuedHeavy: boolean
  }>({ running: null, queued: null, queuedMessages: false, queuedHeavy: false })
  const scheduleRefresh = useCallback(
    (includeMessages: boolean, heavy = true): Promise<void> => {
      const state = refreshState.current
      if (!state.running) {
        state.running = loadWorkspace(includeMessages, heavy).finally(() => {
          state.running = null
        })
        return state.running
      }
      state.queuedMessages ||= includeMessages
      state.queuedHeavy ||= heavy
      if (!state.queued)
        state.queued = state.running
          .catch(() => {})
          .then(() => {
            const messages = state.queuedMessages
            const heavyQueued = state.queuedHeavy
            state.queued = null
            state.queuedMessages = false
            state.queuedHeavy = false
            return scheduleRefresh(messages, heavyQueued)
          })
      return state.queued
    },
    [loadWorkspace]
  )
  const refresh = useCallback(() => scheduleRefresh(true), [scheduleRefresh])
  const refreshLight = useCallback(() => scheduleRefresh(false, false), [scheduleRefresh])
  useEffect(() => {
    async function restoreWorkspace() {
      const seq = ++workspaceSeq.current
      const saved = await window.prime.preferences()
      if (seq !== workspaceSeq.current) return
      let opened = await window.prime.projects()
      if (seq !== workspaceSeq.current) return
      setProjects(opened)
      setStartupReady(true)
      const lastProject = saved.activeProject
        ? saved.recent.includes(saved.activeProject) || isRemoteWorkspace(saved.activeProject)
          ? saved.activeProject
          : ''
        : saved.recent[0]
      if (!opened.length && lastProject) {
        const restored = await window.prime.openProject(lastProject).catch(() => null)
        if (seq !== workspaceSeq.current) return
        if (restored) opened = [restored]
      }
      if (!opened.length) {
        const chatProject = await window.prime.openChat()
        if (seq !== workspaceSeq.current) return
        opened = [chatProject]
      }
      setProjects(opened)
      if (opened.length && !current.current.project && seq === workspaceSeq.current) {
        const restored =
          opened.find(
            (item) => item.path === saved.activeProject && item.kind !== 'designer'
          ) ||
          opened.find((item) => item.kind !== 'designer') ||
          opened[0]
        current.current.project = restored
        setProject(restored)
        const existing: Session[] = await window.prime.call(restored.id, 'sessions')
        if (seq !== workspaceSeq.current || current.current.project?.id !== restored.id) return
        if (existing?.length) {
          const selected =
            existing.find(
              (item) =>
                item.id === (restored.currentSessionId || saved.activeSessions?.[restored.path])
            ) || [...existing].sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))[0]
          current.current.session = selected
          setSession(selected)
        }
        void refresh().catch(errorHandler)
      }
    }
    function restore(): Promise<void> {
      if (!startupRestore.current)
        startupRestore.current = restoreWorkspace().finally(() => {
          startupRestore.current = null
        })
      return startupRestore.current
    }
    restoreWorkspaceRef.current = restore
    function restoreAccount(): Promise<AccountState> {
      if (!accountRestoreRef.current) {
        accountRestoreRef.current = window.prime
          .account('restore')
          .then((next) => {
            setAccount(next)
            setAccountLoaded(true)
            return next
          })
          .catch((err) => {
            const fallback: AccountState = {
              signedIn: false,
              offline: false,
              waiting: false,
              checking: false,
              email: '',
              loginUrl: '',
              error: cleanHostError(err),
              networkError: false,
              hasStoredSession: false
            }
            setAccount(fallback)
            setAccountLoaded(true)
            return fallback
          })
          .finally(() => {
            accountRestoreRef.current = null
          })
      }
      return accountRestoreRef.current
    }
    void window.prime
      .info()
      .then(async (value) => {
        setInfo(value)
        if (value.runtime === 'ready') {
          const verified = await restoreAccount()
          if (verified.signedIn) await restore()
        }
      })
      .catch(errorHandler)
    void window.prime.preferences().then(setPreferences).catch(errorHandler)
    const resourceRefresh = createResourceRefresh(async (name) => {
      const id = current.current.project?.id
      if (!id) return
      const value = await window.prime.call(id, resourceOperations[name])
      if (current.current.project?.id !== id) return
      setResources((resources: Json) => ({
        ...resources,
        [name]: value || (name === 'skills' || name === 'channels' ? [] : {})
      }))
    })
    const unsubscribe = window.prime.onEvent((event) => {
      if (!('type' in event)) return
      if (event.type !== 'message') history.flush()
      if (event.type === 'workbench' && event.payload?.action === 'contextChanged') {
        const { key, context } = event.payload
        if (typeof key === 'string' && context)
          setPreferences((value) => ({
            ...value,
            agentContexts: { ...value.agentContexts, [key]: context }
          }))
        return
      }
      if (event.type === 'workbench' && event.payload?.action === 'openSession') {
        void (async () => {
          const opened = await window.prime.projects()
          const targetProject = opened.find((item) => item.id === event.workspaceId)
          if (!targetProject)
            throw new Error(translate(language.current, 'Проект задачи недоступен'))
          const available: Session[] = await window.prime.call(targetProject.id, 'sessions')
          const targetSession = available.find((item) => item.id === event.payload.sessionId)
          if (!targetSession) throw new Error(translate(language.current, 'Чат задачи недоступен'))
          await window.prime.call(targetProject.id, 'currentSession', {
            sessionId: targetSession.id
          })
          current.current = { project: targetProject, session: targetSession }
          setProjects(opened)
          setProject(targetProject)
          setSession(targetSession)
          history.reset()
          setPermissions([])
          setQuestions([])
          setQueue([])
          setBusy(Boolean(targetSession.is_busy))
          await refresh()
        })().catch(errorHandler)
        return
      }
      if (event.type === 'automation') {
        if (typeof event.payload?.activeCount === 'number')
          setInfo((current: Json) => ({
            ...current,
            automationCounts: {
              activeCount: event.payload.activeCount,
              enabledCount: event.payload.enabledCount
            }
          }))
        return
      }
      if (event.type === 'projectsChanged') {
        void window.prime
          .projects()
          .then((opened) => {
            setProjects(opened)
            const active = current.current.project
            if (!active || opened.some((item) => item.id === active.id)) return
            const next = opened[0]
            current.current = { project: next ?? null, session: null }
            setProject(next ?? null)
            setSession(null)
            history.reset()
            setSessions([])
            setBusy(false)
            setPermissions([])
            setQuestions([])
            setQueue([])
            if (next) void refresh().catch(() => {})
          })
          .catch(errorHandler)
        return
      }
      if (event.type === 'terminal' && typeof event.payload?.activeCount === 'number') {
        setInfo((current: Json) =>
          current.terminalCount === event.payload.activeCount
            ? current
            : { ...current, terminalCount: event.payload.activeCount }
        )
        return
      }
      if (event.type === 'recovered') {
        setObservedBusy(null)
        const opened: Project[] = event.payload
        const restored =
          opened.find((item) => item.path === current.current.project?.path) || opened[0]
        setProjects(opened)
        if (restored) {
          current.current.project = restored
          setProject(restored)
          setBusy(false)
          setError(
            translate(
              language.current,
              'Prime был перезапущен. Незавершённые задачи остановлены; повторный запуск выполняется вручную.'
            )
          )
          void refresh()
        }
        return
      }
      if (event.type === 'runtime') {
        setInfo((value: Json) => ({
          ...value,
          runtime: event.payload.status,
          error: event.payload.error,
          runtimeVersion: event.payload.version
        }))
        if (event.payload.status === 'ready') {
          setObservedBusy(null)
          void restoreAccount()
            .then((verified) => {
              if (verified.signedIn) return restore()
            })
            .catch(errorHandler)
        }
        return
      }
      const payload = event.payload?.data
      if (event.type === 'run_complete' && !payload?.cancelled && payload?.session_id && isPrimeLimitError(payload.error || '')) {
        limitResume.pause(event.workspaceId, payload.session_id)
      }
      if (event.workspaceId !== current.current.project?.id) return
      if (
        [
          'permission_request',
          'permission_notification',
          'question_batch_request',
          'question_batch_notification'
        ].includes(event.type) &&
        requestSnapshots.current > 0
      ) {
        requestEvents.current.push({
          sequence: ++requestSequence.current,
          workspaceId: event.workspaceId,
          type: event.type,
          data: payload
        })
        if (requestEvents.current.length > 2000) requestEvents.current.splice(0, 1000)
      }
      if (event.type === 'connection') {
        setProject((project) => (project ? { ...project, connection: event.payload } : null))
        if (event.payload === 'ready') void refresh()
        return
      }
      if (event.type === 'message') {
        ++messageSequence.current
        if (messageSnapshots.current > 0 && payload?.id)
          queueMessageEvent(
            messageEvents.current,
            `${event.workspaceId}:${payload.id}`,
            {
              sequence: messageSequence.current,
              workspaceId: event.workspaceId,
              action: event.payload.action,
              message: payload
            },
            2000
          )
        if (payload?.session_id === current.current.session?.id) {
          if (messageHasResponseProgress(payload)) {
            setRetryNotice((notice) => (notice?.sessionId === payload.session_id ? null : notice))
          }
          history.live(payload, event.payload.action)
          if (shouldMarkBusyFromMessage(payload, event.payload.action, completedMessageIds.current)) {
            setBusy(true)
            setObservedBusy((previous) =>
              observeSessionBusy(previous, {
                projectId: event.workspaceId,
                sessionId: payload.session_id,
                busy: true
              })
            )
          }
        }
      }
      if (event.type === 'session') {
        setSessions((items) => {
          if (event.payload.action === 'deleted')
            return items.filter((item) => item.id !== payload.id)
          if (event.payload.action === 'created') return upsertSession(items, payload)
          return items.map((item) => (item.id === payload.id ? { ...item, ...payload } : item))
        })
        if (payload?.id === current.current.session?.id) {
          if (event.payload.action === 'deleted') {
            current.current.session = null
            setSession(null)
            history.reset()
            setBusy(false)
            setObservedBusy(null)
            setQueue([])
          } else {
            setSession((previous: any) => (previous ? { ...previous, ...payload } : payload))
          }
        }
      }
      if (event.type === 'run_complete') {
        setRetryNotice((notice) => (notice?.sessionId === payload.session_id ? null : notice))
        if (
          cancelingSessionRef.current?.projectId === event.workspaceId &&
          cancelingSessionRef.current?.sessionId === payload.session_id
        ) {
          cancelingSessionRef.current = null
          setCancelingSession(null)
        }
        if (payload.session_id === current.current.session?.id) {
          recordCompletedMessageId(completedMessageIds.current, payload.message_id)
          setBusy(false)
          setObservedBusy({
            projectId: event.workspaceId,
            sessionId: payload.session_id,
            busy: false
          })
          if (payload.error && !payload.cancelled && !/context canceled/i.test(payload.error)) {
            if (!isPrimeLimitError(payload.error)) setError(payload.error)
          }
        }
        void refreshLight()
      }
      if (event.type === 'agent_event' && payload?.type === 'provider_retry') {
        setRetryNotice({ sessionId: payload.session_id, at: Date.now() })
        return
      }
      if (event.type === 'agent_event') {
        if (payload?.type === 'error' && !/context canceled/i.test(payload.error || '')) {
          if (payload.session_id && isPrimeLimitError(payload.error || '')) limitResume.pause(event.workspaceId, payload.session_id)
          else setError(payload.error || translate(language.current, 'Ошибка агента'))
        }
        void refreshLight()
      }
      if (event.type === 'permission_request') {
        if (payload?.session_id) {
          setRetryNotice((notice) => (notice?.sessionId === payload.session_id ? null : notice))
        }
        setPermissions((items) => [...items.filter((item) => item.id !== payload.id), payload])
      }
      if (event.type === 'permission_notification' && !payload.granted && !payload.denied)
        void refreshPending().catch(() => {})
      if (event.type === 'permission_notification' && (payload.granted || payload.denied)) {
        rememberResolved(
          resolvedPermissions.current,
          `${event.workspaceId}:${payload.tool_call_id}`
        )
        setPermissions((items) =>
          items.filter((item) => item.tool_call_id !== payload.tool_call_id)
        )
      }
      if (event.type === 'question_batch_request') {
        if (payload?.session_id) {
          setRetryNotice((notice) => (notice?.sessionId === payload.session_id ? null : notice))
        }
        setQuestions((items) => [...items.filter((item) => item.id !== payload.id), payload])
      }
      if (event.type === 'question_batch_notification') {
        rememberResolved(resolvedQuestions.current, `${event.workspaceId}:${payload.batch_id}`)
        setQuestions((items) => items.filter((item) => item.id !== payload.batch_id))
      }
      if (event.type === 'config_changed') void scheduleRefresh(false, true).catch(() => {})
      const resource = resourceEvents[event.type]
      if (resource) resourceRefresh.schedule(resource)
    })
    return () => {
      resourceRefresh.dispose()
      unsubscribe()
    }
  }, [refresh, scheduleRefresh, refreshPending, errorHandler])
  const hasPending = permissions.length > 0 || questions.length > 0
  useEffect(() => {
    if (!project || (!busy && !hasPending)) return
    const sync = () => {
      if (document.hidden) return
      void refreshPending().catch(() => {})
      void refreshQueue().catch(() => {})
    }
    sync()
    const timer = setInterval(sync, 3000)
    return () => clearInterval(timer)
  }, [project?.id, session?.id, busy, hasPending, refreshPending, refreshQueue])
  useEffect(() => {
    if (preferences.theme !== 'system') {
      document.documentElement.dataset.theme = preferences.theme
      return
    }
    const query = matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      document.documentElement.dataset.theme = query.matches ? 'dark' : 'light'
    }
    applyTheme()
    query.addEventListener('change', applyTheme)
    return () => query.removeEventListener('change', applyTheme)
  }, [preferences.theme])
  useEffect(() => {
    document.documentElement.dataset.density = preferences.density || 'comfortable'
    document.documentElement.dataset.motion = preferences.reduceMotion ? 'reduced' : 'full'
  }, [preferences.density, preferences.reduceMotion])
  useEffect(() => {
    if (!project) return
    const timer = setInterval(() => {
      if (document.hidden) return
      void scheduleRefresh(current.current.project?.connection !== 'ready', false).catch(() => {})
    }, 10000)
    return () => clearInterval(timer)
  }, [project?.id, scheduleRefresh])
  async function openProject(path?: string): Promise<Project | null> {
    if (!path) {
      setProjectCreationOpen(true)
      return null
    }
    return await openWorkspace(() => window.prime.openProject(path))
  }
  async function openProjectSession(path: string, selected: Session, known?: Session[]) {
    const opened = await openProject(path)
    if (!opened || current.current.project?.id !== opened.id) return
    await openSession(opened, selected, known)
  }
  async function openProjectNewChat(path: string) {
    const opened = await openProject(path)
    if (!opened) return
    await createSession()
  }
  async function openRemote(profileId: string) {
    await openWorkspace(() => window.prime.openRemote(profileId))
  }
  recoverWorkspaceRef.current = (lost: Project, cause: unknown) => {
    if (!lost?.id || current.current.project?.id !== lost.id) return
    setBusy(false)
    setObservedBusy(null)
    if (!workspaceRecoveryTracker.current.claim(lost.id)) return
    void (async () => {
      try {
        if (lost.kind === 'chat') {
          await openChat()
          return
        }
        if (lost.remote?.profileId) {
          await openRemote(lost.remote.profileId)
          return
        }
        if (lost.path) {
          const reopened = await openProject(lost.path)
          if (reopened) return
        }
      } catch {}
      if (current.current.project?.id === lost.id) {
        current.current = { project: null, session: null }
        setProject(null)
        setSession(null)
        setSessions([])
        setQueue([])
        setPermissions([])
        setQuestions([])
        errorHandler(cause)
      }
    })()
  }
  async function waitForProject() {
    if (current.current.project) return
    await (openingProject.current ?? startupRestore.current ?? pendingChatOpen.current)?.catch(
      () => {}
    )
  }
  function applyProjectSwitch(selected: Project) {
    setDraftReasoningMode(null)
    setDraftOrchestrator(null)
    setDraftGameDev(null)
    setDraftStrictVerify(null)
    current.current = { project: selected, session: null }
    setProject(selected)
    setSession(null)
    setSessions([])
    history.reset()
    setPermissions([])
    setQuestions([])
    setObservedBusy(null)
    setBusy(false)
    setQueue([])
  }
  async function openWorkspace(open: () => Promise<Project | null>): Promise<Project | null> {
    const seq = ++workspaceSeq.current
    setLoading(true)
    setError('')
    const task = (async (): Promise<Project | null> => {
      const opened = await open()
      if (!opened || seq !== workspaceSeq.current) return null
      applyProjectSwitch(opened)
      setLoading(false)
      void (async () => {
        void window.prime.projects().then(setProjects).catch(errorHandler)
        void window.prime.preferences().then(setPreferences).catch(errorHandler)
        if (seq === workspaceSeq.current) await refresh()
      })().catch(errorHandler)
      return opened
    })()
    openingProject.current = task
    try {
      return await task
    } catch (error) {
      errorHandler(error)
      return null
    } finally {
      if (openingProject.current === task) openingProject.current = null
      if (seq === workspaceSeq.current) setLoading(false)
    }
  }
  async function selectProject(selected: Project) {
    ++workspaceSeq.current
    applyProjectSwitch(selected)
    void refreshLight().catch(errorHandler)
    void scheduleRefresh(false, true).catch(() => {})
  }
  async function deleteProject(path: string) {
    const result = (await window.prime.deleteProject(path)) as unknown as {
      warnings?: string[]
    } | null
    const [saved, liveProjects] = await Promise.all([
      window.prime.preferences(),
      window.prime.projects().catch(() => null)
    ])
    setPreferences(saved)
    const normalizedTarget = path.replace(/\\/g, '/').toLowerCase()
    const matchesDeleted = (value?: string) =>
      Boolean(value) && value!.replace(/\\/g, '/').toLowerCase() === normalizedTarget
    const remaining = (liveProjects ?? projects).filter((item) => !matchesDeleted(item.path))
    setProjects(remaining)
    if (matchesDeleted(current.current.project?.path)) {
      current.current = { project: null, session: null }
      setProject(null)
      setSession(null)
      history.reset()
      setSessions([])
      setBusy(false)
      setQueue([])
      setPermissions([])
      setQuestions([])
      setResources({ mcp: {}, lsp: {}, skills: [] })
      if (remaining[0]) await selectProject(remaining[0])
    }
    return { warnings: result?.warnings || [] }
  }
  // Shows a chat immediately: a cached page is reused, otherwise the message
  // page is requested right away instead of waiting for the rest of the
  // workspace state. The remaining state loads afterwards in the background.
  function showSession(project: Project, selected: Session, known?: Session[]): boolean {
    const fromCache = history.select(selected.id)
    if (!fromCache && !isPendingSessionId(selected.id))
      void history.load(project.id, selected.id, 'latest')
    current.current = { project, session: selected }
    setProject(project)
    setSession(selected)
    if (known) setSessions(known)
    setBusy(Boolean(selected.is_busy))
    setQueue([])
    return fromCache
  }
  async function selectSession(selected: Session, known?: Session[]) {
    const project = current.current.project
    if (!project) return
    setDraftReasoningMode(null)
    setDraftOrchestrator(null)
    setDraftGameDev(null)
    setDraftStrictVerify(null)
    setPermissions([])
    setQuestions([])
    const fromCache = showSession(
      project,
      selected,
      known?.length && !sessionsRef.current.length ? known : undefined
    )
    if (isPendingSessionId(selected.id)) return
    void call('currentSession', { sessionId: selected.id }).catch(errorHandler)
    void scheduleRefresh(fromCache, false).catch(errorHandler)
  }
  async function openSession(target: Project, selected: Session, known?: Session[]) {
    if (target.id === current.current.project?.id) return selectSession(selected, known)
    ++workspaceSeq.current
    setDraftReasoningMode(null)
    setDraftOrchestrator(null)
    setDraftGameDev(null)
    setDraftStrictVerify(null)
    setSessions(known || [])
    setPermissions([])
    setQuestions([])
    setObservedBusy(null)
    showSession(target, selected, known)
    if (isPendingSessionId(selected.id)) return
    void window.prime
      .call(target.id, 'currentSession', { sessionId: selected.id })
      .catch(errorHandler)
    void refresh().catch(errorHandler)
  }
  async function openPersonalSession(selected: Session, known?: Session[]) {
    const existing = projects.find((item) => item.kind === 'chat')
    if (existing) {
      await openSession(existing, selected, known)
      return
    }
    const opened = await openWorkspace(() => window.prime.openChat())
    if (!opened || current.current.project?.id !== opened.id) return
    await openSession(opened, selected, known)
  }
  async function openChat() {
    const seq = ++workspaceSeq.current
    try {
      const opened = await window.prime.openChat()
      void window.prime.projects().then(setProjects).catch(errorHandler)
      if (seq !== workspaceSeq.current) return
      applyProjectSwitch(opened)
      void refreshLight().catch(errorHandler)
      void scheduleRefresh(false, true).catch(() => {})
      const [existing, saved] = await Promise.all([
        window.prime.call(opened.id, 'sessions') as Promise<Session[]>,
        window.prime.preferences()
      ])
      if (seq !== workspaceSeq.current || current.current.project?.id !== opened.id) return
      const selected =
        existing.find(
          (item) => item.id === (opened.currentSessionId || saved.activeSessions?.[opened.path])
        ) || [...existing].sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))[0]
      if (selected) await selectSession(selected)
    } catch (error) {
      errorHandler(error)
    }
  }
  async function openDesigner() {
    const seq = ++workspaceSeq.current
    try {
      const opened = await window.prime.openDesigner()
      void window.prime.projects().then(setProjects).catch(errorHandler)
      if (seq !== workspaceSeq.current) return
      applyProjectSwitch(opened)
      void refreshLight().catch(errorHandler)
      void scheduleRefresh(false, true).catch(() => {})
      const [existing, saved] = await Promise.all([
        window.prime.call(opened.id, 'sessions') as Promise<Session[]>,
        window.prime.preferences()
      ])
      if (seq !== workspaceSeq.current || current.current.project?.id !== opened.id) return
      const selected =
        existing.find(
          (item) => item.id === (opened.currentSessionId || saved.activeSessions?.[opened.path])
        ) || [...existing].sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))[0]
      if (selected) await selectSession(selected)
    } catch (error) {
      errorHandler(error)
    }
  }
  // Creates the chat in the engine and swaps the placeholder the UI already
  // shows for the real session. A chat the user discarded meanwhile is removed
  // again instead of appearing in the sidebar.
  async function materializeSession(
    project: Project,
    placeholder: Session
  ): Promise<Session | null> {
    try {
      const created = (await window.prime.call(project.id, 'createSession', {
        title: placeholder.title || translate(language.current, 'Новый чат')
      })) as Session
      if (discardedSessions.current.delete(placeholder.id)) {
        void window.prime
          .call(project.id, 'deleteSession', { sessionId: created.id })
          .catch(() => {})
        return null
      }
      // The list belongs to the open project, so a chat created for a project
      // the user has left meanwhile is not inserted into another project.
      if (current.current.project?.id === project.id)
        setSessions((items) =>
          upsertSession(
            items.filter((item) => item.id !== placeholder.id),
            created
          )
        )
      const pendingOrch = pendingOrchestrator.current.get(placeholder.id)
      const effectiveDraftOrch = pendingOrch !== undefined ? pendingOrch : draftOrchestrator
      const pendingGd = pendingGameDev.current.get(placeholder.id)
      const effectiveDraftGameDev = pendingGd !== undefined ? pendingGd : draftGameDev
      const pendingSv = pendingStrictVerify.current.get(placeholder.id)
      const effectiveDraftStrictVerify = pendingSv !== undefined ? pendingSv : draftStrictVerify
      if (effectiveDraftOrch !== null && current.current.project?.id === project.id) {
        const nextSessionOrch = {
          ...(configRef.current?.session_orchestrator || {}),
          [created.id]: effectiveDraftOrch
        }
        configRef.current = {
          ...configRef.current,
          session_orchestrator: nextSessionOrch
        }
        setConfig((currentConfig) => ({
          ...currentConfig,
          session_orchestrator: {
            ...(currentConfig?.session_orchestrator || {}),
            [created.id]: effectiveDraftOrch
          }
        }))
      }
      if (effectiveDraftGameDev !== null && current.current.project?.id === project.id) {
        const nextSessionGameDev = {
          ...(configRef.current?.session_game_dev || {}),
          [created.id]: effectiveDraftGameDev
        }
        configRef.current = {
          ...configRef.current,
          session_game_dev: nextSessionGameDev
        }
        setConfig((currentConfig) => ({
          ...currentConfig,
          session_game_dev: {
            ...(currentConfig?.session_game_dev || {}),
            [created.id]: effectiveDraftGameDev
          }
        }))
      }
      if (effectiveDraftStrictVerify !== null && current.current.project?.id === project.id) {
        const nextSessionStrictVerify = {
          ...(configRef.current?.session_strict_verify || {}),
          [created.id]: effectiveDraftStrictVerify
        }
        configRef.current = {
          ...configRef.current,
          session_strict_verify: nextSessionStrictVerify
        }
        setConfig((currentConfig) => ({
          ...currentConfig,
          session_strict_verify: {
            ...(currentConfig?.session_strict_verify || {}),
            [created.id]: effectiveDraftStrictVerify
          }
        }))
      }
      if (current.current.session?.id === placeholder.id) {
        current.current = { project, session: created }
        setSession(created)
        history.select(created.id)
        void history.load(project.id, created.id, 'latest')
        void window.prime
          .call(project.id, 'currentSession', { sessionId: created.id })
          .catch(errorHandler)
        if (
          effectiveDraftOrch === null &&
          effectiveDraftGameDev === null &&
          effectiveDraftStrictVerify === null
        ) {
          void scheduleRefresh(false, false).catch(() => {})
        }
      }
      const reasoning = pendingReasoning.current.get(placeholder.id)
      void savePreferences({
        reasoningBySession: { [created.id]: reasoning || draftReasoningMode || reasoningFallback }
      }).catch(errorHandler)
      if (effectiveDraftOrch !== null) {
        await window.prime
          .call(project.id, 'orchestrator', {
            sessionId: created.id,
            enabled: effectiveDraftOrch
          })
          .catch(errorHandler)
      }
      if (effectiveDraftGameDev !== null) {
        await window.prime
          .call(project.id, 'gamedev', {
            sessionId: created.id,
            enabled: effectiveDraftGameDev
          })
          .catch(errorHandler)
      }
      if (effectiveDraftStrictVerify !== null) {
        await window.prime
          .call(project.id, 'strictVerify', {
            sessionId: created.id,
            enabled: effectiveDraftStrictVerify
          })
          .catch(errorHandler)
      }
      if (
        effectiveDraftOrch !== null ||
        effectiveDraftGameDev !== null ||
        effectiveDraftStrictVerify !== null
      ) {
        await scheduleRefresh(false, true).catch(() => {})
      }
      setDraftReasoningMode(null)
      setDraftOrchestrator(null)
      setDraftGameDev(null)
      setDraftStrictVerify(null)
      return created
    } catch (error) {
      setSessions((items) => items.filter((item) => item.id !== placeholder.id))
      if (current.current.session?.id === placeholder.id) {
        current.current = { project, session: null }
        setSession(null)
        history.reset()
      }
      errorHandler(error)
      return null
    }
  }
  // Shows the new chat at once and finishes the engine work in the background.
  function startSession(project: Project, placeholder: Session) {
    setSessions((items) => upsertSession(items, placeholder))
    setPermissions([])
    setQuestions([])
    showSession(project, placeholder)
    setDraftReasoningMode(null)
    setDraftOrchestrator(null)
    setDraftGameDev(null)
    setDraftStrictVerify(null)
    const task = materializeSession(project, placeholder)
    pendingSessions.current.set(placeholder.id, task)
    pendingProjects.current.set(placeholder.id, project.id)
    void task.finally(() => {
      pendingSessions.current.delete(placeholder.id)
      pendingProjects.current.delete(placeholder.id)
      pendingReasoning.current.delete(placeholder.id)
      pendingOrchestrator.current.delete(placeholder.id)
      pendingGameDev.current.delete(placeholder.id)
      pendingStrictVerify.current.delete(placeholder.id)
      discardedSessions.current.delete(placeholder.id)
    })
    return placeholder
  }
  // A personal chat needs the chats workspace, which may still be closed. The
  // chat appears as soon as the workspace answers; a prompt typed meanwhile
  // waits for it instead of being rejected.
  async function createPersonalChat(): Promise<Session | null> {
    const seq = ++workspaceSeq.current
    const opening = (async () => {
      const opened = await window.prime.openChat()
      void window.prime.projects().then(setProjects).catch(errorHandler)
      if (workspaceSeq.current !== seq) return null
      if (current.current.project?.id !== opened.id) await selectProject(opened)
      if (current.current.project?.id !== opened.id) return null
      return opened
    })()
    pendingChatOpen.current = opening
    try {
      const target = await opening
      if (!target || current.current.project?.id !== target.id) return null
      return startSession(
        target,
        newPendingSession(translate(language.current, 'Новый чат'))
      )
    } catch (error) {
      errorHandler(error)
      return null
    } finally {
      if (pendingChatOpen.current === opening) pendingChatOpen.current = null
    }
  }
  async function createDesignerChat(): Promise<Session | null> {
    const seq = ++workspaceSeq.current
    const opening = (async () => {
      const opened = await window.prime.openDesigner()
      void window.prime.projects().then(setProjects).catch(errorHandler)
      if (workspaceSeq.current !== seq) return null
      if (current.current.project?.id !== opened.id) await selectProject(opened)
      if (current.current.project?.id !== opened.id) return null
      return opened
    })()
    pendingChatOpen.current = opening
    try {
      const target = await opening
      if (!target || current.current.project?.id !== target.id) return null
      return startSession(
        target,
        newPendingSession(translate(language.current, 'Новый дизайн'))
      )
    } catch (error) {
      errorHandler(error)
      return null
    } finally {
      if (pendingChatOpen.current === opening) pendingChatOpen.current = null
    }
  }
  async function createSession() {
    const open = current.current.project
    if (open?.kind === 'designer') return createDesignerChat()
    const target = open ?? projects.find((item) => item.kind === 'chat') ?? null
    if (!target) return createPersonalChat()
    // A chat in a project that is not the open one still needs that project's
    // state, so the switch happens before the chat is shown.
    if (open?.id !== target.id) await selectProject(target)
    return startSession(target, newPendingSession(translate(language.current, 'Новый чат')))
  }
  async function send(prompt: string, attachmentIds: string[] = [], options: SendOptions = {}) {
    if (!prompt.trim()) return false
    await waitForProject()
    // A chat the user just asked for may still be materializing: wait for its
    // real session instead of sending into the placeholder id. The prompt stays
    // in the chat it was typed in even when the user switched meanwhile.
    const placeholder = current.current.session
    const placeholderProject = current.current.project
    let created: Session | null = null
    if (placeholder && isPendingSessionId(placeholder.id)) {
      created = (await pendingSessions.current.get(placeholder.id)?.catch(() => null)) ?? null
      if (!created) return false
    }
    const targetProject = created ? placeholderProject : current.current.project
    if (!targetProject) return false
    const targetSession = created ?? current.current.session
    const activeConfigSnapshot = configRef.current
    const usedModel =
      (targetSession && activeConfigSnapshot.session_models?.[targetSession.id]) ??
      activeConfigSnapshot.models?.large
    let selected: Session | null = targetSession
    try {
      const latestPreferences = await window.prime.preferences()
      setPreferences(latestPreferences)
      const fallbackReasoning = latestPreferences.lastReasoningMode || 'off'
      const reasoningMode = targetSession
        ? latestPreferences.reasoningBySession?.[targetSession.id] || fallbackReasoning
        : draftReasoningMode || fallbackReasoning
      const latestContext =
        latestPreferences.agentContexts?.[targetProject.path] ?? agentContext.context
      const preparedPrompt = await buildAgentPrompt(prompt, latestContext, (path) =>
        window.prime.readFile(targetProject.id, path)
      )
      if (!selected) {
        selected = await window.prime.call(targetProject.id, 'createSession', {
          title: translate(language.current, 'Новый чат')
        })
      }
      if (!selected) return false
      const activeSession = selected
      if (
        !targetSession &&
        current.current.project?.id === targetProject.id &&
        !current.current.session
      ) {
        setSessions((items) => upsertSession(items, activeSession))
        showSession(targetProject, activeSession)
        void window.prime
          .call(targetProject.id, 'currentSession', { sessionId: activeSession.id })
          .catch(errorHandler)
      }
      let effectiveDraftOrchestrator: boolean | null = null
      let effectiveDraftGameDev: boolean | null = null
      let effectiveDraftStrictVerify: boolean | null = null
      if (!targetSession) {
        await savePreferences({ reasoningBySession: { [activeSession.id]: reasoningMode } })
        setDraftReasoningMode(null)
        if (draftOrchestrator !== null) {
          effectiveDraftOrchestrator = draftOrchestrator
          if (current.current.project?.id === targetProject.id) {
            configRef.current = {
              ...configRef.current,
              session_orchestrator: {
                ...(configRef.current?.session_orchestrator || {}),
                [activeSession.id]: draftOrchestrator
              }
            }
            setConfig((currentConfig) => ({
              ...currentConfig,
              session_orchestrator: {
                ...(currentConfig?.session_orchestrator || {}),
                [activeSession.id]: draftOrchestrator
              }
            }))
          }
          await window.prime.call(targetProject.id, 'orchestrator', {
            sessionId: activeSession.id,
            enabled: draftOrchestrator
          })
          setDraftOrchestrator(null)
        }
        if (draftGameDev !== null) {
          effectiveDraftGameDev = draftGameDev
          if (current.current.project?.id === targetProject.id) {
            configRef.current = {
              ...configRef.current,
              session_game_dev: {
                ...(configRef.current?.session_game_dev || {}),
                [activeSession.id]: draftGameDev
              }
            }
            setConfig((currentConfig) => ({
              ...currentConfig,
              session_game_dev: {
                ...(currentConfig?.session_game_dev || {}),
                [activeSession.id]: draftGameDev
              }
            }))
          }
          await window.prime.call(targetProject.id, 'gamedev', {
            sessionId: activeSession.id,
            enabled: draftGameDev
          })
          setDraftGameDev(null)
        }
        if (draftStrictVerify !== null) {
          effectiveDraftStrictVerify = draftStrictVerify
          if (current.current.project?.id === targetProject.id) {
            configRef.current = {
              ...configRef.current,
              session_strict_verify: {
                ...(configRef.current?.session_strict_verify || {}),
                [activeSession.id]: draftStrictVerify
              }
            }
            setConfig((currentConfig) => ({
              ...currentConfig,
              session_strict_verify: {
                ...(currentConfig?.session_strict_verify || {}),
                [activeSession.id]: draftStrictVerify
              }
            }))
          }
          await window.prime.call(targetProject.id, 'strictVerify', {
            sessionId: activeSession.id,
            enabled: draftStrictVerify
          })
          setDraftStrictVerify(null)
        }
      }
      if (options.goal !== undefined)
        await window.prime.call(targetProject.id, 'setGoal', {
          sessionId: selected.id,
          text: options.goal
        })
      limitResume.clear(selected.id)
      const runId = crypto.randomUUID()
      await chatPermissions.prepareSession(targetProject.id, selected.id, chatPermissions.skip)
      if (history.getPage().has_after) await history.load(targetProject.id, selected.id, 'latest')
      if (
        current.current.project?.id === targetProject.id &&
        current.current.session?.id === selected.id
      ) {
        if (
          cancelingSessionRef.current?.projectId === targetProject.id &&
          cancelingSessionRef.current?.sessionId === selected.id
        ) {
          cancelingSessionRef.current = null
          setCancelingSession(null)
        }
        setObservedBusy(null)
        setBusy(true)
      }
      if (prompt.startsWith('!') && targetProject.kind !== 'designer')
        setPendingShell({ projectId: targetProject.id, sessionId: selected.id })
      if (prompt.startsWith('!') && targetProject.kind !== 'designer')
        await window.prime.call(targetProject.id, 'shell', {
          sessionId: selected.id,
          command: prompt.slice(1).trim()
        })
      else {
        const targetMode =
          targetProject.kind === 'designer'
            ? 'designer'
            : latestPreferences.agentMode === 'plan'
              ? 'plan'
              : 'general'
        await window.prime
          .call(targetProject.id, 'mode', { mode: targetMode })
          .catch(() => {})
        const activeConfig = configRef.current
        const sessionOrchFlag = activeConfig?.session_orchestrator?.[selected.id]
        const effectiveOrchestratorEnabled =
          effectiveDraftOrchestrator !== null
            ? effectiveDraftOrchestrator
            : sessionOrchFlag !== undefined
              ? Boolean(sessionOrchFlag)
              : Boolean(activeConfig?.orchestrator?.enabled)
        const orchestratorActive = targetMode === 'general' && effectiveOrchestratorEnabled
        const effectiveGameDevEnabled =
          effectiveDraftGameDev !== null
            ? effectiveDraftGameDev
            : resolveGameDevEnabled(activeConfig, selected.id)
        const effectiveStrictVerifyEnabled =
          effectiveDraftStrictVerify !== null
            ? effectiveDraftStrictVerify
            : resolveStrictVerifyEnabled(activeConfig, selected.id)
        await window.prime.call(targetProject.id, 'send', {
          sessionId: selected.id,
          runId,
          prompt: preparedPrompt,
          ...(orchestratorActive ? {} : { reasoningMode }),
          ...(targetProject.kind !== 'designer'
            ? { gameDev: effectiveGameDevEnabled, strictVerify: effectiveStrictVerifyEnabled }
            : {}),
          attachmentIds
        })
        if (usedModel?.provider && usedModel?.model) {
          try {
            const latest = await window.prime.preferences()
            await savePreferences({
              recentModels: recordRecentModel(latest.recentModels, usedModel)
            })
          } catch (error) {
            errorHandler(error)
          }
        }
      }
      if (
        effectiveDraftOrchestrator !== null ||
        effectiveDraftGameDev !== null ||
        effectiveDraftStrictVerify !== null
      ) {
        void scheduleRefresh(false, true).catch(errorHandler)
      } else {
        void refreshLight().catch(errorHandler)
      }
      return true
    } catch (error) {
      if (
        current.current.project?.id === targetProject.id &&
        (!selected || current.current.session?.id === selected.id)
      ) {
        setBusy(false)
        setObservedBusy(null)
      }
      if (selected && isPrimeLimitError(String(error))) limitResume.pause(targetProject.id, selected.id)
      else errorHandler(error)
      void refreshLight().catch(() => {})
      return false
    } finally {
      if (prompt.startsWith('!')) setPendingShell(null)
    }
  }
  async function implementDesign(
    target: { path?: string; project?: Project },
    design: DesignPayload
  ): Promise<boolean> {
    let attachmentIds: string[] = []
    try {
      let targetProject: Project | null = null
      if (target.project) {
        if (!isRegularProject(target.project)) return false
        targetProject = target.project
        if (current.current.project?.id !== targetProject.id) {
          await selectProject(targetProject)
        }
      } else if (target.path) {
        const existing = projects.find((item) => item.path === target.path)
        if (existing) {
          if (!isRegularProject(existing)) return false
          targetProject = existing
          if (current.current.project?.id !== targetProject.id) {
            await selectProject(targetProject)
          }
        } else {
          setLoading(true)
          try {
            const opened = await window.prime.openProject(target.path)
            if (!isRegularProject(opened)) return false
            targetProject = opened
            void window.prime.projects().then(setProjects).catch(errorHandler)
            void window.prime.preferences().then(setPreferences).catch(errorHandler)
            await selectProject(opened)
          } finally {
            setLoading(false)
          }
        }
      }
      if (!targetProject || !isRegularProject(targetProject)) return false

      const sessionTitleText =
        design.title.trim() || translate(language.current, 'Реализация дизайна')
      const createdSession = (await window.prime.call(targetProject.id, 'createSession', {
        title: sessionTitleText
      })) as Session | null
      if (!createdSession) return false

      setSessions((items) => upsertSession(items, createdSession))
      showSession(targetProject, createdSession)
      void window.prime
        .call(targetProject.id, 'currentSession', { sessionId: createdSession.id })
        .catch(errorHandler)

      if (design.images.length > 0) {
        const uploads = design.images
          .filter(isSupportedUploadImage)
          .slice(0, 10)
          .map((image) => ({
            name: image.name,
            data: base64ToUint8Array(image.base64)
          }))
          .filter((upload) => upload.data.length > 0)
        if (uploads.length > 0) {
          const imported = await window.prime.importImages(uploads)
          attachmentIds = imported.map((item) => item.id)
        }
      }

      const latestPreferences = await window.prime.preferences()
      if (latestPreferences.agentMode && latestPreferences.agentMode !== 'general') {
        await savePreferences({ agentMode: 'general' })
      }
      await window.prime.call(targetProject.id, 'mode', { mode: 'general' }).catch(() => {})

      const prompt = buildDesignImplementationPrompt(design)
      return await send(prompt, attachmentIds)
    } catch (error) {
      errorHandler(error)
      return false
    } finally {
      if (attachmentIds.length > 0) {
        void window.prime.releaseAttachments(attachmentIds).catch(() => {})
      }
    }
  }
  // Stops the run of the chat the user is looking at. A chat that is still a
  // placeholder has no engine id yet, so the cancel waits for the session the
  // engine is creating instead of being dropped, which is why Stop used to do
  // nothing in a chat whose first message was still being sent.
  async function cancelRun() {
    const project = current.current.project
    const session = current.current.session
    if (!project || !session) return false
    let sessionId = session.id
    const initialTarget = { projectId: project.id, sessionId }
    cancelingSessionRef.current = initialTarget
    setCancelingSession(initialTarget)
    try {
      if (isPendingSessionId(sessionId)) {
        const created = (await pendingSessions.current.get(sessionId)?.catch(() => null)) ?? null
        if (!created) {
          if (
            cancelingSessionRef.current?.projectId === project.id &&
            cancelingSessionRef.current?.sessionId === initialTarget.sessionId
          ) {
            cancelingSessionRef.current = null
            setCancelingSession(null)
          }
          return false
        }
        sessionId = created.id
        const resolvedTarget = { projectId: project.id, sessionId }
        cancelingSessionRef.current = resolvedTarget
        setCancelingSession(resolvedTarget)
      }
      await window.prime.call(project.id, 'cancel', { sessionId })
      await refresh()
      return true
    } catch (error) {
      if (
        cancelingSessionRef.current?.projectId === project.id &&
        cancelingSessionRef.current?.sessionId === sessionId
      ) {
        cancelingSessionRef.current = null
        setCancelingSession(null)
      }
      throw error
    }
  }
  async function savePreferences(patch: Partial<Preferences>) {
    const sequence = ++preferenceWrite.current
    setPreferences((current) => ({
      ...current,
      ...patch,
      drafts: { ...current.drafts, ...patch.drafts },
      skipBySession: { ...current.skipBySession, ...patch.skipBySession },
      reasoningBySession: { ...current.reasoningBySession, ...patch.reasoningBySession },
      agentContexts: { ...current.agentContexts, ...patch.agentContexts }
    }))
    try {
      const saved = await window.prime.preferences(patch)
      if (sequence === preferenceWrite.current) setPreferences(saved)
    } catch (error) {
      if (sequence === preferenceWrite.current) setPreferences(await window.prime.preferences())
      throw error
    }
  }
  const agentContext = useAgentContext(project, preferences, savePreferences, errorHandler)
  const chatPermissions = useChatPermissions({
    projectId: project?.id,
    sessionId: session && !isPendingSessionId(session.id) ? session.id : undefined,
    preferences,
    savePreferences,
    onError: errorHandler
  })
  const reasoningFallback = preferences.lastReasoningMode || 'off'
  const reasoningMode =
    session && !isPendingSessionId(session.id)
      ? preferences.reasoningBySession?.[session.id] || reasoningFallback
      : draftReasoningMode || reasoningFallback
  async function setReasoningMode(mode: ChatReasoningMode) {
    const selected = current.current.session
    const materialized = selected && !isPendingSessionId(selected.id) ? selected : null
    if (!materialized) {
      // The chat may still be materializing, so the choice is remembered for
      // the session the engine is about to create.
      if (selected) pendingReasoning.current.set(selected.id, mode)
      setDraftReasoningMode(mode)
    }
    await savePreferences({
      lastReasoningMode: mode,
      ...(materialized ? { reasoningBySession: { [materialized.id]: mode } } : {})
    })
  }
  const realSessionIdForOrch = session && !isPendingSessionId(session.id) ? session.id : undefined
  const sessionOrchestratorFlag = realSessionIdForOrch
    ? config?.session_orchestrator?.[realSessionIdForOrch]
    : undefined
  const orchestratorEnabled = realSessionIdForOrch
    ? sessionOrchestratorFlag !== undefined
      ? Boolean(sessionOrchestratorFlag)
      : Boolean(config?.orchestrator?.enabled)
    : draftOrchestrator !== null
      ? draftOrchestrator
      : Boolean(config?.orchestrator?.enabled)
  async function setOrchestrator(patch: OrchestratorPatch) {
    const selected = current.current.session
    const materialized = selected && !isPendingSessionId(selected.id) ? selected : null
    if (patch.enabled !== undefined && !materialized) {
      if (selected) pendingOrchestrator.current.set(selected.id, patch.enabled)
      setDraftOrchestrator(patch.enabled)
    }
    const needsBackendCall =
      Boolean(materialized) ||
      patch.defaultEnabled !== undefined ||
      patch.planner !== undefined ||
      patch.executor !== undefined ||
      patch.verifier !== undefined ||
      patch.finalReview !== undefined ||
      patch.reviewPolicy !== undefined ||
      patch.executionMode !== undefined ||
      patch.worktreeIsolation !== undefined ||
      patch.zeroTokenParking !== undefined ||
      patch.checkpointsEnabled !== undefined ||
      patch.scope !== undefined
    if (needsBackendCall) {
      const previousConfig = configRef.current
      const prevOrch = previousConfig?.orchestrator || { enabled: false, final_review: true }
      const nextOrch = { ...prevOrch }
      const nextSessionOrch = { ...(previousConfig?.session_orchestrator || {}) }
      if (patch.defaultEnabled !== undefined) {
        nextOrch.enabled = patch.defaultEnabled
      }
      if (patch.enabled !== undefined) {
        if (materialized) {
          nextSessionOrch[materialized.id] = patch.enabled
        } else {
          nextOrch.enabled = patch.enabled
        }
      }
      if (patch.planner) {
        if (!patch.planner.provider && !patch.planner.model) delete nextOrch.planner
        else nextOrch.planner = patch.planner
      }
      if (patch.executor) {
        if (!patch.executor.provider && !patch.executor.model) delete nextOrch.executor
        else nextOrch.executor = patch.executor
      }
      if (patch.verifier) {
        if (!patch.verifier.provider && !patch.verifier.model) delete nextOrch.verifier
        else nextOrch.verifier = patch.verifier
      }
      if (patch.finalReview !== undefined) nextOrch.final_review = patch.finalReview
      if (patch.reviewPolicy !== undefined) nextOrch.review_policy = patch.reviewPolicy
      if (patch.executionMode !== undefined) nextOrch.execution_mode = patch.executionMode
      if (patch.worktreeIsolation !== undefined) nextOrch.worktree_isolation = patch.worktreeIsolation
      if (patch.zeroTokenParking !== undefined) nextOrch.zero_token_parking = patch.zeroTokenParking
      if (patch.checkpointsEnabled !== undefined) nextOrch.checkpoints_enabled = patch.checkpointsEnabled
      const optimisticConfig: WorkspaceConfig = {
        ...previousConfig,
        orchestrator: nextOrch,
        session_orchestrator: nextSessionOrch
      }
      configRef.current = optimisticConfig
      setConfig(optimisticConfig)
      const useGlobalDefault = patch.defaultEnabled !== undefined
      try {
        await call('orchestrator', {
          ...(!useGlobalDefault && materialized && patch.enabled !== undefined
            ? { sessionId: materialized.id }
            : {}),
          ...(useGlobalDefault
            ? { enabled: patch.defaultEnabled }
            : materialized && patch.enabled !== undefined
              ? { enabled: patch.enabled }
              : !materialized && patch.scope !== undefined && patch.enabled !== undefined
                ? { enabled: patch.enabled }
                : {}),
          ...(patch.planner ? { planner: patch.planner } : {}),
          ...(patch.executor ? { executor: patch.executor } : {}),
          ...(patch.verifier ? { verifier: patch.verifier } : {}),
          ...(patch.finalReview !== undefined ? { finalReview: patch.finalReview } : {}),
          ...(patch.reviewPolicy !== undefined ? { review_policy: patch.reviewPolicy } : {}),
          ...(patch.executionMode !== undefined ? { execution_mode: patch.executionMode } : {}),
          ...(patch.worktreeIsolation !== undefined
            ? { worktree_isolation: patch.worktreeIsolation }
            : {}),
          ...(patch.zeroTokenParking !== undefined
            ? { zero_token_parking: patch.zeroTokenParking }
            : {}),
          ...(patch.checkpointsEnabled !== undefined
            ? { checkpoints_enabled: patch.checkpointsEnabled }
            : {}),
          ...(patch.scope !== undefined ? { scope: patch.scope } : {})
        })
        await scheduleRefresh(false, true)
      } catch (error) {
        configRef.current = previousConfig
        setConfig(previousConfig)
        throw error
      }
    }
  }
  const realSessionIdForGameDev =
    session && !isPendingSessionId(session.id) ? session.id : undefined
  const gameDevEnabled = resolveGameDevEnabled(config, realSessionIdForGameDev, draftGameDev)
  const strictVerifyEnabled = resolveStrictVerifyEnabled(
    config,
    realSessionIdForGameDev,
    draftStrictVerify
  )
  async function setGameDev(enabled: boolean) {
    const selected = current.current.session
    const materialized = selected && !isPendingSessionId(selected.id) ? selected : null
    if (!materialized) {
      if (selected) pendingGameDev.current.set(selected.id, enabled)
      setDraftGameDev(enabled)
      return
    }
    const previousConfig = configRef.current
    const optimisticConfig: WorkspaceConfig = {
      ...previousConfig,
      session_game_dev: {
        ...(previousConfig?.session_game_dev || {}),
        [materialized.id]: enabled
      }
    }
    configRef.current = optimisticConfig
    setConfig(optimisticConfig)
    try {
      await call('gamedev', {
        scope: 0,
        sessionId: materialized.id,
        enabled
      })
      await scheduleRefresh(false, true)
    } catch (error) {
      configRef.current = previousConfig
      setConfig(previousConfig)
      throw error
    }
  }
  async function setStrictVerify(enabled: boolean) {
    const selected = current.current.session
    const materialized = selected && !isPendingSessionId(selected.id) ? selected : null
    if (!materialized) {
      if (selected) pendingStrictVerify.current.set(selected.id, enabled)
      setDraftStrictVerify(enabled)
      return
    }
    const previousConfig = configRef.current
    const optimisticConfig: WorkspaceConfig = {
      ...previousConfig,
      session_strict_verify: {
        ...(previousConfig?.session_strict_verify || {}),
        [materialized.id]: enabled
      }
    }
    configRef.current = optimisticConfig
    setConfig(optimisticConfig)
    try {
      await call('strictVerify', {
        scope: 0,
        sessionId: materialized.id,
        enabled
      })
      await scheduleRefresh(false, true)
    } catch (error) {
      configRef.current = previousConfig
      setConfig(previousConfig)
      throw error
    }
  }
  async function deleteSession(id: string, projectId: string) {
    if (isPendingSessionId(id)) {
      // The engine has not created this chat yet; the background creation
      // removes the session it makes instead of showing it. Forgetting the
      // placeholder keeps a refresh from putting its row back.
      discardedSessions.current.add(id)
      pendingSessions.current.delete(id)
      pendingProjects.current.delete(id)
    } else if (projectId === current.current.project?.id) {
      await call('deleteSession', { sessionId: id })
    } else {
      await window.prime.call(projectId, 'deleteSession', { sessionId: id })
    }
    if (projectId !== current.current.project?.id) return
    history.delete(id)
    setSessions((items) => items.filter((item) => item.id !== id))
    if (current.current.session?.id === id) {
      current.current.session = null
      setSession(null)
      history.reset()
      setBusy(false)
      setQueue([])
    }
    void refreshLight().catch(errorHandler)
  }
  useEffect(() => {
    if (info.runtime !== 'ready' || !accountLoaded || !account.signedIn || startupReady)
      return
    void restoreWorkspaceRef.current?.().catch(errorHandler)
  }, [info.runtime, accountLoaded, account.signedIn, startupReady, errorHandler])
  useEffect(() => {
    if (info.runtime !== 'ready' || !accountLoaded || account.signedIn) return
    let active = true
    let inFlight = false
    const poll = () => {
      if (inFlight || document.hidden) return
      inFlight = true
      void window.prime
        .account('status')
        .then((next) => {
          if (active) setAccount(next)
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false
        })
    }
    const timer = setInterval(poll, 1000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [info.runtime, accountLoaded, account.signedIn])
  const loginAccount = useCallback(async () => {
    setAccount((current) => ({ ...current, checking: true, error: '', networkError: false }))
    try {
      const next = await window.prime.account('login')
      setAccount(next)
      return next
    } catch (err) {
      setAccount((current) => ({
        ...current,
        checking: false,
        waiting: false,
        error: cleanHostError(err)
      }))
      return null
    }
  }, [])
  const refreshPrimeLimits = useCallback(async (force = true): Promise<PrimeAILimits | null> => {
    if (!accountSignedInRef.current) {
      limitsSeqRef.current++
      limitsStore.set(null)
      return null
    }
    if (!force && limitsRequestRef.current) return limitsRequestRef.current
    const seq = ++limitsSeqRef.current
    const action = force ? 'refreshLimits' : 'limits'
    const task = window.prime
      .account(action)
      .then((next) => {
        if (!accountSignedInRef.current) {
          limitsStore.set(null)
          return null
        }
        if (seq === limitsSeqRef.current) {
          limitsStore.set(mergePrimeLimits(limitsStore.getSnapshot(), next))
        }
        return next
      })
      .catch((err) => {
        if (!accountSignedInRef.current) {
          limitsStore.set(null)
          return null
        }
        const message = cleanHostError(err)
        if (seq === limitsSeqRef.current) {
          const previous = limitsStore.getSnapshot()
          if (force || !hasPrimeLimitWindows(previous)) {
            limitsStore.set({
              ...(previous ?? { available: false, cacheWeightPercent: 0 }),
              error: message
            })
          }
        }
        return null
      })
      .finally(() => {
        if (limitsRequestRef.current === task) limitsRequestRef.current = null
      })
    limitsRequestRef.current = task
    return task
  }, [])
  useEffect(() => {
    if (info.runtime !== 'ready' || !account.signedIn || account.offline) {
      if (!account.signedIn) {
        limitsSeqRef.current++
        limitsStore.set(null)
      }
      return
    }
    void refreshPrimeLimits(false)
    const timer = setInterval(() => {
      if (document.hidden) return
      void refreshPrimeLimits(false)
    }, 60000)
    return () => clearInterval(timer)
  }, [info.runtime, account.signedIn, account.offline, refreshPrimeLimits])
  const logoutAccount = useCallback(async () => {
    const next = await window.prime.account('logout')
    limitsSeqRef.current++
    setAccount(next)
    limitsStore.set(null)
    setAccountLoaded(true)
    return next
  }, [])
  const retryAccountRestore = useCallback(async () => {
    setAccount((current) => ({ ...current, checking: true, error: '' }))
    try {
      const next = await window.prime.account('restore')
      setAccount(next)
      setAccountLoaded(true)
      return next
    } catch (err) {
      setAccount((current) => ({
        ...current,
        checking: false,
        error: cleanHostError(err)
      }))
      return null
    }
  }, [])
  useEffect(() => {
    if (
      info.runtime !== 'ready' ||
      !accountLoaded ||
      !account.networkError ||
      !account.hasStoredSession ||
      account.waiting
    )
      return
    const triggerRetry = () => {
      if (document.hidden) return
      void retryAccountRestore()
    }
    window.addEventListener('online', triggerRetry)
    const timer = setInterval(triggerRetry, account.signedIn ? 30000 : 8000)
    return () => {
      window.removeEventListener('online', triggerRetry)
      clearInterval(timer)
    }
  }, [
    info.runtime,
    accountLoaded,
    account.signedIn,
    account.networkError,
    account.hasStoredSession,
    account.waiting,
    retryAccountRestore
  ])
  const isWorkspaceBusy =
    (observedBusy &&
    observedBusy.projectId === project?.id &&
    observedBusy.sessionId === session?.id
      ? observedBusy.busy
      : busy) ||
    Boolean(
      pendingShell &&
      pendingShell.projectId === project?.id &&
      (!session || session.id === pendingShell.sessionId)
    )
  const limitResume = useLimitResume(
    account,
    projects,
    project,
    realSessionIdForOrch,
    limitsStore,
    preferences,
    refreshPrimeLimits,
    errorHandler,
    setProjects
  )
  const prevBusyRef = useRef(isWorkspaceBusy)
  useEffect(() => {
    const wasBusy = prevBusyRef.current
    prevBusyRef.current = isWorkspaceBusy
    if (wasBusy && !isWorkspaceBusy && info.runtime === 'ready' && account.signedIn) {
      void refreshPrimeLimits(true)
    }
  }, [isWorkspaceBusy, info.runtime, account.signedIn, refreshPrimeLimits])
  return {
    account,
    accountLoaded,
    limitsStore,
    limitResume,
    refreshPrimeLimits,
    loginAccount,
    logoutAccount,
    retryAccountRestore,
    retrying: Boolean(retryNotice && retryNotice.sessionId === session?.id),
    agentContext: agentContext.context,
    updateAgentContext: agentContext.updateContext,
    info,
    startupReady,
    preferences,
    savePreferences,
    skipPermissions: chatPermissions.skip,
    setPermissionMode: chatPermissions.setSkip,
    reasoningMode,
    setReasoningMode,
    orchestratorEnabled,
    setOrchestrator,
    gameDevEnabled,
    setGameDev,
    strictVerifyEnabled,
    setStrictVerify,
    projects,
    project,
    sessions,
    session,
    get messages() {
      return history.getPage().messages
    },
    history,
    loadHistory: (direction: 'before' | 'after' | 'latest') => {
      const { project, session } = current.current
      return project && session
        ? history.load(project.id, session.id, direction)
        : Promise.resolve()
    },
    searchMessages: useCallback(
      (query: string) => {
        const id = current.current.session?.id
        return id && !isPendingSessionId(id)
          ? call('messageSearch', { sessionId: id, query })
          : Promise.resolve({ matches: [] as string[], total: 0 })
      },
      [call]
    ),
    revealMessage: useCallback(
      (id: string) => {
        const { project, session } = current.current
        return project && session ? history.reveal(project.id, session.id, id) : Promise.resolve()
      },
      [history.reveal]
    ),
    messagesReady:
      !session || isPendingSessionId(session.id) || messagesSessionId === session.id,
    permissions,
    questions,
    config,
    agent,
    resources,
    queue,
    refreshQueue,
    error,
    setError,
    errorHandler,
    loading,
    busy: isWorkspaceBusy,
    canceling: Boolean(
      isWorkspaceBusy &&
        cancelingSession &&
        cancelingSession.projectId === project?.id &&
        cancelingSession.sessionId === session?.id
    ),
    activeSessionId:
      session?.id ||
      (pendingShell?.projectId === project?.id ? pendingShell?.sessionId : undefined),
    setBusy,
    call,
    refresh,
    openChat,
    openPersonalSession,
    newPersonalChat: createPersonalChat,
    openDesigner,
    newDesignerChat: createDesignerChat,
    implementDesign,
    openProject,
    projectCreationOpen,
    closeProjectCreation: () => setProjectCreationOpen(false),
    openFolder: async () => { await openWorkspace(() => window.prime.openProject()) },
    createProject: async (name: string) => {
      const created = await window.prime.createProject(name)
      await openWorkspace(async () => created)
    },
    openProjectSession,
    openProjectNewChat,
    openRemote,
    selectProject,
    deleteProject,
    selectSession,
    openSession,
    createSession,
    deleteSession,
    send,
    cancelRun
  }
}
export type Workspace = ReturnType<typeof useWorkspace>
export type SendOptions = { goal?: string }
export type OrchestratorPatch = {
  enabled?: boolean
  defaultEnabled?: boolean
  planner?: OrchestratorRoleConfig
  executor?: OrchestratorRoleConfig
  verifier?: OrchestratorRoleConfig
  finalReview?: boolean
  reviewPolicy?: 'request_review' | 'agent_decides' | 'always_proceed'
  executionMode?: 'planning' | 'fast'
  worktreeIsolation?: boolean
  zeroTokenParking?: boolean
  checkpointsEnabled?: boolean
  scope?: number
}
