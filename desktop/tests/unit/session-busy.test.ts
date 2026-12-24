import { describe, expect, it } from 'vitest'
import {
  observeSessionBusy,
  reconcileObservedBusy,
  recordCompletedMessageId,
  shouldMarkBusyFromMessage,
  type ObservedBusy
} from '../../src/renderer/src/app/sessionBusy'
import { applyMessage } from '../../src/shared/messages'
import type { Message } from '../../src/shared/contracts'

const snapshot = {
  projectId: 'project-1',
  sessionId: 'session-1',
  isBusy: false
}

const observed: ObservedBusy = {
  projectId: 'project-1',
  sessionId: 'session-1',
  busy: true
}

function makeAssistantMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 'msg-1',
    session_id: 'session-1',
    role: 'assistant',
    parts: [{ type: 'text', data: { text: 'hello' } }],
    updated_at: 100,
    ...overrides
  }
}

describe('session busy reconciliation', () => {
  it('reuses the busy state across streamed chunks only for the same project and session', () => {
    expect(observeSessionBusy(observed, { ...observed })).toBe(observed)
    for (const next of [
      { ...observed, busy: false },
      { ...observed, projectId: 'project-2' },
      { ...observed, sessionId: 'session-2' }
    ]) {
      expect(observeSessionBusy(observed, next)).toEqual(next)
    }
    expect(observeSessionBusy(null, observed)).toEqual(observed)
  })

  it('drops a stale override when the engine reports idle', () => {
    expect(reconcileObservedBusy(observed, snapshot)).toBeNull()
  })

  it('keeps an override while the engine reports busy', () => {
    expect(reconcileObservedBusy(observed, { ...snapshot, isBusy: true })).toBe(observed)
  })

  it('leaves an override for another project or session untouched', () => {
    expect(
      reconcileObservedBusy(observed, { ...snapshot, projectId: 'project-2' })
    ).toBe(observed)
    expect(
      reconcileObservedBusy(observed, { ...snapshot, sessionId: 'session-2' })
    ).toBe(observed)
  })

  it('keeps a null override null', () => {
    expect(reconcileObservedBusy(null, snapshot)).toBeNull()
  })

  it('does not re-mark busy from a late message delta after run_complete or terminal finish', () => {
    const completed = new Set<string>()
    const streaming = makeAssistantMessage()
    expect(shouldMarkBusyFromMessage(streaming, 'updated', completed)).toBe(true)

    const finished = makeAssistantMessage({
      parts: [
        { type: 'text', data: { text: 'done' } },
        { type: 'finish', data: { reason: 'end_turn', time: 101 } }
      ],
      updated_at: 101
    })
    expect(shouldMarkBusyFromMessage(finished, 'updated', completed)).toBe(false)
    expect(shouldMarkBusyFromMessage(streaming, 'updated', completed)).toBe(false)

    const completedFromRun = new Set<string>()
    recordCompletedMessageId(completedFromRun, 'msg-2')
    expect(
      shouldMarkBusyFromMessage(makeAssistantMessage({ id: 'msg-2' }), 'updated', completedFromRun)
    ).toBe(false)
  })

  it('keeps a finished assistant message intact if an older snapshot arrives late', () => {
    const finished = makeAssistantMessage({
      parts: [
        { type: 'text', data: { text: 'final answer' } },
        { type: 'finish', data: { reason: 'end_turn', time: 105 } }
      ],
      updated_at: 105
    })
    const staleDelta = makeAssistantMessage({
      parts: [{ type: 'text', data: { text: 'final' } }],
      updated_at: 104
    })
    const sameTimestampWithoutFinish = makeAssistantMessage({
      parts: [{ type: 'text', data: { text: 'final answer' } }],
      updated_at: 105
    })
    expect(applyMessage([finished], staleDelta)).toEqual([finished])
    expect(applyMessage([finished], sameTimestampWithoutFinish)).toEqual([finished])
  })
})
