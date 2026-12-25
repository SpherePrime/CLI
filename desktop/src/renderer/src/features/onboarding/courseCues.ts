export type Cue = [target: string, seconds: number, russian: string, english: string]

export const modelSetup: Cue[] = [
  ['model', 2, 'Откройте настройки модели.', 'Open the model controls.'],
  [
    'effort',
    3,
    'Сдвиньте ползунок вправо для более глубокого разбора.',
    'Move right for deeper reasoning.'
  ],
  ['modelMenu', 2, 'Откройте список моделей.', 'Open the model list.'],
  [
    'modelFast',
    3,
    'На вкладке «Быстрая» задайте модель для быстрых задач.',
    'Set a model for quick tasks on the Fast tab.'
  ],
  [
    'modelOrchestrator',
    3,
    'Для оркестратора можно выбрать другую модель.',
    'The orchestrator can use a separate model.'
  ],
  [
    'modelSearch',
    3,
    'Введите название модели или провайдера.',
    'Search by model or provider name.'
  ],
  [
    'modelFavorite',
    2,
    'Звезда закрепит модель в избранном.',
    'Star a model to add it to Favorites.'
  ],
  [
    'modelProvider',
    3,
    'Нужного сервиса нет? Подключите провайдера здесь.',
    'Missing a service? Connect a provider here.'
  ]
]
export const chatOptions: Cue[] = [
  [
    'send',
    3,
    'Пока Prime занят, новый запрос попадёт в очередь.',
    'While Prime works, new requests join the queue.'
  ],
  [
    'composer',
    3,
    'В очереди можно изменить или удалить сообщение.',
    'Edit or remove pending messages in the queue.'
  ],
  ['workMode', 2, 'Откройте меню «Работа».', 'Open the Work menu.'],
  [
    'planMode',
    3,
    'Для обсуждения без правок выберите «План».',
    'Choose Plan to discuss without editing.'
  ],
  [
    'chatModes',
    3,
    'В «Режимах» задайте правила этого чата.',
    'Set chat-specific rules under Modes.'
  ],
  [
    'strictReview',
    3,
    'Строгая проверка подключает независимого ревьюера.',
    'Strict review adds an independent reviewer.'
  ],
  [
    'gameDev',
    3,
    'GameDev включает работу с 3D и игровыми движками.',
    'GameDev focuses on 3D assets and game engines.'
  ],
  ['dictation', 2, 'Микрофон превращает речь в текст.', 'Use the microphone for dictation.'],
  [
    'voiceCall',
    3,
    'Для голосового диалога нажмите значок звуковой волны.',
    'Click the waveform for a voice conversation.'
  ]
]
export const workbench: Cue[] = [
  ['jobsButton', 2, 'Откройте фоновые задачи.', 'Open Background tasks.'],
  [
    'jobFilters',
    3,
    '«Ждут ответа» покажет, где нужно ваше решение.',
    'Waiting shows tasks that need your input.'
  ],
  ['jobType', 2, 'Отфильтруйте задачи по типу.', 'Filter tasks by type.'],
  ['jobOpen', 2, 'Стрелка открывает источник задачи.', 'Open the source with the arrow.'],
  ['jobStop', 2, 'Квадрат останавливает задачу.', 'The square stops the task.'],
  ['dockButton', 2, 'Откройте инструменты проекта.', 'Open Project tools.'],
  ['shellNew', 3, '«Новый» создаёт ещё одну вкладку терминала.', 'New adds a terminal tab.'],
  [
    'shellTransfer',
    3,
    'Передайте управление терминалом агенту.',
    'Hand terminal control to the agent.'
  ],
  ['teamsTab', 2, 'Переключитесь на «Команды».', 'Switch to Teams.'],
  [
    'group',
    3,
    'В новой группе распределите задачи между агентами.',
    'Create a group to assign tasks to agents.'
  ],
  [
    'groupState',
    3,
    'Напротив каждой задачи виден её статус.',
    'Each task shows its current status.'
  ],
  ['windowsTab', 2, 'Для работы с приложением откройте «Окна».', 'Open Windows for desktop apps.'],
  ['windowSearch', 2, 'Найдите окно по названию.', 'Search for a window by name.'],
  [
    'windowSelect',
    3,
    'Выберите окно и проверьте запрос на доступ.',
    'Select the window and review the access request.'
  ]
]
export const strategies: Cue[] = [
  ['orchestra', 2, 'Откройте меню оркестратора.', 'Open the orchestrator menu.'],
  ['strategySwitch', 2, 'Включите его для этого чата.', 'Enable it for this chat.'],
  [
    'automatic',
    3,
    'В режиме «Авто» Prime сам выбирает стратегию.',
    'Auto lets Prime choose the strategy.'
  ],
  [
    'swarm',
    3,
    '«Рой» распределяет независимые задачи параллельно.',
    'Swarm runs independent tasks in parallel.'
  ],
  [
    'deep',
    3,
    '«Глубокий разбор» помогает найти причину ошибки.',
    'Deep analysis investigates the root cause of a bug.'
  ],
  [
    'strategyTeam',
    3,
    '«Команда» проверяет результат каждого этапа.',
    'Team checks each stage before moving on.'
  ],
  [
    'strictPlan',
    3,
    '«Строгий план» ждёт одобрения перед правками.',
    'Strict plan waits for approval before edits.'
  ],
  [
    'reviewPolicy',
    3,
    'Выберите, когда показывать план на согласование.',
    'Choose when plans require your review.'
  ],
  [
    'graph',
    3,
    'Откройте граф, чтобы проследить связи задач.',
    'Open the graph to trace task dependencies.'
  ]
]
export const accountSetup: Cue[] = [
  ['profile', 2, 'Нажмите на аккаунт справа вверху.', 'Click your account at the top right.'],
  [
    'limits',
    3,
    'Здесь видны остаток лимита и время сброса.',
    'Check remaining usage and reset times.'
  ],
  [
    'subscription',
    2,
    'Тариф и подписка доступны ниже.',
    'Manage your plan and subscription below.'
  ],
  [
    'sudoInfo',
    3,
    'Настройки sudo доступны только в Linux.',
    'Sudo settings are available on Linux only.'
  ],
  ['serverTab', 2, 'Откройте раздел LSP.', 'Open the LSP section.'],
  [
    'serverAdd',
    3,
    'Добавьте языковой сервер для анализа кода.',
    'Add a language server for code analysis.'
  ],
  ['serverStatus', 2, 'Проверьте статус сервера.', 'Check the server status.'],
  ['options', 2, 'Откройте «Настройки Prime».', 'Open Prime settings.'],
  [
    'scope',
    3,
    'Выберите область: все проекты или только текущий.',
    'Choose global or project-specific settings.'
  ],
  [
    'smart',
    3,
    'SmartTools находит инструменты по мере надобности.',
    'SmartTools finds tools when needed.'
  ],
  ['language', 2, 'Здесь меняется язык Prime.', 'Choose the language for Prime.'],
  [
    'alerts',
    3,
    'Выберите системные уведомления или звуковой сигнал.',
    'Choose system notifications or a sound.'
  ],
  [
    'summary',
    3,
    'Автосжатие освобождает место в длинном чате.',
    'Auto-summary makes room in long chats.'
  ],
  [
    'lsp',
    3,
    'Автозапуск LSP включает анализ кода при работе.',
    'Start language servers automatically for code analysis.'
  ],
  [
    'retry',
    3,
    'Здесь включается повтор после сбоя провайдера.',
    'Enable automatic retries after provider errors.'
  ],
  [
    'closeSettings',
    2,
    'Настройки сохраняются автоматически.',
    'Your changes are saved automatically.'
  ],
  [
    'reopen',
    3,
    'Чтобы повторить урок, нажмите на книгу слева.',
    'Click the book on the left to revisit any lesson.'
  ],
  [
    'outro',
    3,
    'Обучение завершено. Теперь откройте свой проект.',
    'Tour complete. Open your own project to get started.'
  ]
]
