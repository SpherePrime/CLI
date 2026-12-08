import { useEffect, useState } from 'react'
import { CalendarClock, Check, Power } from 'lucide-react'
import type {
  CustomAgent,
  CustomWorkflow,
  UpdateCustomAgentInput,
  UpdateWorkflowPatch
} from '../../../../shared/customAgents'
import { Select } from '../../components/Select'
import { formatRelativeNextRun, formatShortTime } from './chainHelpers'

type SchedulePreset =
  | 'manual'
  | 'interval:5'
  | 'interval:15'
  | 'interval:30'
  | 'interval:60'
  | 'interval:360'
  | 'cron'

function derivePreset(entry: CustomAgent | null): SchedulePreset {
  if (!entry) return 'manual'
  if (entry.trigger_type === 'cron') return 'cron'
  if (entry.trigger_type === 'interval' || entry.trigger_type === 'monitor') {
    const mins = entry.interval_minutes || 15
    if (mins === 5 || mins === 15 || mins === 30 || mins === 60 || mins === 360) {
      return `interval:${mins}` as SchedulePreset
    }
    return 'interval:15'
  }
  return 'manual'
}

export function ChainScheduleControl({
  workflow,
  entryAgent,
  compact = false,
  onUpdateWorkflow,
  onUpdateAgent
}: {
  workflow: CustomWorkflow
  entryAgent: CustomAgent | null
  compact?: boolean
  onUpdateWorkflow: (id: string, patch: UpdateWorkflowPatch) => Promise<unknown>
  onUpdateAgent: (id: string, patch: UpdateCustomAgentInput) => Promise<unknown>
}) {
  const [saving, setSaving] = useState(false)
  const [cronDraft, setCronDraft] = useState(entryAgent?.cron_expr || '0 * * * *')

  useEffect(() => {
    setCronDraft(entryAgent?.cron_expr || '0 * * * *')
  }, [entryAgent?.id, entryAgent?.cron_expr])

  const preset = derivePreset(entryAgent)
  const isCron = preset === 'cron'

  const handleToggleEnabled = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (saving) return
    setSaving(true)
    try {
      const nextEnabled = !workflow.enabled
      await onUpdateWorkflow(workflow.id, { enabled: nextEnabled })
      if (entryAgent) {
        await onUpdateAgent(entryAgent.id, { enabled: nextEnabled })
      }
    } finally {
      setSaving(false)
    }
  }

  const handlePresetChange = async (value: string) => {
    if (!entryAgent || saving) return
    setSaving(true)
    try {
      if (value === 'manual') {
        await onUpdateAgent(entryAgent.id, {
          trigger_type: 'manual',
          interval_minutes: 0
        })
      } else if (value === 'cron') {
        const expr = cronDraft.trim() || '0 * * * *'
        setCronDraft(expr)
        await onUpdateAgent(entryAgent.id, {
          trigger_type: 'cron',
          cron_expr: expr
        })
      } else if (value.startsWith('interval:')) {
        const mins = Number(value.split(':')[1]) || 15
        await onUpdateAgent(entryAgent.id, {
          trigger_type: 'interval',
          interval_minutes: mins
        })
      }
    } finally {
      setSaving(false)
    }
  }

  const handleApplyCron = async (e: React.FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!entryAgent || saving || !cronDraft.trim()) return
    setSaving(true)
    try {
      await onUpdateAgent(entryAgent.id, {
        trigger_type: 'cron',
        cron_expr: cronDraft.trim()
      })
    } finally {
      setSaving(false)
    }
  }

  const nextHint =
    workflow.enabled && entryAgent?.next_run_at && entryAgent.trigger_type !== 'manual'
      ? `След. запуск: ${formatShortTime(entryAgent.next_run_at)} (${formatRelativeNextRun(entryAgent.next_run_at)})`
      : entryAgent?.last_run_at
        ? `Последний запуск: ${formatShortTime(entryAgent.last_run_at)}`
        : 'Запускается вручную'

  return (
    <div
      className={`ah-schedule-ctrl ${compact ? 'is-compact' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="ah-schedule-row">
        <button
          type="button"
          className={`ah-power-pill ${workflow.enabled ? 'is-on' : 'is-off'}`}
          disabled={saving}
          title={workflow.enabled ? 'Отключить цепочку' : 'Включить цепочку'}
          onClick={(e) => void handleToggleEnabled(e)}
        >
          <Power size={12} />
          <span>{workflow.enabled ? 'Активна' : 'Выкл'}</span>
        </button>

        {entryAgent && (
          <div className="ah-schedule-select-wrap">
            <CalendarClock size={13} className="ah-schedule-ico" />
            <Select
              value={preset}
              onChange={(val) => void handlePresetChange(val)}
              label="Расписание запуска"
              options={[
                { value: 'manual', label: 'Вручную' },
                { value: 'interval:5', label: 'Каждые 5 мин' },
                { value: 'interval:15', label: 'Каждые 15 мин' },
                { value: 'interval:30', label: 'Каждые 30 мин' },
                { value: 'interval:60', label: 'Каждый час' },
                { value: 'interval:360', label: 'Каждые 6 ч' },
                { value: 'cron', label: 'Свой Cron' }
              ]}
            />
          </div>
        )}
      </div>

      {isCron && entryAgent && (
        <form className="ah-cron-form" onSubmit={(e) => void handleApplyCron(e)}>
          <input
            type="text"
            className="ah-cron-input"
            value={cronDraft}
            onChange={(e) => setCronDraft(e.target.value)}
            placeholder="0 * * * *"
            aria-label="Cron-выражение"
          />
          <button
            type="submit"
            className="ah-cron-save"
            disabled={saving || !cronDraft.trim()}
            title="Сохранить расписание"
          >
            <Check size={12} />
          </button>
        </form>
      )}

      <div className="ah-schedule-meta">{nextHint}</div>
    </div>
  )
}
