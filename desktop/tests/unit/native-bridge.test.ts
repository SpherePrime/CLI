import { describe, expect, it, vi } from 'vitest'
import {
  createNativeBridge,
  type NativeInvoke,
  type NativeListen
} from '../../src/renderer/src/host/nativeBridge'

describe('native host bridge', () => {
  it('preserves arguments and routes existing engine operations', async () => {
    const invoke = vi.fn().mockResolvedValue([])
    const bridge = await createNativeBridge(
      invoke as NativeInvoke,
      vi.fn().mockResolvedValue(vi.fn())
    )
    await bridge.api.projectCreationBase()
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', { method: 'projectCreationBase', args: [] })
    await bridge.api.createProject('New project')
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', { method: 'createProject', args: ['New project'] })
    await bridge.api.files('workspace')
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', {
      method: 'files',
      args: ['workspace']
    })
    await bridge.api.searchFiles('workspace', 'app', 50)
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', {
      method: 'searchFiles',
      args: ['workspace', 'app', 50]
    })
    await bridge.api.call('workspace', 'config')
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', {
      method: 'call',
      args: ['workspace', 'config', null, ['GET', 'config']]
    })
    await bridge.api.importImages([{ name: 'image.png', data: new Uint8Array([1, 2, 255]) }])
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', {
      method: 'importImages',
      args: [[{ name: 'image.png', data: 'AQL/' }]]
    })
    await bridge.api.importAttachments([{ name: 'report.docx', data: new Uint8Array([80, 75, 3, 4]) }])
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', {
      method: 'importAttachments',
      args: [[{ name: 'report.docx', data: 'UEsDBA==' }]]
    })
    await bridge.api.openPath('workspace', 'docs/report.pdf')
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', {
      method: 'openPath',
      args: ['workspace', 'docs/report.pdf']
    })
    await bridge.api.call('workspace', 'messagePage', { sessionId: 'chat', limit: 60 })
    expect(invoke).toHaveBeenLastCalledWith('desktop_call', {
      method: 'call',
      args: [
        'workspace',
        'messagePage',
        { sessionId: 'chat', limit: 60 },
        ['GET', 'sessions/chat/messages?limit=60']
      ]
    })
    invoke.mockRejectedValueOnce({ code: 'PATH_DENIED', message: 'Path leaves the project' })
    await expect(bridge.api.mediaUrl('workspace', 'clip.mp4')).rejects.toMatchObject({
      code: 'PATH_DENIED', message: 'Path leaves the project'
    })
    invoke.mockRejectedValueOnce({ code: 'not_available', message: 'Недоступно' })
    await expect(bridge.api.browserState()).rejects.toThrow('Недоступно')
    invoke.mockRejectedValueOnce({})
    await expect(bridge.api.browserState()).rejects.toThrow('Ошибка нативного приложения')
    bridge.dispose()
  })

  it('unsubscribes individual listeners and releases native event registration', async () => {
    let receive: Parameters<NativeListen>[1]
    const release = vi.fn()
    const bridge = await createNativeBridge(vi.fn() as NativeInvoke, async (_name, listener) => {
      receive = listener
      return release
    })
    const first = vi.fn(),
      second = vi.fn()
    const unsubscribe = bridge.api.onEvent(first)
    bridge.api.onEvent(second)
    const payload = { workspaceId: 'workspace', type: 'message', payload: {} }
    receive!({ payload })
    unsubscribe()
    receive!({ payload })
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(2)
    bridge.dispose()
    expect(release).toHaveBeenCalledTimes(1)
  })
})
