import { useMemo, useState } from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Code2,
  FlaskConical,
  FolderGit2,
  Inbox,
  Plus,
  Settings2,
  Sparkles,
  Workflow
} from 'lucide-react'
import type { OrchestratorMission } from '../../../../shared/customAgents'
import {
  missionModeShort,
  missionStatusLabel,
  missionStatusTone,
  workspaceBaseName
} from './orchestratorFormat'

export type OrchestratorCenterView = 'mission' | 'start' | 'inbox'

interface WorkspaceOption {
  id: string
  name: string
  path: string
}

export function MissionSidebar({
  missions,
  workspaces,
  inboxUnread,
  activeView,
  selectedMissionId,
  onSelectView,
  onSelectMission,
  onStartInWorkspace,
  onStartPlayground,
  onOpenMemory,
  onOpenSettings,
  onOpenStudio,
  onOpenEditor
}: {
  missions: OrchestratorMission[]
  workspaces: WorkspaceOption[]
  inboxUnread: number
  activeView: OrchestratorCenterView
  selectedMissionId: string
  onSelectView: (view: OrchestratorCenterView) => void
  onSelectMission: (id: string) => void
  onStartInWorkspace: (workspacePath: string) => void
  onStartPlayground: () => void
  onOpenMemory: () => void
  onOpenSettings: () => void
  onOpenStudio: () => void
  onOpenEditor: () => void
}) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})

  const { grouped, playgroundMissions } = useMemo(() => {
    const pg: OrchestratorMission[] = []
    const byPath = new Map<string, OrchestratorMission[]>()

    for (const ws of workspaces) {
      if (ws.path) byPath.set(ws.path, [])
    }

    for (const m of missions) {
      if (m.is_playground) {
        pg.push(m)
        continue
      }
      const key = m.workspace_path || 'Общее пространство'
      const list = byPath.get(key) || []
      list.push(m)
      byPath.set(key, list)
    }

    const groups = Array.from(byPath.entries()).map(([path, items]) => ({
      path,
      name:
        workspaces.find((w) => w.path === path)?.name || workspaceBaseName(path),
      items
    }))

    return { grouped: groups, playgroundMissions: pg }
  }, [missions, workspaces])

  function toggleGroup(path: string) {
    setCollapsedGroups((prev) => ({ ...prev, [path]: !prev[path] }))
  }

  return (
    <aside className="orch-sidebar" aria-label="Менеджер агентов">
      <div className="orch-sidebar-head">
        <div className="orch-sidebar-title">
          <Sparkles size={15} className="orch-accent-icon" />
          <span>Менеджер агентов</span>
          <span className="orch-version-pill">v2</span>
        </div>
        <button
          type="button"
          className="orch-ghost-btn"
          title="Переключиться в Чат и код (Ctrl+E)"
          onClick={onOpenEditor}
        >
          <Code2 size={14} />
        </button>
      </div>

      <div className="orch-sidebar-primary">
        <button
          type="button"
          className={`orch-nav-item ${activeView === 'inbox' ? 'active' : ''}`}
          onClick={() => onSelectView('inbox')}
        >
          <span className="orch-nav-left">
            <Inbox size={15} />
            <span>Входящие (Inbox)</span>
          </span>
          {inboxUnread > 0 && <span className="orch-unread-pill">{inboxUnread}</span>}
        </button>

        <button
          type="button"
          className={`orch-start-cta ${activeView === 'start' ? 'active' : ''}`}
          onClick={() => onSelectView('start')}
        >
          <Plus size={15} />
          <span>Новая миссия</span>
        </button>
      </div>

      <div className="orch-sidebar-scroll">
        <div className="orch-section-label">
          <span>Воркспейсы</span>
          <button
            type="button"
            className="orch-mini-icon-btn"
            title="Новая миссия"
            onClick={() => onSelectView('start')}
          >
            <Plus size={12} />
          </button>
        </div>

        {grouped.map((group) => {
          const isCollapsed = Boolean(collapsedGroups[group.path])
          return (
            <div className="orch-ws-group" key={group.path}>
              <div className="orch-ws-header">
                <button
                  type="button"
                  className="orch-ws-toggle"
                  onClick={() => toggleGroup(group.path)}
                >
                  {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  <FolderGit2 size={13} className="orch-ws-folder-icon" />
                  <span className="orch-ws-name">{group.name}</span>
                </button>
                <button
                  type="button"
                  className="orch-mini-icon-btn"
                  title={`Новая миссия в ${group.name}`}
                  onClick={() => onStartInWorkspace(group.path)}
                >
                  <Plus size={12} />
                </button>
              </div>

              {!isCollapsed && (
                <div className="orch-ws-items">
                  {group.items.length === 0 ? (
                    <div className="orch-ws-empty">Нет активных миссий</div>
                  ) : (
                    group.items.map((mission) => {
                      const tone = missionStatusTone(mission.status)
                      const isSelected =
                        activeView === 'mission' && selectedMissionId === mission.id
                      return (
                        <button
                          type="button"
                          key={mission.id}
                          className={`orch-mission-item ${isSelected ? 'active' : ''}`}
                          onClick={() => onSelectMission(mission.id)}
                        >
                          <span className={`orch-status-dot tone-${tone}`} />
                          <span className="orch-mission-item-body">
                            <span className="orch-mission-item-title">{mission.title}</span>
                            <span className="orch-mission-item-sub">
                              {missionModeShort(mission.mode)} · {missionStatusLabel(mission.status)}
                            </span>
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>
              )}
            </div>
          )
        })}

        <div className="orch-section-label orch-section-label-spaced">
          <span>Песочница (Playground)</span>
          <button
            type="button"
            className="orch-mini-icon-btn"
            title="Создать эксперимент в Песочнице"
            onClick={onStartPlayground}
          >
            <Plus size={12} />
          </button>
        </div>

        <div className="orch-ws-items">
          {playgroundMissions.length === 0 ? (
            <button
              type="button"
              className="orch-playground-empty"
              onClick={onStartPlayground}
            >
              <FlaskConical size={13} />
              <span>Быстрый изолированный эксперимент</span>
            </button>
          ) : (
            playgroundMissions.map((mission) => {
              const tone = missionStatusTone(mission.status)
              const isSelected = activeView === 'mission' && selectedMissionId === mission.id
              return (
                <button
                  type="button"
                  key={mission.id}
                  className={`orch-mission-item ${isSelected ? 'active' : ''}`}
                  onClick={() => onSelectMission(mission.id)}
                >
                  <span className={`orch-status-dot tone-${tone}`} />
                  <span className="orch-mission-item-body">
                    <span className="orch-mission-item-title">{mission.title}</span>
                    <span className="orch-mission-item-sub">
                      Песочница · {missionStatusLabel(mission.status)}
                    </span>
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>

      <div className="orch-sidebar-footer">
        <button type="button" className="orch-nav-item" onClick={onOpenMemory}>
          <span className="orch-nav-left">
            <BookOpen size={14} />
            <span>Знания и память</span>
          </span>
        </button>
        <button type="button" className="orch-nav-item" onClick={onOpenStudio}>
          <span className="orch-nav-left">
            <Workflow size={14} />
            <span>Студия нод и агентов</span>
          </span>
        </button>
        <button type="button" className="orch-nav-item" onClick={onOpenSettings}>
          <span className="orch-nav-left">
            <Settings2 size={14} />
            <span>Настройки оркестратора</span>
          </span>
        </button>
      </div>
    </aside>
  )
}
