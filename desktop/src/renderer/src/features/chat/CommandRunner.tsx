import { useI18n } from '../../i18n'
import { useState } from 'react'
import { normalizeCommand, renderCommand } from '../../../../shared/commands'
import { Modal } from '../../components/Modal'
import type { Workspace } from '../../app/useWorkspace'
export function CommandRunner({
  command: raw,
  workspace: w,
  close,
  onReady
}: {
  command: any
  workspace: Workspace
  close: () => void
  onReady: (prompt: string) => void
}) {
  const { t } = useI18n()
  const command = normalizeCommand(raw)
  const [args, setArgs] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  return (
    <Modal title={command.name} close={close}>
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (loading) return
          setError('')
          setLoading(true)
          try {
            let prompt = renderCommand(command.content, args)
            if (command.clientId && command.promptId)
              prompt = (
                await w.call('mcpPrompt', {
                  client_id: command.clientId,
                  prompt_id: command.promptId,
                  args
                })
              ).prompt
            if (command.skill) {
              const data = await w.call('readSkill', {
                id: command.skill.SkillFilePath || command.skill.skill_file_path || command.skill.ID
              })
              const decoded = data.content
                ? new TextDecoder().decode(
                    Uint8Array.from(atob(data.content), (char) => char.charCodeAt(0))
                  )
                : ''
              prompt = `${command.name}\n\n${decoded}`
            }
            if (!prompt.trim()) throw new Error(t('Шаблон вернул пустой запрос'))
            onReady(prompt)
            close()
          } catch (error: any) {
            setError(error.message)
          } finally {
            setLoading(false)
          }
        }}
      >
        {command.arguments.length ? (
          command.arguments.map((argument, index) => (
            <label className="form-label" key={argument.id}>
              {argument.title}
              {argument.required ? ' *' : ''}
              <input
                autoFocus={index === 0}
                required={argument.required}
                value={args[argument.id] || ''}
                onChange={(event) =>
                  setArgs((items) => ({ ...items, [argument.id]: event.target.value }))
                }
              />
              {argument.description && <small>{argument.description}</small>}
            </label>
          ))
        ) : (
          <p className="muted">{t('Запрос будет подготовлен в поле ввода перед отправкой.')}</p>
        )}
        <details>
          <summary>{t('Текст шаблона')}</summary>
          <pre className="config-preview">
            {command.content ||
              (command.promptId ? t('MCP-шаблон загружается с сервера') : command.name)}
          </pre>
        </details>
        {error && <p className="error-text">{error}</p>}
        <div className="approval-actions">
          <button type="button" onClick={close}>
            {t('Отмена')}
          </button>
          <button className="primary" disabled={loading}>
            {loading ? t('Загружаем…') : t('Подготовить запрос')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
