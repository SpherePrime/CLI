import type { Cue } from './courseCues'

export const team: Cue[] = [
  [
    'composer',
    3,
    'Попросите агентов параллельно проверить код и тесты.',
    'Ask agents to review code and tests in parallel.'
  ],
  ['workspace', 2, 'Откройте рабочую область справа.', 'Open the workspace on the right.'],
  [
    'chatAgents',
    3,
    'В «Агентах» видны задачи этого чата.',
    'Open Agents to see the tasks in this chat.'
  ],
  [
    'worker',
    3,
    'Откройте карточку, чтобы прочитать ход проверки.',
    'Open a card to follow the review.'
  ],
  [
    'workerPrompt',
    3,
    'Уточните задание только для этого агента.',
    'Send a follow-up to just this agent.'
  ],
  [
    'workerStop',
    3,
    'Квадрат останавливает выбранного агента.',
    'The square stops the selected agent.'
  ],
  [
    'settings',
    3,
    'Чтобы ограничить нагрузку, откройте настройки.',
    'Open Settings to limit concurrent work.'
  ],
  [
    'agentSettings',
    3,
    'Выберите «Оркестратор» и прокрутите до «Команды агентов».',
    'Open Orchestrator and scroll down to Agent team.'
  ],
  [
    'parallel',
    3,
    'Чтобы запретить новые запуски, выключите этот переключатель.',
    'Scroll to Agent team. Turn this off to block new runs.'
  ],
  [
    'limit',
    3,
    'Введите лимит и нажмите Enter. Основной чат не считается.',
    'Enter a limit and press Enter. The main chat does not count.'
  ]
]

export const custom: Cue[] = [
  [
    'agents',
    3,
    'Откройте «Агенты». Создадим аналитика отзывов.',
    'Open Agents to create a feedback analyst.'
  ],
  [
    'agentWorkflow',
    3,
    'В мониторе можно запустить всю цепочку одной кнопкой.',
    'Run a whole workflow from the monitor with one click.'
  ],
  [
    'agentCanvas',
    3,
    'В конструкторе задают порядок работы агентов.',
    'Use the builder to set the order in which agents work.'
  ],
  [
    'agentRuns',
    3,
    '«Миссии чата» показывают ход и результаты запусков.',
    'See progress and results in Chat missions.'
  ],
  [
    'agentMemory',
    3,
    'В «Памяти» храните общие инструкции для команды.',
    'Keep shared team instructions in Memory.'
  ],
  [
    'agentList',
    3,
    'Закройте «Память» и откройте «Список агентов».',
    'Close Memory and open the agent list.'
  ],
  ['newAgent', 2, 'Нажмите «Создать».', 'Click Create.'],
  [
    'agentManual',
    3,
    'Оставьте «Вручную», чтобы задать настройки самостоятельно.',
    'Keep Manual to configure the agent yourself.'
  ],
  [
    'agentPreset',
    3,
    'Шаблон «Исследователь» подходит для анализа отзывов.',
    'The Researcher preset is a good starting point for feedback analysis.'
  ],
  ['agentName', 3, 'Назовите агента «Аналитик отзывов».', 'Name the agent “Feedback analyst”.'],
  ['agentRole', 2, 'Откройте список ролей.', 'Open the role menu.'],
  [
    'teamWorkerChoice',
    3,
    'Выберите «Воркер»: он сам выполнит анализ.',
    'Choose Worker to have this agent perform the analysis.'
  ],
  [
    'agentTrigger',
    3,
    'Оставьте запуск вручную, чтобы давать задачи по запросу.',
    'Keep the manual trigger to run the agent on demand.'
  ],
  [
    'agentModel',
    3,
    'При автоподборе Prime сам выберет модель.',
    'With automatic selection, Prime picks the model.'
  ],
  [
    'agentChain',
    3,
    'Проверьте, в какую цепочку попадёт агент.',
    'Check which workflow the agent will join.'
  ],
  [
    'agentDescription',
    3,
    'Укажите цель: найти частые жалобы клиентов.',
    'Describe the goal: find common customer complaints.'
  ],
  [
    'agentPrompt',
    3,
    'Для каждой жалобы запросите число упоминаний и пример.',
    'For each complaint, request a count and an example.'
  ],
  [
    'agentProject',
    3,
    'Проверьте, к какому проекту привязан агент.',
    'Check which project the agent is linked to.'
  ],
  [
    'agentCreate',
    3,
    'Нажмите «Создать агента». Он появится в списке.',
    'Click Create agent to add it to the list.'
  ]
]

export const schedule: Cue[] = [
  [
    'tools',
    3,
    'Для ежедневного отчёта откройте инструменты проекта.',
    'For a daily feedback summary, open Project tools.'
  ],
  ['automations', 2, 'Выберите «Автоматизации».', 'Select Automations.'],
  ['teamExpand', 2, 'Разверните панель.', 'Expand the panel.'],
  ['newAutomation', 2, 'Нажмите «Новая автоматизация».', 'Click New automation.'],
  ['autoName', 2, 'Назовите правило «Обзор отзывов».', 'Name the rule “Feedback summary”.'],
  [
    'autoPrompt',
    3,
    'Укажите папку и запросите три частые жалобы с решениями.',
    'Specify the feedback folder and ask for three common complaints and fixes.'
  ],
  [
    'autoTrigger',
    3,
    'Откройте «Триггер», чтобы задать условие запуска.',
    'Open Trigger to choose what starts the task.'
  ],
  [
    'teamDaily',
    3,
    'Для утреннего отчёта выберите «Ежедневно».',
    'Choose Daily for a morning report.'
  ],
  [
    'autoTime',
    3,
    'Задайте 09:30 по местному времени.',
    'Set the time to 09:30 in your local time zone.'
  ],
  ['autoEnabled', 2, 'Оставьте правило включённым.', 'Leave the rule enabled.'],
  [
    'autoSave',
    3,
    'Сохраните правило. Для запуска Prime должен быть открыт.',
    'Save the rule. Leave Prime running for scheduled tasks.'
  ],
  [
    'autoRun',
    3,
    '«Запустить» проверит задачу без ожидания до утра.',
    'Use Run to test the task without waiting until morning.'
  ],
  [
    'autoPause',
    3,
    'Пауза пропустит новые запуски и не прервёт текущий.',
    'Pause skips future runs without stopping the current task.'
  ],
  [
    'autoReport',
    3,
    'В истории откройте чат завершённой задачи с отчётом.',
    'Open a completed run’s chat in the history to read its report.'
  ]
]
