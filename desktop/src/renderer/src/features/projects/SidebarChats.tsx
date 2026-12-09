import { sessionTitle } from '../../../../shared/sessionTitle'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, Server, X, Pin, Plus, MessagesSquare, FolderOpen, Palette } from 'lucide-react'
import { useI18n } from '../../i18n'
import type { Project, Session } from '../../../../shared/contracts'
import type { Workspace } from '../../app/useWorkspace'
import { isRemoteWorkspace } from '../../../../shared/remoteWorkspace'
import { isPendingSessionId } from '../../../../shared/pendingSession'
import { orderedProjectPaths } from './projectOrder'
import { orderTopLevelSessions, resolvePersonalSessions } from './personalChats'
import { useProjectReorder } from './useProjectReorder'
import { useSessionReorder } from './useSessionReorder'
import { watchProjectSessions } from './projectSessionEvents'
import { ProjectCard } from './ProjectCard'
import { DeleteProjectDialog } from './DeleteProjectDialog'
import { notifyWarning } from '../notifications/notifications'
import { SidebarSession } from './SidebarSession'
import { handleContextMenuKeyDown } from './contextMenuEscape'
import './projectNavigation.css'
import './projectReorder.css'
import '../designer/designer.css'

export function SidebarChats({
  workspace: w,
  onRemote
}: {
  workspace: Workspace
  onRemote: () => void
}) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const [menu, setMenu] = useState<{ id: string; projectId: string; x: number; y: number } | null>(
    null
  )
  const [renaming, setRenaming] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [otherSessions, setOtherSessions] = useState<Record<string, Session[]>>({})
  const [closedSessions, setClosedSessions] = useState<Record<string, Session[]>>({})
  const [closedPersonalSessions, setClosedPersonalSessions] = useState<Session[]>([])
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [deletingPath, setDeletingPath] = useState<string | null>(null)
  const [removedPaths, setRemovedPaths] = useState<string[]>([])
  const projectIds = w.projects.map((project) => project.id).join('|')
  useEffect(() => {
    return watchProjectSessions(
      w.projects.map((project) => project.id),
      window.prime,
      (projectId, sessions) => setOtherSessions((value) => ({ ...value, [projectId]: sessions }))
    )
  }, [projectIds])
  useEffect(() => {
    if (!w.project?.id) return
    setExpanded((value) => (value[w.project!.id] ? value : { ...value, [w.project!.id]: true }))
  }, [w.project?.id])
  useEffect(() => {
    if (!menu) return
    const pointer = (event: PointerEvent) => {
      if ((event.target as Element).closest?.('.context-menu')) return
      setMenu(null)
    }
    const key = (event: KeyboardEvent) => {
      handleContextMenuKeyDown(event, () => setMenu(null))
    }
    const onScroll = (event: Event) => {
      if ((event.target as Element | null)?.closest?.('.context-menu')) return
      setMenu(null)
    }
    document.addEventListener('pointerdown', pointer)
    document.addEventListener('keydown', key, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', pointer)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [menu])
  const needle = search.trim().toLocaleLowerCase()
  const personal = w.projects.find((project) => project.kind === 'chat')
  const personalId = personal?.id
  const designer = w.projects.find((project) => project.kind === 'designer')
  const folders = w.projects.filter(
    (project) => project.kind !== 'chat' && project.kind !== 'designer'
  )
  const isDesignerView = w.project?.kind === 'designer'
  const projectLabel = (project: Project) =>
    project.remote
      ? `${project.remote.name} · ${project.remote.root.split('/').pop() || '/'}`
      : project.path.split(/[\\/]/).pop()
  const projectPaths = orderedProjectPaths(
    w.preferences.recent.filter((path) => path !== 'chat' && path !== designer?.path),
    folders.map((project) => project.path),
    w.preferences.projectOrder
  ).filter((path) => !removedPaths.includes(path))
  const reorder = useProjectReorder(projectPaths, (projectOrder) => {
    void w.savePreferences({ projectOrder })
  })
  const closedPaths = projectPaths.filter(
    (path) => !folders.some((project) => project.path === path) && !isRemoteWorkspace(path)
  )
  const closedKey = closedPaths.join('|')
  const runtimeReady = w.info.runtime === 'ready'
  useEffect(() => {
    if (!closedKey || !runtimeReady) return
    let cancelled = false
    window.prime
      .projectSessions(closedKey.split('|'))
      .then((result) => {
        if (!cancelled) setClosedSessions(result || {})
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [closedKey, runtimeReady])
  useEffect(() => {
    if (personalId || !runtimeReady) return
    let cancelled = false
    window.prime
      .personalSessions()
      .then((result) => {
        if (!cancelled) setClosedPersonalSessions(Array.isArray(result) ? result : [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [personalId, runtimeReady])
  const orderSessions = (project: Project, sessions: Session[]) =>
    orderTopLevelSessions(sessions, w.preferences.pinned, w.preferences.sessionOrder?.[project.id])
  const sessionsOf = (project: Project) =>
    orderSessions(
      project,
      project.id === w.project?.id ? w.sessions : otherSessions[project.id] || []
    )
  const closedSessionsOf = (path: string) => {
    const project = w.projects.find((item) => item.path === path)
    const sessions = closedSessions[path] || []
    return project
      ? orderSessions(project, sessions)
      : [...sessions].sort((a, b) => (b.created_at || 0) - (a.created_at || 0))
  }
  const sessionIds = (projectId: string) =>
    w.projects
      .filter((project) => project.id === projectId)
      .flatMap((project) => sessionsOf(project).map((session) => session.id))
  const sessionReorder = useSessionReorder(sessionIds, (projectId, ids) => {
    void w.savePreferences({
      sessionOrder: { ...w.preferences.sessionOrder, [projectId]: ids }
    })
  })
  const forgetSessionOrder = (projectId: string, sessionId: string) => {
    const order = w.preferences.sessionOrder?.[projectId]
    if (!order?.includes(sessionId)) return
    void w.savePreferences({
      sessionOrder: {
        ...w.preferences.sessionOrder,
        [projectId]: order.filter((id) => id !== sessionId)
      }
    })
  }
  const deleteChatSession = async (project: Project, session: Session) => {
    try {
      if (project.id === w.project?.id || isPendingSessionId(session.id)) {
        await w.deleteSession(session.id)
        forgetSessionOrder(project.id, session.id)
        return
      }
      await window.prime.call(project.id, 'deleteSession', { sessionId: session.id })
      forgetSessionOrder(project.id, session.id)
      setOtherSessions((value) => ({
        ...value,
        [project.id]: (value[project.id] || []).filter((item) => item.id !== session.id)
      }))
    } catch (error) {
      w.errorHandler(error)
    }
  }
  const openChatSession = async (project: Project, session: Session) => {
    await w.openSession(project, session, otherSessions[project.id])
  }
  const deleteClosedSession = async (path: string, session: Session) => {
    try {
      const opened = await w.openProject(path)
      if (!opened) return
      await w.deleteSession(session.id)
      forgetSessionOrder(opened.id, session.id)
    } catch (error) {
      w.errorHandler(error)
    }
  }
  const deleteClosedPersonalSession = async (session: Session) => {
    try {
      setClosedPersonalSessions((items) => items.filter((item) => item.id !== session.id))
      const opened = personal ?? (await window.prime.openChat())
      await window.prime.call(opened.id, 'deleteSession', { sessionId: session.id })
      forgetSessionOrder(opened.id, session.id)
    } catch (error) {
      w.errorHandler(error)
    }
  }
  const removeProject = async (path: string) => {
    const target = w.projects.find((project) => project.path === path)
    const removed = (target ? sessionsOf(target) : closedSessionsOf(path)).map(
      (session) => session.id
    )
    // The card and its chats disappear at once; the native side finishes the
    // deletion in the background and reports chats it could not remove.
    setRemovedPaths((paths) => (paths.includes(path) ? paths : [...paths, path]))
    setClosedSessions((value) => {
      const next = { ...value }
      delete next[path]
      return next
    })
    setOtherSessions((value) => {
      const next = { ...value }
      for (const project of w.projects) if (project.path === path) delete next[project.id]
      return next
    })
    setDeletingPath(null)
    let warnings: string[] = []
    try {
      warnings = (await w.deleteProject(path)).warnings
    } catch (error) {
      w.errorHandler(error)
    } finally {
      // The saved project list is refreshed by now, so the card no longer needs
      // the local override and a re-opened folder shows up again.
      setRemovedPaths((paths) => paths.filter((item) => item !== path))
    }
    try {
      const saved = await window.prime.preferences()
      await w.savePreferences({
        projectOrder: (saved.projectOrder || []).filter((item) => item !== path),
        pinned: saved.pinned.filter((id) => !removed.includes(id))
      })
    } catch (error) {
      w.errorHandler(error)
    }
    if (warnings.length) notifyWarning(t('Проект удалён не полностью'), warnings.join('; '))
  }
  const personalChats = resolvePersonalSessions({
    personal,
    activeProjectId: w.project?.id,
    activeSessions: w.sessions,
    otherSessions,
    closedPersonalSessions,
    pinned: w.preferences.pinned,
    sessionOrder: w.preferences.sessionOrder
  })
  const recentChats = personalChats.filter(
    (session) =>
      !needle || sessionTitle(session.title, t('Новый чат')).toLocaleLowerCase().includes(needle)
  )

  const isWorking = (project: Project, session: Session) =>
    (project.id === w.project?.id && session.id === w.session?.id && w.busy) ||
    (otherSessions[project.id]?.find((item) => item.id === session.id)?.is_busy ?? session.is_busy)
  const toggle = (id: string, open: boolean) => setExpanded((value) => ({ ...value, [id]: !open }))
  const menuProject = menu ? w.projects.find((project) => project.id === menu.projectId) : null
  const menuSession = menuProject
    ? sessionsOf(menuProject).find((session) => session.id === menu?.id)
    : null
  useEffect(() => {
    if (menu && !menuSession) setMenu(null)
  }, [menu, menuSession])
  const renameSession = async (project: Project, session: Session) => {
    if (!title.trim() || isPendingSessionId(session.id)) return
    try {
      await window.prime.call(project.id, 'renameSession', {
        sessionId: session.id,
        session: { ...session, title: title.trim() }
      })
      setRenaming(null)
      if (project.id === w.project?.id) await w.refresh()
      else
        setOtherSessions((value) => ({
          ...value,
          [project.id]: (value[project.id] || []).map((item) =>
            item.id === session.id ? { ...item, title: title.trim() } : item
          )
        }))
    } catch (error) {
      w.errorHandler(error)
    }
  }
  const createProjectChat = async (project?: Project) => {
    try {
      if (project) {
        await w.selectProject(project)
        await w.createSession()
        return
      }
      await w.newPersonalChat()
    } catch (error) {
      w.errorHandler(error)
    }
  }
  const matching = (session: Session) =>
    !needle || sessionTitle(session.title, t('Новый чат')).toLocaleLowerCase().includes(needle)
  const visited = projectPaths
    .map((path) => folders.find((project) => project.path === path) ?? path)
    .filter((entry) =>
      typeof entry === 'string'
        ? !needle ||
          entry.toLocaleLowerCase().includes(needle) ||
          closedSessionsOf(entry).some(matching)
        : !needle ||
          entry.path.toLocaleLowerCase().includes(needle) ||
          sessionsOf(entry).some(matching)
    )
  const renderSession = (project: Project, session: Session, recent = false) => (
    <SidebarSession
      key={session.id}
      session={session}
      personal={recent}
      active={project.id === w.project?.id && session.id === w.session?.id}
      busy={Boolean(isWorking(project, session))}
      pinned={w.preferences.pinned.includes(session.id)}
      renaming={renaming === session.id}
      title={title}
      onTitle={setTitle}
      onRename={() => renameSession(project, session)}
      rowProps={sessionReorder.rowProps(project.id, session.id)}
      linkProps={sessionReorder.handleProps(project.id, session.id)}
      onCancelRename={() => setRenaming(null)}
      onOpen={() => void openChatSession(project, session)}
      onDelete={() => void deleteChatSession(project, session)}
      onMenu={(x, y) => setMenu({ id: session.id, projectId: project.id, x, y })}
    />
  )
  const renderSessions = (project: Project) =>
    sessionsOf(project)
      .filter(
        (session) =>
          !needle || project.path.toLocaleLowerCase().includes(needle) || matching(session)
      )
      .map((session) => renderSession(project, session))
  const renderClosedSession = (path: string, session: Session) => (
    <SidebarSession
      key={session.id}
      session={session}
      personal={false}
      active={false}
      busy={Boolean(session.is_busy)}
      pinned={w.preferences.pinned.includes(session.id)}
      renaming={false}
      title={title}
      onTitle={setTitle}
      onRename={async () => {}}
      onCancelRename={() => {}}
      onOpen={() => void w.openProjectSession(path, session, closedSessionsOf(path))}
      onDelete={() => void deleteClosedSession(path, session)}
      onMenu={() => {}}
    />
  )
  const renderClosedPersonalSession = (session: Session) => (
    <SidebarSession
      key={session.id}
      session={session}
      personal={true}
      active={false}
      busy={Boolean(session.is_busy)}
      pinned={w.preferences.pinned.includes(session.id)}
      renaming={false}
      title={title}
      onTitle={setTitle}
      onRename={async () => {}}
      onCancelRename={() => {}}
      onOpen={() => void w.openPersonalSession(session, personalChats)}
      onDelete={() => void deleteClosedPersonalSession(session)}
      onMenu={() => {}}
    />
  )
  const designerProject = w.project?.kind === 'designer' ? w.project : designer
  const designerSessions = designerProject ? sessionsOf(designerProject) : []
  const filteredDesignerSessions = designerSessions.filter(matching)
  return (
    <>
      {isDesignerView && designerProject ? (
        <>
          <div className="section-caption navigation-caption designer-sidebar-head">
            <span>
              <Palette size={13} />
              {t('ДИЗАЙНЕР')} <b>{designerSessions.length}</b>
            </span>
            <span className="section-caption-actions">
              <button
                className="icon small"
                aria-label={t('Новый дизайн')}
                title={t('Новый дизайн')}
                onClick={() => void w.newDesignerChat()}
                disabled={w.loading || w.info.runtime !== 'ready'}
              >
                <Plus size={14} />
              </button>
            </span>
          </div>
          <div className="project-search-box">
            <Search size={14} />
            <input
              aria-label={t('Поиск дизайн-чатов')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('Найти дизайн-чат…')}
            />
            {search && (
              <button
                className="icon small"
                aria-label={t('Закрыть поиск')}
                onClick={() => setSearch('')}
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div className="designer-sidebar-list">
            {filteredDesignerSessions.map((session) =>
              renderSession(designerProject, session, true)
            )}
          </div>
          {needle && !filteredDesignerSessions.length && (
            <div className="sidebar-empty">{t('Дизайн-чаты не найдены')}</div>
          )}
          {!needle && !designerSessions.length && (
            <div className="designer-sidebar-empty">
              <p>{t('Создайте первый дизайн-чат для концептов и макетов')}</p>
              <button className="personal-empty-chat" onClick={() => void w.newDesignerChat()}>
                <Plus size={14} />
                {t('Создать первый дизайн-чат')}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="project-navigation-header">
            <div className="section-caption navigation-caption">
              <span className="project-navigation-title">
                <FolderOpen size={16} aria-hidden="true" />
                {t('ПРОЕКТЫ')} <b>{projectPaths.length}</b>
              </span>
              <span className="section-caption-actions">
                <button
                  className="icon small"
                  aria-label={t('Открыть папку')}
                  title={t('Открыть папку')}
                  onClick={() => void w.openFolder()}
                  disabled={w.loading || w.info.runtime !== 'ready'}
                >
                  <FolderOpen size={14} />
                </button>
                <button
                  className="icon small"
                  aria-label={t('Новый проект')}
                  title={t('Новый проект')}
                  onClick={() => void w.openProject()}
                  disabled={w.loading || w.info.runtime !== 'ready'}
                >
                  <Plus size={14} />
                </button>
                <button
                  className="icon small"
                  aria-label={t('SSH-серверы')}
                  title={t('SSH-серверы')}
                  onClick={onRemote}
                  disabled={w.info.runtime !== 'ready'}
                >
                  <Server size={14} />
                </button>
              </span>
            </div>
            <div className="project-search-box">
              <Search size={14} />
              <input
                aria-label={t('Поиск проектов и чатов')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('Найти проект или чат…')}
              />
              {search && (
                <button
                  className="icon small"
                  aria-label={t('Закрыть поиск')}
                  onClick={() => setSearch('')}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
          <div className="project-card-list">
            {visited.map((entry) => {
              const closed = typeof entry === 'string'
              const project = closed ? undefined : entry
              const path = closed ? entry : project!.path
              const name = project
                ? projectLabel(project) || path
                : path.split(/[\\/]/).pop() || path
              const subtitle = project?.remote
                ? `${project.remote.user}@${project.remote.host}`
                : path.replace(/[\\/][^\\/]+[\\/]?$/, '') || path
              const open = Boolean(needle || expanded[project ? project.id : path])
              const closedChats = closedSessionsOf(path)
              return (
                <ProjectCard
                  key={path}
                  name={name}
                  path={path}
                  subtitle={closed ? t('Не открыт') : subtitle}
                  active={project?.id === w.project?.id}
                  open={open}
                  closed={closed}
                  remote={Boolean(project?.remote)}
                  ready={project?.connection === 'ready'}
                  count={project ? sessionsOf(project).length : closedChats.length}
                  headingProps={reorder.headingProps(path)}
                  buttonProps={reorder.buttonProps(path)}
                  onToggle={() => toggle(project ? project.id : path, open)}
                  onClose={() => setDeletingPath(path)}
                  onNewChat={() =>
                    void (project ? createProjectChat(project) : w.openProjectNewChat(path))
                  }
                >
                  {project ? (
                    sessionsOf(project).length ? (
                      renderSessions(project)
                    ) : (
                      <button
                        className="project-empty-chat"
                        onClick={() => void createProjectChat(project)}
                      >
                        <Plus size={13} />
                        {t('Создать первый чат')}
                      </button>
                    )
                  ) : (
                    <>
                      {closedChats.length ? (
                        closedChats
                          .filter((session) => !needle || matching(session))
                          .map((session) => renderClosedSession(path, session))
                      ) : (
                        <button
                          className="project-empty-chat"
                          onClick={() => void w.openProjectNewChat(path)}
                        >
                          <Plus size={13} />
                          {t('Создать первый чат')}
                        </button>
                      )}
                    </>
                  )}
                </ProjectCard>
              )
            })}
          </div>
          {needle && !visited.length && !recentChats.length && (
            <div className="sidebar-empty">{t('Проекты и чаты не найдены')}</div>
          )}
          <section className="personal-chat-section" aria-label={t('Личные чаты')}>
            <div className="section-caption navigation-caption recent-caption">
              <span>
                <MessagesSquare size={13} />
                {t('ЛИЧНЫЕ ЧАТЫ')}
                <b>{personalChats.length}</b>
              </span>
              <button
                className="icon small"
                aria-label={t('Новый личный чат')}
                title={t('Новый личный чат')}
                disabled={w.loading || w.info.runtime !== 'ready'}
                onClick={() => void createProjectChat()}
              >
                <Plus size={14} />
              </button>
            </div>
            <p className="personal-chat-hint">{t('Без проекта')}</p>
            {recentChats.map((session) =>
              personal
                ? renderSession(personal, session, true)
                : renderClosedPersonalSession(session)
            )}
            {!needle && !recentChats.length && (
              <button className="personal-empty-chat" onClick={() => void createProjectChat()}>
                <Plus size={14} />
                {t('Начать личный чат')}
              </button>
            )}
          </section>
          {!w.projects.length && !visited.length && (
            <div className="sidebar-empty">
              {t('Откройте папку, чтобы начать работу с проектом')}
            </div>
          )}
        </>
      )}
      {menu &&
        menuSession &&
        createPortal(
          <div
            className="context-menu fly"
            style={{
              top: Math.max(8, Math.min(menu.y, window.innerHeight - 96)),
              left: Math.max(8, Math.min(menu.x, window.innerWidth - 190))
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              onClick={() => {
                void w.savePreferences({
                  pinned: w.preferences.pinned.includes(menuSession.id)
                    ? w.preferences.pinned.filter((id) => id !== menuSession.id)
                    : [...w.preferences.pinned, menuSession.id]
                })
                setMenu(null)
              }}
            >
              <Pin size={14} />
              {w.preferences.pinned.includes(menuSession.id) ? t('Открепить') : t('Закрепить')}
            </button>
            <button
              onClick={() => {
                setTitle(menuSession.title)
                setRenaming(menuSession.id)
                setMenu(null)
              }}
            >
              {t('Переименовать')}
            </button>
          </div>,
          document.body
        )}
      {deletingPath && (
        <DeleteProjectDialog
          close={() => setDeletingPath(null)}
          remove={() => removeProject(deletingPath)}
        />
      )}
    </>
  )
}
