import type { DesktopApi, DesktopEvent, Operation } from '../../../shared/contracts'
import { hostMethods } from '../../../shared/hostMethods'
import { translate } from '../../../shared/localization'
import { operationRoute } from '../../../shared/operations'

export type NativeInvoke = <T>(command: string, args: Record<string, unknown>) => Promise<T>
export type NativeListen = (
  event: string,
  listener: (event: { payload: DesktopEvent }) => void
) => Promise<() => void>

export async function createNativeBridge(invoke: NativeInvoke, listen: NativeListen) {
  const listeners = new Set<(event: DesktopEvent) => void>()
  const unlisten = await listen('prime:event', (event) => {
    const incoming = event.payload as DesktopEvent & { type?: string; payload?: unknown }
    const normalized: DesktopEvent =
      incoming && incoming.type === 'customAgents' && !('kind' in incoming)
        ? {
            workspaceId: incoming.workspaceId || '',
            kind: 'customAgents',
            data: incoming.payload as import('../../../shared/customAgents').CustomAgentEvent
          }
        : event.payload
    for (const listener of [...listeners]) listener(normalized)
  })
  const methods = Object.fromEntries(
    Object.keys(hostMethods).map((method) => [
      method,
      (...args: unknown[]) => {
        const normalized = args.map((value) => (value === undefined ? null : value))
        if ((method === 'importImages' || method === 'importAttachments') && Array.isArray(args[0])) {
          normalized[0] = args[0].map((file: { name: string; data: Uint8Array }) => {
            let binary = ''
            for (let offset = 0; offset < file.data.length; offset += 32768)
              binary += String.fromCharCode(...file.data.subarray(offset, offset + 32768))
            return { name: file.name, data: btoa(binary) }
          })
        }
        if (method === 'call') {
          while (normalized.length < 3) normalized.push(null)
          normalized.push(operationRoute(args[1] as Operation, args[2] ?? {}))
        }
        return invoke('desktop_call', { method, args: normalized }).catch((error: unknown) => {
          if (error instanceof Error) throw error
          const message =
            typeof error === 'string' ? error : (error as { message?: string })?.message
          const language =
            typeof document !== 'undefined' && document.documentElement?.lang === 'en' ? 'en' : 'ru'
          const failure = new Error(message || translate(language, 'Ошибка нативного приложения'))
          const code = (error as { code?: unknown })?.code
          if (typeof code === 'string') Object.assign(failure, { code })
          throw failure
        })
      }
    ])
  )
  const api = {
    ...methods,
    onEvent(listener: (event: DesktopEvent) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  } as DesktopApi
  return {
    api,
    dispose: () => {
      listeners.clear()
      unlisten()
    }
  }
}
