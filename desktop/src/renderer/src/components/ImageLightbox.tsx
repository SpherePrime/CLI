import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useI18n } from '../i18n'

type LightboxProps = {
  src: string
  alt?: string
  caption?: string
  close: () => void
  previous?: () => void
  next?: () => void
}

export function ImageLightbox({ src, alt, caption, close, previous, next }: LightboxProps) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const pointerDownOnBackdrop = useRef(false)
  const closingFromCleanup = useRef(false)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    closingFromCleanup.current = false
    if (!dialog.open) dialog.showModal?.()
    return () => {
      closingFromCleanup.current = true
      if (dialog.open) dialog.close?.()
    }
  }, [])
  const content = (
    <dialog
      ref={ref}
      className={`image-lightbox ${previous || next ? 'gallery' : ''}`}
      aria-label={t('Изображение')}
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
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' && previous) previous()
        if (event.key === 'ArrowRight' && next) next()
      }}
    >
      <button type="button" className="icon" aria-label={t('Закрыть')} onClick={close}>
        <X size={18} />
      </button>
      {previous && (
        <button
          type="button"
          className="icon lightbox-nav previous"
          aria-label={t('Предыдущее')}
          onClick={previous}
        >
          <ChevronLeft size={20} />
        </button>
      )}
      {next && (
        <button
          type="button"
          className="icon lightbox-nav next"
          aria-label={t('Следующее')}
          onClick={next}
        >
          <ChevronRight size={20} />
        </button>
      )}
      <img src={src} alt={alt || ''} />
      {caption && <div className="lightbox-caption">{caption}</div>}
    </dialog>
  )
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
