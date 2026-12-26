import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { useI18n } from '../../i18n'

export function DeleteProjectDialog({
  close,
  remove,
  selection
}: {
  selection?: { projects: boolean; count: number }
  close: () => void
  remove: () => Promise<void>
}) {
  const { t } = useI18n()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dismiss = () => {
    if (!saving) close()
  }
  const title = !selection
    ? t('Удалить проект и все чаты?')
    : selection.projects
      ? t('Удалить выбранные проекты ({count})?', { count: selection.count })
      : t('Удалить выбранные чаты ({count})?', { count: selection.count })
  const description = !selection
    ? t('Проект, все его чаты и настройки будут удалены без возможности восстановления.')
    : selection.projects
      ? t(
          'Выбранные проекты, все их чаты и настройки будут удалены без возможности восстановления.'
        )
      : t('Выбранные чаты будут удалены без возможности восстановления.')
  return (
    <Modal title={title} close={dismiss}>
      <div className="entry-dialog">
        <p>{description}</p>
        {error && <p className="error-text">{error}</p>}
        <div className="approval-actions">
          <button className="quiet" disabled={saving} onClick={dismiss}>
            {t('Отмена')}
          </button>
          <button
            className="danger"
            disabled={saving}
            onClick={() => {
              setSaving(true)
              void remove()
                .then(close)
                .catch((reason) => setError(reason?.message || String(reason)))
                .finally(() => setSaving(false))
            }}
          >
            {t('Удалить')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
