import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ArtifactComment,
  BlackboardEntry,
  CreateMissionInput,
  CustomAgentEvent,
  CustomAgentRun,
  CustomAgentsRequest,
  GlobalMemoryDoc,
  InboxSummary,
  MissionArtifact,
  MissionCheckpoint,
  MissionDetail,
  ModelOption,
  OrchestratorMission,
  RunStep
} from '../../../../shared/customAgents'
import type { DesktopEvent } from '../../../../shared/contracts'
import {
  callCustomAgentsDeduped,
  getCustomAgentsCache,
  getOrchestratorCenterCache,
  updateCustomAgentsCache,
  updateOrchestratorCenterCache
} from '../customAgents/customAgentsCache'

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

function upsertMissionList(
  list: OrchestratorMission[],
  next: OrchestratorMission
): OrchestratorMission[] {
  const exists = list.some((m) => m.id === next.id)
  const merged = exists ? list.map((m) => (m.id === next.id ? next : m)) : [next, ...list]
  return [...merged].sort((a, b) => b.updated_at - a.updated_at)
}

export function useOrchestratorCenter(options?: { active?: boolean }) {
  const active = options?.active !== false
  const cachedCenter = getOrchestratorCenterCache()
  const cachedAgents = getCustomAgentsCache()
  const [missions, setMissions] = useState<OrchestratorMission[]>(() => cachedCenter.missions)
  const [inbox, setInbox] = useState<InboxSummary>(() => cachedCenter.inbox)
  const [selectedMissionId, setSelectedMissionId] = useState(() => cachedCenter.missions[0]?.id || '')
  const [activeDetail, setActiveDetail] = useState<MissionDetail | null>(null)
  const [models, setModels] = useState<ModelOption[]>(() => cachedAgents.models)
  const [globalMemory, setGlobalMemory] = useState<GlobalMemoryDoc | null>(
    () => cachedAgents.globalMemory
  )
  const [loading, setLoading] = useState(() => !cachedCenter.hydrated)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const mounted = useRef(true)
  const activeRef = useRef(active)
  activeRef.current = active
  const staleRef = useRef(false)
  const selectedIdRef = useRef(selectedMissionId)
  selectedIdRef.current = selectedMissionId
  const activeDetailRef = useRef(activeDetail)
  activeDetailRef.current = activeDetail

  const call = useCallback(async <T,>(request: CustomAgentsRequest): Promise<T> => {
    return (await window.prime.customAgents(request)) as T
  }, [])

  const loadMissionDetail = useCallback(
    async (missionId: string) => {
      if (!missionId) {
        setActiveDetail(null)
        return null
      }
      try {
        const detail = await call<MissionDetail>({ action: 'getMission', missionId })
        if (mounted.current && selectedIdRef.current === missionId) {
          setActiveDetail(detail)
        }
        return detail
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        return null
      }
    },
    [call]
  )

  const refreshInbox = useCallback(async () => {
    try {
      const nextInbox = await call<InboxSummary>({ action: 'getInbox' })
      if (mounted.current && nextInbox) {
        setInbox(nextInbox)
      }
    } catch {}
  }, [call])

  const refresh = useCallback(async () => {
    setError('')
    try {
      const [missionsRes, inboxRes, modelsRes, memRes] = await Promise.all([
        callCustomAgentsDeduped<{ missions?: OrchestratorMission[] }>('listMissions:100', {
          action: 'listMissions',
          limit: 100
        }),
        callCustomAgentsDeduped<InboxSummary>('getInbox', { action: 'getInbox' }),
        callCustomAgentsDeduped<{ models?: ModelOption[] }>('models', {
          action: 'models'
        }).catch(() => ({ models: [] })),
        callCustomAgentsDeduped<GlobalMemoryDoc>('getGlobalMemory', {
          action: 'getGlobalMemory'
        }).catch(() => null)
      ])
      const nextMissions = Array.isArray(missionsRes?.missions) ? missionsRes.missions : []
      const nextModels = Array.isArray(modelsRes?.models) ? modelsRes.models : []
      updateOrchestratorCenterCache({
        hydrated: true,
        missions: nextMissions,
        inbox: inboxRes || getOrchestratorCenterCache().inbox
      })
      updateCustomAgentsCache({
        models: nextModels.length ? nextModels : getCustomAgentsCache().models,
        globalMemory: memRes ?? getCustomAgentsCache().globalMemory
      })
      if (!mounted.current) return
      setMissions(nextMissions)
      if (inboxRes) setInbox(inboxRes)
      setModels(nextModels)
      if (memRes) setGlobalMemory(memRes)

      const currentId = selectedIdRef.current
      if (currentId && nextMissions.some((m) => m.id === currentId)) {
        void loadMissionDetail(currentId)
      } else if (!currentId && nextMissions.length > 0) {
        const firstId = nextMissions[0].id
        setSelectedMissionId(firstId)
        selectedIdRef.current = firstId
        void loadMissionDetail(firstId)
      }
    } catch (cause) {
      if (mounted.current) setError(cleanError(cause))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [loadMissionDetail])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const unsubscribe = window.prime.onEvent((event) => {
      const custom = extractCustomAgentEvent(event)
      if (!custom || !mounted.current) return
      if (!activeRef.current) {
        staleRef.current = true
        return
      }

      if (custom.type === 'mission.updated') {
        const updated = custom.payload as OrchestratorMission | undefined
        if (updated?.id) {
          setMissions((prev) => upsertMissionList(prev, updated))
          if (selectedIdRef.current === updated.id) {
            setActiveDetail((prev) => (prev ? { ...prev, mission: updated } : prev))
          }
          void refreshInbox()
        }
        return
      }

      if (custom.type === 'mission.artifact') {
        const art = custom.payload as MissionArtifact | undefined
        if (art?.id && activeDetailRef.current?.mission.id === art.mission_id) {
          setActiveDetail((prev) => {
            if (!prev) return prev
            const exists = prev.artifacts.some((a) => a.id === art.id)
            const artifacts = exists
              ? prev.artifacts.map((a) => (a.id === art.id ? art : a))
              : [...prev.artifacts, art]
            return { ...prev, artifacts }
          })
        }
        return
      }

      if (custom.type === 'mission.comment') {
        const cmt = custom.payload as ArtifactComment | undefined
        if (cmt?.id && activeDetailRef.current?.mission.id === cmt.mission_id) {
          setActiveDetail((prev) => {
            if (!prev) return prev
            if (prev.comments.some((c) => c.id === cmt.id)) return prev
            return { ...prev, comments: [...prev.comments, cmt] }
          })
        }
        return
      }

      if (custom.type === 'mission.checkpoint') {
        const cp = custom.payload as MissionCheckpoint | undefined
        if (cp?.id && activeDetailRef.current?.mission.id === cp.mission_id) {
          setActiveDetail((prev) => {
            if (!prev) return prev
            if (prev.checkpoints.some((c) => c.id === cp.id)) return prev
            return { ...prev, checkpoints: [...prev.checkpoints, cp].sort((a, b) => a.seq - b.seq) }
          })
        }
        return
      }

      if (custom.type === 'blackboard.entry' || custom.type === 'blackboard.posted') {
        const entry = custom.payload as BlackboardEntry | undefined
        if (entry?.id && activeDetailRef.current?.mission.chain_id === entry.chain_id) {
          setActiveDetail((prev) => {
            if (!prev) return prev
            if (prev.blackboard.some((b) => b.id === entry.id)) return prev
            return { ...prev, blackboard: [...prev.blackboard, entry] }
          })
        }
        return
      }

      if (custom.type === 'run.step' && custom.run_id) {
        const step = custom.payload as RunStep | undefined
        if (step && activeDetailRef.current?.mission.chain_id === custom.chain_id) {
          setActiveDetail((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              runs: (prev.runs || []).map((r) =>
                r.id === custom.run_id ? { ...r, steps: [...(r.steps || []), step] } : r
              )
            }
          })
        }
        return
      }

      if (
        [
          'run.started',
          'run.verifying',
          'run.rework',
          'run.passed',
          'run.failed',
          'run.skipped',
          'run.cancelled'
        ].includes(custom.type)
      ) {
        const runPayload = custom.payload as CustomAgentRun | undefined
        if (
          runPayload?.id &&
          activeDetailRef.current?.mission.chain_id ===
            (runPayload.chain_id || custom.chain_id)
        ) {
          setActiveDetail((prev) => {
            if (!prev) return prev
            const currentRuns = prev.runs || []
            const exists = currentRuns.some((r) => r.id === runPayload.id)
            const runs = exists
              ? currentRuns.map((r) => (r.id === runPayload.id ? runPayload : r))
              : [runPayload, ...currentRuns]
            return { ...prev, runs }
          })
        }
      }
    })

    return () => {
      mounted.current = false
      unsubscribe()
    }
  }, [refresh, refreshInbox])

  useEffect(() => {
    if (!active || !staleRef.current) return
    staleRef.current = false
    void refresh()
  }, [active, refresh])

  const selectMission = useCallback(
    async (missionId: string) => {
      setSelectedMissionId(missionId)
      selectedIdRef.current = missionId
      await loadMissionDetail(missionId)
    },
    [loadMissionDetail]
  )

  const createMission = useCallback(
    async (input: CreateMissionInput): Promise<MissionDetail | null> => {
      setBusy(true)
      setError('')
      try {
        const detail = await call<MissionDetail>({ action: 'createMission', input })
        if (mounted.current && detail?.mission?.id) {
          setMissions((prev) => upsertMissionList(prev, detail.mission))
          setSelectedMissionId(detail.mission.id)
          selectedIdRef.current = detail.mission.id
          setActiveDetail(detail)
          void refreshInbox()
        }
        return detail
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        return null
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call, refreshInbox]
  )

  const approveMission = useCallback(
    async (missionId: string, note?: string) => {
      setBusy(true)
      setError('')
      try {
        const detail = await call<MissionDetail>({ action: 'approveMission', missionId, note })
        if (mounted.current && detail?.mission?.id) {
          setMissions((prev) => upsertMissionList(prev, detail.mission))
          if (selectedIdRef.current === missionId) setActiveDetail(detail)
          void refreshInbox()
        }
        return detail
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        return null
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call, refreshInbox]
  )

  const requestMissionChanges = useCallback(
    async (missionId: string, feedback?: string) => {
      setBusy(true)
      setError('')
      try {
        const detail = await call<MissionDetail>({
          action: 'requestMissionChanges',
          missionId,
          feedback
        })
        if (mounted.current && detail?.mission?.id) {
          setMissions((prev) => upsertMissionList(prev, detail.mission))
          if (selectedIdRef.current === missionId) setActiveDetail(detail)
          void refreshInbox()
        }
        return detail
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        return null
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call, refreshInbox]
  )

  const addComment = useCallback(
    async (missionId: string, artifactId: string, sectionId: string, body: string) => {
      const comment = await call<ArtifactComment>({
        action: 'addMissionComment',
        missionId,
        input: { artifact_id: artifactId, section_id: sectionId, body }
      })
      if (mounted.current && activeDetailRef.current?.mission.id === missionId) {
        setActiveDetail((prev) => {
          if (!prev) return prev
          if (prev.comments.some((c) => c.id === comment.id)) return prev
          return { ...prev, comments: [...prev.comments, comment] }
        })
      }
      return comment
    },
    [call]
  )

  const sendMessage = useCallback(
    async (missionId: string, body: string, targetMember?: string) => {
      const entry = await call<BlackboardEntry>({
        action: 'sendMissionMessage',
        missionId,
        input: { body, target_member: targetMember }
      })
      if (mounted.current && activeDetailRef.current?.mission.id === missionId) {
        setActiveDetail((prev) => {
          if (!prev) return prev
          if (prev.blackboard.some((b) => b.id === entry.id)) return prev
          return { ...prev, blackboard: [...prev.blackboard, entry] }
        })
      }
      return entry
    },
    [call]
  )

  const cancelMission = useCallback(
    async (missionId: string) => {
      const updated = await call<OrchestratorMission>({ action: 'cancelMission', missionId })
      if (mounted.current && updated?.id) {
        setMissions((prev) => upsertMissionList(prev, updated))
        if (selectedIdRef.current === missionId) {
          setActiveDetail((prev) => (prev ? { ...prev, mission: updated } : prev))
        }
        void refreshInbox()
      }
    },
    [call, refreshInbox]
  )

  const restoreCheckpoint = useCallback(
    async (missionId: string, seq: number) => {
      setBusy(true)
      try {
        const detail = await call<MissionDetail>({
          action: 'restoreMissionCheckpoint',
          missionId,
          seq
        })
        if (mounted.current && detail?.mission?.id) {
          setMissions((prev) => upsertMissionList(prev, detail.mission))
          if (selectedIdRef.current === missionId) setActiveDetail(detail)
          void refreshInbox()
        }
        return detail
      } catch (cause) {
        if (mounted.current) setError(cleanError(cause))
        return null
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [call, refreshInbox]
  )

  const promoteMission = useCallback(
    async (missionId: string, workspacePath: string) => {
      const updated = await call<OrchestratorMission>({
        action: 'promoteMission',
        missionId,
        workspacePath
      })
      if (mounted.current && updated?.id) {
        setMissions((prev) => upsertMissionList(prev, updated))
        if (selectedIdRef.current === missionId) {
          setActiveDetail((prev) => (prev ? { ...prev, mission: updated } : prev))
        }
      }
      return updated
    },
    [call]
  )

  const deleteMission = useCallback(
    async (missionId: string) => {
      await call({ action: 'deleteMission', missionId })
      if (!mounted.current) return
      setMissions((prev) => prev.filter((m) => m.id !== missionId))
      if (selectedIdRef.current === missionId) {
        setSelectedMissionId('')
        selectedIdRef.current = ''
        setActiveDetail(null)
      }
      void refreshInbox()
    },
    [call, refreshInbox]
  )

  const loadGlobalMemory = useCallback(async () => {
    const doc = await call<GlobalMemoryDoc>({ action: 'getGlobalMemory' })
    if (mounted.current && doc) setGlobalMemory(doc)
    return doc
  }, [call])

  const saveGlobalMemory = useCallback(
    async (doc: Partial<GlobalMemoryDoc>) => {
      const saved = await call<GlobalMemoryDoc>({ action: 'saveGlobalMemory', input: doc })
      if (mounted.current && saved) setGlobalMemory(saved)
      return saved
    },
    [call]
  )

  return {
    missions,
    inbox,
    selectedMissionId,
    activeDetail,
    models,
    globalMemory,
    loading,
    busy,
    error,
    setError,
    refresh,
    selectMission,
    createMission,
    approveMission,
    requestMissionChanges,
    addComment,
    sendMessage,
    cancelMission,
    restoreCheckpoint,
    promoteMission,
    deleteMission,
    loadGlobalMemory,
    saveGlobalMemory
  }
}
