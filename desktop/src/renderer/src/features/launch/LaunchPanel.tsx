import { EmptyState } from '../../components/EmptyState'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Globe,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Rocket,
  Send,
  Square,
  TerminalSquare,
  Trash2
} from 'lucide-react'
import { Modal } from '../../components/Modal'
import type { BrowserLog, DesktopEvent } from '../../../../shared/contracts'
import type {
  LaunchApi,
  LaunchConfig,
  LaunchRequest,
  LaunchResponse
} from '../../../../shared/launch'
import type { TerminalApi, TerminalRead, TerminalSnapshot } from '../../../../shared/terminal'
import { TerminalView } from '../terminal/TerminalView'
import { useI18n } from '../../i18n'
import { LaunchEditor } from './LaunchEditor'
import { diagnosticsPrompt } from './diagnostics'
import '../../styles/automations.css'
import '../../styles/launch.css'

type Props = {
  root: string
  api: LaunchApi
  terminal: TerminalApi
  subscribe(listener: (event: DesktopEvent) => void): () => void
  theme?: 'dark' | 'light' | 'system'
  onError(error: unknown): void
  onDiagnostics(text: string): void
}

export function LaunchPanel(props: Props) {
  return <LaunchWorkspace key={props.root} {...props} />
}

const rootKey = (value: string) => value.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()

function LaunchWorkspace({ root, api, terminal, subscribe, theme, onError, onDiagnostics }: Props) {
  const { t } = useI18n()
  const [snapshot, setSnapshot] = useState<LaunchResponse>({ root, configs: [], processes: [] })
  const [editor, setEditor] = useState<LaunchConfig | 'new'>()
  const editorInput = useRef<HTMLInputElement>(null)
  const [selected, setSelected] = useState<string>()
  const [logs, setLogs] = useState<BrowserLog[]>([])
  const [busy, setBusy] = useState(false)
  const [include, setInclude] = useState({ server: true, browser: true })
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const refresh = useCallback(async () => {
    try {
      const nextSnapshot = await api({ action: 'list' })
      if (!mounted.current) return
      setSnapshot(nextSnapshot)
      const nextLogs = await window.prime.browserLogs()
      if (!mounted.current) return
      setLogs(nextLogs)
    } catch (failure) {
      if (mounted.current) onError(failure)
    }
  }, [api, onError])
  useEffect(() => {
    let logTimer: ReturnType<typeof setTimeout> | undefined
    void refresh()
    const unsubscribe = subscribe((event) => {
      if (!('type' in event)) return
      if (
        event.type === 'launch' &&
        typeof event.payload?.root === 'string' &&
        rootKey(event.payload.root) === rootKey(root)
      ) {
        void refresh()
        return
      }
      if (event.type === 'browser' && event.payload?.action === 'log') {
        if (logTimer) clearTimeout(logTimer)
        logTimer = setTimeout(() => {
          logTimer = undefined
          if (mounted.current) void refresh()
        }, 250)
      }
    })
    return () => {
      if (logTimer) clearTimeout(logTimer)
      unsubscribe()
    }
  }, [refresh, root, subscribe])
  const request = async (operation: LaunchRequest) => {
    setBusy(true)
    try {
      setSnapshot(await api(operation))
      return true
    } catch (failure) {
      onError(failure)
      return false
    } finally {
      setBusy(false)
    }
  }
  const current = snapshot.configs.find((config) => config.id === selected) ?? snapshot.configs[0]
  const process = snapshot.processes.find((item) => item.configId === current?.id)
  const [terminalSnapshot, setTerminalSnapshot] = useState<TerminalSnapshot>()
  useEffect(() => {
    if (!process) {
      setTerminalSnapshot(undefined)
      return
    }
    let cancelled = false
    setTerminalSnapshot(undefined)
    void (terminal({ action: 'read', id: process.terminalId }) as Promise<TerminalRead>)
      .then((read) => {
        if (!cancelled) setTerminalSnapshot(read.terminal)
      })
      .catch(() => {
        if (!cancelled) setTerminalSnapshot(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [process?.terminalId, terminal])
  const syncedTerminal = useMemo(() => {
    if (!terminalSnapshot || !process || terminalSnapshot.id !== process.terminalId) return undefined
    const nextStatus = process.status === 'running' ? terminalSnapshot.status : 'exited'
    if (terminalSnapshot.status === nextStatus) return terminalSnapshot
    return {
      ...terminalSnapshot,
      status: nextStatus,
      exitCode: process.exitCode ?? terminalSnapshot.exitCode
    }
  }, [terminalSnapshot, process?.terminalId, process?.status, process?.exitCode])
  const errors = useMemo(() => logs.filter((log) => log.level === 'error'), [logs])
  const sendDiagnostics = async () => {
    let output = ''
    if (include.server && process) {
      const read = (await terminal({ action: 'read', id: process.terminalId }).catch(
        () => undefined
      )) as TerminalRead | undefined
      output = read?.output ?? ''
    }
    onDiagnostics(
      diagnosticsPrompt({
        name: current?.name ?? '',
        command: current?.command ?? '',
        status: process?.status ?? 'stopped',
        exitCode: process?.exitCode,
        url: process?.url,
        output: include.server ? output : undefined,
        browser: include.browser ? logs : undefined
      })
    )
  }
  return (
    <div className="automation-panel launch-panel" aria-label={t('Запуск приложений')}>
      <header className="automation-header">
        <div>
          <Rocket size={17} aria-hidden="true" />
          <h2>{t('Запуск приложений')}</h2>
        </div>
        <div className="automation-actions">
          {snapshot.configs.length > 0 && (
            <button className="automation-primary" onClick={() => setEditor('new')} disabled={busy}>
              <Plus size={15} />
              {t('Новая команда')}
            </button>
          )}
        </div>
      </header>
      {editor && (
        <Modal
          title={t(editor === 'new' ? 'Новая команда' : 'Изменить команду')}
          close={() => setEditor(undefined)}
          className="launch-editor-modal"
          initialFocus={editorInput}
        >
          <LaunchEditor
            key={editor === 'new' ? 'new' : editor.id}
            config={editor === 'new' ? undefined : editor}
            busy={busy}
            inputRef={editorInput}
            onCancel={() => setEditor(undefined)}
            onSave={async (input) => {
              if (await request({ action: 'save', input })) setEditor(undefined)
            }}
          />
        </Modal>
      )}
      {!snapshot.configs.length ? (
        <EmptyState
          icon={Rocket}
          title={t('Команды запуска проекта')}
          text={t('Например: npm run dev. Адрес приложения откроется во встроенном браузере.')}
          action={{ label: t('Новая команда'), icon: Plus, onClick: () => setEditor('new') }}
        />
      ) : (
        <div className="launch-layout">
          <aside className="launch-list">
            {snapshot.configs.map((config) => {
              const item = snapshot.processes.find((entry) => entry.configId === config.id)
              return (
                <button
                  key={config.id}
                  className={`launch-item ${config.id === current?.id ? 'selected' : ''}`}
                  onClick={() => setSelected(config.id)}
                >
                  <span
                    className={`launch-dot is-${item?.status ?? 'stopped'}`}
                    aria-hidden="true"
                  />
                  <span className="launch-item-text">
                    <strong>{config.name}</strong>
                    <code>{config.command}</code>
                  </span>
                </button>
              )
            })}
          </aside>
          {current && (
            <section className="launch-detail">
              <div className="launch-toolbar">
                <strong>{current.name}</strong>
                <span className={`launch-state is-${process?.status ?? 'stopped'}`}>
                  {t(
                    process?.status === 'running'
                      ? 'Работает'
                      : process?.status === 'exited'
                        ? 'Завершено с кодом {value0}'
                        : 'Остановлено',
                    { value0: process?.exitCode ?? 0 }
                  )}
                </span>
                <span className="team-spacer" />
                {process?.status === 'running' ? (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => void request({ action: 'restart', id: current.id })}
                    >
                      <RotateCw size={14} />
                      {t('Перезапустить')}
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => void request({ action: 'stop', id: current.id })}
                    >
                      <Square size={13} />
                      {t('Остановить')}
                    </button>
                  </>
                ) : (
                  <button
                    className="automation-primary"
                    disabled={busy}
                    onClick={() => void request({ action: 'start', id: current.id })}
                  >
                    <Play size={14} />
                    {t('Запустить')}
                  </button>
                )}
                <button
                  aria-label={t('Изменить команду')}
                  disabled={busy}
                  onClick={() => setEditor(current)}
                >
                  <Pencil size={13} />
                </button>
                <button
                  aria-label={t('Удалить команду')}
                  disabled={busy}
                  onClick={() => void request({ action: 'remove', id: current.id })}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              {process?.url && (
                <div className="launch-url">
                  <Globe size={14} />
                  <span>{process.url}</span>
                  <button
                    onClick={() => void window.prime.browserNavigate(process.url!).catch(onError)}
                  >
                    {t('Открыть предпросмотр')}
                  </button>
                </div>
              )}
              <div className="launch-output">
                {syncedTerminal ? (
                  <TerminalView
                    key={syncedTerminal.id}
                    terminal={syncedTerminal}
                    active
                    api={terminal}
                    subscribe={subscribe}
                    theme={theme}
                    onError={onError}
                    onReady={() => {}}
                  />
                ) : (
                  <EmptyState
                    compact
                    icon={TerminalSquare}
                    title={t(
                      process?.status === 'running'
                        ? 'Открываю вывод сервера…'
                        : 'Приложение ещё не запущено'
                    )}
                    text={
                      process?.status === 'running'
                        ? undefined
                        : t('Запустите команду, чтобы увидеть вывод сервера и открыть приложение.')
                    }
                  />
                )}
              </div>
              <div className="launch-diagnostics">
                <div className="launch-diagnostics-heading">
                  <strong>{t('Ошибки браузера')}</strong>
                  <span>{errors.length}</span>
                  <span className="team-spacer" />
                  <button
                    disabled={!logs.length}
                    onClick={() => void window.prime.browserLogs(true).then(setLogs).catch(onError)}
                  >
                    {t('Очистить')}
                  </button>
                </div>
                <ul>
                  {logs.slice(-6).map((log, index) => (
                    <li key={`${log.time}-${index}`} className={`is-${log.level}`}>
                      {log.message}
                      {log.source ? <small>{` ${log.source}:${log.line ?? 0}`}</small> : null}
                    </li>
                  ))}
                  {!logs.length && <li className="launch-placeholder">{t('Ошибок нет')}</li>}
                </ul>
                <div className="launch-send">
                  <label>
                    <input
                      type="checkbox"
                      checked={include.server}
                      onChange={(event) =>
                        setInclude((value) => ({ ...value, server: event.target.checked }))
                      }
                    />
                    {t('Логи сервера')}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={include.browser}
                      onChange={(event) =>
                        setInclude((value) => ({ ...value, browser: event.target.checked }))
                      }
                    />
                    {t('Ошибки браузера')}
                  </label>
                  <span className="team-spacer" />
                  <button
                    className="automation-primary"
                    disabled={!include.server && !include.browser}
                    onClick={() => void sendDiagnostics()}
                  >
                    <Send size={13} />
                    {t('Передать агенту')}
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
