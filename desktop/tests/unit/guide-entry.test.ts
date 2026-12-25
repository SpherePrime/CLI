import { describe, expect, it, vi } from 'vitest'
import {
  guideStorageKey,
  canOfferGuide,
  hasSeenGuide,
  markGuideSeen
} from '../../src/renderer/src/features/onboarding/guideEntryState'

const ready = {
  native: true,
  previewFlag: null,
  ready: true,
  needsInput: false,
  offline: false,
  update: 'current'
} as const

describe('Prime guide entry', () => {
  it('uses the same key across upgrades and normalizes account identity', () => {
    expect(guideStorageKey(' Preview@SpherePrime.ru ')).toBe(
      'prime:onboarding:preview%40sphereprime.ru'
    )
    expect(guideStorageKey('  ')).toBeNull()
  })

  it('marks display once per account without consuming playback progress', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value)
    }
    const key = guideStorageKey('one@example.org')!
    storage.setItem(`${key}.progress`, '12')
    expect(hasSeenGuide(key, storage)).toBe(false)
    markGuideSeen(key, storage)
    expect(storage.getItem(`${key}.seen`)).toBe('1')
    expect(storage.getItem(`${key}.progress`)).toBe('12')
    expect(hasSeenGuide(guideStorageKey('ONE@example.org')!, storage)).toBe(true)
    expect(hasSeenGuide(guideStorageKey('two@example.org')!, storage)).toBe(false)
  })

  it('remembers display in memory if the webview blocks storage', () => {
    const fail = vi.fn(() => {
      throw new Error('denied')
    })
    const key = guideStorageKey('blocked@example.org')!
    expect(hasSeenGuide(key, { getItem: fail })).toBe(false)
    markGuideSeen(key, { setItem: fail })
    expect(hasSeenGuide(key, { getItem: fail })).toBe(true)
  })

  it('waits for startup, questions, permissions and native update checks', () => {
    expect(canOfferGuide(ready)).toBe(true)
    expect(canOfferGuide({ ...ready, ready: false })).toBe(false)
    expect(canOfferGuide({ ...ready, needsInput: true })).toBe(false)
    for (const update of [
      'idle',
      'checking',
      'available',
      'downloading',
      'downloaded',
      'installing'
    ] as const) {
      expect(canOfferGuide({ ...ready, update })).toBe(false)
    }
    expect(canOfferGuide({ ...ready, update: 'idle', offline: true })).toBe(true)
    expect(canOfferGuide({ ...ready, update: 'unavailable' })).toBe(true)
  })

  it('requires explicit preview opt-in', () => {
    const preview = { ...ready, native: false, update: 'idle' } as const
    expect(canOfferGuide(preview)).toBe(false)
    expect(canOfferGuide({ ...preview, previewFlag: '0' })).toBe(false)
    expect(canOfferGuide({ ...preview, previewFlag: '1' })).toBe(true)
  })
})
