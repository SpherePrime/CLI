import { afterEach, expect, it, vi } from 'vitest'
import { operationRoute } from '../../src/shared/operations'
import { installPreviewHost } from '../../src/renderer/src/host/installPreviewHost'
import { queueDisplayOrder } from '../../src/renderer/src/features/chat/queueOrder'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('edits by stable id without sending attachments or a replacement run', () => {
  const args = { sessionId: 's/1', id: 'a', prompt: 'new\ntext', attachments: [] }
  expect(operationRoute('editQueuedPrompt', args)).toEqual([
    'POST',
    'agent/sessions/s%2F1/prompts/edit',
    { id: 'a', prompt: 'new\ntext' }
  ])
})

it('keeps visible positions on promotion and removes consumed rows before appending new ones', () => {
  const make = (id: string) => ({ id, prompt: 'same', attachments: 0 })
  const promoted = { ...make('b'), steering: true }
  const previous = ['a', 'b', 'c']
  expect(queueDisplayOrder(previous, [promoted, make('a'), make('c')])).toEqual([
    make('a'),
    promoted,
    make('c')
  ])
  expect(queueDisplayOrder(previous, [make('a'), make('c'), make('d')])).toEqual([
    make('a'),
    make('c'),
    make('d')
  ])
})

it('edits the preview queue in place, blocks stale edits and clears pending sends', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { location: { search: '?queue=1' } })
  installPreviewHost()
  const call = window.prime.call
  const args = { sessionId: 'sess-1' }
  const list = () => call('ws-prime', 'queue', args)
  const before = await list()
  expect(before[1].prompt).toBe('Сверь макет со скриншотом')
  const edit = { ...args, id: before[1].id, prompt: 'edited' }
  await expect(call('ws-prime', 'editQueuedPrompt', { ...edit, prompt: ' ' })).rejects.toThrow()
  await expect(call('other', 'editQueuedPrompt', edit)).rejects.toThrow()
  await call('ws-prime', 'editQueuedPrompt', edit)
  expect(await list()).toEqual([before[0], { ...before[1], prompt: edit.prompt }, before[2]])
  await call('ws-prime', 'runQueuedNow', edit)
  expect((await list())[0]).toMatchObject({ id: edit.id, steering: true, attachments: 1 })
  await expect(call('ws-prime', 'editQueuedPrompt', edit)).rejects.toThrow()
  await call('ws-prime', 'clearQueue', args)
  await vi.advanceTimersByTimeAsync(1500)
  expect(await list()).toEqual([])
  await expect(call('ws-prime', 'editQueuedPrompt', edit)).rejects.toThrow()
})

it('sends the edited text and retained attachment together in preview', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { location: { search: '?queue=1' } })
  installPreviewHost()
  const call = window.prime.call
  const args = { sessionId: 'sess-1', id: 'preview-2' }
  await call('ws-prime', 'editQueuedPrompt', { ...args, prompt: 'edited' })
  await call('ws-prime', 'runQueuedNow', args)
  await vi.advanceTimersByTimeAsync(1200)
  const { messages } = await call('ws-prime', 'messagePage', args)
  expect(messages.at(-1)).toMatchObject({
    role: 'user',
    parts: [
      {
        type: 'text',
        data: { text: 'edited\n\n<working-context>\nTask goal:\nPreview layout\n</working-context>' }
      },
      { type: 'binary', data: { mime_type: 'image/png', path: 'layout.png' } }
    ]
  })
})
