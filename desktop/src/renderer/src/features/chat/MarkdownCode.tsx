import { useEffect, useState, type ReactNode } from 'react'
import { Check, CodeXml, Copy } from 'lucide-react'
import { useI18n } from '../../i18n'

export function MarkdownCode({
  language,
  value,
  children
}: {
  language?: string
  value: string
  children: ReactNode
}) {
  const { t } = useI18n()
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [state])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch {
      setState('error')
    }
  }

  return (
    <div className="markdown-code">
      <div className="markdown-code-bar">
        <CodeXml size={15} aria-hidden="true" />
        <span>{language}</span>
        <button type="button" onClick={copy} aria-live="polite">
          {state === 'copied' ? <Check size={13} /> : <Copy size={13} />}
          {state === 'copied' ? t('Скопировано') : t('Копировать')}
        </button>
      </div>
      {state === 'error' && (
        <div role="alert">{t('Не удалось скопировать вывод в буфер обмена')}</div>
      )}
      <pre>{children}</pre>
    </div>
  )
}
