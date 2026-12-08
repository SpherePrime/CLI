import type { MissionMode, MissionReviewPolicy, MissionStatus } from '../../../../shared/customAgents'

export function missionModeLabel(mode: string): string {
  switch (mode as MissionMode) {
    case 'swarm':
      return '/swarm · Рой'
    case 'boost':
      return '/boost · Глубокий разбор'
    case 'teamwork':
      return '/teamwork · Вехи'
    case 'plan':
      return '/plan · Строгий план'
    default:
      return 'Orchestrator'
  }
}

export function missionModeShort(mode: string): string {
  switch (mode as MissionMode) {
    case 'swarm':
      return '/swarm'
    case 'boost':
      return '/boost'
    case 'teamwork':
      return '/teamwork'
    case 'plan':
      return '/plan'
    default:
      return 'Orchestrator'
  }
}

export function missionStatusLabel(status: string): string {
  switch (status as MissionStatus) {
    case 'planning':
      return 'Планирование'
    case 'awaiting_review':
      return 'Ждёт ревью'
    case 'executing':
      return 'Выполняется'
    case 'verifying':
      return 'Верификация'
    case 'completed':
      return 'Готово'
    case 'failed':
      return 'Ошибка'
    case 'cancelled':
      return 'Остановлено'
    default:
      return status || 'В процессе'
  }
}

export function missionStatusTone(status: string): 'accent' | 'amber' | 'green' | 'red' | 'muted' {
  switch (status as MissionStatus) {
    case 'planning':
    case 'executing':
    case 'verifying':
      return 'accent'
    case 'awaiting_review':
      return 'amber'
    case 'completed':
      return 'green'
    case 'failed':
      return 'red'
    default:
      return 'muted'
  }
}

export function reviewPolicyLabel(policy: string): string {
  switch (policy as MissionReviewPolicy) {
    case 'agent_decides':
      return 'Агент решает'
    case 'always_proceed':
      return 'Всегда авто'
    default:
      return 'Запрос ревью'
  }
}

export function nextReviewPolicy(policy: string): MissionReviewPolicy {
  if (policy === 'request_review') return 'agent_decides'
  if (policy === 'agent_decides') return 'always_proceed'
  return 'request_review'
}

export function memberStatusLabel(status: string): string {
  switch (status) {
    case 'active':
      return 'Работает'
    case 'verifying':
      return 'Проверка'
    case 'parked':
      return 'Ожидание · 0 tok'
    case 'done':
      return 'Готово'
    case 'error':
      return 'Ошибка'
    default:
      return status
  }
}

export function formatShortTime(ts?: number): string {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

export function workspaceBaseName(workspacePath?: string): string {
  if (!workspacePath) return 'Без проекта'
  const parts = workspacePath.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] || workspacePath
}
