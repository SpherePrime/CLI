import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { LimitsStore } from '../auth/limitsStore'
import type {
  AccountState,
  Preferences,
  PrimeAILimits,
  Project,
  Session
} from '../../../../shared/contracts'
import { resolveGameDevEnabled } from './gamedev'
import { resolveStrictVerifyEnabled } from './strictVerify'
import { translate } from '../../../../shared/localization'
import { blockedWindows, isLimitExhausted } from '../auth/primeLimitsFormat'
import { canResume, resumeProject, resetDeadline } from './limitResume'
import type { MessagePage } from './messageWindow'

type ResumeJob = {
  path: string
  kind: Project['kind']
  sessionId: string
  lastMessage: string
  blocked: ReturnType<typeof blockedWindows>
  runId: string
  mode: string
}

async function lastMessage(projectId: string, sessionId: string) {
  const page: MessagePage = await window.prime.call(projectId, 'messagePage', {
    sessionId,
    limit: 1
  })
  return page.messages.at(-1)?.id
}

export function useLimitResume(
  account: AccountState,
  projects: Project[],
  project: Project | null,
  sessionId: string | undefined,
  limitsStore: LimitsStore,
  preferences: Preferences,
  refresh: () => Promise<PrimeAILimits | null>,
  onError: (error: unknown) => void,
  setProjects: (projects: Project[]) => void
) {
  const storage = `prime:limit-resume:v1:${account.email}`
  const online = account.signedIn && !account.offline && !!account.email
  const [jobs, setJobs] = useState<ResumeJob[]>([])
  const [paused, setPaused] = useState<string[]>([])
  const limits = useSyncExternalStore(
    limitsStore.subscribe,
    jobs.length || paused.length ? limitsStore.getSnapshot : limitsStore.getBlocked
  )
  const [saving, setSaving] = useState(false)
  const current = useRef({ storage, online, projects })
  current.current = { storage, online, projects }
  const deadline = useMemo(() => resetDeadline(limits, Date.now()), [limits])
  const read = useCallback(
    (): ResumeJob[] => JSON.parse(localStorage.getItem(storage) || '[]'),
    [storage]
  )
  const save = useCallback(
    (next: ResumeJob[]) => {
      if (next.length) localStorage.setItem(storage, JSON.stringify(next))
      else localStorage.removeItem(storage)
      if (current.current.storage === storage) setJobs(next)
    },
    [storage]
  )
  useEffect(() => {
    setJobs(read())
    setPaused([])
  }, [read])
  const pause = useCallback(
    (id: string) => {
      setPaused((ids) => (ids.includes(id) ? ids : [...ids, id]))
      void refresh()
    },
    [refresh]
  )
  const clear = useCallback(
    (id: string) => {
      setPaused((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : ids))
      const pending = read()
      if (pending.some((job) => job.sessionId === id))
        save(pending.filter((job) => job.sessionId !== id))
    },
    [read, save]
  )
  useEffect(() => {
    if (canResume(limits, []) && paused.length) setPaused([])
  }, [limits])
  const waiting = jobs.find(
    (job) =>
      job.sessionId === sessionId &&
      project &&
      job.path === project.path &&
      job.kind === project.kind
  )
  async function toggle() {
    if (!sessionId || !project || saving) return
    if (waiting) {
      save(read().filter((job) => job.runId !== waiting.runId))
      return
    }
    setSaving(true)
    try {
      const message = await lastMessage(project.id, sessionId)
      if (!message || current.current.storage !== storage) return
      const job = {
        path: project.path,
        kind: project.kind,
        sessionId,
        lastMessage: message,
        blocked: blockedWindows(limitsStore.getSnapshot()),
        runId: crypto.randomUUID(),
        mode: project.kind === 'designer' ? 'designer' : preferences.agentMode || 'general'
      }
      save([...read().filter((item) => item.sessionId !== sessionId), job])
    } catch (error) {
      onError(error)
    } finally {
      setSaving(false)
    }
  }
  useEffect(() => {
    if (!online || (!jobs.length && !paused.length && !isLimitExhausted(limits))) return
    const delay = deadline > Date.now() ? deadline - Date.now() + 250 : 30000
    const timer = setTimeout(() => void refresh(), Math.min(delay, 2147483647))
    return () => clearTimeout(timer)
  }, [online, deadline, jobs, paused, limits, refresh])
  const ready = projects.some((item) => item.connection === 'ready')
  const available = canResume(limits, [])
  useEffect(() => {
    if (!online || !jobs.length || !ready) return
    let stopped = false
    const active = (job: ResumeJob) =>
      !stopped &&
      current.current.online &&
      current.current.storage === storage &&
      read().some((item) => item.runId === job.runId)
    async function check() {
      const fresh = await refresh()
      for (const job of jobs) {
        if (!active(job) || !canResume(fresh, job.blocked)) continue
        const target = await resumeProject(job.path, job.kind, current.current.projects)
        if (!target || target.path !== job.path || target.connection !== 'ready' || !active(job))
          continue
        if (!current.current.projects.some((item) => item.id === target.id)) {
          setProjects(await window.prime.projects())
        }
        const { sessionId, runId } = job
        const sessions: Session[] = await window.prime.call(target.id, 'sessions')
        const chat = sessions.find((item) => item.id === sessionId)
        if (
          !chat ||
          chat.is_busy ||
          (await lastMessage(target.id, sessionId)) !== job.lastMessage
        ) {
          if (active(job)) clear(sessionId)
          continue
        }
        if (!active(job)) continue
        const [prefs, config] = await Promise.all([
          window.prime.preferences(),
          window.prime.call(target.id, 'config')
        ])
        if (!active(job)) continue
        const mode = target.kind === 'designer' ? 'designer' : prefs.agentMode || 'general'
        if (mode !== job.mode) {
          onError(
            new Error(
              translate(prefs.language, 'Режим агента изменился. Продолжите задачу вручную.')
            )
          )
          clear(sessionId)
          continue
        }
        await window.prime.call(target.id, 'mode', { mode })
        if (!active(job)) continue
        await window.prime.call(target.id, 'skip', {
          sessionId,
          skip: prefs.skipBySession?.[sessionId] ?? false
        })
        if (!active(job)) continue
        const orchestrated =
          mode === 'general' &&
          (config.session_orchestrator?.[sessionId] ?? config.orchestrator?.enabled)
        await window.prime.call(target.id, 'send', {
          sessionId,
          runId,
          reasoningMode: orchestrated
            ? undefined
            : prefs.reasoningBySession?.[sessionId] || prefs.lastReasoningMode || 'off',
          ...(target.kind === 'designer'
            ? {}
            : {
                gameDev: resolveGameDevEnabled(config, sessionId),
                strictVerify: resolveStrictVerifyEnabled(config, sessionId)
              }),
          prompt: translate(prefs.language, 'Продолжи прерванную задачу с места остановки.')
        })
        save(read().filter((item) => item.runId !== runId))
      }
    }
    let checking = false
    async function run() {
      if (checking) return
      checking = true
      try {
        await check()
      } catch (error) {
        onError(error)
      } finally {
        checking = false
      }
    }
    void run()
    const timer = setInterval(run, 60000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [online, jobs, ready, available, storage, clear, read, save, refresh, onError, setProjects])
  return {
    pause,
    clear,
    deadline,
    waiting: !!waiting,
    saving,
    toggle,
    online,
    exhausted: isLimitExhausted(limits),
    paused: !!sessionId && paused.includes(sessionId)
  }
}
