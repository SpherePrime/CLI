import type {
  ArtifactComment,
  BlackboardEntry,
  CustomAgentRun,
  CustomAgentsRequest,
  InboxSummary,
  MissionArtifact,
  MissionCheckpoint,
  MissionDetail,
  OrchestratorMission
} from '../../../shared/customAgents'

export interface PreviewMissionStore {
  handle: (
    request: CustomAgentsRequest,
    emitCustom: (type: string, agentId: string, runId: string, chainId: string, payload: any) => void
  ) => any | undefined
}

export function createPreviewMissionStore(defaultWorkspacePath: string): PreviewMissionStore {
  const nowSec = () => Math.floor(Date.now() / 1000)
  const baseTs = nowSec() - 420

  const mission1Id = 'mission-demo-swarm'
  const mission2Id = 'mission-demo-boost'
  const mission3Id = 'mission-demo-pg'

  let missions: OrchestratorMission[] = [
    {
      id: mission1Id,
      title: 'Переработка режима оркестратора (Antigravity)',
      goal: 'Переделай режим оркестратора по архитектуре Antigravity + чекпоинты графа: добавь изолированные ворктри, общую доску роя, панель артефактов с inline-комментариями и политику ревью.',
      mode: 'swarm',
      execution_mode: 'planning',
      review_policy: 'request_review',
      workspace_path: defaultWorkspacePath,
      is_playground: false,
      status: 'executing',
      current_phase: 'execute',
      current_checkpoint_seq: 3,
      chain_id: 'chain-demo-swarm',
      planner_model: 'claude-opus-4.6',
      executor_model: 'claude-sonnet-4.6',
      verifier_model: 'claude-opus-4.6',
      worktree_isolation: true,
      zero_token_parking: true,
      escalations: 1,
      milestone_index: 1,
      milestone_total: 1,
      summary: 'Фаза 3/5: @worker-backend и @worker-tests припаркованы (0 tok), @worker-ui завершает Hive-граф.',
      last_error: '',
      members: [
        {
          id: 'coord',
          slug: 'coordinator',
          name: '@coordinator',
          role: 'orchestrator',
          model: 'claude-opus-4.6',
          status: 'active',
          track: 'План, контракты и Fan-in',
          token_overhead: 1,
          progress: 80
        },
        {
          id: 'backend',
          slug: 'worker-backend',
          name: '@worker-backend',
          role: 'worker',
          model: 'claude-sonnet-4.6',
          status: 'done',
          track: 'Go StateGraph + SQLite чекпоинты',
          worktree: '.prime/worktrees/backend',
          token_overhead: 0,
          progress: 100
        },
        {
          id: 'ui',
          slug: 'worker-ui',
          name: '@worker-ui',
          role: 'worker',
          model: 'claude-sonnet-4.6',
          status: 'active',
          track: 'Центр оркестрации + Hive View',
          worktree: '.prime/worktrees/ui',
          token_overhead: 1,
          progress: 74
        },
        {
          id: 'tests',
          slug: 'worker-tests',
          name: '@worker-tests',
          role: 'worker',
          model: 'claude-haiku-4.5',
          status: 'parked',
          track: 'Тесты чекпоинтов и REST API',
          worktree: '.prime/worktrees/tests',
          token_overhead: 0,
          progress: 100
        },
        {
          id: 'verifier',
          slug: 'verifier',
          name: '@verifier',
          role: 'verifier',
          model: 'claude-opus-4.6',
          status: 'verifying',
          track: 'Строгая верификация (PASS/REWORK)',
          token_overhead: 1,
          progress: 55
        }
      ],
      graph_steps: [
        {
          seq: 1,
          title: 'Планировщик провёл read-only разведку и выпустил Implementation Plan',
          phase: 'plan',
          active_ids: ['coord'],
          done_ids: [],
          parked_ids: ['backend', 'ui', 'tests', 'verifier'],
          edges: [],
          timestamp: baseTs
        },
        {
          seq: 2,
          title: 'Fan-out: @coordinator распределил 3 трека в изолированные worktree',
          phase: 'execute',
          active_ids: ['coord', 'backend', 'ui', 'tests'],
          done_ids: [],
          parked_ids: ['verifier'],
          edges: [
            { from: 'coord', to: 'backend', label: 'fan-out', count: 1 },
            { from: 'coord', to: 'ui', label: 'fan-out', count: 1 },
            { from: 'coord', to: 'tests', label: 'fan-out', count: 1 }
          ],
          timestamp: baseTs + 90
        },
        {
          seq: 3,
          title: 'Авто-эскалация: конфликт маршрутов ServeMux → план скорректирован',
          phase: 'plan',
          active_ids: ['coord', 'backend'],
          done_ids: ['tests'],
          parked_ids: ['verifier'],
          edges: [
            { from: 'backend', to: 'coord', label: 'escalate', count: 1 },
            { from: 'coord', to: 'backend', label: 'fix', count: 2 }
          ],
          timestamp: baseTs + 190
        },
        {
          seq: 4,
          title: '@worker-backend завершил трек и припаркован (0 tok); старт @verifier',
          phase: 'verify',
          active_ids: ['ui', 'verifier'],
          done_ids: ['backend', 'tests'],
          parked_ids: ['tests'],
          edges: [
            { from: 'backend', to: 'verifier', label: 'verify', count: 1 },
            { from: 'coord', to: 'ui', label: 'sync', count: 2 }
          ],
          timestamp: baseTs + 300
        }
      ],
      created_at: baseTs,
      updated_at: baseTs + 340
    },
    {
      id: mission2Id,
      title: 'Починить гонку SSE в desktopengine',
      goal: 'Разобрать гонку событий в стриме SSE при переподключении клиента и закрыть тестом.',
      mode: 'boost',
      execution_mode: 'planning',
      review_policy: 'request_review',
      workspace_path: defaultWorkspacePath,
      is_playground: false,
      status: 'awaiting_review',
      current_phase: 'review',
      current_checkpoint_seq: 2,
      chain_id: 'chain-demo-boost',
      planner_model: 'claude-opus-4.6',
      executor_model: 'claude-sonnet-4.6',
      verifier_model: 'claude-opus-4.6',
      worktree_isolation: true,
      zero_token_parking: true,
      escalations: 0,
      milestone_index: 1,
      milestone_total: 1,
      summary: 'Планировщик подготовил Implementation Plan из 3 шагов и ждёт одобрения или inline-комментариев.',
      last_error: '',
      members: [
        {
          id: 'coord',
          slug: 'coordinator',
          name: '@coordinator',
          role: 'orchestrator',
          model: 'claude-opus-4.6',
          status: 'parked',
          track: 'Диагностика и план',
          token_overhead: 0,
          progress: 100
        },
        {
          id: 'executor',
          slug: 'executor',
          name: '@executor',
          role: 'worker',
          model: 'claude-sonnet-4.6',
          status: 'parked',
          track: 'Правка стрима SSE',
          token_overhead: 0,
          progress: 0
        },
        {
          id: 'verifier',
          slug: 'verifier',
          name: '@verifier',
          role: 'verifier',
          model: 'claude-opus-4.6',
          status: 'parked',
          track: 'Стресс-тест гонки',
          token_overhead: 0,
          progress: 0
        }
      ],
      graph_steps: [
        {
          seq: 1,
          title: 'Планировщик выделил 2 точки гонки при реконнекте',
          phase: 'plan',
          active_ids: ['coord'],
          done_ids: [],
          parked_ids: ['executor', 'verifier'],
          edges: [],
          timestamp: baseTs + 120
        },
        {
          seq: 2,
          title: 'Interrupt-пауза: ждёт ревью плана пользователем',
          phase: 'review',
          active_ids: [],
          done_ids: ['coord'],
          parked_ids: ['coord', 'executor', 'verifier'],
          edges: [],
          timestamp: baseTs + 180
        }
      ],
      created_at: baseTs + 120,
      updated_at: baseTs + 220
    },
    {
      id: mission3Id,
      title: 'Прототип Hive-графа роя',
      goal: 'Эксперимент с гексагональной визуализацией узлов роя и timeline replay.',
      mode: 'plan',
      execution_mode: 'planning',
      review_policy: 'always_proceed',
      workspace_path: '',
      is_playground: true,
      status: 'completed',
      current_phase: 'done',
      current_checkpoint_seq: 3,
      chain_id: 'chain-demo-pg',
      planner_model: 'claude-opus-4.6',
      executor_model: 'claude-sonnet-4.6',
      verifier_model: 'claude-opus-4.6',
      worktree_isolation: false,
      zero_token_parking: true,
      escalations: 0,
      milestone_index: 1,
      milestone_total: 1,
      summary: 'Изолированный прототип Hive-графа готов к переносу в воркспейс.',
      last_error: '',
      members: [
        {
          id: 'coord',
          slug: 'coordinator',
          name: '@coordinator',
          role: 'orchestrator',
          model: 'claude-opus-4.6',
          status: 'done',
          track: 'Концепция и проверка',
          token_overhead: 0,
          progress: 100
        }
      ],
      graph_steps: [
        {
          seq: 1,
          title: 'Прототип завершён',
          phase: 'done',
          active_ids: [],
          done_ids: ['coord'],
          parked_ids: [],
          edges: [],
          timestamp: baseTs - 40
        }
      ],
      created_at: baseTs - 80,
      updated_at: baseTs - 40
    }
  ]

  let artifacts: MissionArtifact[] = [
    {
      id: 'art-m1-plan',
      mission_id: mission1Id,
      kind: 'plan',
      title: 'План реализации (Implementation Plan)',
      content: '1. Go StateGraph и SQLite-чекпоинты\n2. Панель Центра оркестрации\n3. Интеграционные тесты',
      status: 'approved',
      sections: [
        {
          id: 'sec-1',
          title: '1. Go StateGraph и SQLite-чекпоинты',
          body: 'Сохранять снапшоты узлов графа в custom_agents.db с поддержкой Interrupt-паузы и Time-Travel восстановления.',
          owner: '@worker-backend',
          status: 'done'
        },
        {
          id: 'sec-2',
          title: '2. Панель Центра оркестрации и Hive View',
          body: 'Реализовать 3-колоночный Agent Manager, Inbox, доску роя, гексагональный улей и inline-комментарии к планам.',
          owner: '@worker-ui',
          status: 'active'
        },
        {
          id: 'sec-3',
          title: '3. Тесты Go, Rust Tauri Bridge и проверка UI',
          body: 'Проверить REST/SSE эндпоинты, Tauri-маршруты и визуал в обеих темах Prime Desktop.',
          owner: '@worker-tests',
          status: 'done'
        }
      ],
      created_at: baseTs,
      updated_at: baseTs + 60
    },
    {
      id: 'art-m1-tasks',
      mission_id: mission1Id,
      kind: 'tasks',
      title: 'Список задач (Task List)',
      content: '',
      status: 'approved',
      sections: [
        {
          id: 't1',
          title: 'SQLite-миграции orchestrator_missions / artifacts / checkpoints',
          body: 'internal/customagents/missions_store.go',
          owner: '@worker-backend',
          status: 'done'
        },
        {
          id: 't2',
          title: 'SwarmHiveGraph + ArtifactsSidePane с inline-комментариями',
          body: 'desktop/src/renderer/src/features/orchestrator/',
          owner: '@worker-ui',
          status: 'pending'
        },
        {
          id: 't3',
          title: 'HTTP + Tauri Rust тесты всех маршрутов миссий',
          body: 'internal/server/orchestrator_missions_test.go',
          owner: '@worker-tests',
          status: 'done'
        }
      ],
      created_at: baseTs,
      updated_at: baseTs + 60
    },
    {
      id: 'art-m1-diff',
      mission_id: mission1Id,
      kind: 'diff',
      title: 'Дифф изменений',
      content:
        '+++ internal/customagents/missions_runtime.go\n+ func (s *Service) StartMission(ctx context.Context, req CreateMissionRequest) (MissionDetail, error)\n+ func (s *Service) RestoreMissionCheckpoint(ctx context.Context, missionID string, seq int) (MissionDetail, error)\n\n+++ desktop/src/renderer/src/features/orchestrator/SwarmHiveGraph.tsx\n+ export function SwarmHiveGraph({ members, steps, onSelectMember })',
      status: 'draft',
      sections: [],
      created_at: baseTs + 200,
      updated_at: baseTs + 260
    },
    {
      id: 'art-m2-plan',
      mission_id: mission2Id,
      kind: 'plan',
      title: 'План реализации (Implementation Plan)',
      content: '1. Сериализовать реконнект подписки\n2. Добавить буфер дедупликации\n3. Покрыть race-тестом',
      status: 'pending_review',
      sections: [
        {
          id: 'b-sec-1',
          title: '1. Сериализовать переподключение SSE-подписки',
          body: 'Исключить одновременный запуск двух потоков чтения при быстром реконнекте.',
          owner: '@executor',
          status: 'pending'
        },
        {
          id: 'b-sec-2',
          title: '2. Дедупликация событий по seq',
          body: 'Игнорировать дубликаты событий после переподключения в desktopengine.',
          owner: '@executor',
          status: 'pending'
        },
        {
          id: 'b-sec-3',
          title: '3. Регрессионный тест под -race',
          body: 'Воспроизвести двойной реконнект в go test -race и убедиться в отсутствии гонок.',
          owner: '@verifier',
          status: 'pending'
        }
      ],
      created_at: baseTs + 125,
      updated_at: baseTs + 150
    }
  ]

  let comments: ArtifactComment[] = [
    {
      id: 'cmt-demo-1',
      mission_id: mission1Id,
      artifact_id: 'art-m1-plan',
      section_id: 'sec-1',
      author: 'user',
      body: 'Храни чекпоинты в той же SQLite-БД custom_agents.db, чтобы всё обновлялось через prime update.',
      status: 'addressed',
      created_at: baseTs + 30
    }
  ]

  let checkpoints: MissionCheckpoint[] = [
    {
      id: 'cp-m1-1',
      mission_id: mission1Id,
      seq: 1,
      phase: 'plan',
      node_name: 'init',
      summary: 'Миссия создана, старт планирования',
      state_json: JSON.stringify({ status: 'planning', current_phase: 'plan', summary: 'Старт планирования' }),
      created_at: baseTs
    },
    {
      id: 'cp-m1-2',
      mission_id: mission1Id,
      seq: 2,
      phase: 'review',
      node_name: 'approved',
      summary: 'План одобрен с учётом 1 комментария',
      state_json: JSON.stringify({ status: 'awaiting_review', current_phase: 'review', summary: 'Одобрение плана' }),
      created_at: baseTs + 60
    },
    {
      id: 'cp-m1-3',
      mission_id: mission1Id,
      seq: 3,
      phase: 'execute',
      node_name: 'swarm_fan_out',
      summary: '3 воркера запущены параллельно в worktree',
      state_json: JSON.stringify({ status: 'executing', current_phase: 'execute', summary: 'Активный рой' }),
      created_at: baseTs + 180
    },
    {
      id: 'cp-m2-1',
      mission_id: mission2Id,
      seq: 1,
      phase: 'plan',
      node_name: 'init',
      summary: 'Старт /boost анализа гонки',
      state_json: JSON.stringify({ status: 'planning', current_phase: 'plan', summary: 'Старт анализа' }),
      created_at: baseTs + 120
    },
    {
      id: 'cp-m2-2',
      mission_id: mission2Id,
      seq: 2,
      phase: 'review',
      node_name: 'awaiting_review',
      summary: 'Interrupt-пауза перед выполнением (Review Policy)',
      state_json: JSON.stringify({ status: 'awaiting_review', current_phase: 'review', summary: 'Ждёт ревью' }),
      created_at: baseTs + 170
    }
  ]

  let board: BlackboardEntry[] = [
    {
      id: 'bb-m1-1',
      chain_id: 'chain-demo-swarm',
      run_id: '',
      from_agent_id: 'coord',
      from_agent_name: '@coordinator',
      to_agent_id: '',
      topic: 'plan.handoff',
      payload: 'Контракты границ зафиксированы. @worker-backend — Go/SQLite, @worker-ui — Центр оркестрации, @worker-tests — тесты.',
      status: 'done',
      created_at: baseTs + 80
    },
    {
      id: 'bb-m1-2',
      chain_id: 'chain-demo-swarm',
      run_id: '',
      from_agent_id: 'backend',
      from_agent_name: '@worker-backend',
      to_agent_id: 'verifier',
      topic: 'track.ready',
      payload: 'StateGraph + SQLite чекпоинты и REST API готовы, go test зелёный. Передаю @verifier и паркуюсь (0 tok).',
      status: 'done',
      created_at: baseTs + 240
    },
    {
      id: 'bb-m1-3',
      chain_id: 'chain-demo-swarm',
      run_id: '',
      from_agent_id: 'verifier',
      from_agent_name: '@verifier',
      to_agent_id: 'coord',
      topic: 'verification.pass',
      payload: 'Трек backend проверен: VERDICT: PASS. Жду завершение @worker-ui.',
      status: 'done',
      created_at: baseTs + 290
    }
  ]

  function buildDetail(missionId: string): MissionDetail {
    const mission = missions.find((m) => m.id === missionId)
    if (!mission) throw new Error('Миссия не найдена')
    return {
      mission: structuredClone(mission),
      artifacts: structuredClone(artifacts.filter((a) => a.mission_id === missionId)),
      comments: structuredClone(comments.filter((c) => c.mission_id === missionId)),
      checkpoints: structuredClone(
        checkpoints.filter((c) => c.mission_id === missionId).sort((a, b) => a.seq - b.seq)
      ),
      blackboard: structuredClone(board.filter((b) => b.chain_id === mission.chain_id)),
      runs: (mission.members || []).map((mb): CustomAgentRun => ({
        id: `mrun-${mission.id}-${mb.slug}`,
        agent_id: mb.slug,
        agent_name: mb.name,
        agent_role: mb.role,
        chain_id: mission.chain_id,
        parent_run_id: '',
        trigger_reason: `mission:${mission.mode}`,
        input_prompt: mb.track || mission.goal,
        status:
          mb.status === 'done'
            ? 'passed'
            : mb.status === 'error'
              ? 'failed'
              : mb.status === 'verifying'
                ? 'verifying'
                : 'running',
        attempt: 1,
        resolved_provider: '',
        resolved_model: mb.model || mission.executor_model,
        resolved_reasoning: 'medium',
        auto_model_reason: `Роль ${mb.role} в миссии ${mission.mode}`,
        output_text:
          mb.status === 'done'
            ? `Трек «${mb.track}» успешно завершён.`
            : '',
        verifier_verdict: mb.status === 'done' ? 'PASS' : '',
        verifier_feedback: '',
        deterministic_report: '',
        monitor_diff: '',
        steps: [
          {
            kind: 'llm_step',
            title: mb.track || 'Выполнение задачи трека',
            detail: mb.status === 'done' ? 'Шаг завершён успешно' : 'В процессе выполнения',
            status: mb.status === 'done' ? 'ok' : mb.status === 'error' ? 'failed' : 'running',
            timestamp: mission.updated_at
          }
        ],
        error: mb.status === 'error' ? mission.last_error || 'Ошибка выполнения' : '',
        started_at: mission.created_at,
        finished_at: mb.status === 'done' ? mission.updated_at : 0
      }))
    }
  }

  function buildInbox(): InboxSummary {
    const summary: InboxSummary = {
      needs_review: [],
      running: [],
      completed: [],
      total_unread: 0
    }
    for (const m of missions) {
      const openComments = comments.filter((c) => c.mission_id === m.id && c.status === 'open').length
      if (m.status === 'awaiting_review') {
        summary.needs_review.push({
          mission: structuredClone(m),
          category: 'needs_review',
          action_label: 'Одобрить план',
          open_comments: openComments
        })
      } else if (m.status === 'planning' || m.status === 'executing' || m.status === 'verifying') {
        summary.running.push({
          mission: structuredClone(m),
          category: 'running',
          action_label: 'Открыть ход',
          open_comments: openComments
        })
      } else {
        summary.completed.push({
          mission: structuredClone(m),
          category: 'completed',
          action_label: 'Смотреть итог',
          open_comments: openComments
        })
      }
    }
    summary.total_unread = summary.needs_review.length
    return summary
  }

  return {
    handle(request, emitCustom) {
      if (request.action === 'getInbox') {
        return buildInbox()
      }
      if (request.action === 'listMissions') {
        const list = request.workspacePath
          ? missions.filter((m) => m.workspace_path === request.workspacePath)
          : missions
        return { missions: structuredClone(list) }
      }
      if (request.action === 'getMission') {
        return buildDetail(request.missionId)
      }
      if (request.action === 'createMission') {
        const now = nowSec()
        const id = `mission-${Date.now()}`
        const chainId = `chain-${Date.now()}`
        const mode = request.input.mode || 'swarm'
        const reviewPolicy = request.input.review_policy || 'request_review'
        const pause = reviewPolicy !== 'always_proceed' || mode === 'plan'
        const goal = request.input.goal.trim()
        const plannerModel = request.input.planner_model || 'claude-opus-4.6'
        const executorModel = request.input.executor_model || 'claude-sonnet-4.6'
        const verifierModel = request.input.verifier_model || plannerModel
        const created: OrchestratorMission = {
          id,
          title: request.input.title?.trim() || goal.slice(0, 62),
          goal,
          mode,
          execution_mode: request.input.execution_mode || 'planning',
          review_policy: reviewPolicy,
          workspace_path: request.input.is_playground
            ? `.prime/playgrounds/${id}`
            : request.input.workspace_path || defaultWorkspacePath,
          is_playground: Boolean(request.input.is_playground),
          status: pause ? 'awaiting_review' : 'completed',
          current_phase: pause ? 'review' : 'done',
          current_checkpoint_seq: 2,
          chain_id: chainId,
          planner_model: plannerModel,
          executor_model: executorModel,
          verifier_model: verifierModel,
          worktree_isolation: request.input.worktree_isolation ?? true,
          zero_token_parking: request.input.zero_token_parking ?? true,
          escalations: 0,
          milestone_index: 1,
          milestone_total: mode === 'teamwork' ? 3 : 1,
          summary: pause
            ? 'План реализации сформирован и ждёт вашего одобрения или inline-комментариев.'
            : 'Миссия автоматически выполнена и прошла строгую верификацию.',
          last_error: '',
          members: [
            {
              id: 'coord',
              slug: 'coordinator',
              name: '@coordinator',
              role: 'orchestrator',
              model: plannerModel,
              status: pause ? 'parked' : 'done',
              track: 'План и координация',
              token_overhead: 0,
              progress: 100
            },
            {
              id: 'backend',
              slug: 'worker-backend',
              name: '@worker-backend',
              role: 'worker',
              model: executorModel,
              status: pause ? 'parked' : 'done',
              track: 'Основная логика',
              worktree: '.prime/worktrees/backend',
              token_overhead: 0,
              progress: pause ? 0 : 100
            },
            {
              id: 'ui',
              slug: 'worker-ui',
              name: '@worker-ui',
              role: 'worker',
              model: executorModel,
              status: pause ? 'parked' : 'done',
              track: 'Интерфейс',
              worktree: '.prime/worktrees/ui',
              token_overhead: 0,
              progress: pause ? 0 : 100
            },
            {
              id: 'verifier',
              slug: 'verifier',
              name: '@verifier',
              role: 'verifier',
              model: verifierModel,
              status: pause ? 'parked' : 'done',
              track: 'Строгая верификация',
              token_overhead: 0,
              progress: pause ? 0 : 100
            }
          ],
          graph_steps: [
            {
              seq: 1,
              title: 'Планировщик разобрал цель и сформировал Implementation Plan',
              phase: 'plan',
              active_ids: ['coord'],
              done_ids: [],
              parked_ids: ['backend', 'ui', 'verifier'],
              edges: [],
              timestamp: now
            },
            {
              seq: 2,
              title: pause ? 'Interrupt-пауза: ждёт одобрения плана' : 'Выполнение и проверка завершены',
              phase: pause ? 'review' : 'done',
              active_ids: [],
              done_ids: pause ? ['coord'] : ['coord', 'backend', 'ui', 'verifier'],
              parked_ids: pause ? ['coord', 'backend', 'ui', 'verifier'] : [],
              edges: pause
                ? []
                : [
                    { from: 'coord', to: 'backend', label: 'fan-out', count: 1 },
                    { from: 'coord', to: 'ui', label: 'fan-out', count: 1 }
                  ],
              timestamp: now + 1
            }
          ],
          created_at: now,
          updated_at: now
        }
        missions = [created, ...missions]
        artifacts = [
          ...artifacts,
          {
            id: `art-${id}-plan`,
            mission_id: id,
            kind: 'plan',
            title: 'План реализации (Implementation Plan)',
            content: goal,
            status: pause ? 'pending_review' : 'approved',
            sections: [
              {
                id: 'sec-1',
                title: '1. Анализ и контракты',
                body: `Зафиксировать границы и архитектуру для задачи: ${goal}`,
                owner: '@worker-backend',
                status: pause ? 'pending' : 'done'
              },
              {
                id: 'sec-2',
                title: '2. Параллельная реализация',
                body: 'Внести изменения в изолированных треках с контролем конфликтов.',
                owner: '@worker-ui',
                status: pause ? 'pending' : 'done'
              },
              {
                id: 'sec-3',
                title: '3. Верификация и Walkthrough',
                body: 'Проверить тесты, сборку и сформировать итоговый отчёт.',
                owner: '@verifier',
                status: pause ? 'pending' : 'done'
              }
            ],
            created_at: now,
            updated_at: now
          }
        ]
        checkpoints = [
          ...checkpoints,
          {
            id: `cp-${id}-1`,
            mission_id: id,
            seq: 1,
            phase: 'plan',
            node_name: 'init',
            summary: 'Миссия создана',
            state_json: JSON.stringify({ status: 'planning', current_phase: 'plan', summary: 'Старт' }),
            created_at: now
          },
          {
            id: `cp-${id}-2`,
            mission_id: id,
            seq: 2,
            phase: pause ? 'review' : 'done',
            node_name: pause ? 'awaiting_review' : 'completed',
            summary: created.summary,
            state_json: JSON.stringify({ status: created.status, current_phase: created.current_phase, summary: created.summary }),
            created_at: now + 1
          }
        ]
        emitCustom('mission.updated', '', '', chainId, structuredClone(created))
        return buildDetail(id)
      }
      if (request.action === 'approveMission') {
        const now = nowSec()
        missions = missions.map((m) =>
          m.id === request.missionId
            ? {
                ...m,
                status: 'completed',
                current_phase: 'done',
                current_checkpoint_seq: m.current_checkpoint_seq + 1,
                summary: 'План одобрен, все треки выполнены и подтверждены верификатором (VERDICT: PASS).',
                members: m.members.map((mb) => ({ ...mb, status: 'done', progress: 100, token_overhead: 0 })),
                graph_steps: [
                  ...m.graph_steps,
                  {
                    seq: m.graph_steps.length + 1,
                    title: 'Одобрено: Fan-out выполнен, VERDICT: PASS',
                    phase: 'done',
                    active_ids: [],
                    done_ids: m.members.map((mb) => mb.id),
                    parked_ids: [],
                    edges: [{ from: 'verifier', to: 'coord', label: 'PASS', count: 1 }],
                    timestamp: now
                  }
                ],
                updated_at: now
              }
            : m
        )
        artifacts = artifacts.map((a) =>
          a.mission_id === request.missionId ? { ...a, status: 'approved', updated_at: now } : a
        )
        const target = missions.find((m) => m.id === request.missionId)
        if (target) {
          artifacts = [
            ...artifacts.filter((a) => !(a.mission_id === target.id && a.kind === 'walkthrough')),
            {
              id: `art-${target.id}-wt`,
              mission_id: target.id,
              kind: 'walkthrough',
              title: 'Итог и Walkthrough',
              content: `# Walkthrough: ${target.title}\n\nВсе треки выполнены, тесты пройдены, VERDICT: PASS.`,
              status: 'approved',
              sections: [],
              created_at: now,
              updated_at: now
            }
          ]
          checkpoints = [
            ...checkpoints,
            {
              id: `cp-${target.id}-${target.current_checkpoint_seq}`,
              mission_id: target.id,
              seq: target.current_checkpoint_seq,
              phase: 'done',
              node_name: 'completed',
              summary: 'Выполнение завершено, Walkthrough готов',
              state_json: JSON.stringify({ status: 'completed', current_phase: 'done', summary: target.summary }),
              created_at: now
            }
          ]
          emitCustom('mission.updated', '', '', target.chain_id, structuredClone(target))
        }
        return buildDetail(request.missionId)
      }
      if (request.action === 'requestMissionChanges') {
        const now = nowSec()
        comments = comments.map((c) =>
          c.mission_id === request.missionId && c.status === 'open'
            ? { ...c, status: 'addressed' }
            : c
        )
        missions = missions.map((m) =>
          m.id === request.missionId
            ? {
                ...m,
                status: 'awaiting_review',
                current_phase: 'review',
                summary: 'План пересобран с учётом ваших inline-комментариев.',
                updated_at: now
              }
            : m
        )
        return buildDetail(request.missionId)
      }
      if (request.action === 'addMissionComment') {
        const cmt: ArtifactComment = {
          id: `cmt-${Date.now()}`,
          mission_id: request.missionId,
          artifact_id: request.input.artifact_id,
          section_id: request.input.section_id || 'sec-1',
          line_number: request.input.line_number,
          author: request.input.author || 'user',
          body: request.input.body,
          status: 'open',
          created_at: nowSec()
        }
        comments = [...comments, cmt]
        return structuredClone(cmt)
      }
      if (request.action === 'sendMissionMessage') {
        const target = missions.find((m) => m.id === request.missionId)
        if (!target) throw new Error('Миссия не найдена')
        const entry: BlackboardEntry = {
          id: `bb-${Date.now()}`,
          chain_id: target.chain_id,
          run_id: '',
          from_agent_id: 'user',
          from_agent_name: 'Пользователь',
          to_agent_id: request.input.target_member || '',
          topic: request.input.target_member ? `direct.@${request.input.target_member}` : 'board.user',
          payload: request.input.body,
          status: 'open',
          created_at: nowSec()
        }
        board = [...board, entry]
        return structuredClone(entry)
      }
      if (request.action === 'cancelMission') {
        const now = nowSec()
        missions = missions.map((m) =>
          m.id === request.missionId ? { ...m, status: 'cancelled', updated_at: now } : m
        )
        return structuredClone(missions.find((m) => m.id === request.missionId))
      }
      if (request.action === 'promoteMission') {
        const now = nowSec()
        missions = missions.map((m) =>
          m.id === request.missionId
            ? { ...m, is_playground: false, workspace_path: request.workspacePath, updated_at: now }
            : m
        )
        return structuredClone(missions.find((m) => m.id === request.missionId))
      }
      if (request.action === 'restoreMissionCheckpoint') {
        const cp = checkpoints.find((c) => c.mission_id === request.missionId && c.seq === request.seq)
        if (!cp) throw new Error('Чекпоинт не найден')
        const snap = JSON.parse(cp.state_json || '{}')
        missions = missions.map((m) =>
          m.id === request.missionId
            ? {
                ...m,
                status: snap.status || m.status,
                current_phase: snap.current_phase || m.current_phase,
                summary: snap.summary || m.summary,
                current_checkpoint_seq: cp.seq,
                updated_at: nowSec()
              }
            : m
        )
        checkpoints = checkpoints.filter((c) => !(c.mission_id === request.missionId && c.seq > request.seq))
        return buildDetail(request.missionId)
      }
      if (request.action === 'deleteMission') {
        missions = missions.filter((m) => m.id !== request.missionId)
        return { deleted: true, id: request.missionId }
      }
      return undefined
    }
  }
}
