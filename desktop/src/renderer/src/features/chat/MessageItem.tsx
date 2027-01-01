import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Archive,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  Sparkles
} from 'lucide-react'
import { MessageAttachment, messageImages } from './MessageAttachment'
import { MarkdownText } from './MarkdownText'
import { PrimeLogo } from '../../components/PrimeLogo'
import { ToolCard } from './ToolCard'
import { ToolExecutionGroup } from './ToolExecutionGroup'
import { partitionMessageParts } from './toolGroupMerge'
import { AgentCard } from './AgentCard'
import { collectToolImages, ToolGallery, toolImageCaptions, type ToolImage } from './ToolGallery'
import { ToolVideos } from './video/ToolVideos'
import { VideoPlayer } from './video/VideoPlayer'
import { WorkspaceVideo } from './video/WorkspaceVideo'
import { fileNameFromPath, isVideoUrl } from './video/videoMedia'
import { ReasoningBlock } from './ReasoningBlock'
import { useI18n } from '../../i18n'
import type { Message, OrchestratorPhase } from '../../../../shared/contracts'
import { orchestratorPhaseLabel } from '../models/orchestrator'
import { textContent, visibleMessageText } from '../../../../shared/messages'
import {
  canImplementMessagePhoto,
  extractBinaryImage,
  parseDataImageUrl,
  type PreferredDesignImage
} from '../designer/designHandoff'
import '../designer/designer.css'

export const MessageItem = memo(function MessageItem({
  message,
  author,
  continued,
  fresh,
  live,
  matched,
  previousOrchestratorPhase,
  onImplementDesign
}: {
  message: Message
  author?: React.ReactNode
  continued: boolean
  fresh: boolean
  live: boolean
  matched: boolean
  previousOrchestratorPhase?: OrchestratorPhase
  onImplementDesign?: (message: Message, preferredImage?: PreferredDesignImage) => void
}) {
  const { t, locale } = useI18n()
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(copiedTimer.current), [])
  const text = textContent(message)
  const parts = message.parts || []
  const segments = useMemo(() => partitionMessageParts(parts), [parts])
  const images = useMemo(() => messageImages({
    ...message,
    parts: segments.flatMap((segment) => segment.kind === 'part' ? [segment.part] : segment.parts)
  }), [message, segments])
  const messageFinished = parts.some((part) => part.type === 'finish')
  const phase = message.role === 'assistant' ? message.orchestrator_phase : undefined
  const showOrchestratorPhase = Boolean(phase && phase !== previousOrchestratorPhase)
  const canImplementPhoto = canImplementMessagePhoto(message.role, live, Boolean(onImplementDesign))
  if (message.is_summary_message) {
    const finish = parts.find((part) => part.type === 'finish')
    const interrupted = !finish || finish.data?.reason === 'canceled'
    const isError = finish?.data?.reason === 'error'
    const failure = interrupted
      ? t('Сжатие прервано')
      : /deadline exceeded|timed out/i.test(finish.data?.details || '')
        ? t('Время ожидания сжатия истекло. История сохранена.')
        : finish.data?.message || t('Не удалось сжать контекст')
    return (
      <article
        className={`message assistant summary-message ${fresh ? 'fresh' : ''} ${matched ? 'search-match' : ''}`}
      >
        <div className="message-body">
          {!finish && live ? (
            <div className="compaction-progress" role="status">
              <span className="working-orb" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>{t('Сжатие контекста…')}</span>
            </div>
          ) : interrupted || isError ? (
            <div className="compaction-status is-error" role="status">
              <AlertCircle size={13} aria-hidden="true" />
              <span>{failure}</span>
            </div>
          ) : (
            <div className="compaction-status is-done" role="status">
              <span className="compaction-status-pill">
                <Archive size={13} aria-hidden="true" />
                <span>{t('Контекст сжат')}</span>
              </span>
            </div>
          )}
        </div>
      </article>
    )
  }
  const hasErrorFinish = parts.some(
    (part) => part.type === 'finish' && part.data?.reason === 'error'
  )
  const hasVisibleContent =
    Boolean(visibleMessageText(text, message.role).trim()) ||
    parts.some(
      (part) =>
        (part.type === 'reasoning' && Boolean(part.data?.thinking)) ||
        ['tool_call', 'tool_result', 'shell_command', 'image_url', 'binary'].includes(part.type) ||
        (part.type === 'finish' && part.data?.reason === 'canceled')
    )
  const finishReason = parts.find((part) => part.type === 'finish')?.data?.reason
  const finishNote =
    finishReason === 'max_tokens'
      ? t('Достигнут лимит токенов ответа')
      : finishReason === 'content_filter'
        ? t('Ответ остановлен фильтром содержимого')
        : messageFinished && !hasVisibleContent && !hasErrorFinish
          ? t('Модель завершила ответ без текста')
          : null
  if (message.role === 'assistant' && hasErrorFinish && !hasVisibleContent) {
    return null
  }
  return (
    <article
      className={`message ${message.role} ${continued ? 'continued' : ''} ${fresh ? 'fresh' : ''} ${matched ? 'search-match' : ''}`}
    >
      {author ??
        (!continued && (
          <div className="message-author">
            {message.role === 'user' ? (
              <span className="user-avatar">{t('Вы').slice(0, 1)}</span>
            ) : (
              <span className="prime-avatar">
                <PrimeLogo />
              </span>
            )}
            <strong>
              {message.role === 'user'
                ? t('Вы')
                : message.role === 'tool'
                  ? t('Инструмент')
                  : 'Prime'}
            </strong>
            {message.created_at && (
              <time>
                {new Date(message.created_at * 1000).toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </time>
            )}
          </div>
        ))}
      <div className="message-body">
        {showOrchestratorPhase && phase && (
          <div className={`orchestrator-phase-chip phase-${phase}`}>
            {phase === 'plan' ? (
              <Compass size={12} aria-hidden="true" />
            ) : phase === 'execute' ? (
              <Cpu size={12} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={12} aria-hidden="true" />
            )}
            <span>
              {orchestratorPhaseLabel(phase, t)}
              {message.model ? ` · ${message.model}` : ''}
            </span>
          </div>
        )}
        {segments.map((segment) => {
          if (segment.kind === 'tool-group') {
            const groupImages: ToolImage[] = []
            const groupCaptions: string[] = []
            for (const groupPart of segment.parts) {
              const result =
                groupPart.type === 'tool_result'
                  ? groupPart.data
                  : (groupPart.data.result as unknown)
              const partImages = collectToolImages(result)
              const partCaptions = toolImageCaptions(result)
              partImages.forEach((image, idx) => {
                groupImages.push(image)
                groupCaptions.push(partCaptions[idx] || image.path || '')
              })
            }
            const firstPart = segment.parts[0]
            const groupKey =
              firstPart?.data?.id ||
              firstPart?.data?.tool_call_id ||
              (firstPart?.type === 'shell_command'
                ? `shell-${segment.index}`
                : `group-${segment.index}`)
            return (
              <div className="tool-part" key={`tool-group-${groupKey}`}>
                <ToolExecutionGroup
                  parts={segment.parts}
                  messageId={message.id}
                  sessionId={message.session_id}
                  messageFinished={messageFinished}
                />
                <ToolGallery
                  images={groupImages}
                  captions={groupCaptions}
                  implementLabel={t('Сделать этот дизайн')}
                  onImplementImage={
                    canImplementPhoto && onImplementDesign
                      ? (image) =>
                          onImplementDesign(message, {
                            mimeType: image.mime_type,
                            base64: image.data,
                            name: image.path
                          })
                      : undefined
                  }
                />
                {segment.parts.map((groupPart, offset) => {
                  const result =
                    groupPart.type === 'tool_result'
                      ? groupPart.data
                      : (groupPart.data.result as unknown)
                  return <ToolVideos key={offset} result={result} />
                })}
              </div>
            )
          }
          const { part, index } = segment
          if (part.type === 'text' && !part.data.hidden)
            return (
              <div className="markdown" key={index}>
                <MarkdownText text={visibleMessageText(part.data.text || '', message.role)} />
              </div>
            )
          if (part.type === 'reasoning' && part.data.thinking)
            return (
              <ReasoningBlock
                key="turn-reasoning"
                thinking={part.data.thinking}
                startedAt={part.data.started_at}
                finishedAt={part.data.finished_at}
                live={live && !part.data.finished_at}
              />
            )
          if (['tool_call', 'tool_result', 'shell_command'].includes(part.type)) {
            const result = part.type === 'tool_result' ? part.data : (part.data.result as unknown)
            const images = collectToolImages(result)
            return (
              <div className="tool-part" key={index}>
                {part.type === 'tool_call' && part.data?.name === 'agent' ? (
                  <AgentCard
                    part={part}
                    messageId={message.id}
                    sessionId={message.session_id}
                    messageFinished={messageFinished}
                  />
                ) : (
                  <ToolCard part={part} messageFinished={messageFinished} />
                )}
                <ToolGallery
                  images={images}
                  captions={toolImageCaptions(result)}
                  implementLabel={t('Сделать этот дизайн')}
                  onImplementImage={
                    canImplementPhoto && onImplementDesign
                      ? (image) =>
                          onImplementDesign(message, {
                            mimeType: image.mime_type,
                            base64: image.data,
                            name: image.path
                          })
                      : undefined
                  }
                />
                <ToolVideos result={result} />
              </div>
            )
          }
          if (part.type === 'finish' && part.data?.reason === 'canceled')
            return (
              <div key={index} className="finish-note">
                {t('Задача остановлена')}
              </div>
            )
          if (part.type === 'image_url') {
            const url = part.data?.url
            if (typeof url === 'string' && /^data:video\//i.test(url)) {
              return <VideoPlayer key={index} src={url} title={t('Видео')} variant="chat" />
            }
            if (typeof url === 'string' && isVideoUrl(url)) {
              return (
                <WorkspaceVideo
                  key={index}
                  src={url}
                  title={fileNameFromPath(url) || t('Видео')}
                  variant="chat"
                />
              )
            }
            const isDataUrl = typeof url === 'string' && url.startsWith('data:')
            const preferred = isDataUrl ? parseDataImageUrl(url) : null
            const attachment = (
              <div className="attachment-note">
                {t('Изображение:')}{' '}
                {isDataUrl ? <img src={url} alt={t('Вложенное изображение')} /> : url}
              </div>
            )
            if (!canImplementPhoto || !onImplementDesign || !preferred) {
              return <Fragment key={index}>{attachment}</Fragment>
            }
            return (
              <div key={index} className="photo-attachment-block">
                {attachment}
                <div className="photo-design-actions">
                  <button
                    type="button"
                    className="design-handoff-trigger photo-design-trigger"
                    onClick={() => onImplementDesign(message, preferred)}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{t('Сделать этот дизайн')}</span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )
          }
          if (part.type === 'binary') {
            const preferred = extractBinaryImage(part.data)
            if (!canImplementPhoto || !onImplementDesign || !preferred) {
              return <MessageAttachment key={index} data={part.data} partIndex={index} images={images} />
            }
            return (
              <div key={index} className="photo-attachment-block">
                <MessageAttachment data={part.data} partIndex={index} images={images} />
                <div className="photo-design-actions">
                  <button
                    type="button"
                    className="design-handoff-trigger photo-design-trigger"
                    onClick={() => onImplementDesign(message, preferred)}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{t('Сделать этот дизайн')}</span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )
          }
          return null
        })}
        {message.role === 'assistant' && finishNote && (
          <div className="finish-note">{finishNote}</div>
        )}
      </div>
      {text && message.role === 'user' && (
        <button
          className="copy-message icon"
          aria-label={t('Скопировать сообщение')}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(text)
              .then(() => {
                setCopied(true)
                clearTimeout(copiedTimer.current)
                copiedTimer.current = setTimeout(() => setCopied(false), 1500)
              })
              .catch(() => {})
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      )}
    </article>
  )
})
