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

export type DetectedSlashMode = {
  command: '/swarm' | '/boost' | '/teamwork' | '/plan'
  mode: MissionMode
  label: string
  hint: string
}

export function detectChatSlashMode(text: string): DetectedSlashMode | null {
  const trimmed = text.trimStart()
  if (/^\/swarm(\s|$)/i.test(trimmed)) {
    return {
      command: '/swarm',
      mode: 'swarm',
      label: 'Параллельный рой',
      hint: 'Координатор разделит задачу между воркерами и проверит результат'
    }
  }
  if (/^\/boost(\s|$)/i.test(trimmed)) {
    return {
      command: '/boost',
      mode: 'boost',
      label: 'Глубокий разбор',
      hint: 'Итеративный цикл «решение → критика → фикс → проверка»'
    }
  }
  if (/^\/teamwork(\s|$)/i.test(trimmed)) {
    return {
      command: '/teamwork',
      mode: 'teamwork',
      label: 'Команда по вехам',
      hint: 'Роли Explorer, Worker, Critic и Auditor с воротами приёмки'
    }
  }
  if (/^\/plan(\s|$)/i.test(trimmed)) {
    return {
      command: '/plan',
      mode: 'plan',
      label: 'Строгий план',
      hint: 'Read-only планировщик подготовит план и остановится на ревью'
    }
  }
  return null
}

function parseJsonSafe(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>
  if (typeof raw !== 'string') return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function extractChatSubagents(messages: Message[]): {
  members: MissionMember[]
  blackboard: BlackboardEntry[]
  steps: MissionGraphStep[]
  activeCount: number
} {
  const membersMap = new Map<string, MissionMember>()
  const blackboard: BlackboardEntry[] = []
  const steps: MissionGraphStep[] = []
  let activeCount = 0

  for (const msg of messages) {
    const ts = msg.created_at || Math.floor(Date.now() / 1000)
    if (msg.role === 'user') {
      const text = msg.parts
        .filter((p) => p.type === 'text')
        .map((p) => String(p.data?.text || ''))
        .join('\n')
        .trim()
      if (text) {
        blackboard.push({
          id: `bb-user-${msg.id}`,
          chain_id: msg.session_id || 'chat',
          run_id: msg.id,
          from_agent_id: 'user',
          from_agent_name: '@user',
          to_agent_id: 'coordinator',
          topic: 'prompt',
          payload: text.slice(0, 320),
          status: 'open',
          created_at: ts
        })
      }
      continue
    }

    for (const part of msg.parts) {
      if (part.type !== 'tool_call') continue
      const toolName = String(part.data?.name || '')
      if (toolName !== 'agent' && toolName !== 'agent_message' && toolName !== 'custom_agent_swarm') {
        continue
      }
      const input = parseJsonSafe(part.data?.input)
      const result = part.data?.result
      const role = String(input.agent || input.role || 'worker').toLowerCase()
      const rawName = String(input.name || input.slug || `${role}-${membersMap.size + 1}`)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9а-яё_-]+/gi, '-')
        .replace(/^-|-$/g, '')
      const slug = rawName || `worker-${membersMap.size + 1}`
      const prompt = String(input.prompt || input.message || input.goal || '').trim()
      const errored = Boolean(result?.is_error)
      const finished = result !== undefined && !errored
      const status = errored ? 'error' : finished ? 'done' : role === 'review' ? 'verifying' : 'active'

      if (status === 'active' || status === 'verifying') activeCount++

      membersMap.set(slug, {
        id: slug,
        slug,
        name: `@${slug}`,
        role,
        model: String(input.model || role),
        status,
        track: prompt.slice(0, 64) || `Трек ${slug}`,
        token_overhead: finished ? 0 : 1,
        progress: finished ? 100 : 52
      })

      blackboard.push({
        id: `bb-call-${msg.id}-${String(part.data?.id || blackboard.length)}`,
        chain_id: msg.session_id || 'chat',
        run_id: msg.id,
        from_agent_id: 'coordinator',
        from_agent_name: '@coordinator',
        to_agent_id: slug,
        topic: `dispatch -> @${slug}`,
        payload: prompt ? `@${slug} ${prompt.slice(0, 280)}` : `Назначен трек для @${slug}`,
        status: finished ? 'done' : 'open',
        created_at: ts
      })

      steps.push({
        seq: steps.length + 1,
        title: `@coordinator назначил задачу @${slug}`,
        phase: 'execute',
        timestamp: ts,
        active_ids: finished ? [] : ['coordinator', slug],
        done_ids: finished ? [slug] : [],
        parked_ids: [],
        edges: [{ from: 'coordinator', to: slug, label: 'brief', count: 1 }]
      })

      if (finished && result?.content) {
        blackboard.push({
          id: `bb-res-${msg.id}-${String(part.data?.id || blackboard.length)}`,
          chain_id: msg.session_id || 'chat',
          run_id: msg.id,
          from_agent_id: slug,
          from_agent_name: `@${slug}`,
          to_agent_id: 'coordinator',
          topic: 'report',
          payload: String(result.content).slice(0, 320),
          status: 'done',
          created_at: ts
        })
        steps.push({
          seq: steps.length + 1,
          title: `@${slug} вернул результат @coordinator`,
          phase: 'verify',
          timestamp: ts,
          active_ids: ['coordinator'],
          done_ids: [slug],
          parked_ids: [slug],
          edges: [{ from: slug, to: 'coordinator', label: 'done', count: 1 }]
        })
      }
    }
  }

  return {
    members: Array.from(membersMap.values()),
    blackboard,
    steps,
    activeCount
  }
}

export function buildChatMissionDetail({
  sessionId,
  sessionTitle,
  workspacePath,
  messages,
  config,
  busy,
  draftText
}: {
  sessionId: string
  sessionTitle: string
  workspacePath: string
  messages: Message[]
  config: WorkspaceConfig | null
  busy: boolean
  draftText?: string
}): MissionDetail {
  const now = Math.floor(Date.now() / 1000)
  const planner = resolveRoleDisplay('planner', config, sessionId, [])
  const executor = resolveRoleDisplay('executor', config, sessionId, [])

  const extracted = extractChatSubagents(messages)
  const slash = draftText ? detectChatSlashMode(draftText) : null
  const mode: MissionMode =
    slash?.mode || (extracted.members.length >= 2 ? 'swarm' : 'orchestrator')

  const lastAssistantPhase = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.orchestrator_phase)?.orchestrator_phase

  const members: MissionMember[] = [
    {
      id: 'coordinator',
      slug: 'coordinator',
      name: '@coordinator',
      role: 'coordinator',
      model: planner.name || 'Planner',
      status: busy ? 'active' : 'done',
      track: 'Планирование и координация чата',
      token_overhead: busy ? 1 : 0,
      progress: busy ? 65 : 100
    },
    ...extracted.members
  ]

  if (extracted.members.length === 0) {
    members.push(
      {
        id: 'executor',
        slug: 'executor',
        name: '@executor',
        role: 'worker',
        model: executor.name || 'Executor',
        status:
          lastAssistantPhase === 'execute' && busy
            ? 'active'
            : lastAssistantPhase === 'review'
              ? 'done'
              : 'parked',
        track: 'Правки кода, сборка и запуск тестов',
        token_overhead: lastAssistantPhase === 'execute' && busy ? 1 : 0,
        progress: lastAssistantPhase === 'review' ? 100 : lastAssistantPhase === 'execute' ? 58 : 0
      },
      {
        id: 'verifier',
        slug: 'verifier',
        name: '@verifier',
        role: 'verifier',
        model: planner.name || 'Verifier',
        status:
          lastAssistantPhase === 'review' && busy
            ? 'verifying'
            : lastAssistantPhase === 'review'
              ? 'done'
              : 'parked',
        track: 'Финальное read-only ревью и проверка диффа',
        token_overhead: lastAssistantPhase === 'review' && busy ? 1 : 0,
        progress: lastAssistantPhase === 'review' ? 92 : 0
      }
    )
  }

  const graphSteps: MissionGraphStep[] =
    extracted.steps.length > 0
      ? extracted.steps
      : [
          {
            seq: 1,
            title: `Планировщик (${planner.name || 'Planner'}) изучает задачу в read-only`,
            phase: 'plan',
            timestamp: now - 40,
            active_ids: ['coordinator'],
            done_ids: [],
            parked_ids: ['executor', 'verifier'],
            edges: [{ from: 'coordinator', to: 'executor', label: 'plan', count: 1 }]
          },
          {
            seq: 2,
            title: `Передача плана исполнителю (${executor.name || 'Executor'})`,
            phase: 'execute',
            timestamp: now - 20,
            active_ids: ['executor'],
            done_ids: ['coordinator'],
            parked_ids: ['verifier'],
            edges: [{ from: 'coordinator', to: 'executor', label: 'handoff', count: 1 }]
          },
          {
            seq: 3,
            title: 'Финальная верификация и ревью результата',
            phase: 'verify',
            timestamp: now,
            active_ids: busy && lastAssistantPhase === 'review' ? ['verifier'] : [],
            done_ids: !busy && messages.length > 0 ? ['coordinator', 'executor', 'verifier'] : ['coordinator'],
            parked_ids: busy && lastAssistantPhase !== 'review' ? ['verifier'] : [],
            edges: [{ from: 'executor', to: 'verifier', label: 'verify', count: 1 }]
          }
        ]

  const firstUserGoal =
    messages
      .find((m) => m.role === 'user')
      ?.parts.filter((p) => p.type === 'text')
      .map((p) => String(p.data?.text || ''))
      .join(' ')
      .trim() ||
    draftText?.trim() ||
    'Текущий диалог проекта в режиме Оркестратора'

  const status: MissionStatus = busy
    ? lastAssistantPhase === 'review'
      ? 'verifying'
      : lastAssistantPhase === 'plan'
        ? 'planning'
        : 'executing'
    : messages.length > 0
      ? 'completed'
      : 'planning'

  const artifacts: MissionArtifact[] = [
    {
      id: `chat-art-plan-${sessionId}`,
      mission_id: `chat-${sessionId}`,
      kind: 'plan',
      title: 'Конвейер оркестратора текущего чата',
      status: status === 'completed' ? 'approved' : 'draft',
      content: `Планировщик: ${planner.name || 'auto'}\nИсполнитель: ${executor.name || 'auto'}\nЦель: ${firstUserGoal}`,
      sections: members
        .filter((m) => m.slug !== 'coordinator')
        .map((m, idx) => ({
          id: `chat-sec-${idx + 1}`,
          title: `${idx + 1}. ${m.track || m.name}`,
          body: `Агент @${m.slug} (${m.model || m.role}) · статус: ${m.status}`,
          owner: `@${m.slug}`,
          status: m.status === 'done' ? 'done' : m.status === 'active' ? 'in_progress' : 'pending'
        })),
      created_at: now,
      updated_at: now
    }
  ]

  return {
    mission: {
      id: `chat-${sessionId}`,
      title: sessionTitle || 'Чат проекта · Оркестратор',
      goal: firstUserGoal,
      mode,
      execution_mode: config?.orchestrator?.execution_mode || 'planning',
      review_policy: config?.orchestrator?.review_policy || 'request_review',
      workspace_path: workspacePath,
      is_playground: false,
      status,
      current_phase: lastAssistantPhase || (busy ? 'execute' : 'plan'),
      current_checkpoint_seq: graphSteps.length,
      chain_id: sessionId,
      planner_model: planner.name || 'Planner',
      executor_model: executor.name || 'Executor',
      verifier_model: planner.name || 'Verifier',
      worktree_isolation: true,
      zero_token_parking: true,
      escalations: 0,
      milestone_index: 1,
      milestone_total: 1,
      summary: `${members.length} участников · ${extracted.blackboard.length} событий в чате`,
      last_error: '',
      members,
      graph_steps: graphSteps,
      created_at: now,
      updated_at: now
    },
    artifacts,
    comments: [],
    checkpoints: graphSteps.map((s) => ({
      id: `chat-cp-${s.seq}`,
      mission_id: `chat-${sessionId}`,
      seq: s.seq,
      phase: s.phase,
      node_name: `step_${s.seq}`,
      summary: s.title,
      state_json: '{}',
      created_at: s.timestamp
    })),
    blackboard: extracted.blackboard,
    runs: []
  }
}
