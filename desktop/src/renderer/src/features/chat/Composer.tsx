import {
  matchesPointerShortcut,
  matchesShortcut,
  shortcutLabel
} from '../../../../shared/keybindings'
import { getShortcuts, useShortcuts } from '../shortcuts/shortcutStore'
import { PermissionMenu } from './PermissionMenu'
import { QueuePanel } from './QueuePanel'
import { ModelControl } from '../models/ModelControl'
import { VoiceWave } from './VoiceWave'
import { VoiceTranscriptPill } from './VoiceTranscriptPill'
import { TodoPanel } from './TodoPanel'
import { GoalButton } from '../goal/GoalButton'
import { GameDevButton } from './GameDevButton'
import { StrictVerifyButton } from './StrictVerifyButton'
import { OrchestratorChatButton } from './OrchestratorChatButton'
import { ChatOrchestratorBar } from './ChatOrchestratorBar'
import { Select } from '../../components/Select'
import { ProjectPicker } from './ProjectPicker'
import { useI18n } from '../../i18n'
import { CommandRunner } from './CommandRunner'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Mic, Paperclip, Square, X, LoaderCircle } from 'lucide-react'
import type { Workspace } from '../../app/useWorkspace'
import { useVoice } from '../plugins/useVoice'
import { useConversation } from '../voice/useConversation'
import { ConversationCall, ConversationCallPill } from '../voice/ConversationCall'
import { createPortal } from 'react-dom'
import { clipboardFiles, fileUploads, hasTransferFiles } from './pasteImages'
import { applyFileSuggestion, nextSuggestionIndex } from './suggestions'
import { useFileMentions } from './useFileMentions'
import { isPendingSessionId, realSessionId } from '../../../../shared/pendingSession'
import { isLimitExhausted } from '../auth/primeLimitsFormat'
import { isBuiltinPrimeProvider } from '../models/modelPreferences'
import { isOrchestratorActive } from '../models/orchestrator'
import { AudioLines } from 'lucide-react'
import '../../styles/attachments.css'

function usesBuiltinPrimeModel(w: Workspace): boolean {
  const sessionId = realSessionId(w.session)
  const sessionModels = w.config?.session_models as
    | Record<string, { provider?: string; model?: string }>
    | undefined
  const sessionModel = sessionId ? sessionModels?.[sessionId] : undefined
  const activeModel = sessionModel ?? w.config?.models?.large
  if (
    isOrchestratorActive(w.orchestratorEnabled, w.preferences?.agentMode, w.project?.kind)
  ) {
    const roles = w.config?.options?.orchestrator?.roles as
      | Record<string, { provider?: string }>
      | undefined
    const plannerProvider = roles?.planner?.provider || activeModel?.provider
    const executorProvider = roles?.executor?.provider || activeModel?.provider
    if (plannerProvider || executorProvider) {
      return (
        isBuiltinPrimeProvider(plannerProvider) || isBuiltinPrimeProvider(executorProvider)
      )
    }
  }
  if (activeModel?.provider) {
    return isBuiltinPrimeProvider(activeModel.provider)
  }
  return Boolean(w.account.signedIn && !w.account.offline)
}

export function Composer({ workspace: w }: { workspace: Workspace }) {
  const { t } = useI18n()
  const shortcuts = useShortcuts()
  const isDesigner = w.project?.kind === 'designer'
  const scope = !w.project || w.project.kind === 'chat' ? 'chat' : isDesigner ? 'designer' : w.project.path
  const sessionKey = w.session?.id || 'new'
  const key = `${scope}:${sessionKey}`
  const [text, setText] = useState(() => w.preferences.drafts[key] || '')
  const [attachments, setAttachments] = useState<any[]>([])
  const inFlightAttachments = useRef<string[]>([])
  const attachmentRef = useRef(attachments)
  attachmentRef.current = attachments
  const [sending, setSending] = useState(false)
  const [importing, setImporting] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const dragDepth = useRef(0)
  const [callOpen, setCallOpen] = useState(false)
  const [callHost, setCallHost] = useState<Element | null>(null)
  const composerRoot = useRef<HTMLDivElement>(null)
  const mode = w.preferences.agentMode === 'plan' ? 'plan' : 'general'
  const projectReady = w.project?.connection === 'ready'
  const {
    suggestions,
    suggestionIndex,
    setSuggestionIndex,
    updateMentions,
    clearSuggestions
  } = useFileMentions({
    workspaceId: w.project?.id,
    enabled: Boolean(w.project && w.project.kind !== 'chat' && !isDesigner),
    fileLabel: t('Файл'),
    directoryLabel: t('Папка'),
    busy: w.busy
  })
  const [command, setCommand] = useState<any>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const suggestionsRef = useRef<HTMLDivElement>(null)
  const keyboardNavRef = useRef(false)
  const editRevision = useRef(0)
  useEffect(() => {
    const handler = (event: Event) => setCommand((event as CustomEvent).detail)
    window.addEventListener('prime:command', handler)
    const draft = (event: Event) => {
      editRevision.current++
      setText((event as CustomEvent).detail)
      clearSuggestions()
    }
    window.addEventListener('prime:draft', draft)
    return () => {
      window.removeEventListener('prime:command', handler)
      window.removeEventListener('prime:draft', draft)
    }
  }, [clearSuggestions])
  const conversation = useConversation(w)
  useEffect(() => {
    setCallHost(composerRoot.current?.closest('.main-workspace') || null)
  }, [])
  useEffect(() => {
    if (conversation.state === 'off') setCallOpen(false)
  }, [conversation.state])
  useEffect(() => {
    if (!callHost || !callOpen || conversation.state === 'off') return
    const hidden = [...callHost.children].filter(
      (element) => !element.classList.contains('voice-call')
    )
    const previous = hidden.map((element) => element.hasAttribute('inert'))
    hidden.forEach((element) => element.setAttribute('inert', ''))
    return () =>
      hidden.forEach((element, index) => {
        if (!previous[index]) element.removeAttribute('inert')
      })
  }, [callHost, callOpen, conversation.state === 'off'])
  useEffect(() => {
    if (callOpen && (w.permissions?.length || w.questions?.length)) setCallOpen(false)
  }, [callOpen, w.permissions?.length, w.questions?.length])
  useEffect(
    () =>
      window.prime.onEvent((event) => {
        if (
          'type' in event &&
          event.workspaceId === w.project?.id &&
          event.type === 'windows' &&
          event.payload?.request
        )
          setCallOpen(false)
      }),
    [w.project?.id]
  )
  const draftKey = useRef(key)
  const draftScope = useRef(scope)
  const draftSession = useRef(sessionKey)
  const voiceDraftKey = useRef(key)
  const pendingTranscripts = useRef<Map<string, string>>(new Map())
  const localDrafts = useRef<Map<string, string>>(new Map())
  const latest = useRef(text)
  latest.current = text
  useEffect(() => {
    const flush = (event: Event) => {
      const pending = (event as CustomEvent<Promise<unknown>[]>).detail
      pending.push(
        w.savePreferences({ drafts: { [draftKey.current]: latest.current } }).catch(() => {})
      )
    }
    window.addEventListener('prime:flush-drafts', flush)
    return () => window.removeEventListener('prime:flush-drafts', flush)
  }, [key])
  const submitting = useRef(false)
  const {
    recording,
    transcribing,
    analyser,
    liveTranscript,
    toggle: toggleVoice,
    finish: finishVoice,
    cancel: cancelVoice
  } = useVoice(w, (transcript) => {
    if (!transcript) return
    const target = voiceDraftKey.current
    if (target === draftKey.current) {
      editRevision.current++
      setText((value) => [value, transcript].filter(Boolean).join(' '))
      clearSuggestions()
      return
    }
    keepTranscript(target, transcript)
  })
  function keepTranscript(target: string, transcript: string) {
    const clean = transcript.trim()
    if (!clean) return
    const base =
      pendingTranscripts.current.get(target) ??
      localDrafts.current.get(target) ??
      w.preferences.drafts[target] ??
      ''
    const merged = [base, clean].filter(Boolean).join(' ')
    pendingTranscripts.current.set(target, merged)
    localDrafts.current.set(target, merged)
    void w.savePreferences({ drafts: { [target]: merged } }).catch(() => {})
  }
  function startVoice() {
    if (!w.project || transcribing || conversation.state !== 'off') return
    if (!recording) voiceDraftKey.current = key
    void toggleVoice()
  }
  useEffect(() => {
    if (draftKey.current !== key) {
      const previous = draftKey.current
      const previousScope = draftScope.current
      const previousSession = draftSession.current
      const draft = latest.current
      draftKey.current = key
      draftScope.current = scope
      draftSession.current = sessionKey
      const fromSameProjectPlaceholder =
        previousScope === scope &&
        (previousSession === 'new' || isPendingSessionId(previousSession)) &&
        sessionKey !== 'new' &&
        !isPendingSessionId(sessionKey)
      const justCreated =
        fromSameProjectPlaceholder &&
        !w.preferences.drafts[key] &&
        !w.messages.length &&
        Date.now() / 1000 - (w.session?.updated_at || 0) < 5
      if (justCreated && !submitting.current) {
        if (voiceDraftKey.current === previous) voiceDraftKey.current = key
        const waitingPlaceholder = pendingTranscripts.current.get(previous)
        if (waitingPlaceholder !== undefined) {
          pendingTranscripts.current.delete(previous)
          localDrafts.current.set(key, waitingPlaceholder)
          editRevision.current++
          setText(waitingPlaceholder)
          clearSuggestions()
        }
        return
      }
      localDrafts.current.set(previous, draft)
      void w.savePreferences({ drafts: { [previous]: draft } }).catch(() => {})
      const waiting = pendingTranscripts.current.get(key)
      if (waiting !== undefined) {
        pendingTranscripts.current.delete(key)
        setText(waiting)
      } else {
        setText(w.preferences.drafts[key] || '')
      }
      void window.prime
        .releaseAttachments(
          attachmentRef.current
            .map((item) => item.id)
            .filter((id) => !inFlightAttachments.current.includes(id))
        )
        .catch(w.errorHandler)
      setAttachments([])
      clearSuggestions()
    }
  }, [key])
  useEffect(() => {
    if (!suggestions.length) return
    const pointer = (event: PointerEvent) => {
      if (!composerRoot.current?.contains(event.target as Node)) {
        clearSuggestions()
      }
    }
    document.addEventListener('pointerdown', pointer)
    return () => document.removeEventListener('pointerdown', pointer)
  }, [suggestions.length, clearSuggestions])
  useEffect(() => {
    const timer = setTimeout(() => {
      void w.savePreferences({ drafts: { [key]: text } }).catch(() => {})
    }, 600)
    return () => clearTimeout(timer)
  }, [text, key])
  useEffect(() => {
    if (!w.project || !projectReady) return
    void w.call('mode', { mode: isDesigner ? 'designer' : mode }).catch(() => {})
  }, [w.project?.id, projectReady, isDesigner, mode])
  async function submit() {
    if (sending || importing || submitting.current || !projectReady) return
    submitting.current = true
    inFlightAttachments.current = attachments.map((item) => item.id)
    try {
      await deliver()
    } catch (error) {
      w.errorHandler(error)
    } finally {
      submitting.current = false
      const orphaned = inFlightAttachments.current.filter(
        (id) => draftKey.current !== key || !attachmentRef.current.some((item) => item.id === id)
      )
      inFlightAttachments.current = []
      if (orphaned.length) void window.prime.releaseAttachments(orphaned).catch(w.errorHandler)
      setSending(false)
    }
  }
  async function deliver() {
    const submittedKey = key
    const submittedScope = scope
    const submittedSession = sessionKey
    const initialDraft = latest.current
    const initialRevision = editRevision.current
    let message = text
    if (recording) {
      setSending(true)
      const spoken = await finishVoice()
      message = [text, spoken].filter((part) => part.trim()).join(' ')
      setSending(false)
      if (draftKey.current !== submittedKey) {
        if (spoken.trim()) keepTranscript(submittedKey, spoken)
        return
      }
    }
    if (!message.trim() && attachments.length) {
      const onlyImages = attachments.every((item) =>
        String(item.mimeType || '').toLowerCase().startsWith('image/')
      )
      message = onlyImages ? t('Посмотри на изображение.') : t('Посмотри на вложение.')
    }
    if (!message.trim()) return
    if (
      w.account.signedIn &&
      !w.account.offline &&
      isLimitExhausted(w.primeLimits) &&
      usesBuiltinPrimeModel(w)
    ) {
      window.dispatchEvent(new CustomEvent('prime:open-billing', { detail: { reason: 'exhausted' } }))
      return
    }
    const submittedText = message
    const sentAttachmentIds = new Set(attachments.map((item) => item.id))
    setSending(true)
    if (
      await w.send(
        message,
        attachments.map((item) => item.id)
      )
    ) {
      void window.prime.releaseAttachments([...sentAttachmentIds]).catch(w.errorHandler)
      setAttachments((current) => current.filter((item) => !sentAttachmentIds.has(item.id)))
      const currentKey = draftKey.current
      const isSameOrCreatedChat =
        currentKey === submittedKey ||
        (submittedScope === draftScope.current &&
          (submittedSession === 'new' || isPendingSessionId(submittedSession)))
      const unchanged =
        editRevision.current === initialRevision &&
        (latest.current === submittedText || latest.current === initialDraft)
      localDrafts.current.set(submittedKey, '')
      pendingTranscripts.current.delete(submittedKey)
      if (isSameOrCreatedChat && unchanged) {
        localDrafts.current.set(currentKey, '')
        pendingTranscripts.current.delete(currentKey)
      }
      await w.savePreferences({
        drafts: {
          [submittedKey]: '',
          ...(isSameOrCreatedChat && unchanged ? { [currentKey]: '' } : {})
        }
      })
      if (isSameOrCreatedChat && unchanged) {
        setText('')
        clearSuggestions()
      }
    }
    setSending(false)
  }
  async function attach() {
    const targetKey = key
    setImporting(true)
    try {
      const added = await window.prime.attachments()
      if (draftKey.current === targetKey) setAttachments((items) => [...items, ...added])
      else await window.prime.releaseAttachments(added.map((item) => item.id))
    } catch (error) {
      w.errorHandler(error)
    } finally {
      setImporting(false)
    }
  }
  async function importFiles(files: File[]) {
    if (!files.length || importing || sending) return
    const targetKey = key
    setImporting(true)
    try {
      const added = await window.prime.importAttachments(await fileUploads(files))
      if (draftKey.current === targetKey) setAttachments((items) => [...items, ...added])
      else await window.prime.releaseAttachments(added.map((item) => item.id))
    } catch (error) {
      w.errorHandler(error)
    } finally {
      setImporting(false)
    }
  }
  async function paste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = clipboardFiles(event.clipboardData)
    if (!files.length) return
    event.preventDefault()
    await importFiles(files)
  }
  function handleDragEnter(event: React.DragEvent<HTMLDivElement>) {
    if (!hasTransferFiles(event.dataTransfer)) return
    event.preventDefault()
    dragDepth.current += 1
    setDragActive(true)
  }
  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!hasTransferFiles(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragActive(true)
  }
  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (!hasTransferFiles(event.dataTransfer)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragActive(false)
  }
  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    dragDepth.current = 0
    setDragActive(false)
    if (hasTransferFiles(event.dataTransfer)) {
      event.preventDefault()
    }
    const files = clipboardFiles(event.dataTransfer)
    if (!files.length) return
    event.preventDefault()
    void importFiles(files)
  }
  async function stop(): Promise<boolean> {
    try {
      return Boolean(await w.cancelRun())
    } catch (error) {
      w.errorHandler(error)
      return false
    }
  }
  async function interrupt() {
    const stopped = await stop()
    if (stopped && hasDraft) await submit()
  }
  useEffect(() => {
    let lastEscape = 0
    const inBlockedOverlay = (target: EventTarget | null) => {
      const active = document.activeElement instanceof Element ? document.activeElement : null
      const node = target instanceof Element ? target : null
      return Boolean(
        active?.closest('.prime-popover, .conversation-search') ||
          node?.closest('.prime-popover, .conversation-search')
      )
    }
    const handler = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape' && !event.defaultPrevented) {
        if (recording) {
          event.preventDefault()
          void cancelVoice()
          return
        }
        if (w.busy) {
          if (Date.now() - lastEscape < 600) void stop()
          lastEscape = Date.now()
        }
      }
      if (
        w.project &&
        !transcribing &&
        conversation.state === 'off' &&
        !inBlockedOverlay(event.target) &&
        matchesShortcut(event, getShortcuts().voice)
      ) {
        event.preventDefault()
        startVoice()
      }
    }
    const pointerHandler = (event: PointerEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (
        w.project &&
        !transcribing &&
        conversation.state === 'off' &&
        !inBlockedOverlay(event.target) &&
        matchesPointerShortcut(event, getShortcuts().voice)
      ) {
        if (event.button !== 0) event.preventDefault()
        startVoice()
      }
    }
    window.addEventListener('keydown', handler)
    window.addEventListener('pointerdown', pointerHandler, true)
    return () => {
      window.removeEventListener('keydown', handler)
      window.removeEventListener('pointerdown', pointerHandler, true)
    }
  }, [w.project?.id, w.busy, w.session?.id, recording, transcribing, conversation.state])
  useEffect(() => {
    if (!keyboardNavRef.current) return
    keyboardNavRef.current = false
    const active = suggestionsRef.current?.children[suggestionIndex] as HTMLElement | undefined
    active?.scrollIntoView({ block: 'nearest' })
  }, [suggestionIndex, suggestions.length])
  function applySuggestion(file: string) {
    editRevision.current++
    setText((current) => applyFileSuggestion(current, file))
    clearSuggestions()
    textarea.current?.focus()
  }
  function change(value: string) {
    editRevision.current++
    setText(value)
    updateMentions(value)
  }
  const voiceActive = recording || transcribing
  function syncTextareaHeight() {
    const el = textarea.current
    if (!el || el.hidden) return
    if (!el.value) {
      el.style.height = ''
      return
    }
    el.style.height = 'auto'
    el.style.height = `${Math.min(220, el.scrollHeight)}px`
  }
  useLayoutEffect(() => {
    syncTextareaHeight()
  }, [text, voiceActive])
  useEffect(() => {
    const el = textarea.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let previousWidth = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.hidden) return
      const width = el.clientWidth
      if (width === previousWidth) return
      previousWidth = width
      syncTextareaHeight()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const hasDraft = Boolean(text.trim()) || attachments.length > 0
  const stopLabel = hasDraft
    ? t('Остановить текущий ответ и отправить это сообщение')
    : t('Остановить задачу')
  return (
    <div className="composer-area" ref={composerRoot}>
      {callHost &&
        callOpen &&
        conversation.state !== 'off' &&
        createPortal(
          <ConversationCall conversation={conversation} onOpenChat={() => setCallOpen(false)} />,
          callHost
        )}
      {command && (
        <CommandRunner
          command={command}
          workspace={w}
          close={() => setCommand(null)}
          onReady={(prompt) => {
            editRevision.current++
            setText(prompt)
            clearSuggestions()
          }}
        />
      )}
      <QueuePanel key={key} workspace={w} />
      {!isDesigner && (
        <ChatOrchestratorBar
          workspace={w}
          draftText={text}
          onClearSlash={() => {
            editRevision.current++
            setText((cur) => cur.replace(/^\s*\/(swarm|boost|teamwork|plan)\s*/i, ''))
          }}
          onOpenGraph={() =>
            window.dispatchEvent(new CustomEvent('prime:open-chat-orchestrator'))
          }
        />
      )}
      {w.session?.todos?.length ? <TodoPanel todos={w.session.todos} /> : null}
      {conversation.state !== 'off' && !callOpen && (
        <ConversationCallPill
          conversation={conversation}
          onReturnToCall={() => setCallOpen(true)}
        />
      )}
      <div
        className={`composer ${recording ? 'recording' : ''} ${dragActive ? 'drag-active' : ''}`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {voiceActive && (
          <VoiceTranscriptPill
            transcript={liveTranscript}
            analyser={analyser}
            transcribing={transcribing}
          />
        )}
        {attachments.length > 0 && (
          <div className="attachment-chips">
            {attachments.map((item) => (
              <span key={item.id} className={item.preview ? 'attachment-image' : ''}>
                {item.preview ? (
                  <img src={item.preview} alt={item.name} />
                ) : (
                  <Paperclip size={12} />
                )}
                {item.name}
                <button
                  className="icon small"
                  aria-label={t('Удалить вложение')}
                  disabled={sending || importing}
                  onClick={() => {
                    setAttachments((items) => items.filter((file) => file.id !== item.id))
                    void window.prime.releaseAttachments([item.id]).catch(w.errorHandler)
                  }}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        {importing && (
          <div className="attachment-import" role="status">
            <LoaderCircle size={14} className="spin" />
            {t('Добавление вложения…')}
          </div>
        )}
        {voiceActive && (
          <VoiceWave
            analyser={analyser}
            transcribing={transcribing}
            onCancel={() => void cancelVoice()}
          />
        )}
        <textarea
          rows={1}
          hidden={voiceActive}
          ref={textarea}
          value={text}
          onChange={(event) => change(event.target.value)}
          onPaste={(event) => void paste(event)}
          placeholder={
            recording
              ? t('Запись голоса… Alt+V, чтобы остановить')
              : isDesigner
                ? t('Опишите дизайн, интерфейс или визуальную концепцию…')
                : t('Напишите сообщение…')
          }
          aria-label={t('Сообщение Prime')}
          disabled={w.loading || sending}
          onKeyDown={(event) => {
            if (suggestions.length > 0 && !event.nativeEvent.isComposing) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                keyboardNavRef.current = true
                setSuggestionIndex((index) =>
                  nextSuggestionIndex(
                    index,
                    suggestions.length,
                    event.key as 'ArrowUp' | 'ArrowDown'
                  )
                )
                return
              }
              if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
                event.preventDefault()
                const picked = suggestions[suggestionIndex] || suggestions[0]
                if (picked) applySuggestion(picked.file)
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                clearSuggestions()
                return
              }
            }
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (projectReady) void submit()
            }
          }}
        />
        {suggestions.length > 0 && (
          <div className="suggestions" role="listbox" aria-label={t('Файлы')} ref={suggestionsRef}>
            {suggestions.map((item, index) => (
              <button
                key={item.label}
                type="button"
                role="option"
                aria-selected={index === suggestionIndex}
                onMouseEnter={() => setSuggestionIndex(index)}
                onClick={() => applySuggestion(item.file)}
              >
                <strong>{item.label}</strong>
                <small>{item.description}</small>
              </button>
            ))}
          </div>
        )}
        <div className="composer-toolbar">
          <div className="composer-options">
            <button
              className="icon"
              title={t('Прикрепить файлы')}
              aria-label={t('Прикрепить файлы')}
              disabled={sending || importing}
              onClick={() => void attach()}
            >
              <Paperclip size={17} />
            </button>
            <span className="toolbar-divider" />
            {!isDesigner && <ProjectPicker workspace={w} />}
            <PermissionMenu
              skip={w.skipPermissions}
              disabled={!w.project}
              contextKey={`${w.project?.id}:${w.session?.id}`}
              onChange={w.setPermissionMode}
              onError={w.errorHandler}
            />
            {!isDesigner && (
              <Select
                label={t('Режим агента')}
                value={mode}
                disabled={w.busy || !w.project}
                options={[
                  { value: 'general', label: t('Работа') },
                  { value: 'plan', label: t('План') }
                ]}
                onChange={(value) => {
                  const next = value === 'plan' ? 'plan' : 'general'
                  void w
                    .call('mode', { mode: next })
                    .then(() => w.savePreferences({ agentMode: next }))
                    .catch(w.errorHandler)
                }}
              />
            )}
            {!isDesigner && <GoalButton workspace={w} />}
            {!isDesigner && <GameDevButton workspace={w} />}
            {!isDesigner && <StrictVerifyButton workspace={w} />}
            {!isDesigner && (
              <OrchestratorChatButton
                workspace={w}
                draftText={text}
                onInsertCommand={(cmd) => {
                  editRevision.current++
                  setText((cur) => {
                    const stripped = cur.replace(/^\s*\/(swarm|boost|teamwork|plan)\s*/i, '')
                    return `${cmd} ${stripped}`
                  })
                  textarea.current?.focus()
                }}
                onOpenGraph={() =>
                  window.dispatchEvent(new CustomEvent('prime:open-chat-orchestrator'))
                }
                onOpenCenter={() =>
                  window.dispatchEvent(new CustomEvent('prime:open-orchestrator-center'))
                }
              />
            )}
          </div>
          <div className="composer-actions">
            <ModelControl workspace={w} />
            <button
              className={`icon ${conversation.state !== 'off' ? 'active' : ''}`}
              disabled={!w.project || recording}
              aria-label={
                conversation.state !== 'off' ? t('Вернуться к разговору') : t('Голосовой разговор')
              }
              aria-pressed={conversation.state !== 'off'}
              title={t('Голосовой разговор')}
              onClick={() => {
                setCallOpen(true)
                if (conversation.state === 'off') void conversation.start()
              }}
            >
              <AudioLines size={17} />
            </button>
            <button
              className={`icon dictation-button ${recording ? 'danger is-recording' : ''} ${transcribing ? 'is-transcribing' : ''}`}
              disabled={!w.project || transcribing || conversation.state !== 'off'}
              aria-label={recording ? t('Остановить запись') : t('Голосовой ввод')}
              aria-pressed={recording}
              aria-busy={transcribing}
              title={`${t('Голосовой ввод')} · ${shortcutLabel(shortcuts.voice)}`}
              onClick={startVoice}
            >
              {transcribing ? <LoaderCircle size={17} className="spin" /> : <Mic size={17} />}
            </button>
            {w.busy && !recording && !hasDraft ? (
              <button
                className="send stop"
                disabled={importing || w.canceling}
                title={w.canceling ? t('Останавливаю…') : stopLabel}
                aria-label={w.canceling ? t('Останавливаю…') : stopLabel}
                onClick={() => void interrupt()}
              >
                {w.canceling ? (
                  <LoaderCircle size={17} className="spin" />
                ) : (
                  <Square size={14} fill="currentColor" />
                )}
              </button>
            ) : (
              <button
                className="send"
                aria-label={t('Отправить сообщение')}
                disabled={
                  (!text.trim() && !recording && !attachments.length) ||
                  sending ||
                  importing ||
                  w.project?.connection !== 'ready'
                }
                onClick={() => void submit()}
              >
                {sending ? <LoaderCircle size={17} className="spin" /> : <ArrowUp size={18} />}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
