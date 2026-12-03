import type { Project, Session } from '../../../../shared/contracts'
import { orderedSessions } from './projectOrder'

export function orderTopLevelSessions(
  sessions: Session[],
  pinned: string[],
  saved?: string[]
): Session[] {
  const deduped = [...new Map(sessions.map((session) => [session.id, session])).values()].filter(
    (session) => !session.parent_session_id
  )
  return orderedSessions(deduped, pinned, saved)
}

export function resolvePersonalSessions({
  personal,
  activeProjectId,
  activeSessions,
  otherSessions,
  closedPersonalSessions,
  pinned,
  sessionOrder
}: {
  personal?: Project
  activeProjectId?: string
  activeSessions: Session[]
  otherSessions: Record<string, Session[]>
  closedPersonalSessions: Session[]
  pinned: string[]
  sessionOrder?: Record<string, string[]>
}): Session[] {
  if (!personal) return orderTopLevelSessions(closedPersonalSessions, pinned)
  const source =
    personal.id === activeProjectId
      ? activeSessions
      : (otherSessions[personal.id] ?? closedPersonalSessions)
  return orderTopLevelSessions(source, pinned, sessionOrder?.[personal.id])
}
