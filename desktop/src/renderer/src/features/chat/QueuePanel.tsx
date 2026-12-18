import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ListOrdered,
  LoaderCircle,
  Paperclip,
  Pencil,
  Trash2,
  X
} from 'lucide-react'
import { useI18n } from '../../i18n'
import type { Workspace } from '../../app/useWorkspace'
import { visibleMessageText } from '../../../../shared/messages'
import { queueDisplayOrder } from './queueOrder'

type QueueAction = 'clearQueue' | 'runQueuedNow' | 'editQueuedPrompt'

export function QueuePanel({ workspace: w }: { workspace: Workspace }) {
  const { t, locale } = useI18n()
  const [pending, setPending] = useState<{ action: QueueAction; id?: string } | null>(null)
  const [draft, setDraft] = useState<{ id: string; prompt: string } | null>(null)
  const [error, setError] = useState('')
  const order = useRef<string[]>([])
  const entries = queueDisplayOrder(order.current, w.queue)
  useLayoutEffect(() => {
    order.current = entries.map((item) => item.id)
    if (draft && !entries.some((item) => item.id === draft.id && !item.steering)) setDraft(null)
    if (!entries.length && error) setError('')
  }, [entries, draft, error])
  if (!entries.length) return null
  const ready = w.project?.connection === 'ready' && !!w.session
  const editLabel = t('Редактировать сообщение в очереди')
  const saveLabel = t('Сохранить')
  const cancelLabel = t('Отмена')
  const sendLabel = t('Отправить сейчас')
  const sendingLabel = t('Отправляется')

  async function act(action: QueueAction, id?: string) {
    if (pending || !ready || !w.session || !w.project) return
    if (action === 'editQueuedPrompt' && !draft?.prompt.trim()) return
    setPending({ action, id })
    setError('')
    try {
      await window.prime.call(w.project.id, action, {
        sessionId: w.session.id,
        id,
        ...(action === 'editQueuedPrompt' && { prompt: draft?.prompt })
      })
      if (action === 'editQueuedPrompt') setDraft(null)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
    try {
      await w.refreshQueue(true)
    } catch (error) {
      setError((message) => message || (error instanceof Error ? error.message : String(error)))
    } finally {
      setPending(null)
    }
  }

  function cancelEdit() {
    if (pending) return
    setDraft(null)
    setError('')
  }

  return (
    <section className="prompt-queue" aria-label={t('Очередь сообщений')}>
      <header>
        <ListOrdered size={15} />
        <strong>{t('Следующие сообщения')}</strong>
        <span className="queue-count">{entries.length.toLocaleString(locale)}</span>
        <button
          className="icon small"
          title={t('Очистить очередь')}
          aria-label={t('Очистить очередь')}
          disabled={!ready || !!pending || !!draft}
          onClick={() => void act('clearQueue')}
        >
          <Trash2 size={14} />
        </button>
      </header>
      <ol>
        {entries.map((item, index) => {
          const sending =
            !!item.steering || (pending?.action === 'runQueuedNow' && pending.id === item.id)
          const prompt = visibleMessageText(item.prompt, 'user')
          const editing = draft?.id === item.id && !sending
          const disabled = !ready || sending || !!draft || !!pending
          return (
            <li key={item.id}>
              <span className="queue-index">{(index + 1).toLocaleString(locale)}</span>
              <div className="queue-prompt">
                {editing ? (
                  <textarea
                    autoFocus
                    rows={2}
                    aria-label={editLabel}
                    value={draft.prompt}
                    readOnly={!!pending}
                    onChange={(event) => setDraft({ id: item.id, prompt: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return
                      if (event.key === 'Escape') {
                        event.preventDefault()
                        event.stopPropagation()
                        cancelEdit()
                      } else if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault()
                        event.stopPropagation()
                        void act('editQueuedPrompt', item.id)
                      }
                    }}
                  />
                ) : (
                  <p title={prompt}>{prompt}</p>
                )}
                {item.attachments > 0 && (
                  <small>
                    <Paperclip size={12} /> {t('Вложения: {count}', { count: item.attachments })}
                  </small>
                )}
              </div>
              {editing ? (
                <>
                  <button
                    className="icon small queue-save"
                    title={saveLabel}
                    aria-label={saveLabel}
                    disabled={!ready || !!pending || !draft.prompt.trim()}
                    onClick={() => void act('editQueuedPrompt', item.id)}
                  >
                    {pending ? <LoaderCircle size={14} className="spin" /> : <Check size={15} />}
                  </button>
                  <button
                    className="icon small queue-cancel"
                    title={cancelLabel}
                    aria-label={cancelLabel}
                    disabled={!!pending}
                    onClick={cancelEdit}
                  >
                    <X size={15} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="icon small queue-edit"
                    title={editLabel}
                    aria-label={editLabel}
                    disabled={disabled}
                    onClick={() => {
                      setError('')
                      setDraft({ id: item.id, prompt })
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="queue-send-now"
                    disabled={disabled}
                    aria-label={sending ? sendingLabel : sendLabel}
                    title={t('Добавить к текущей задаче на следующем шаге')}
                    onClick={() => void act('runQueuedNow', item.id)}
                  >
                    {sending ? <LoaderCircle size={14} className="spin" /> : <ArrowUp size={14} />}
                    <span>
                      <span aria-hidden={sending}>{sendLabel}</span>
                      <span aria-hidden={!sending}>{sendingLabel}</span>
                    </span>
                  </button>
                </>
              )}
            </li>
          )
        })}
      </ol>
      {error && (
        <p className="queue-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
