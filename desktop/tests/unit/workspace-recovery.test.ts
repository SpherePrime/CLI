import { describe, expect, it } from 'vitest'
import {
  createWorkspaceRecoveryTracker,
  isMissingWorkspaceError
} from '../../src/renderer/src/app/workspaceRecovery'

describe('workspace recovery', () => {
  it('detects missing workspace host errors', () => {
    expect(isMissingWorkspaceError(new Error('workspace not found'))).toBe(true)
    expect(
      isMissingWorkspaceError(
        new Error("Error invoking remote method 'desktop_call': Error: Project is not open")
      )
    ).toBe(true)
    expect(isMissingWorkspaceError(new Error('Application is shutting down'))).toBe(false)
  })

  it('deduplicates recovery attempts within the cooldown window', () => {
    const tracker = createWorkspaceRecoveryTracker(15000)
    expect(tracker.claim('ws-1', 1000)).toBe(true)
    expect(tracker.claim('ws-1', 5000)).toBe(false)
    expect(tracker.claim('ws-1', 16000)).toBe(true)
    tracker.clear('ws-1')
    expect(tracker.claim('ws-1', 16100)).toBe(true)
  })
})
