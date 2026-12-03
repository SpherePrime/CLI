import { describe, expect, it, vi } from 'vitest'
import type { Project, Session } from '../../src/shared/contracts'
import {
  orderTopLevelSessions,
  resolvePersonalSessions
} from '../../src/renderer/src/features/projects/personalChats'
import {
  createNativeBridge,
  type NativeInvoke
} from '../../src/renderer/src/host/nativeBridge'

function session(id: string, createdAt: number, parentId?: string): Session {
  return {
    id,
    title: id,
    created_at: createdAt,
    updated_at: createdAt,
    parent_session_id: parentId
  }
}

const personalProject: Project = {
  id: 'ws-chat',
  path: 'C:\\Users\\demo\\Chats',
  clientId: 'client-1',
  kind: 'chat',
  connection: 'ready'
}

describe('personal chats loading and resolution', () => {
  it('returns closed personal chats immediately before personal workspace is opened', () => {
    const result = resolvePersonalSessions({
      personal: undefined,
      activeProjectId: 'ws-project',
      activeSessions: [session('proj-1', 500)],
      otherSessions: {},
      closedPersonalSessions: [
        session('chat-1', 100),
        session('chat-sub', 300, 'chat-1'),
        session('chat-2', 200),
        session('chat-1', 100)
      ],
      pinned: ['chat-1']
    })

    expect(result.map((item) => item.id)).toEqual(['chat-1', 'chat-2'])
  })

  it('keeps closed snapshot while opened personal workspace sessions are still loading', () => {
    const result = resolvePersonalSessions({
      personal: personalProject,
      activeProjectId: 'ws-project',
      activeSessions: [],
      otherSessions: {},
      closedPersonalSessions: [session('chat-1', 100), session('chat-2', 200)],
      pinned: []
    })

    expect(result.map((item) => item.id)).toEqual(['chat-2', 'chat-1'])
  })

  it('prefers live background and active personal sessions once available', () => {
    const background = resolvePersonalSessions({
      personal: personalProject,
      activeProjectId: 'ws-project',
      activeSessions: [],
      otherSessions: {
        'ws-chat': [session('chat-live', 300)]
      },
      closedPersonalSessions: [session('chat-stale', 100)],
      pinned: []
    })
    expect(background.map((item) => item.id)).toEqual(['chat-live'])

    const active = resolvePersonalSessions({
      personal: personalProject,
      activeProjectId: 'ws-chat',
      activeSessions: [session('chat-active', 400)],
      otherSessions: {
        'ws-chat': [session('chat-live', 300)]
      },
      closedPersonalSessions: [session('chat-stale', 100)],
      pinned: []
    })
    expect(active.map((item) => item.id)).toEqual(['chat-active'])
  })

  it('filters subagent sessions when ordering top-level chats', () => {
    const ordered = orderTopLevelSessions(
      [session('a', 10), session('sub', 99, 'a'), session('b', 20)],
      []
    )
    expect(ordered.map((item) => item.id)).toEqual(['b', 'a'])
  })

  it('exposes personalSessions on the native bridge', async () => {
    const expected = [session('chat-1', 100)]
    const invoke = vi.fn().mockResolvedValue(expected)
    const bridge = await createNativeBridge(
      invoke as NativeInvoke,
      vi.fn().mockResolvedValue(vi.fn())
    )

    const sessions = await bridge.api.personalSessions()

    expect(invoke).toHaveBeenCalledWith('desktop_call', {
      method: 'personalSessions',
      args: []
    })
    expect(sessions).toEqual(expected)
    bridge.dispose()
  })
})
