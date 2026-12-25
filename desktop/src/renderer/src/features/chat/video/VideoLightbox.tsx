import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useI18n } from '../../../i18n'
import { VideoPlayer } from './VideoPlayer'

export interface VideoLightboxProps {
  src: string
  title?: string
  mime?: string
  loading?: boolean
  error?: boolean | string
  onRetry?: () => void
  close: () => void
}

export function VideoLightbox({
  src,
  title,
  mime,
  loading,
  error,
  onRetry,
  close
}: VideoLightboxProps) {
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
      className="video-lightbox"
      aria-label={title || t('Видео')}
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
      <div className="video-lightbox-frame">
        <button
          type="button"
          className="icon video-lightbox-close"
          aria-label={t('Закрыть видео')}
          title={t('Закрыть видео')}
          onClick={close}
        >
          <X size={18} aria-hidden="true" />
        </button>
        <VideoPlayer
          src={src}
          title={title}
          mime={mime}
          variant="lightbox"
          autoPlay
          loading={loading}
          error={error}
          onRetry={onRetry}
        />
      </div>
    </dialog>
  )
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
