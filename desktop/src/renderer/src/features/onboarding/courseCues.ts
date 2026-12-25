export type Cue = [target: string, seconds: number, russian: string, english: string]

export const modelSetup: Cue[] = [
  ['modeModel', 2, 'Нажмите на модель в поле ввода.', 'Click the model in the composer.'],
  [
    'modeEffort',
    3,
    'Для сложного разбора сдвиньте ползунок вправо.',
    'Move the slider right for deeper reasoning.'
  ],
  ['modePicker', 2, 'Название модели открывает список.', 'Click the model name to open the list.'],
  [
    'modeFast',
    3,
    'Для коротких задач выберите модель во вкладке «Быстрая».',
    'Choose a model for short tasks on the Fast tab.'
  ],
  [
    'modeOrchestrator',
    3,
    'Для разделения ролей откройте «Оркестратор».',
    'Open Orchestrator to split the work between two roles.'
  ],
  [
    'modePlanner',
    3,
    'Планировщику поручите разбор задачи и проверку.',
    'Pick a planner to analyze the task and review the result.'
  ],
  [
    'modeExecutor',
    3,
    'Исполнителю выберите модель для правок и тестов.',
    'Choose an executor for edits and tests.'
  ],
  ['modePair', 3, 'Включите обе роли для сложной задачи.', 'Enable both roles for complex work.'],
  [
    'modeMain',
    3,
    'Для обычного чата вернитесь к основной модели.',
    'Return to Main for everyday chat.'
  ],
  ['modelSearch', 2, 'Введите часть названия модели.', 'Type part of the model name.'],
  [
    'modelFavorite',
    3,
    'Нажмите звезду, чтобы добавить модель в избранное.',
    'Click the star to add the model to Favorites.'
  ],
  [
    'modeProvider',
    3,
    'Нет нужной модели? Подключите провайдера.',
    'Missing a model? Connect its provider here.'
  ]
]

export const chatOptions: Cue[] = [
  [
    'modeQueue',
    3,
    'Пока Prime занят, новые запросы ждут в очереди.',
    'New requests wait in the queue while Prime works.'
  ],
  [
    'modeQueueEdit',
    3,
    'Карандаш открывает сообщение для правки.',
    'Click the pencil to edit a queued message.'
  ],
  ['workMode', 2, 'Откройте меню «Работа».', 'Open the Work menu.'],
  [
    'planMode',
    3,
    'Выберите «План», чтобы обсудить решение без правок.',
    'Choose Plan to discuss an approach without editing files.'
  ],
  ['modeReturn', 2, 'Согласовали план? Откройте меню снова.', 'Ready to proceed? Reopen the menu.'],
  [
    'modeWork',
    3,
    'Верните «Работу», чтобы агент мог менять файлы.',
    'Switch back to Work to let the agent edit files.'
  ],
  ['chatModes', 2, 'Откройте «Режимы чата».', 'Open Chat modes.'],
  [
    'modeGoal',
    3,
    'Для задачи из нескольких шагов задайте цель чата.',
    'Set a chat goal for a task with several steps.'
  ],
  [
    'modeGoalText',
    3,
    'Опишите результат и способ проверки.',
    'Describe the outcome and how to verify it.'
  ],
  [
    'modeGoalStart',
    3,
    'Нажмите «Начать»: агент будет работать до проверки цели.',
    'Click Start to have the agent pursue and verify the goal.'
  ],
  [
    'strictReview',
    3,
    'Перед выпуском включите независимую проверку правок.',
    'Enable Strict review for a second opinion before release.'
  ],
  [
    'gameDev',
    3,
    'Для проверки сцен и игровых ассетов включите GameDev.',
    'Enable GameDev to inspect scenes and game assets.'
  ],
  [
    'dictation',
    3,
    'Микрофон превращает диктовку в текст запроса.',
    'Use the microphone to dictate a prompt.'
  ],
  [
    'voiceCall',
    3,
    'Звуковая волна — для разговора с Prime вслух.',
    'Use the waveform for a spoken conversation with Prime.'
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
  ['jobOpen', 2, 'Стрелка открывает источник задачи.', 'Open the task source with the arrow.'],
  ['jobStop', 3, 'Чтобы прервать задачу, нажмите квадрат.', 'Click the square to stop a task.'],
  ['dockButton', 2, 'Откройте инструменты проекта.', 'Open Project tools.'],
  [
    'shellNew',
    3,
    'Для отдельной команды создайте вкладку терминала.',
    'Create another terminal tab for a separate command.'
  ],
  [
    'shellTransfer',
    3,
    'Эта кнопка передаёт управление терминалом агенту.',
    'This button hands terminal control to the agent.'
  ],
  ['teamsTab', 2, 'Переключитесь на «Команды».', 'Switch to Teams.'],
  [
    'groupState',
    3,
    'Под задачей видны статус и время работы.',
    'Check the status and elapsed time below each task.'
  ],
  [
    'group',
    3,
    'Создайте группу, чтобы распределить задачи между агентами.',
    'Create a group to assign tasks to agents.'
  ],
  [
    'windowsTab',
    2,
    'Для работы с приложением откройте «Окна».',
    'Open Windows to work with desktop apps.'
  ],
  ['windowSearch', 2, 'Найдите окно по названию.', 'Search for a window by name.'],
  [
    'windowSelect',
    3,
    'Выберите окно и проверьте доступ.',
    'Select the window and check its access settings.'
  ]
]

export const strategies: Cue[] = [
  ['orchestra', 2, 'Откройте меню оркестратора.', 'Open the orchestrator menu.'],
  [
    'strategySwitch',
    3,
    'Для совместной работы агентов включите оркестратор.',
    'Enable the orchestrator to coordinate multiple agents.'
  ],
  [
    'automatic',
    3,
    'Не уверены в стратегии? «Авто» подберёт её по задаче.',
    'Unsure which strategy fits? Auto chooses for the task.'
  ],
  [
    'swarm',
    3,
    'Выберите «Рой» для параллельных задач: /swarm.',
    'Choose Swarm for independent parallel tasks: /swarm.'
  ],
  [
    'deep',
    3,
    'Для поиска причины ошибки выберите «Глубокий разбор».',
    'Choose Deep analysis to investigate a bug’s root cause.'
  ],
  [
    'strategyTeam',
    3,
    '«Команда» разделит большой проект на этапы с проверкой.',
    'Team divides a large project into reviewed stages.'
  ],
  [
    'strictPlan',
    3,
    'Перед крупной правкой запросите «Строгий план».',
    'Choose Strict plan to approve a major change before edits.'
  ],
  [
    'reviewAgent',
    3,
    '«Агент решает» запрашивает одобрение для рискованных шагов.',
    'Agent decides asks for approval on risky or complex steps.'
  ],
  [
    'reviewAuto',
    3,
    'Для рутины выберите «Авто»: без пауз на одобрение плана.',
    'For routine work, Auto skips plan approval pauses.'
  ],
  [
    'reviewPolicy',
    3,
    'Для контроля каждого плана включите «Запрос ревью».',
    'Choose Request review to approve each plan before edits.'
  ],
  [
    'graph',
    3,
    'Откройте граф, чтобы увидеть связи задач.',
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
  ['subscription', 2, 'Откройте тарифы и подписку.', 'Open Plans and subscription.'],
  [
    'sudoInfo',
    3,
    'В Linux настройте sudo для команд с повышенными правами.',
    'On Linux, configure sudo for privileged commands.'
  ],
  ['serverTab', 2, 'Для анализа кода откройте LSP.', 'Open LSP for code analysis.'],
  ['serverStatus', 2, 'Проверьте доступность сервера.', 'Check whether the server is available.'],
  ['serverAdd', 3, 'Для другого языка добавьте сервер.', 'Add a server for another language.'],
  ['options', 2, 'Откройте «Настройки Prime».', 'Open Prime settings.'],
  [
    'scope',
    3,
    'Выберите область: все проекты или только текущий.',
    'Apply changes globally or to this project only.'
  ],
  ['smart', 2, 'Откройте режим инструментов.', 'Open the tool mode menu.'],
  [
    'modeStandard',
    3,
    'Для малого набора выберите «Обычный»: весь список сразу.',
    'For a small toolset, Standard lists all tools upfront.'
  ],
  [
    'modeSmart',
    3,
    'Для большого набора SmartTools ищет инструменты по запросу.',
    'For large toolsets, SmartTools finds tools on demand.'
  ],
  ['language', 2, 'Выберите язык Prime.', 'Choose the language for Prime.'],
  [
    'alerts',
    3,
    'Выберите системные уведомления или звуковой сигнал.',
    'Choose system notifications or a sound.'
  ],
  [
    'summary',
    3,
    'В длинных чатах включите автосжатие контекста.',
    'Enable automatic summarization for long chats.'
  ],
  [
    'lsp',
    3,
    'Для анализа кода включите автозапуск LSP.',
    'Start language servers automatically for code analysis.'
  ],
  [
    'retry',
    3,
    'Включите повтор после сбоя провайдера.',
    'Enable automatic retries after provider errors.'
  ],
  [
    'closeSettings',
    2,
    'Закройте настройки. Изменения уже сохранены.',
    'Close settings. Your changes are already saved.'
  ],
  [
    'reopen',
    3,
    'Книга слева открывает список уроков.',
    'The book on the left opens the lesson list.'
  ],
  [
    'outro',
    3,
    'Обучение завершено. Теперь откройте свой проект.',
    'Tour complete. Open your own project to get started.'
  ]
]
