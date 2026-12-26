import { expect, test } from 'vitest'
import {
  toggleSelection,
  deleteSelection
} from '../../src/renderer/src/features/projects/sidebarSelection'

const first = { path: '/a', id: 'one' }
const second = { path: '/b', id: 'one' }
test('temporary chat IDs never enter or replace a selection before creation finishes', () => {
  const pending = { path: '/b', id: 'pending:123' }
  expect(toggleSelection([], pending)).toEqual([])
  expect(toggleSelection([first], pending)).toEqual([first])
  expect(toggleSelection([{ path: '/a' }], pending)).toEqual([{ path: '/a' }])
  expect(toggleSelection([first], second)).toEqual([first, second])
})

test('Ctrl toggles only the matching chat and never mixes chats with projects', () => {
  const both = toggleSelection([first], second)
  expect(both).toEqual([first, second])
  expect(toggleSelection(both, { ...first })).toEqual([second])
  expect(toggleSelection(both, { path: '/a' })).toEqual([{ path: '/a' }])
  expect(toggleSelection([{ path: '/b' }], first)).toEqual([first])
  expect(toggleSelection([{ path: '/b' }], { path: '/b' })).toEqual([])
})

test('a failed removal leaves only failed items for retry and continues the batch', async () => {
  const remaining = new Set([first, second])
  const failed = await deleteSelection([first, second], async (item) => {
    if (item === first) throw new Error('locked')
    remaining.delete(item)
  })
  expect([...remaining]).toEqual([first])
  expect(failed).toEqual([{ item: first, error: new Error('locked') }])
})
