import { CheckCheck, Clock } from 'lucide-react'
import type { Message } from '../../../../shared/contracts'
import { useI18n } from '../../i18n'

const header = /^Message from team member ([^\r\n]+) \[(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z)\]:\r?\n/

function parseTeamMessage(text: string) {
  const match = header.exec(text)
  if (!match || !Number.isFinite(Date.parse(match[2]))) return
  const [, sender, sentAt] = match
  return { sender, sentAt, body: text.slice(match[0].length) }
}

type TeamMessage = NonNullable<ReturnType<typeof parseTeamMessage>>

export function workerTeamMessages(messages: Message[], queue: string[]) {
  const pending = new Set(queue)
  const delivered = new Map<string, { message: Message; info: TeamMessage }>()
  for (const message of messages) {
    if (message.role !== 'user') continue
    const part = message.parts.find((part) => part.type === 'text' && !part.data.hidden)
    if (!part) continue
    pending.delete(part.data.text)
    const info = parseTeamMessage(part.data.text)
    if (!info) continue
    const parts = message.parts.map((item) =>
      item === part ? { ...item, data: { ...item.data, text: info.body } } : item
    )
    delivered.set(message.id, { message: { ...message, parts }, info })
  }
  return {
    delivered,
    pending: Array.from(pending, (text) => ({
      key: text,
      info: parseTeamMessage(text) ?? { sender: '', sentAt: '', body: text }
    }))
  }
}

export function TeamMessageHeader({ info, pending = false }: { info: TeamMessage; pending?: boolean }) {
  const { t, locale } = useI18n()
  const sender = info.sender === 'coordinator'
    ? t('Координатор')
    : info.sender.replace(/ \(id: .+, role: .+\)$/, '')
  const Icon = pending ? Clock : CheckCheck
  return (
    <div className="team-message-header">
      {sender && <strong title={info.sender}>{sender}</strong>}
      {info.sentAt && (
        <time dateTime={info.sentAt} title={info.sentAt}>
          {new Date(info.sentAt).toLocaleTimeString(locale, {
            hour: '2-digit', minute: '2-digit', second: '2-digit'
          })}
        </time>
      )}
      <span className={pending ? 'team-pending' : 'team-delivered'}>
        <Icon size={13} aria-hidden="true" />
        {pending ? t('Отправлено · ожидает') : t('Передано в контекст')}
      </span>
    </div>
  )
}
