import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  BlackboardEntry,
  CreateCustomAgentInput,
  CreateWorkflowInput,
  CustomAgent,
  CustomAgentEvent,
  CustomAgentRun,
  CustomAgentsRequest,
  CustomWorkflow,
  GlobalMemoryDoc,
  ModelOption,
  ProbeResult,
  SwarmRequest,
  SwarmResult,
  UpdateCustomAgentPatch,
  UpdateWorkflowPatch
} from '../../../../shared/customAgents'
import { appendRunStep, mergeRunSnapshot, refreshRuns } from './liveRuns'
import type { DesktopEvent } from '../../../../shared/contracts'
import {
  callCustomAgentsDeduped,
  getCustomAgentsCache,
  updateCustomAgentsCache
} from './customAgentsCache'

const ACTIVE_WORKFLOW_STORAGE_KEY = 'prime.customAgents.activeWorkflow.v1'

function loadSavedActiveWorkflowId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(ACTIVE_WORKFLOW_STORAGE_KEY) || ''
    }
  } catch {}
  return ''
}

function persistActiveWorkflowId(id: string) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_WORKFLOW_STORAGE_KEY, id)
    }
  } catch {}
}

function extractCustomAgentEvent(event: DesktopEvent): CustomAgentEvent | null {
  if ('kind' in event && event.kind === 'customAgents') {
    return event.data
  }
  if ('type' in event && event.type === 'customAgents') {
    return (event.payload as CustomAgentEvent) || null
  }
  return null
}

function cleanError(error: unknown): string {
  return String((error as Error)?.message || error).replace(
    /^Error invoking remote method '[^']+': Error: /,
    ''
  )
}

function upsertRun(runs: CustomAgentRun[], next: CustomAgentRun): CustomAgentRun[] {
  const exists = runs.some((item) => item.id === next.id)
  const merged = exists
    ? runs.map((item) => (item.id === next.id ? mergeRunSnapshot(item, next) : item))
    : [next, ...runs]
  return [...merged].sort((a, b) => b.started_at - a.started_at)
}

function upsertWorkflow(
  workflows: CustomWorkflow[],
  next: CustomWorkflow
): CustomWorkflow[] {
  const exists = workflows.some((item) => item.id === next.id)
  return exists
    ? workflows.map((item) => (item.id === next.id ? next : item))
    : [...workflows, next]
}

export function useCustomAgents(options?: { enabled?: boolean; active?: boolean }) {
  const enabled = options?.enabled !== false
  const active = options?.active !== false
  const cached = getCustomAgentsCache()
  const [agents, setAgents] = useState<CustomAgent[]>(() => cached.agents)
  const [workflows, setWorkflows] = useState<CustomWorkflow[]>(() => cached.workflows)
  const [runs, setRuns] = useState<CustomAgentRun[]>(() => cached.runs)
  const [blackboard, setBlackboard] = useState<BlackboardEntry[]>(() => cached.blackboard)
  const [models, setModels] = useState<ModelOption[]>(() => cached.models)
  const [globalMemory, setGlobalMemory] = useState<GlobalMemoryDoc | null>(() => cached.globalMemory)
  const [activeWorkflowId, setActiveWorkflowIdState] = useState<string>(() =>
    loadSavedActiveWorkflowId()
  )
  const [selectedAgentId, setSelectedAgentId] = useState(() => cached.agents[0]?.id || '')
  const [selectedChainId, setSelectedChainId] = useState('')
  const [loading, setLoading] = useState(() => !cached.hydrated && enabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  const activeRef = useRef(active)
  activeRef.current = active
  const staleRef = useRef(false)
  const agentsRef = useRef(agents)
  agentsRef.current = agents
  const workflowsRef = useRef(workflows)
  workflowsRef.current = workflows
  const activeWorkflowIdRef = useRef(activeWorkflowId)
  activeWorkflowIdRef.current = activeWorkflowId

  const call = useCallback(async <T,>(request: CustomAgentsRequest): Promise<T> => {
    return (await window.prime.customAgents(request)) as T
  }, [])

  const setActiveWorkflowId = useCallback(
    (workflowId: string) => {
      setActiveWorkflowIdState(workflowId)
      persistActiveWorkflowId(workflowId)
    },
    []
  )

  const refresh = useCallback(async () => {
    setError('')
    try {
      const [agentsRes, workflowsRes, runsRes, boardRes, modelsRes, memoryRes] =
        await Promise.all([
          callCustomAgentsDeduped<{ agents?: CustomAgent[] }>('list', { action: 'list' }),
          callCustomAgentsDeduped<{ workflows?: CustomWorkflow[] }>('listWorkflows', {
            action: 'listWorkflows'
          }).catch(() => ({ workflows: [] as CustomWorkflow[] })),
          callCustomAgentsDeduped<{ runs?: CustomAgentRun[] }>('runs:100', {
            action: 'runs',
            limit: 100
          }),
          callCustomAgentsDeduped<{ entries?: BlackboardEntry[] }>('blackboard:100', {
            action: 'blackboard',
            limit: 100
          }),
          callCustomAgentsDeduped<{ models?: ModelOption[] }>('models', {
            action: 'models'
          }).catch(() => ({ models: [] })),
          callCustomAgentsDeduped<GlobalMemoryDoc>('getGlobalMemory', {
            action: 'getGlobalMemory'
          }).catch(() => null)
        ])
      const nextAgents = Array.isArray(agentsRes?.agents) ? agentsRes.agents : []
      const nextWorkflows = Array.isArray(workflowsRes?.workflows)
        ? workflowsRes.workflows
        : []
      const nextRuns = Array.isArray(runsRes?.runs) ? runsRes.runs : []
      const nextBoard = Array.isArray(boardRes?.entries) ? boardRes.entries : []
      const nextModels = Array.isArray(modelsRes?.models) ? modelsRes.models : []
      updateCustomAgentsCache({
        hydrated: true,
        agents: nextAgents,
        workflows: nextWorkflows,
        runs: nextRuns,
        blackboard: nextBoard,
        models: nextModels,
        globalMemory: memoryRes ?? getCustomAgentsCache().globalMemory
      })
      if (!mounted.current) return
      setAgents(nextAgents)
      setWorkflows(nextWorkflows)
      setRuns(current => refreshRuns(current, nextRuns))
      setBlackboard(nextBoard)
      setModels(nextModels)
      if (memoryRes) setGlobalMemory(memoryRes)

      const currentWorkflowId = activeWorkflowIdRef.current
      const validWorkflowId =
        currentWorkflowId && nextWorkflows.some((wf) => wf.id === currentWorkflowId)
          ? currentWorkflowId
          : nextWorkflows.find((wf) => wf.id === 'default')?.id ||
            nextWorkflows[0]?.id ||
            'default'
      setActiveWorkflowId(validWorkflowId)

      setSelectedAgentId((current) => {
        if (current && nextAgents.some((a) => a.id === current)) return current
        return nextAgents[0]?.id || ''
      })
    } catch (cause) {
      if (mounted.current) setError(cleanError(cause))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [call, setActiveWorkflowId])

  useEffect(() => {
    mounted.current = true
    if (!enabled) {
      return () => {
        mounted.current = false
      }
    }
    void refresh()
    const unsubscribe = window.prime.onEvent((event) => {
      const custom = extractCustomAgentEvent(event)
      if (!custom || !mounted.current) return
      if (!activeRef.current) {
        staleRef.current = true
        return
      }
      if (custom.type === 'agent.status' || custom.type === 'agent.created') {
        const updated = custom.payload as CustomAgent | undefined
        if (updated?.id) {
          setAgents((current) => {
            const exists = current.some((item) => item.id === updated.id)
            return exists
              ? current.map((item) => (item.id === updated.id ? updated : item))
              : [...current, updated]
          })
          setSelectedAgentId((current) => current || updated.id)
        }
        return
      }
      if (custom.type === 'workflow_updated') {
        const wf = (custom.workflow || custom.payload) as CustomWorkflow | undefined
        if (wf?.id) {
          setWorkflows((current) => upsertWorkflow(current, wf))
        }
        return
      }
      if (custom.type === 'workflow_deleted') {
        const deletedId =
          custom.workflow_id ||
          (custom.payload as { workflow_id?: string } | undefined)?.workflow_id ||
          ''
        if (deletedId) {
          const remaining = workflowsRef.current.filter((item) => item.id !== deletedId)
          setWorkflows((current) => current.filter((item) => item.id !== deletedId))
          if (activeWorkflowIdRef.current === deletedId) {
            const nextActive =
              remaining.find((item) => item.id === 'default')?.id ||
              remaining[0]?.id ||
              'default'
            setActiveWorkflowId(nextActive)
            setSelectedChainId('')
          }
          void call<{ agents?: CustomAgent[] }>({ action: 'list' })
            .then((res) => {
              if (mounted.current && Array.isArray(res?.agents)) {
                setAgents(res.agents)
              }
            })
            .catch(() => {})
        }
        return
      }
      if (custom.type === 'run.step' && custom.run_id) {
        const step = custom.payload
        if (step) {
          setRuns((current) =>
            current.map((run) =>
              run.id === custom.run_id ? appendRunStep(run, step) : run
            )
          )
        }
        return
      }
      if (
        [
          'run.started',
          'run.running',
          'run.verifying',
          'run.rework',
          'run.passed',
          'run.failed',
          'run.skipped',
          'run.cancelled'
        ].includes(custom.type)
      ) {
        const runPayload = custom.payload as CustomAgentRun | undefined
        if (runPayload?.id) {
          setRuns((current) => upsertRun(current, runPayload))
          if (
            custom.type === 'run.started' &&
            runPayload.chain_id &&
            runPayload.trigger_reason?.startsWith('workflow:')
          ) {
            setSelectedChainId(runPayload.chain_id)
          }
        }
        return
      }
      if (custom.type === 'blackboard.posted') {
        const entry = custom.payload as BlackboardEntry | undefined
        if (entry?.id) {
          setBlackboard((current) => [
            entry,
            ...current.filter((item) => item.id !== entry.id)
          ])
        }
        return
      }
      if (custom.type.startsWith('swarm.') || custom.type === 'chain.handoff_failed') {
        void Promise.all([
          call<{ runs?: CustomAgentRun[] }>({ action: 'runs', limit: 100 }),
          call<{ entries?: BlackboardEntry[] }>({ action: 'blackboard', limit: 100 })
        ])
          .then(([runsRes, boardRes]) => {
            if (!mounted.current) return
            if (Array.isArray(runsRes?.runs)) setRuns(current => refreshRuns(current, runsRes.runs!))
            if (Array.isArray(boardRes?.entries)) setBlackboard(boardRes.entries)
          })
          .catch(() => {})
      }
    })
    return () => {
      mounted.current = false
      unsubscribe()
    }
  }, [call, enabled, refresh, setActiveWorkflowId])

  useEffect(() => {
    if (!enabled || !active || !staleRef.current) return
    staleRef.current = false
    void refresh()
  }, [active, enabled, refresh])

  const activeWorkflow = useMemo(
    () =>
      workflows.find((item) => item.id === activeWorkflowId) ||
      workflows[0] ||
      null,
    [workflows, activeWorkflowId]
  )

  useEffect(() => {
    if (!activeWorkflow) return
    const primary = agents.filter(
      (item) => (item.workflow_id || 'default') === activeWorkflow.id
    )
    const allowedIds = new Set(primary.map((item) => item.id))
    for (const item of primary) {
      if (item.next_agent_id) allowedIds.add(item.next_agent_id)
      if (item.verifier_agent_id) allowedIds.add(item.verifier_agent_id)
    }
    if (selectedAgentId && allowedIds.has(selectedAgentId)) return
    if (primary.length === 0) {
      if (selectedAgentId) setSelectedAgentId('')
      return
    }
    const entry =
      (activeWorkflow.entry_agent_id &&
        primary.find((item) => item.id === activeWorkflow.entry_agent_id)) ||
      primary[0]
    if (entry) setSelectedAgentId(entry.id)
  }, [activeWorkflow, agents, selectedAgentId])

  const createAgent = useCallback(
    async (input: CreateCustomAgentInput) => {
      setBusy(true)
      setError('')
      try {
        const created = await call<CustomAgent>({ action: 'create', input })
        if (!mounted.current) return created
        setAgents((current) => [...current.filter((a) => a.id !== created.id), created])
        setSelectedAgentId(created.id)
        return created
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call]
  )

  const updateAgent = useCallback(
    async (agentId: string, patch: UpdateCustomAgentPatch) => {
      setBusy(true)
      setError('')
      try {
        const updated = await call<CustomAgent>({ action: 'update', agentId, patch })
        if (!mounted.current) return updated
        setAgents((current) => current.map((a) => (a.id === updated.id ? updated : a)))
        return updated
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call]
  )

  const deleteAgent = useCallback(
    async (agentId: string) => {
      setBusy(true)
      setError('')
      try {
        const res = await call<{ deleted: boolean }>({ action: 'delete', agentId })
        if (!mounted.current) return res
        const remaining = agentsRef.current.filter((a) => a.id !== agentId)
        setAgents((current) => current.filter((a) => a.id !== agentId))
        setSelectedAgentId((selected) =>
          selected === agentId ? remaining[0]?.id || '' : selected
        )
        return res
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call]
  )

  const createWorkflow = useCallback(
    async (input: CreateWorkflowInput) => {
      setBusy(true)
      setError('')
      try {
        const created = await call<CustomWorkflow>({ action: 'createWorkflow', input })
        if (!mounted.current) return created
        setWorkflows((current) => upsertWorkflow(current, created))
        setActiveWorkflowId(created.id)
        return created
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call, setActiveWorkflowId]
  )

  const updateWorkflow = useCallback(
    async (workflowId: string, patch: UpdateWorkflowPatch) => {
      setError('')
      try {
        const updated = await call<CustomWorkflow>({
          action: 'updateWorkflow',
          workflowId,
          patch
        })
        if (!mounted.current) return updated
        setWorkflows((current) => upsertWorkflow(current, updated))
        return updated
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      }
    },
    [call]
  )

  const deleteWorkflow = useCallback(
    async (workflowId: string, deleteAgents = false) => {
      setBusy(true)
      setError('')
      try {
        const res = await call<{ deleted: boolean }>({
          action: 'deleteWorkflow',
          workflowId,
          deleteAgents
        })
        if (!mounted.current) return res
        const remaining = workflowsRef.current.filter((item) => item.id !== workflowId)
        setWorkflows((current) => current.filter((item) => item.id !== workflowId))
        if (activeWorkflowIdRef.current === workflowId) {
          const nextId =
            remaining.find((item) => item.id === 'default')?.id ||
            remaining[0]?.id ||
            'default'
          setActiveWorkflowId(nextId)
        }
        if (deleteAgents) {
          setAgents((current) =>
            current.filter((a) => (a.workflow_id || 'default') !== workflowId)
          )
        } else {
          setAgents((current) =>
            current.map((a) =>
              (a.workflow_id || 'default') === workflowId ? { ...a, workflow_id: '' } : a
            )
          )
        }
        return res
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [activeWorkflowId, call, setActiveWorkflowId]
  )

  const runWorkflow = useCallback(
    async (workflowId: string, prompt?: string) => {
      setBusy(true)
      setError('')
      try {
        const run = await call<CustomAgentRun>({
          action: 'runWorkflow',
          workflowId,
          prompt
        })
        if (!mounted.current) return run
        setRuns((current) => upsertRun(current, run))
        if (run.chain_id) setSelectedChainId(run.chain_id)
        return run
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call]
  )

  const runAgent = useCallback(
    async (params: {
      agentId: string
      prompt: string
      triggerReason?: string
      chainId?: string
      force?: boolean
      sync?: boolean
    }) => {
      setBusy(true)
      setError('')
      try {
        const run = await call<CustomAgentRun>({ action: 'run', ...params })
        if (!mounted.current) return run
        setRuns((current) => upsertRun(current, run))
        if (run.chain_id) setSelectedChainId(run.chain_id)
        return run
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call]
  )

  const cancelRun = useCallback(
    async (agentId: string, runId: string) => {
      setError('')
      try {
        const res = await call<{ cancelled: boolean }>({ action: 'cancelRun', agentId, runId })
        void call<{ runs?: CustomAgentRun[] }>({ action: 'runs', limit: 100 })
          .then((data) => {
            if (mounted.current && Array.isArray(data?.runs)) setRuns(current => refreshRuns(current, data.runs!))
          })
          .catch(() => {})
        return res
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      }
    },
    [call]
  )

  const probeAgent = useCallback(
    async (agentId: string) => {
      setError('')
      try {
        const result = await call<ProbeResult>({ action: 'probe', agentId })
        void call<{ agents?: CustomAgent[] }>({ action: 'list' })
          .then((data) => {
            if (mounted.current && Array.isArray(data?.agents)) setAgents(data.agents)
          })
          .catch(() => {})
        return result
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      }
    },
    [call]
  )

  const postBlackboard = useCallback(
    async (input: {
      chain_id: string
      from_agent_id?: string
      from_agent_name?: string
      to_agent_id?: string
      topic: string
      payload: string
    }) => {
      setError('')
      try {
        const entry = await call<BlackboardEntry>({ action: 'postBlackboard', input })
        if (!mounted.current) return entry
        setBlackboard((current) => [entry, ...current.filter((item) => item.id !== entry.id)])
        return entry
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      }
    },
    [call]
  )

  const loadGlobalMemory = useCallback(async () => {
    const doc = await call<GlobalMemoryDoc>({ action: 'getGlobalMemory' })
    if (mounted.current) setGlobalMemory(doc)
    return doc
  }, [call])

  const saveGlobalMemory = useCallback(
    async (input: Partial<GlobalMemoryDoc>) => {
      setBusy(true)
      try {
        const saved = await call<GlobalMemoryDoc>({ action: 'saveGlobalMemory', input })
        if (mounted.current) setGlobalMemory(saved)
        return saved
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call]
  )

  const dispatchSwarm = useCallback(
    async (input: SwarmRequest) => {
      setBusy(true)
      setError('')
      try {
        const result = await call<SwarmResult>({ action: 'dispatchSwarm', input })
        if (!mounted.current) return result
        const workerRuns = (result.workers || [])
          .map((worker) => worker.run)
          .filter((run): run is CustomAgentRun => Boolean(run && run.id))
        const allNewRuns = result.synthesizer_run
          ? [result.synthesizer_run, ...workerRuns]
          : workerRuns
        if (allNewRuns.length > 0) {
          setRuns((current) => allNewRuns.reduce((acc, run) => upsertRun(acc, run), current))
        }
        if (Array.isArray(result.blackboard) && result.blackboard.length > 0) {
          setBlackboard((current) => {
            const seen = new Set(result.blackboard!.map((entry) => entry.id))
            return [...result.blackboard!, ...current.filter((item) => !seen.has(item.id))]
          })
        }
        if (result.chain_id) {
          setSelectedChainId(result.chain_id)
        }
        void Promise.all([
          call<{ runs?: CustomAgentRun[] }>({ action: 'runs', limit: 100 }),
          call<{ entries?: BlackboardEntry[] }>({ action: 'blackboard', limit: 100 })
        ])
          .then(([runsRes, boardRes]) => {
            if (!mounted.current) return
            if (Array.isArray(runsRes?.runs)) setRuns(current => refreshRuns(current, runsRes.runs!))
            if (Array.isArray(boardRes?.entries)) setBlackboard(boardRes.entries)
          })
          .catch(() => {})
        return result
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        throw cause
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call]
  )

  const selectedAgent = useMemo(
    () => agents.find((item) => item.id === selectedAgentId) || null,
    [agents, selectedAgentId]
  )

  const agentRuns = useMemo(
    () => runs.filter((item) => item.agent_id === selectedAgentId),
    [runs, selectedAgentId]
  )

  return {
    agents,
    workflows,
    activeWorkflow,
    activeWorkflowId,
    setActiveWorkflowId,
    runs,
    agentRuns,
    blackboard,
    models,
    globalMemory,
    selectedAgent,
    selectedAgentId,
    setSelectedAgentId,
    selectedChainId,
    setSelectedChainId,
    loading,
    busy,
    error,
    clearError: () => setError(''),
    refresh,
    createAgent,
    updateAgent,
    deleteAgent,
    createWorkflow,
    updateWorkflow,
    deleteWorkflow,
    runWorkflow,
    runAgent,
    cancelRun,
    probeAgent,
    postBlackboard,
    loadGlobalMemory,
    saveGlobalMemory,
    dispatchSwarm
  }
}
