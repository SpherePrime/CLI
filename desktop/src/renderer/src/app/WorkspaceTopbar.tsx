import { useCallback } from 'react'
import { sessionTitle } from '../../../shared/sessionTitle'
import { shortcutLabel } from '../../../shared/keybindings'
import { useShortcuts } from '../features/shortcuts/shortcutStore'
import {
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  TextSearch,
  TerminalSquare,
  UserRound
} from 'lucide-react'
import { useI18n } from '../i18n'
import { usePrimeLimits } from '../features/auth/limitsStore'
import { PrimeLimitsWidget } from '../features/auth/PrimeLimitsWidget'
import { ChatActions } from '../features/chat/ChatActions'
import { OrchestratorChatButton } from '../features/chat/OrchestratorChatButton'
import type { Workspace } from './useWorkspace'

export function WorkspaceTopbar({
  workspace: w,
  projectName,
  sidebarVisible,
  toggleSidebar,
  inspectorVisible,
  toggleInspector,
  focusMode,
  toggleFocus,
  searchOpen,
  toggleSearch,
  toolsOpen,
  toggleTools,
  openCommands,
  openBilling,
  customAgentsOpen = false
}: {
  workspace: Workspace
  projectName: string
  sidebarVisible: boolean
  toggleSidebar: () => void
  inspectorVisible: boolean
  toggleInspector: () => void
  focusMode: boolean
  toggleFocus: () => void
  searchOpen: boolean
  toggleSearch: () => void
  toolsOpen: boolean
  toggleTools: () => void
  openCommands: () => void
  openBilling: () => void
  customAgentsOpen?: boolean
}) {
  const { t } = useI18n()
  const limits = usePrimeLimits(w.limitsStore)
  const shortcuts = useShortcuts()
  const isDesigner = w.project?.kind === 'designer'
  const handleRefreshLimits = useCallback(() => w.refreshPrimeLimits(true), [w.refreshPrimeLimits])
  const reconnecting = w.project?.connection === 'reconnecting'
  const ready = w.info.runtime === 'ready' && !reconnecting
  const status = reconnecting
    ? t('Переподключение')
    : w.info.runtime === 'ready'
      ? t('Готов к работе')
      : t('Запускаем Prime')
  return (
    <header className="workspace-topbar">
      {!customAgentsOpen && (
        <button
          className="icon"
          title={sidebarVisible ? t('Скрыть проекты') : t('Показать проекты')}
          aria-label={t('Панель проектов')}
          data-projects-toggle
          onClick={toggleSidebar}
        >
          {sidebarVisible ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
        </button>
      )}
      <div className="breadcrumbs" title={status}>
        <span className={`dot ${ready ? 'green' : 'amber'}`} aria-hidden="true" />
        {customAgentsOpen ? (
          <strong>{t('Агенты')}</strong>
        ) : (
          <>
            <span className="breadcrumb-project">{projectName || t('Рабочее пространство')}</span>
            <ChevronRight size={13} />
            <strong>{sessionTitle(w.session?.title, t('Новый чат'))}</strong>
          </>
        )}
        {!ready && <span className="topbar-status amber-text">{status}</span>}
      </div>
      <button
        className="topbar-search"
        title={`${t('Быстрые действия')} · ${shortcutLabel(shortcuts.commands)}`}
        aria-label={t('Быстрые действия')}
        onClick={openCommands}
      >
        <Search size={15} />
        <span>{t('Поиск и команды')}</span>
        <kbd>{shortcutLabel(shortcuts.commands)}</kbd>
      </button>
      <div className="header-actions">
        {!customAgentsOpen && w.messages.length > 0 && (
          <button
            className={`icon ${searchOpen ? 'active-control' : ''}`}
            title={`${t('Поиск в чате')} · ${shortcutLabel(shortcuts.chatSearch)}`}
            aria-label={t('Поиск в чате')}
            aria-expanded={searchOpen}
            onClick={toggleSearch}
          >
            <TextSearch size={17} />
          </button>
        )}
        {!customAgentsOpen && (
          <ChatActions workspace={w} focusMode={focusMode} toggleFocus={toggleFocus} />
        )}
        {!customAgentsOpen && !isDesigner && (
          <>
            <span className="topbar-divider" />
            <OrchestratorChatButton
              workspace={w}
              variant="topbar"
              onInsertCommand={(command) =>
                window.dispatchEvent(
                  new CustomEvent('prime:insert-chat-command', { detail: { command } })
                )
              }
              onOpenGraph={() =>
                window.dispatchEvent(new CustomEvent('prime:open-chat-orchestrator'))
              }
              onOpenCenter={() =>
                window.dispatchEvent(new CustomEvent('prime:open-orchestrator-center'))
              }
            />
            <button
              className={`icon ${toolsOpen ? 'active-control' : ''}`}
              title={`${t('Терминал проекта')} · ${shortcutLabel(shortcuts.terminal)}`}
              aria-label={t('Терминал проекта')}
              aria-expanded={toolsOpen}
              disabled={!w.project}
              onClick={toggleTools}
            >
              <TerminalSquare size={17} />
            </button>
            <button
              className={`icon ${inspectorVisible ? 'active-control' : ''}`}
              title={t('Рабочая область')}
              aria-label={
                inspectorVisible ? t('Скрыть рабочую область') : t('Показать рабочую область')
              }
              aria-pressed={inspectorVisible}
              data-inspector-toggle
              onClick={toggleInspector}
            >
              {inspectorVisible ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
            </button>
          </>
        )}
        <PrimeLimitsWidget
          limits={limits}
          onRefresh={handleRefreshLimits}
          onOpenBilling={openBilling}
        />
        <button
          type="button"
          className="topbar-account"
          title={
            w.account.email
              ? `${t('Аккаунт')}: ${w.account.email}`
              : w.account.offline
                ? t('Оффлайн-режим')
                : t('Аккаунт')
          }
          aria-label={
            w.account.email
              ? `${t('Аккаунт')}: ${w.account.email}`
              : w.account.offline
                ? t('Оффлайн-режим')
                : t('Аккаунт')
          }
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent('prime:open-settings', { detail: { tab: 'account' } })
            )
          }
        >
          <UserRound size={14} aria-hidden="true" />
          {w.account.email && (
            <span className="topbar-account-email">
              {w.account.email}
            </span>
          )}
        </button>
      </div>
    </header>
  )
}
