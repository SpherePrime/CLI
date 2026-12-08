import { useMemo, useState } from 'react'
import { Check, ChevronDown, Compass, Cpu, Search, ShieldCheck } from 'lucide-react'
import type { Workspace } from '../../app/useWorkspace'
import { Select } from '../../components/Select'
import { useI18n } from '../../i18n'
import { realSessionId } from '../../../../shared/pendingSession'
import { buildModelGroups, modelIdentity } from '../models/modelPreferences'
import { useModelCapabilities } from '../models/useModelCapabilities'
import {
  hasExplicitRoleOverride,
  resolveRoleDisplay,
  resolveRoleReasoning,
  roleReasoningOptions,
  type OrchestratorRole
} from '../models/orchestrator'
import { reasoningLabel } from '../models/reasoning'
import { AgentSettings } from './AgentSettings'
import type { OrchestratorExecutionMode, OrchestratorReviewPolicy } from '../../../../shared/contracts'

const ROLE_META: Array<{
  id: OrchestratorRole
  title: string
  hint: string
  icon: typeof Compass
}> = [
  {
    id: 'planner',
    title: 'Планировщик (Planner)',
    hint: 'Исследует задачу read-only, составляет план и контролирует результат.',
    icon: Compass
  },
  {
    id: 'executor',
    title: 'Исполнитель (Executor)',
    hint: 'Вносит правки в код, запускает команды и выполняет шаги плана.',
    icon: Cpu
  },
  {
    id: 'verifier',
    title: 'Верификатор (Verifier)',
    hint: 'Проверяет результат по критериям и выносит вердикт PASS / REWORK.',
    icon: ShieldCheck
  }
]

const REVIEW_POLICY_OPTIONS: Array<{ value: OrchestratorReviewPolicy; label: string }> = [
  { value: 'request_review', label: 'Запрос ревью (пауза перед выполнением)' },
  { value: 'agent_decides', label: 'Агент решает (пауза на сложных задачах)' },
  { value: 'always_proceed', label: 'Всегда авто (без пауз)' }
]

const EXECUTION_MODE_OPTIONS: Array<{ value: OrchestratorExecutionMode; label: string }> = [
  { value: 'planning', label: 'Планирование — сначала план и контракты' },
  { value: 'fast', label: 'Быстрый — сразу к выполнению' }
]

export function OrchestratorSettingsTab({ workspace: w }: { workspace: Workspace }) {
  const { t } = useI18n()
  const [scope, setScope] = useState(0)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [failed, setFailed] = useState(false)
  const [pickingRole, setPickingRole] = useState<OrchestratorRole | null>(null)
  const [modelQuery, setModelQuery] = useState('')

  const { models, loading: modelsLoading } = useModelCapabilities(w)
  const sessionId = realSessionId(w.session)
  const orch = w.config?.orchestrator || {}
  const finalReview = orch.final_review !== false
  const worktreeIsolation = orch.worktree_isolation !== false
  const zeroTokenParking = orch.zero_token_parking !== false
  const checkpointsEnabled = orch.checkpoints_enabled !== false
  const reviewPolicy: OrchestratorReviewPolicy = orch.review_policy || 'request_review'
  const executionMode: OrchestratorExecutionMode = orch.execution_mode || 'planning'

  const roleDisplays = useMemo(
    () => ({
      planner: resolveRoleDisplay('planner', w.config, sessionId, models),
      executor: resolveRoleDisplay('executor', w.config, sessionId, models),
      verifier: resolveRoleDisplay('verifier', w.config, sessionId, models)
    }),
    [w.config, sessionId, models]
  )

  const modelGroups = useMemo(
    () =>
      buildModelGroups(
        models,
        w.preferences.recentModels,
        w.preferences.favoriteModels,
        modelQuery
      ),
    [models, w.preferences.recentModels, w.preferences.favoriteModels, modelQuery]
  )

  async function applyPatch(patch: Parameters<Workspace['setOrchestrator']>[0]) {
    setSaving(true)
    setStatus('')
    setFailed(false)
    try {
      await w.setOrchestrator({ ...patch, scope })
      setStatus(t('Сохранено'))
    } catch (error) {
      setFailed(true)
      setStatus(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="orch-settings-tab">
      <h3>{t('Настройки оркестратора')}</h3>
      <p className="muted">
        {t('Модели ролей, политика ревью, изоляция веток и параметры роя агентов.')}
      </p>

      <label className="form-label">
        {t('Область')}
        <Select
          label={t('Область')}
          value={String(scope)}
          onChange={(value) => setScope(Number(value))}
          options={[
            { value: '0', label: t('Глобально') },
            ...(w.project?.kind === 'project' ? [{ value: '1', label: t('Этот проект') }] : [])
          ]}
        />
      </label>

      <fieldset className="settings-fields" disabled={saving || !w.project}>
        <legend>{t('Активация')}</legend>
        <label className="setting-toggle">
          <span>
            <strong>{t('Оркестратор для новых чатов')}</strong>
            <small>{t('Включать режим Планировщик + Исполнитель по умолчанию')}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={Boolean(orch.enabled)}
            onChange={(e) => void applyPatch({ defaultEnabled: e.target.checked })}
          />
        </label>

        {w.session && (
          <label className="setting-toggle">
            <span>
              <strong>{t('Активен в текущем чате')}</strong>
              <small>{t('Быстрое переключение для открытой беседы')}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={Boolean(w.orchestratorEnabled)}
              onChange={(e) => void applyPatch({ enabled: e.target.checked })}
            />
          </label>
        )}
      </fieldset>

      <fieldset className="settings-fields" disabled={saving || !w.project}>
        <legend>{t('Модели ролей')}</legend>
        <div className="orch-settings-roles">
          {ROLE_META.map((roleMeta) => {
            const Icon = roleMeta.icon
            const display = roleDisplays[roleMeta.id]
            const isExplicit = hasExplicitRoleOverride(w.config, roleMeta.id)
            const isOpen = pickingRole === roleMeta.id
            return (
              <div key={roleMeta.id} className="orch-settings-role-card">
                <div className="orch-settings-role-top">
                  <div className="orch-settings-role-info">
                    <span className="orch-settings-role-ico">
                      <Icon size={15} />
                    </span>
                    <div>
                      <div className="orch-settings-role-title">
                        <strong>{t(roleMeta.title)}</strong>
                        {!isExplicit && (
                          <span className="orch-settings-badge">{t('Авто')}</span>
                        )}
                      </div>
                      <small>{t(roleMeta.hint)}</small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`orch-settings-model-btn ${isOpen ? 'is-open' : ''}`}
                    onClick={() => {
                      setModelQuery('')
                      setPickingRole(isOpen ? null : roleMeta.id)
                    }}
                  >
                    <span>
                      {display.name || t('Модель не выбрана')}
                      {display.provider ? ` · ${display.provider}` : ''}
                    </span>
                    <ChevronDown size={14} />
                  </button>
                </div>

                {display.reasoningOptions.length > 0 && (
                  <div className="orch-settings-reasoning-row">
                    <span className="orch-settings-reasoning-label">
                      {t('Уровень размышлений')}
                    </span>
                    <div className="segmented" role="group" aria-label={roleMeta.title}>
                      {display.reasoningOptions.map((level) => {
                        const active = display.reasoning === level
                        return (
                          <button
                            key={level}
                            type="button"
                            className={active ? 'active' : ''}
                            disabled={!display.ref}
                            onClick={() => {
                              if (!display.ref) return
                              void applyPatch({
                                [roleMeta.id]: {
                                  provider: display.ref.provider,
                                  model: display.ref.model,
                                  reasoning_mode: level
                                }
                              })
                            }}
                          >
                            {reasoningLabel(level, t)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {isOpen && (
                  <div className="orch-settings-model-drawer">
                    <label className="orch-settings-search">
                      <Search size={13} />
                      <input
                        type="text"
                        value={modelQuery}
                        placeholder={t('Найти модель или провайдера')}
                        onChange={(e) => setModelQuery(e.target.value)}
                      />
                    </label>
                    <div className="orch-settings-model-list" role="listbox">
                      <button
                        type="button"
                        className={`orch-settings-model-opt ${!isExplicit ? 'selected' : ''}`}
                        onClick={() => {
                          setPickingRole(null)
                          void applyPatch({ [roleMeta.id]: { provider: '', model: '' } })
                        }}
                      >
                        <div>
                          <strong>{t('По умолчанию (авто)')}</strong>
                          <small>
                            {roleMeta.id === 'executor'
                              ? t('Использует быструю / основную модель')
                              : roleMeta.id === 'verifier'
                                ? t('Наследует модель планировщика')
                                : t('Использует модель чата / основную')}
                          </small>
                        </div>
                        {!isExplicit && <Check size={14} />}
                      </button>

                      {modelsLoading && models.length === 0 ? (
                        <div className="orch-settings-empty">{t('Загружаем каталог моделей…')}</div>
                      ) : modelGroups.length === 0 ? (
                        <div className="orch-settings-empty">{t('Модели не найдены')}</div>
                      ) : (
                        modelGroups.map((group) => (
                          <div key={group.id} className="orch-settings-model-group">
                            <div className="orch-settings-group-title">{group.name}</div>
                            {group.models.map((m) => {
                              const isSelected =
                                isExplicit &&
                                display.ref?.provider === m.provider_id &&
                                display.ref?.model === m.model_id
                              return (
                                <button
                                  key={`${group.id}:${modelIdentity({ provider: m.provider_id, model: m.model_id })}`}
                                  type="button"
                                  disabled={Boolean(m.locked)}
                                  className={`orch-settings-model-opt ${isSelected ? 'selected' : ''}`}
                                  onClick={() => {
                                    const allowed = roleReasoningOptions(roleMeta.id, m)
                                    const nextReasoning = allowed.includes(display.reasoning)
                                      ? display.reasoning
                                      : resolveRoleReasoning(roleMeta.id, undefined, m)
                                    setPickingRole(null)
                                    void applyPatch({
                                      [roleMeta.id]: {
                                        provider: m.provider_id,
                                        model: m.model_id,
                                        ...(nextReasoning ? { reasoning_mode: nextReasoning } : {})
                                      }
                                    })
                                  }}
                                >
                                  <div>
                                    <strong>{m.name || m.model_id}</strong>
                                    <small>{m.provider_name || m.provider_id}</small>
                                  </div>
                                  {isSelected && <Check size={14} />}
                                </button>
                              )
                            })}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </fieldset>

      <fieldset className="settings-fields" disabled={saving || !w.project}>
        <legend>{t('Процесс и изолированность')}</legend>

        <label className="form-label">
          {t('Политика ревью плана')}
          <Select
            label={t('Политика ревью плана')}
            value={reviewPolicy}
            onChange={(value) =>
              void applyPatch({ reviewPolicy: value as OrchestratorReviewPolicy })
            }
            options={REVIEW_POLICY_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
          />
        </label>

        <label className="form-label">
          {t('Режим запуска по умолчанию')}
          <Select
            label={t('Режим запуска по умолчанию')}
            value={executionMode}
            onChange={(value) =>
              void applyPatch({ executionMode: value as OrchestratorExecutionMode })
            }
            options={EXECUTION_MODE_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
          />
        </label>

        <label className="setting-toggle">
          <span>
            <strong>{t('Финальная проверка планировщиком')}</strong>
            <small>{t('Read-only аудит изменений после работы исполнителя')}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={finalReview}
            onChange={(e) => void applyPatch({ finalReview: e.target.checked })}
          />
        </label>

        <label className="setting-toggle">
          <span>
            <strong>{t('Изоляция в git worktree')}</strong>
            <small>{t('Запускать параллельных воркеров роя в отдельных ветках')}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={worktreeIsolation}
            onChange={(e) => void applyPatch({ worktreeIsolation: e.target.checked })}
          />
        </label>

        <label className="setting-toggle">
          <span>
            <strong>{t('Zero-Token Parking')}</strong>
            <small>{t('Парковать завершивших воркеров с нулевым расходом токенов до @упоминания')}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={zeroTokenParking}
            onChange={(e) => void applyPatch({ zeroTokenParking: e.target.checked })}
          />
        </label>

        <label className="setting-toggle">
          <span>
            <strong>{t('Чекпоинты StateGraph')}</strong>
            <small>{t('Сохранять состояния графа для пауз, отката и Time-Travel')}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={checkpointsEnabled}
            onChange={(e) => void applyPatch({ checkpointsEnabled: e.target.checked })}
          />
        </label>
      </fieldset>

      <AgentSettings key={w.project?.id} workspace={w} />

      {status && (
        <p role="status" className={`settings-status ${failed ? '' : 'success'}`}>
          {status}
        </p>
      )}
    </div>
  )
}
