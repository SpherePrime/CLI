import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Workspace } from '../../app/useWorkspace'
import { realSessionId } from '../../../../shared/pendingSession'
import { goalPhase, goalProgress, normalizeGoal, type ChatGoal } from '../../../../shared/chatGoal'

export function useChatGoal(w: Workspace) {
  const projectId = w.project?.id
  const sessionId = realSessionId(w.session)
  const busy = Boolean(w.busy)
  const todos = w.session?.todos as
    { content?: string; status?: string; active_form?: string }[] | undefined
  const todoKey = JSON.stringify(todos ?? [])
  const [goal, setGoal] = useState<ChatGoal | null>(null)
  const [saving, setSaving] = useState(false)
  const requestSeq = useRef(0)
  const chatKey = `${projectId ?? ''}:${sessionId ?? ''}`
  const lastChatKey = useRef(chatKey)

  useEffect(() => {
    if (lastChatKey.current !== chatKey) {
      lastChatKey.current = chatKey
      setGoal(null)
    }
  }, [chatKey])

  const reload = useCallback(async () => {
    const seq = ++requestSeq.current
    if (!projectId || !sessionId) {
      setGoal(null)
      return
    }
    try {
      const next = normalizeGoal(await window.prime.call(projectId, 'goal', { sessionId }))
      if (seq !== requestSeq.current) return
      setGoal(next)
    } catch {
      if (seq !== requestSeq.current) return
      setGoal(null)
    }
  }, [projectId, sessionId])

  useEffect(() => {
    void reload()
    return () => {
      requestSeq.current++
    }
  }, [reload, busy, todoKey])

  const progress = useMemo(() => goalProgress(todos), [todoKey])
  const phase = goalPhase(goal, progress, busy)

  const save = async (text: string, start: boolean) => {
    const trimmed = text.trim()
    if (!trimmed) return false
    setSaving(true)
    try {
      if (start || !projectId || !sessionId) {
        const sent = await w.send(trimmed, [], { goal: trimmed })
        await reload()
        return sent
      }
      const seq = ++requestSeq.current
      const next = normalizeGoal(await w.call('setGoal', { sessionId, text: trimmed }))
      if (seq === requestSeq.current) setGoal(next)
      return true
    } catch (error) {
      w.errorHandler(error)
      return false
    } finally {
      setSaving(false)
    }
  }

  const clear = async () => {
    if (!sessionId || saving) return
    const seq = ++requestSeq.current
    setSaving(true)
    try {
      await w.call('clearGoal', { sessionId })
      if (seq === requestSeq.current) setGoal(null)
    } catch (error) {
      w.errorHandler(error)
    } finally {
      setSaving(false)
    }
  }

  const resume = async (prompt: string) => {
    await w.send(prompt)
  }

  return {
    goal,
    progress,
    phase,
    saving,
    busy,
    hasSession: Boolean(sessionId),
    stages: todos ?? [],
    save,
    clear,
    resume
  }
}
