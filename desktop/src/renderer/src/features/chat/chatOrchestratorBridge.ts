import type { Message, WorkspaceConfig } from '../../../../shared/contracts'
import type {
  BlackboardEntry,
  MissionArtifact,
  MissionDetail,
  MissionGraphStep,
  MissionMember,
  MissionMode,
  MissionStatus
} from '../../../../shared/customAgents'
import { resolveRoleDisplay } from '../models/orchestrator'

export type DetectedSlashCommand = {
  command: '/swarm' | '/boost' | '/teamwork' | '/plan'
  mode: MissionMode
  label: string
  description: string
}

const SLASH_META: Record<DetectedSlashCommand['command'], Omit<DetectedSlashCommand, 'command'>> = {
  '/swarm': {
    mode: 'swarm',
    label: 'Параллельный рой',
    description: 'Воркеры по трекам + доска + верификация'
  },
  '/boost': {
    mode: 'boost',
    label: 'Глубокий разбор',
    description: 'Итеративный цикл решение → критика → фикс'
  },
  '/teamwork': {
    mode: 'teamwork',
    label: 'Команда по вехам',
    description: 'Explorer · Worker · Critic · Auditor'
  },
  '/plan': {
    mode: 'plan',
    label: 'Строгий план',
    description: 'Read-only планировщик с паузой на ревью'
  }
}

export function detectChatSlashMode(text: string): DetectedSlashCommand | null {
  const m = text.match(/^\s*(\/(?:swarm|boost|teamwork|plan))(?:\s|$)/i)
  if (!m) return null
  const cmd = m[1].toLowerCase() as DetectedSlashCommand['command']
  return { command: cmd, ...SLASH_META[cmd] }
}

export function extractChatSubagents(
  messages: Message[],
  busy = false
): { members: MissionMember[]; runningCount: number } {
  const toolResults = new Map<string, { isError: boolean }>()
  for (const msg of messages) {
    for (const part of msg.parts || []) {
      if (part.type === 'tool_result' && part.data?.tool_call_id) {
        toolResults.set(String(part.data.tool_call_id), { isError: Boolean(part.data.is_error) })
      }
    }
  }
  const map = new Map<string, MissionMember>()
  let idx = 0
  for (const msg of messages) {
    for (const part of msg.parts || []) {
      if (part.type !== 'tool_call') continue
      const toolName = String(part.data?.name || '')
      if (
        toolName !== 'agent' &&
        toolName !== 'agent_message' &&
        toolName !== 'custom_agent_swarm' &&
        toolName !== 'custom_agent_dispatch'
      ) {
        continue
      }
      idx += 1
      const input = parseToolInput(part.data?.input)
      const slug = slugFromAgentCall(input, idx)
      const role = String(input.agent || input.role || 'worker')
      const prompt = stripAnsiAndTags(String(input.prompt || input.task || input.goal || ''))
      const res = part.data?.id ? toolResults.get(String(part.data.id)) : undefined
      const status: MissionMember['status'] = res?.isError
        ? 'error'
        : res
          ? 'done'
          : busy
            ? 'active'
            : 'done'
      map.set(slug, {
        id: slug,
        slug,
        name: String(input.name || slug),
        role,
        model: 'auto',
        status,
        track: prompt.slice(0, 88),
        token_overhead: status === 'done' ? 0 : 1,
        progress: res ? 100 : 50
      })
    }
  }
  const members = Array.from(map.values())
  const runningCount = members.filter((m) => m.status === 'active' || m.status === 'verifying').length
  return { members, runningCount }
}

const ANSI_PATTERN = /\u001b\[[0-9;]*[a-zA-Z]/g

function stripAnsiAndTags(raw: string): string {
  return raw
    .replace(ANSI_PATTERN, '')
    .replace(/<system_reminder>[\s\S]*?<\/system_reminder>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isAutomatedSystemPrompt(text: string): boolean {
  if (!text) return true
  const lower = text.toLowerCase()
  if (lower.startsWith('background job ') && lower.includes('finished with exit code')) return true
  if (lower.startsWith('continue the task from where it stopped')) return true
  if (lower.startsWith('here is the media content from the tool result')) return true
  if (lower.startsWith('the remaining ') && lower.includes('images from the tool result')) return true
  if (lower.startsWith('existing team workers in this chat:')) return true
  if (lower.startsWith('this is an automatic notice')) return true
  return false
}

function extractMessageText(msg: Message): string {
  const texts: string[] = []
  for (const part of msg.parts || []) {
    if (part.type === 'text' && typeof part.data?.text === 'string') {
      const cleaned = stripAnsiAndTags(part.data.text)
      if (cleaned) texts.push(cleaned)
    }
  }
  return texts.join('\n').trim()
}

function parseToolInput(raw: unknown): Record<string, unknown> {
  if (!raw) return {}
  if (typeof raw === 'object') return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return typeof parsed === 'object' && parsed ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return {}
}

function slugFromAgentCall(input: Record<string, unknown>, idx: number): string {
  const candidate = String(
    input.name || input.slug || input.worker_id || input.agent || `worker-${idx}`
  )
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return candidate || `worker-${idx}`
}

function summarizeToolAction(toolName: string, input: Record<string, unknown>): string {
  const pathVal = String(input.file_path || input.path || '')
  const fileName = pathVal ? pathVal.split(/[/\\]/).pop() || pathVal : ''
  const desc = stripAnsiAndTags(String(input.description || input.pattern || input.query || ''))
  if (fileName) return `${toolName}: ${fileName}`
  if (desc) return `${toolName}: ${desc.slice(0, 80)}`
  return toolName
}

function phaseTrackLabel(phase: string): string {
  if (phase === 'plan') return 'Планирование и анализ задачи'
  if (phase === 'execute') return 'Выполнение плана'
  if (phase === 'review') return 'Проверка и верификация результата'
  return 'Планирование и координация чата'
}

export function buildChatMissionDetail(params: {
  messages: Message[]
  sessionTitle?: string
  sessionGoal?: string
  workspacePath?: string
  config?: WorkspaceConfig
  sessionId?: string
  busy: boolean
  orchestratorActive?: boolean
}): MissionDetail {
  const { messages, sessionTitle, sessionGoal, workspacePath, config, sessionId, busy } = params
  const plannerDisplay = resolveRoleDisplay('planner', config, sessionId, [])
  const executorDisplay = resolveRoleDisplay('executor', config, sessionId, [])
  const plannerModel = plannerDisplay.name || config?.models?.large?.model || 'auto'
  const executorModel = executorDisplay.name || config?.models?.small?.model || 'auto'

  const toolResults = new Map<string, { isError: boolean; content: string }>()
  for (const msg of messages) {
    for (const part of msg.parts || []) {
      if (part.type === 'tool_result' && part.data?.tool_call_id) {
        toolResults.set(String(part.data.tool_call_id), {
          isError: Boolean(part.data.is_error),
          content: stripAnsiAndTags(String(part.data.content || ''))
        })
      }
    }
  }

  let detectedMode: MissionMode = 'orchestrator'
  let latestUserGoal = stripAnsiAndTags(sessionGoal || '')
  let latestPhase: string = ''
  let latestCoordinatorTrack = ''
  let latestExecutorTrack = ''
  let observedPlannerModel = plannerModel
  let observedExecutorModel = executorModel
  let executorReturned = false
  const workerMap = new Map<string, MissionMember>()
  const blackboard: BlackboardEntry[] = []
  const steps: MissionGraphStep[] = []
  const nowSec = Math.floor(Date.now() / 1000)

  let callCounter = 0
  let hasOrchestratorPhases = Boolean(params.orchestratorActive)

  for (const msg of messages) {
    const ts = msg.created_at || nowSec
    if (msg.role === 'user') {
      const text = extractMessageText(msg)
      if (!isAutomatedSystemPrompt(text)) {
        const slash = detectChatSlashMode(text)
        if (slash) detectedMode = slash.mode
        if (!latestUserGoal) {
          latestUserGoal = text.slice(0, 260)
        }
      }
    }
    if (msg.orchestrator_phase) {
      hasOrchestratorPhases = true
      latestPhase = msg.orchestrator_phase
      if ((msg.orchestrator_phase === 'plan' || msg.orchestrator_phase === 'review') && msg.model) {
        observedPlannerModel = msg.model
      }
      if (msg.orchestrator_phase === 'execute') {
        if (msg.model) observedExecutorModel = msg.model
        const existingExec = workerMap.get('executor')
        workerMap.set('executor', {
          id: 'executor',
          slug: 'executor',
          name: 'Исполнитель',
          role: 'executor',
          model: observedExecutorModel,
          status: existingExec?.status || (busy ? 'active' : 'done'),
          track: existingExec?.track || latestExecutorTrack || 'Выполнение переданного плана',
          token_overhead: busy ? 1 : 0,
          progress: busy ? 60 : 100
        })
      }
      if (msg.orchestrator_phase === 'review' && workerMap.has('executor') && !executorReturned) {
        executorReturned = true
        steps.push({
          seq: steps.length + 1,
          title: '@executor вернул результат координатору',
          phase: 'verify',
          timestamp: ts,
          active_ids: busy ? ['coordinator'] : [],
          done_ids: busy ? ['executor'] : ['coordinator', 'executor'],
          parked_ids: [],
          edges: [{ from: 'executor', to: 'coordinator', count: 1 }]
        })
      }
    }

    const msgActor =
      msg.orchestrator_phase === 'execute' && workerMap.has('executor') ? 'executor' : 'coordinator'
    const msgToolActions: string[] = []

    for (const part of msg.parts || []) {
      if (part.type !== 'tool_call') continue
      const toolName = String(part.data?.name || '')
      const input = parseToolInput(part.data?.input)
      const result = part.data?.id ? toolResults.get(String(part.data.id)) : undefined
      const finished = Boolean(result)

      if (toolName === 'handoff_to_executor') {
        hasOrchestratorPhases = true
        executorReturned = false
        const plan = stripAnsiAndTags(String(input.plan || ''))
        if (plan) {
          latestExecutorTrack = plan.slice(0, 96)
        }
        workerMap.set('executor', {
          id: 'executor',
          slug: 'executor',
          name: 'Исполнитель',
          role: 'executor',
          model: observedExecutorModel,
          status: result?.isError ? 'error' : 'active',
          track: latestExecutorTrack || 'Выполнение переданного плана',
          token_overhead: 1,
          progress: 60
        })
        blackboard.push({
          id: `bb-handoff-${msg.id}-${String(part.data?.id || blackboard.length)}`,
          chain_id: msg.session_id || 'chat',
          run_id: msg.id,
          from_agent_id: 'coordinator',
          from_agent_name: '@coordinator',
          to_agent_id: 'executor',
          topic: 'handoff → @executor',
          payload: plan ? plan.slice(0, 320) : 'Передача задачи исполнителю',
          status: finished ? 'done' : 'open',
          created_at: ts
        })
        steps.push({
          seq: steps.length + 1,
          title: 'Координатор передал план @executor',
          phase: 'execute',
          timestamp: ts,
          active_ids: ['executor'],
          done_ids: [],
          parked_ids: [],
          edges: [{ from: 'coordinator', to: 'executor', count: 1 }]
        })
        continue
      }

      if (
        toolName !== 'agent' &&
        toolName !== 'agent_message' &&
        toolName !== 'custom_agent_swarm' &&
        toolName !== 'custom_agent_dispatch'
      ) {
        if (msg.role === 'assistant' && (msg.orchestrator_phase || hasOrchestratorPhases)) {
          const actionSummary = summarizeToolAction(toolName, input)
          msgToolActions.push(actionSummary)
          if (msgActor === 'executor') {
            latestExecutorTrack = actionSummary
          } else {
            latestCoordinatorTrack = actionSummary
          }
        }
        continue
      }
      callCounter += 1
      const slug = slugFromAgentCall(input, callCounter)
      const role = String(input.agent || input.role || 'worker')
      const prompt = stripAnsiAndTags(String(input.prompt || input.task || input.goal || ''))

      const existing = workerMap.get(slug)
      const memberStatus: MissionMember['status'] = result?.isError
        ? 'error'
        : finished
          ? 'done'
          : busy
            ? 'active'
            : 'done'

      workerMap.set(slug, {
        id: slug,
        slug,
        name: String(input.name || slug),
        role,
        model: role === 'review' || role === 'plan' ? plannerModel : executorModel,
        status: memberStatus,
        track: prompt ? prompt.slice(0, 88) : existing?.track || `Задача #${callCounter}`,
        token_overhead: memberStatus === 'done' ? 0 : 1,
        progress: finished ? 100 : 55
      })

      blackboard.push({
        id: `bb-call-${msg.id}-${String(part.data?.id || blackboard.length)}`,
        chain_id: msg.session_id || 'chat',
        run_id: msg.id,
        from_agent_id: 'coordinator',
        from_agent_name: '@coordinator',
        to_agent_id: slug,
        topic: `dispatch → @${slug}`,
        payload: prompt ? `@${slug} ${prompt.slice(0, 280)}` : `Запущен агент @${slug}`,
        status: finished ? 'done' : 'open',
        created_at: ts
      })

      steps.push({
        seq: steps.length + 1,
        title: `Координатор делегировал задачу @${slug}`,
        phase: latestPhase || 'execute',
        timestamp: ts,
        active_ids: finished ? ['coordinator'] : ['coordinator', slug],
        done_ids: Array.from(workerMap.values())
          .filter((m) => m.status === 'done')
          .map((m) => m.slug),
        parked_ids: [],
        edges: [{ from: 'coordinator', to: slug, count: 1 }]
      })

      if (result && result.content) {
        blackboard.push({
          id: `bb-res-${msg.id}-${String(part.data?.id || blackboard.length)}`,
          chain_id: msg.session_id || 'chat',
          run_id: msg.id,
          from_agent_id: slug,
          from_agent_name: `@${slug}`,
          to_agent_id: 'coordinator',
          topic: result.isError ? 'error' : 'report',
          payload: result.content.slice(0, 320),
          status: result.isError ? 'error' : 'done',
          created_at: ts
        })

        steps.push({
          seq: steps.length + 1,
          title: `@${slug} вернул результат координатору`,
          phase: 'verify',
          timestamp: ts,
          active_ids: ['coordinator'],
          done_ids: Array.from(workerMap.values())
            .filter((m) => m.status === 'done')
            .map((m) => m.slug),
          parked_ids: [slug],
          edges: [{ from: slug, to: 'coordinator', count: 1 }]
        })
      }
    }

    if (msg.role === 'assistant' && (msg.orchestrator_phase || hasOrchestratorPhases)) {
      const assistantText = extractMessageText(msg)
      if (assistantText || msgToolActions.length > 0) {
        const lines: string[] = []
        if (assistantText) lines.push(assistantText.slice(0, 260))
        if (msgToolActions.length > 0) {
          lines.push(msgToolActions.slice(-4).join(' · '))
        }
        blackboard.push({
          id: `bb-msg-${msg.id}`,
          chain_id: msg.session_id || 'chat',
          run_id: msg.id,
          from_agent_id: msgActor,
          from_agent_name: `@${msgActor}`,
          to_agent_id: '',
          topic: msg.orchestrator_phase || 'step',
          payload: lines.join('\n'),
          status: busy && msg === messages[messages.length - 1] ? 'open' : 'done',
          created_at: ts
        })
      }
    }
  }

  const execMember = workerMap.get('executor')
  if (execMember) {
    const execStatus: MissionMember['status'] =
      execMember.status === 'error'
        ? 'error'
        : busy && latestPhase === 'execute'
          ? 'active'
          : 'done'
    execMember.status = execStatus
    execMember.track = latestExecutorTrack || execMember.track
    execMember.token_overhead = execStatus === 'active' ? 1 : 0
    execMember.progress = execStatus === 'active' ? 60 : 100

    if (!busy && !executorReturned) {
      executorReturned = true
      steps.push({
        seq: steps.length + 1,
        title: '@executor вернул результат координатору',
        phase: 'verify',
        timestamp: nowSec,
        active_ids: [],
        done_ids: ['coordinator', 'executor'],
        parked_ids: [],
        edges: [{ from: 'executor', to: 'coordinator', count: 1 }]
      })
    }
  }

  const realWorkers = Array.from(workerMap.values())
  const hasRealActivity = realWorkers.length > 0 || hasOrchestratorPhases
  const coordinatorTrack =
    (busy && latestCoordinatorTrack) || phaseTrackLabel(latestPhase)
  const coordinatorStatus: MissionMember['status'] =
    busy && latestPhase === 'review' ? 'verifying' : busy ? 'active' : 'done'

  const members: MissionMember[] = hasRealActivity
    ? [
        {
          id: 'coordinator',
          slug: 'coordinator',
          name: 'Координатор',
          role: 'coordinator',
          model: observedPlannerModel,
          status: coordinatorStatus,
          track: coordinatorTrack,
          token_overhead: busy ? 1 : 0,
          progress: busy ? 65 : 100
        },
        ...realWorkers
      ]
    : []

  if (hasRealActivity && steps.length === 0) {
    steps.push({
      seq: 1,
      title:
        latestPhase === 'plan'
          ? 'Фаза планирования (read-only)'
          : latestPhase === 'review'
            ? 'Финальная проверка координатором'
            : 'Выполнение оркестратором',
      phase: latestPhase || 'plan',
      timestamp: nowSec,
      active_ids: busy ? ['coordinator'] : [],
      done_ids: busy ? [] : ['coordinator'],
      parked_ids: [],
      edges: []
    })
  }

  const artifacts: MissionArtifact[] =
    realWorkers.length > 0
      ? [
          {
            id: 'chat-plan-1',
            mission_id: sessionId || 'chat-live',
            kind: 'plan',
            title: 'Запущенные треки агентов',
            content: realWorkers.map((w, i) => `${i + 1}. @${w.slug}: ${w.track}`).join('\n'),
            status: busy ? 'draft' : 'approved',
            sections: realWorkers.map((w, i) => ({
              id: `sec-${w.slug}`,
              title: `${i + 1}. ${w.track}`,
              owner: `@${w.slug}`,
              body: `Модель: ${w.model} · статус: ${w.status}`,
              status: w.status === 'done' ? 'done' : w.status === 'active' ? 'in_progress' : 'pending'
            })),
            created_at: nowSec,
            updated_at: nowSec
          }
        ]
      : []

  const status: MissionStatus = !hasRealActivity
    ? 'planning'
    : busy
      ? latestPhase === 'plan'
        ? 'planning'
        : latestPhase === 'review'
          ? 'verifying'
          : 'executing'
      : 'completed'

  return {
    mission: {
      id: sessionId || 'chat-live',
      title: sessionTitle || 'Текущий чат проекта',
      goal: latestUserGoal || 'Задайте цель в чате (например с /swarm, /boost, /teamwork или /plan).',
      mode: detectedMode,
      workspace_path: workspacePath || '',
      is_playground: false,
      status,
      review_policy: config?.orchestrator?.review_policy || 'request_review',
      execution_mode: config?.orchestrator?.execution_mode || 'planning',
      worktree_isolation: config?.orchestrator?.worktree_isolation ?? true,
      zero_token_parking: config?.orchestrator?.zero_token_parking ?? true,
      current_phase: latestPhase || (hasRealActivity ? 'execute' : 'idle'),
      current_checkpoint_seq: steps.length,
      planner_model: plannerModel,
      executor_model: executorModel,
      verifier_model: plannerModel,
      chain_id: sessionId || 'chat',
      summary: hasRealActivity
        ? `Агентов в чате: ${realWorkers.length}`
        : 'Оркестрация в этом чате ещё не запускалась',
      escalations: 0,
      milestone_index: 0,
      milestone_total: 0,
      last_error: '',
      members,
      graph_steps: steps,
      created_at: nowSec,
      updated_at: nowSec
    },
    artifacts,
    comments: [],
    checkpoints: [],
    blackboard,
    runs: []
  }
}
