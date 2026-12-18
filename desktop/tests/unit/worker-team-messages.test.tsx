import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '../../src/renderer/src/i18n'
import { MessageList } from '../../src/renderer/src/features/chat/MessageList'
import type { Message } from '../../src/shared/contracts'

const timestamp = '2026-12-19T01:51:00.123456789Z'
const envelope = `Message from team member Ada (id: a1, role: code) [${timestamp}]:\nFirst line\nSecond line`

function render(history: string[], pending: string[] = [], language: 'ru' | 'en' = 'ru') {
  const messages: Message[] = history.map((text, index) => ({
    id: String(index), session_id: 'worker', role: 'user', parts: [{ type: 'text', data: { text } }]
  }))
  return renderToStaticMarkup(
    <I18nProvider language={language}>
      <MessageList messages={messages} busy={false} workerQueue={pending} />
    </I18nProvider>
  )
}

describe('worker team messages', () => {
  it('renders queued messages once with sender and exact send time', () => {
    const html = render([], [envelope, envelope])
    expect(html).toContain('Отправлено · ожидает')
    expect(html).toContain('Ada')
    expect(html).toContain(timestamp)
    expect(html.match(/First line/g)).toHaveLength(1)
    expect(html).toContain('Second line')
    expect(html).not.toContain('Message from team member')
  })

  it('prefers history over a stale queue without conflating nanosecond timestamps', () => {
    const next = envelope.replace('789Z', '790Z')
    const html = render([envelope], [envelope, next])
    expect(html.match(/First line/g)).toHaveLength(2)
    expect(html.match(/Передано в контекст/g)).toHaveLength(1)
    expect(html.match(/Отправлено · ожидает/g)).toHaveLength(1)
  })

  it('keeps older pending formats readable without inventing timestamps', () => {
    const html = render([], ['Message from team member coordinator:\nLegacy queue'])
    expect(html).toContain('Legacy queue')
    expect(html).toContain('Отправлено · ожидает')
    expect(html).not.toContain('<time')
  })

  it('handles coordinator timestamps without fractions, leaving legacy and ordinary text intact', () => {
    const html = render(['Message from team member coordinator [2026-12-19T01:51:00Z]:\nCheck',
      'Message from team member coordinator:\nLegacy', 'Ordinary request'], [], 'en')
    expect(html).toContain('Passed to context')
    expect(html).toContain('Message from team member coordinator:')
    expect(html).toContain('Legacy')
    expect(html).toContain('Ordinary request')
  })
})
