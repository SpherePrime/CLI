import { Hexagon, Maximize2, X } from 'lucide-react'
import type { Workspace } from '../../app/useWorkspace'
import { useI18n } from '../../i18n'
import { SwarmBotBadge } from '../orchestrator/SwarmAvatars'
import { detectChatSlashMode, extractChatSubagents } from './chatOrchestratorBridge'
import { resolveRoleDisplay } from '../models/orchestrator'

export function ChatOrchestratorBar({
  workspace: w,
  draftText,
  onClearSlash,
  onOpenGraph
}: {
  workspace: Workspace
  draftText: string
  onClearSlash: () => void
  onOpenGraph: () => void
}) {
  const { t } = useI18n()
  const slash = detectChatSlashMode(draftText)
  const subagents = extractChatSubagents(w.messages || [])
  const show = Boolean(w.orchestratorEnabled || slash)
  if (!show) return null

  const planner = resolveRoleDisplay('planner', w.config, w.session?.id, [])
  const executor = resolveRoleDisplay('executor', w.config, w.session?.id, [])
  const pairLabel = `${planner.name || 'Planner'} → ${executor.name || 'Executor'}`
  const visibleMembers = subagents.members.slice(0, 4)
  const extraCount = Math.max(0, subagents.members.length - visibleMembers.length)

  return (
    <div className="orch-chat-strip">
      <div className="orch-chat-strip-head">
        {slash ? (
          <span className="orch-chat-slash-badge" title={`${slash.command} · ${slash.label}`}>
            <SwarmBotBadge slug="coordinator" size={16} />
            <code>{slash.command}</code>
            <span>{slash.label}</span>
            <button
              type="button"
              className="orch-chat-slash-clear"
              title={t('Убрать команду')}
              onClick={onClearSlash}
            >
              <X size={11} />
            </button>
          </span>
        ) : (
          <span className="orch-chat-active-pill" title={pairLabel}>
            <Hexagon size={13} />
            <strong>{t('Оркестратор')}</strong>
            <span>{pairLabel}</span>
          </span>
        )}

        <button type="button" className="orch-chat-open-graph" onClick={onOpenGraph}>
          <Maximize2 size={12} />
          <span>{t('Открыть граф и рой')}</span>
          <kbd>Alt+S</kbd>
        </button>
      </div>

      {visibleMembers.length > 0 && (
        <div className="orch-chat-strip-avatars">
          {visibleMembers.map((m) => (
            <span
              key={m.slug}
              className="orch-chat-mini-member"
              title={`@${m.slug}${m.track ? ` · ${m.track}` : ''}`}
            >
              <SwarmBotBadge slug={m.slug} role={m.role} status={m.status} size={15} />
              <span>@{m.slug}</span>
            </span>
          ))}
          {extraCount > 0 && <span className="orch-chat-mini-more">+{extraCount}</span>}
        </div>
      )}
    </div>
  )
}
