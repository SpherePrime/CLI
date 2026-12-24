import { expect, it, vi } from 'vitest'
import { ensureSttReady } from '../../src/renderer/src/features/voice/sttReady'

it('does not request a second model launch when dictation will start a session', async () => {
  const asr = vi.fn().mockResolvedValue({ state: 'loading', ready: false })
  vi.stubGlobal('window', { prime: { asr } })
  try {
    const language = await ensureSttReady(async () => ({ language: 'uk' }), (text) => text, false)
    expect(language).toBe('uk')
    expect(asr.mock.calls).toEqual([[{ action: 'status' }]])
  } finally {
    vi.unstubAllGlobals()
  }
})
