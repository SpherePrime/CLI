export function isMissingWorkspaceError(error: unknown): boolean {
  const message = String((error as Error)?.message || error || '').toLowerCase()
  return message.includes('workspace not found') || message.includes('project is not open')
}

export function createWorkspaceRecoveryTracker(cooldownMs = 15000) {
  const attempted = new Map<string, number>()
  return {
    claim(id: string, now = Date.now()): boolean {
      const last = attempted.get(id)
      if (last !== undefined && now - last < cooldownMs) return false
      attempted.set(id, now)
      return true
    },
    clear(id: string) {
      attempted.delete(id)
    }
  }
}
