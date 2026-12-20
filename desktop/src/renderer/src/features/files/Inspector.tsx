import { GitHistoryPanel } from '../github/GitHistoryPanel'
import { PanelBoundary } from '../../components/PanelBoundary'
import { projectName, projectRoot } from '../projects/projectName'
import { Select } from '../../components/Select'
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  File,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  ArrowUpRight,
  FileDiff,
  Files,
  Trash2,
  Globe,
  Users,
  AppWindow
} from 'lucide-react'
import type { Workspace } from '../../app/useWorkspace'
import { useI18n } from '../../i18n'
import { FileIcon } from './FileIcon'
import { FileContextMenu, type MenuItem } from './FileContextMenu'
import { EntryDeleteDialog, EntryNameDialog } from './EntryDialogs'
import { shouldRefreshTreeOnBusyChange } from './treeRefresh'
import { BrowserTab } from '../browser/BrowserTab'
import { notifyError } from '../notifications/notifications'
import { AgentsPanel } from '../agents/AgentsPanel'
import { AppTestingPanel } from '../appTesting/AppTestingPanel'
import type { AgentRequest } from '../agents/openAgent'
import { realSessionId } from '../../../../shared/pendingSession'

type Entry = { path: string; name: string; directory: boolean }

function parentFolder(entry: Entry | null) {
  if (!entry) return ''
  if (entry.directory) return entry.path
  const index = Math.max(entry.path.lastIndexOf('/'), entry.path.lastIndexOf('\\'))
  return index > 0 ? entry.path.slice(0, index) : ''
}

export function Inspector({
  workspace: w,
  openDocument,
  compact = false,
  compactOpen,
  setCompactOpen,
  expanded = false,
  setExpanded,
  browserRequest = 0,
  appRequest = 0,
  agentRequest,
  onConsumeAgentRequest
}: {
  workspace: Workspace
  openDocument: (workspaceId: string, path: string, diff?: any) => Promise<void>
  compact?: boolean
  compactOpen?: boolean
  setCompactOpen?: (open: boolean | ((value: boolean) => boolean)) => void
  expanded?: boolean
  setExpanded: (expanded: boolean) => void
  browserRequest?: number
  appRequest?: number
  agentRequest?: AgentRequest
  onConsumeAgentRequest?: (sequence: number) => void
}) {
  const { t } = useI18n()
  const [tab, setTab] = useState('files')
  const [browserVisited, setBrowserVisited] = useState(false)
  useEffect(() => {
    if (tab === 'browser') setBrowserVisited(true)
  }, [tab])
  const [internalPanelOpen, setInternalPanelOpen] = useState(false)
  const panelOpen = compactOpen ?? internalPanelOpen
  const setPanelOpen = setCompactOpen ?? setInternalPanelOpen
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const toggle = () => setPanelOpen((value) => !value)
    window.addEventListener('prime:inspector-panel', toggle)
    return () => window.removeEventListener('prime:inspector-panel', toggle)
  }, [setPanelOpen])
  useEffect(() => {
    if (!compact || !panelOpen) return
    const pointer = (event: PointerEvent) => {
      const target = event.target as Element
      if (
        !panel.current?.contains(target) &&
        !target.closest?.('[data-inspector-toggle]') &&
        !target.closest?.('.agent-card') &&
        !target.closest?.('.prime-popover, .file-context-menu, .context-menu, .select-options, dialog')
      )
        setPanelOpen(false)
    }
    const keyboard = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      setPanelOpen(false)
      panel.current?.querySelector<HTMLButtonElement>('.inspector-tabs .active')?.focus()
    }
    document.addEventListener('pointerdown', pointer)
    document.addEventListener('keydown', keyboard)
    return () => {
      document.removeEventListener('pointerdown', pointer)
      document.removeEventListener('keydown', keyboard)
    }
  }, [compact, panelOpen, setPanelOpen])
  const [history, setHistory] = useState<any[]>([])
  const [changes, setChanges] = useState<{ path: string; status: string }[]>([])
  const [gitError, setGitError] = useState('')
  const [source, setSource] = useState<'session' | 'git'>('session')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!error) return
    notifyError(error)
    setError('')
  }, [error])
  const [treeKey, setTreeKey] = useState(0)
  const [opened, setOpened] = useState<string[]>([])
  const [menu, setMenu] = useState<{ x: number; y: number; entry: Entry | null } | null>(null)
  const [creating, setCreating] = useState<{ kind: 'file' | 'folder'; parent: string } | null>(null)
  const [removing, setRemoving] = useState<Entry | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  useEffect(() => {
    if (browserRequest) {
      setTab('browser')
    }
  }, [browserRequest])
  useEffect(() => {
    if (!appRequest) return
    setTab('app')
    if (compact) setPanelOpen(true)
    else setExpanded(true)
  }, [appRequest])
  useEffect(() => {
    if (!agentRequest) return
    setTab('agents')
    if (compact) setPanelOpen(true)
    else setExpanded(true)
  }, [agentRequest?.sequence])
  useEffect(() => setOpened([]), [w.project?.id])
  useEffect(() => {
    let current = true
    setChanges([])
    setGitError('')
    if (w.project && tab === 'changes' && source === 'git') {
      void window.prime
        .changes(w.project.id)
        .then((items) => {
          if (current) setChanges(items)
        })
        .catch((error) => {
          if (current) setGitError(error.message)
        })
    }
    return () => {
      current = false
    }
  }, [w.project?.id, w.busy, tab, source, treeKey])
  const wasBusy = useRef(w.busy)
  const busyWorkspace = useRef(w.project?.id)
  useEffect(() => {
    const previousBusy = wasBusy.current
    const previousWorkspace = busyWorkspace.current
    wasBusy.current = w.busy
    busyWorkspace.current = w.project?.id
    if (!shouldRefreshTreeOnBusyChange(previousBusy, w.busy, previousWorkspace, w.project?.id)) {
      return
    }
    const timer = setTimeout(() => {
      setTreeKey((key) => key + 1)
    }, 250)
    return () => clearTimeout(timer)
  }, [w.busy, w.project?.id])
  useEffect(() => {
    const refresh = () => setTreeKey((key) => key + 1)
    window.addEventListener('prime:file-saved', refresh)
    return () => window.removeEventListener('prime:file-saved', refresh)
  }, [])
  useEffect(() => {
    let current = true
    setHistory([])
    const sessionId = realSessionId(w.session)
    if (!w.project || !sessionId) return
    void w
      .call('history', { sessionId })
      .then((items) => {
        if (current) setHistory(items || [])
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [w.project?.id, w.session?.id, w.busy, treeKey])
  async function openFile(path: string) {
    try {
      await openDocument(w.project!.id, path)
      setError('')
    } catch (error: any) {
      setError(error.message)
    }
  }
  const toggleFolder = (path: string) =>
    setOpened((items) =>
      items.includes(path) ? items.filter((item) => item !== path) : [...items, path]
    )
  const showMenu = (event: MouseEvent, entry: Entry | null) => {
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY, entry })
  }
  const attempt = (action: () => Promise<unknown>) =>
    void action().catch((reason) => setError(reason?.message || String(reason)))
  function menuItems(entry: Entry | null): MenuItem[] {
    const id = w.project!.id
    const target = entry?.path || ''
    const parent = parentFolder(entry)
    const remote = w.project!.remote
    const absolute = remote
      ? [remote.root.replace(/\/$/, ''), target].filter(Boolean).join('/')
      : [w.project!.path, target.replaceAll('/', '\\')].filter(Boolean).join('\\')
    const items: MenuItem[] = []
    if (entry && !entry.directory)
      items.push({
        label: t('Открыть'),
        icon: <File size={14} />,
        action: () => void openFile(entry.path)
      })
    items.push({
      label: t('Открыть в VS Code'),
      icon: <Code2 size={14} />,
      action: () => attempt(() => window.prime.openWith(id, target, 'vscode'))
    })
    if (entry && !entry.directory && !remote)
      items.push({
        label: t('Открыть программой по умолчанию'),
        icon: <ExternalLink size={14} />,
        action: () => attempt(() => window.prime.openWith(id, target, 'default'))
      })
    if (!remote)
      items.push({
        label: t('Показать в проводнике'),
        icon: <FolderOpen size={14} />,
        action: () => attempt(() => window.prime.reveal(id, target))
      })
    items.push(
      {
        label: t('Копировать путь'),
        icon: <Copy size={14} />,
        action: () => attempt(() => navigator.clipboard.writeText(absolute))
      },
      { separator: true },
      {
        label: t('Новый файл'),
        icon: <FilePlus size={14} />,
        action: () => setCreating({ kind: 'file', parent })
      },
      {
        label: t('Новая папка'),
        icon: <FolderPlus size={14} />,
        action: () => setCreating({ kind: 'folder', parent })
      }
    )
    if (entry)
      items.push(
        { separator: true },
        {
          label: t('Удалить'),
          icon: <Trash2 size={14} />,
          danger: true,
          action: () => setRemoving(entry)
        }
      )
    return items
  }
  async function diffFile(path: string) {
    try {
      const root = projectRoot(w.project!)
      const relative = path.startsWith(root) ? path.slice(root.length).replace(/^[\\/]/, '') : path
      await openDocument(
        w.project!.id,
        relative,
        await window.prime.diff(w.project!.id, realSessionId(w.session) || '', relative, source)
      )
      setError('')
    } catch (error: any) {
      setError(error.message)
    }
  }
  const open = compact ? panelOpen : expanded
  function select(id: string) {
    if (open && tab === id) return compact ? setPanelOpen(false) : setExpanded(false)
    setTab(id)
    if (compact) setPanelOpen(true)
    else setExpanded(true)
  }
  const body = (
    <>
      {browserVisited && (
        <div className="inspector-browser" hidden={tab !== 'browser'}>
          <PanelBoundary resetKey="browser" compact={compact}>
            <BrowserTab
              workspace={w}
              visible={tab === 'browser'}
              onSend={(prompt, attachmentIds) => w.send(prompt, attachmentIds)}
            />
          </PanelBoundary>
        </div>
      )}
      <div
        className={`inspector-content ${tab === 'agents' ? 'agents-content' : ''}`}
        hidden={tab === 'browser'}
      >
        <PanelBoundary resetKey={tab} compact={compact}>
          {tab === 'agents' && (
            <AgentsPanel
              workspace={w}
              request={agentRequest}
              onConsumeAgentRequest={onConsumeAgentRequest}
            />
          )}
          {tab === 'app' && w.project && (
            <AppTestingPanel
              workspace={w}
              workspaceId={w.project.id}
              sessionId={realSessionId(w.session)}
              onSend={(prompt, attachmentIds) => w.send(prompt, attachmentIds)}
              onError={w.errorHandler}
            />
          )}
          {tab === 'files' && (
            <div className="file-explorer">
              <div className="panel-title">
                <Files size={17} aria-hidden="true" />
                <span title={projectName(w.project)}>{projectName(w.project) || t('ПРОЕКТ')}</span>
                {w.project && (
                  <>
                    <button
                      className="icon small"
                      title={t('Новый файл')}
                      aria-label={t('Новый файл')}
                      onClick={() => setCreating({ kind: 'file', parent: '' })}
                    >
                      <FilePlus size={15} />
                    </button>
                    <button
                      className="icon small"
                      title={t('Новая папка')}
                      aria-label={t('Новая папка')}
                      onClick={() => setCreating({ kind: 'folder', parent: '' })}
                    >
                      <FolderPlus size={15} />
                    </button>
                  </>
                )}
                <button
                  className="icon small"
                  title={t('Обновить дерево')}
                  aria-label={t('Обновить дерево')}
                  onClick={() => setTreeKey((key) => key + 1)}
                >
                  <RefreshCw size={15} />
                </button>
              </div>
              {w.project ? (
                <div className="file-tree-area" onContextMenu={(event) => showMenu(event, null)}>
                  <Tree
                    key={w.project.id}
                    refresh={treeKey}
                    workspaceId={w.project.id}
                    opened={opened}
                    onToggle={toggleFolder}
                    onFile={openFile}
                    onMenu={showMenu}
                    onError={setError}
                  />
                </div>
              ) : (
                <div className="panel-empty">
                  <FolderOpen size={28} />
                  <p>{t('Файлы выбранного проекта')}</p>
                </div>
              )}
            </div>
          )}
          {tab === 'changes' && (
            <>
              {w.project && (
                <details className="inspector-history">
                  <summary>{t('История коммитов')}</summary>
                  <GitHistoryPanel key={w.project.id} workspaceId={w.project.id} />
                </details>
              )}
              <p className="panel-help">
                {source === 'git'
                  ? t('Все изменения проекта относительно Git HEAD.')
                  : t('Изменения файлов в истории текущего чата. Файлы уже записаны на диск.')}
              </p>
              <Select
                label={t('Источник сравнения')}
                value={source}
                onChange={(value) => setSource(value as 'session' | 'git')}
                options={[
                  { value: 'session', label: t('История сессии') },
                  { value: 'git', label: t('Сравнить с Git HEAD') }
                ]}
              />
              <button className="quiet" onClick={() => setTreeKey((key) => key + 1)}>
                <RefreshCw size={13} />
                {t('Обновить')}
              </button>
              {gitError && source === 'git' && <p className="error-text">{gitError}</p>}
              {(source === 'git'
                ? changes.map((item) => item.path)
                : [...new Set(history.map((item) => item.path))]
              ).map((path) => (
                <button className="tree-file" key={path} onClick={() => void diffFile(path)}>
                  <FileIcon name={path} />
                  <span title={path}>{path}</span>
                  {source === 'git' && (
                    <small>{changes.find((item) => item.path === path)?.status}</small>
                  )}
                </button>
              ))}
              {!(source === 'git' ? changes : history).length && !gitError && (
                <div className="panel-empty">
                  <FileDiff size={28} />
                  <p>{t('Изменения появятся после редактирования файлов')}</p>
                </div>
              )}
            </>
          )}
        </PanelBoundary>
      </div>
      {menu && w.project && (
        <FileContextMenu x={menu.x} y={menu.y} items={menuItems(menu.entry)} close={closeMenu} />
      )}
      {creating && w.project && (
        <EntryNameDialog
          kind={creating.kind}
          parent={creating.parent}
          close={() => setCreating(null)}
          create={async (path) => {
            await window.prime.createEntry(w.project!.id, path, creating.kind)
            const parent = creating.parent
            if (parent) setOpened((items) => (items.includes(parent) ? items : [...items, parent]))
            setTreeKey((key) => key + 1)
            if (creating.kind === 'file') void openFile(path)
          }}
        />
      )}
      {removing && w.project && (
        <EntryDeleteDialog
          path={removing.path}
          directory={removing.directory}
          permanent={Boolean(w.project.remote)}
          close={() => setRemoving(null)}
          remove={async () => {
            await window.prime.trashEntry(w.project!.id, removing.path)
            setTreeKey((key) => key + 1)
          }}
        />
      )}
      {w.project && !w.project.remote && tab !== 'browser' && tab !== 'agents' && tab !== 'app' && (
        <div className="inspector-footer">
          <button onClick={() => void window.prime.reveal(w.project!.id)}>
            <FolderOpen size={16} /> {t('Открыть в проводнике')}
            <ArrowUpRight size={15} />
          </button>
        </div>
      )}
    </>
  )
  return (
    <>
      {!compact && expanded && <aside className="inspector inspector-panel">{body}</aside>}
      <aside
        ref={compact ? panel : undefined}
        className={`inspector inspector-rail ${compact && panelOpen ? 'panel-open' : ''}`}
      >
        <div className="inspector-tabs">
          {[
            { id: 'files', icon: Files, title: t('Файлы') },
            { id: 'changes', icon: FileDiff, title: t('Изменения') },
            { id: 'browser', icon: Globe, title: t('Браузер') },
            ...(w.project && !w.project.remote
              ? [{ id: 'app', icon: AppWindow, title: t('Приложение') }]
              : []),
            { id: 'agents', icon: Users, title: t('Агенты') }
          ].map((item) => (
            <button
              key={item.id}
              title={item.title}
              aria-label={item.title}
              className={open && tab === item.id ? 'active' : ''}
              aria-pressed={open && tab === item.id}
              onClick={() => select(item.id)}
            >
              <item.icon size={15} />
              <span>{item.title}</span>
            </button>
          ))}
        </div>
        {compact && panelOpen && body}
      </aside>
    </>
  )
}
function Tree({
  workspaceId,
  path = '',
  refresh = 0,
  opened,
  onToggle,
  onFile,
  onMenu,
  onError
}: {
  workspaceId: string
  path?: string
  refresh?: number
  opened: string[]
  onToggle: (path: string) => void
  onFile: (path: string) => void
  onMenu: (event: MouseEvent, entry: Entry) => void
  onError: (error: string) => void
}) {
  const [entries, setEntries] = useState<Entry[]>([])
  useEffect(() => {
    let current = true
    void window.prime
      .files(workspaceId, path)
      .then((items) => {
        if (current) setEntries(items as Entry[])
      })
      .catch((error) => {
        if (current) onError(error.message)
      })
    return () => {
      current = false
    }
  }, [workspaceId, path, refresh])
  return (
    <div className="file-tree">
      {entries.map((entry) => {
        const expanded = entry.directory && opened.includes(entry.path)
        const Chevron = expanded ? ChevronDown : ChevronRight
        const FolderIcon = expanded ? FolderOpen : Folder
        return (
          <div key={entry.path}>
            <button
              className="tree-file"
              title={entry.path}
              aria-expanded={entry.directory ? expanded : undefined}
              onClick={() => (entry.directory ? onToggle(entry.path) : onFile(entry.path))}
              onContextMenu={(event) => onMenu(event, entry)}
            >
              {entry.directory ? (
                <>
                  <Chevron size={14} aria-hidden="true" />
                  <FolderIcon className="tree-folder" size={17} aria-hidden="true" />
                </>
              ) : (
                <>
                  <span className="tree-spacer" />
                  <FileIcon name={entry.name} />
                </>
              )}
              <span>{entry.name}</span>
            </button>
            {expanded && (
              <div className="tree-children">
                <Tree
                  workspaceId={workspaceId}
                  path={entry.path}
                  refresh={refresh}
                  opened={opened}
                  onToggle={onToggle}
                  onFile={onFile}
                  onMenu={onMenu}
                  onError={onError}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
