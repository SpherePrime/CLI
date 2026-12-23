import {
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Presentation
} from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../../i18n'
import { ImageLightbox } from '../../components/ImageLightbox'
import type { Message } from '../../../../shared/contracts'
import { useWorkspaceMediaId } from './WorkspaceMediaContext'
import { VideoPlayer } from './video/VideoPlayer'
import { WorkspaceVideo } from './video/WorkspaceVideo'
import { fileNameFromPath, isVideoMime, isVideoPath, videoMimeFromPath } from './video/videoMedia'
import '../../styles/attachments.css'

export type MessageImage = {
  mime_type: string
  data: string
  partIndex: number
  path?: string
}

export function messageImages(message: Message): MessageImage[] {
  return message.parts.flatMap((part, partIndex) => {
    if (part.type !== 'binary') return []
    const data = part.data as Record<string, unknown>
    const mime = String(data.mime_type ?? data.MIMEType ?? '')
    const content = data.data ?? data.Data
    const filePath =
      typeof (data.path ?? data.Path) === 'string' ? String(data.path ?? data.Path) : undefined
    if (!/^image\/(png|jpeg|jpg|gif|webp)$/i.test(mime) || typeof content !== 'string') return []
    return [{ partIndex, mime_type: mime, data: content, path: filePath }]
  })
}

export function MessageAttachment({
  data,
  partIndex,
  images = []
}: {
  data: Record<string, any>
  partIndex?: number
  images?: MessageImage[]
}) {
  const { t } = useI18n()
  const workspaceId = useWorkspaceMediaId()
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const mime = String(data.mime_type ?? data.MIMEType ?? '')
  const content = data.data ?? data.Data
  const filePath =
    typeof (data.path ?? data.Path) === 'string' ? String(data.path ?? data.Path) : ''
  const name = filePath || t('Вложенное изображение')
  if (/^image\/(png|jpeg|jpg|gif|webp)$/i.test(mime) && typeof content === 'string') {
    const currentIndex = images.findIndex((image) => image.partIndex === partIndex)
    const imageIndex = currentIndex < 0 ? 0 : currentIndex
    const galleryImages = currentIndex >= 0
      ? images
      : [{ mime_type: mime, data: content, path: filePath }]
    const imageSrc = `data:${mime};base64,${content}`
    const current = galleryImages[lightboxIndex ?? imageIndex]
    return (
      <>
        <div className="attachment-note">
          <button
            type="button"
            aria-haspopup="dialog"
            className="message-image-trigger"
            aria-label={t('Открыть изображение')}
            onClick={() => setLightboxIndex(imageIndex)}
          >
            <img src={imageSrc} alt={name} loading="lazy" />
          </button>
        </div>
        {lightboxIndex !== null && current && (
          <ImageLightbox
            src={`data:${current.mime_type};base64,${current.data}`}
            alt={current.path || t('Вложенное изображение')}
            caption={current.path ? fileNameFromPath(current.path) : undefined}
            close={() => setLightboxIndex(null)}
            previous={
              galleryImages.length > 1
                ? () =>
                    setLightboxIndex(
                      (lightboxIndex + galleryImages.length - 1) % galleryImages.length
                    )
                : undefined
            }
            next={
              galleryImages.length > 1
                ? () => setLightboxIndex((lightboxIndex + 1) % galleryImages.length)
                : undefined
            }
          />
        )}
      </>
    )
  }
  if (isVideoMime(mime) || (!mime && filePath && isVideoPath(filePath))) {
    const resolvedMime = mime || (filePath ? videoMimeFromPath(filePath) : undefined) || 'video/mp4'
    const videoTitle = filePath ? fileNameFromPath(filePath) || filePath : t('Видео')
    if (typeof content === 'string' && content) {
      return (
        <VideoPlayer
          src={`data:${resolvedMime};base64,${content}`}
          title={videoTitle}
          mime={resolvedMime}
          variant="chat"
        />
      )
    }
    if (filePath) {
      return <WorkspaceVideo src={filePath} title={videoTitle} mime={resolvedMime} variant="chat" />
    }
  }
  const displayName =
    (filePath ? fileNameFromPath(filePath) || filePath : '') ||
    String(data.name ?? data.file_name ?? '') ||
    t('Вложение')
  const ext = extensionFromNameOrMime(displayName, mime)
  const badge = ext ? ext.toUpperCase() : ''
  const hasPath = filePath.trim().length > 0

  return (
    <div className={`attachment-document-card${ext ? ` is-${ext}` : ''}`}>
      <span className="attachment-document-icon" aria-hidden="true">
        <DocumentIcon ext={ext} />
      </span>
      <span className="attachment-document-meta">
        <span className="attachment-document-name" title={filePath || displayName}>
          {displayName}
        </span>
        {badge && <span className="attachment-document-badge">{badge}</span>}
      </span>
      {hasPath && (
        <span className="attachment-document-actions">
          <button
            type="button"
            className="attachment-document-action"
            title={t('Открыть')}
            aria-label={t('Открыть')}
            onClick={() =>
              void window.prime?.openPath?.(workspaceId || '', filePath)?.catch(() => {})
            }
          >
            <ExternalLink size={13} />
          </button>
          <button
            type="button"
            className="attachment-document-action"
            title={t('Показать в папке')}
            aria-label={t('Показать в папке')}
            onClick={() =>
              void window.prime?.reveal?.(workspaceId || '', filePath)?.catch(() => {})
            }
          >
            <FolderOpen size={13} />
          </button>
        </span>
      )}
    </div>
  )
}

function extensionFromNameOrMime(fileName: string, mime: string): string {
  const match = /\.([a-zA-Z0-9]{1,10})$/.exec(fileName.trim())
  if (match) return match[1].toLowerCase()
  const lowerMime = mime.toLowerCase().split(';')[0].trim()
  if (lowerMime === 'application/pdf') return 'pdf'
  if (lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    return 'docx'
  if (lowerMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    return 'xlsx'
  if (lowerMime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
    return 'pptx'
  if (lowerMime === 'text/markdown') return 'md'
  if (lowerMime === 'text/csv') return 'csv'
  if (lowerMime === 'text/plain') return 'txt'
  return ''
}

function DocumentIcon({ ext }: { ext: string }) {
  if (ext === 'pdf' || ext === 'docx' || ext === 'doc') return <FileText size={16} />
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') return <FileSpreadsheet size={16} />
  if (ext === 'pptx' || ext === 'ppt') return <Presentation size={16} />
  return <FileCode2 size={16} />
}
