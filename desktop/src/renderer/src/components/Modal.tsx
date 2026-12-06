import { useI18n } from '../i18n'
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
export function Modal({
  title,
  close,
  children,
  wide = false,
  bare = false,
  lead,
  className = '',
  initialFocus
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  bare?: boolean
  lead?: ReactNode
  className?: string
  initialFocus?: RefObject<HTMLElement | null>
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const pointerDownOnBackdrop = useRef(false)
  const closingFromCleanup = useRef(false)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    closingFromCleanup.current = false
    if (!dialog.open) dialog.showModal()
    initialFocus?.current?.focus()
    return () => {
      closingFromCleanup.current = true
      if (dialog.open) dialog.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`modal ${wide ? 'wide' : ''} ${bare ? 'bare' : ''} ${className}`}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClose={() => {
        if (!closingFromCleanup.current && !ref.current?.open) close()
      }}
      onPointerDown={(event) => {
        pointerDownOnBackdrop.current = event.target === ref.current
      }}
      onClick={(event) => {
        const shouldClose = pointerDownOnBackdrop.current && event.target === ref.current
        pointerDownOnBackdrop.current = false
        if (shouldClose) close()
      }}
    >
      {bare ? (
        <>
          <button type="button" className="icon modal-close" aria-label={t('Закрыть')} onClick={close}>
            <X size={16} />
          </button>
          {lead}
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
        </>
      ) : (
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon" aria-label={t('Закрыть')} onClick={close}>
            <X size={18} />
          </button>
        </header>
      )}
      <div className="modal-content">{children}</div>
    </dialog>
  )
}
