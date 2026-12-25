type Cue = [target: string, seconds: number, russian: string, english: string]

const overview: Cue[] = [
  [
    'result',
    4,
    'Два капучино, один возврат. Справится ли корзина?',
    'Two cappuccinos, one cancellation. Will the cart get it right?'
  ],
  [
    'openFolder',
    4,
    'Начнём с папки сайта. Нажмите значок папки рядом с «Проекты».',
    'Click the folder icon next to Projects to open the site folder.'
  ],
  ['project', 3, 'Выберите проект coffee-shop.', 'Choose the coffee-shop project.'],
  [
    'newChat',
    3,
    'Плюс рядом с «Чаты проекта» откроет новый чат.',
    'Click the plus next to Project chats to start a chat.'
  ],
  [
    'draft',
    5,
    'Опишите результат: нужен сайт кофейни с меню и корзиной.',
    'Describe the result: a coffee shop site with a menu and cart.'
  ],
  ['attach', 3, 'Есть эскиз? Прикрепите его скрепкой.', 'Use the paperclip to attach a sketch.'],
  [
    'model',
    3,
    'Здесь выбирают модель и уровень рассуждений.',
    'Choose a model and reasoning level here.'
  ],
  ['modelMenu', 3, 'Нажмите на название под уровнем.', 'Click the model name below the level.'],
  [
    'modelChoice',
    4,
    'Выберите модель. Звезда добавит её в избранное.',
    'Select a model. Use the star to add it to Favorites.'
  ],
  [
    'permissions',
    3,
    'Перед отправкой проверьте доступ инструментов.',
    'Check tool access before sending.'
  ],
  [
    'confirmAccess',
    4,
    '«С подтверждением» — Prime спросит перед защищённым действием.',
    'Confirmation mode asks you before protected actions.'
  ],
  ['send', 3, 'Отправьте задачу стрелкой.', 'Send the task with the arrow.'],
  [
    'workspace',
    4,
    'Чтобы следить за работой, раскройте правую панель.',
    'Open the right panel to follow the work.'
  ],
  [
    'chatAgents',
    4,
    'Здесь видно, кому Prime поручил часть задачи.',
    'See which workers Prime has brought in.'
  ],
  [
    'worker',
    4,
    'Откройте «Проверку корзины». Что делает агент?',
    'Open Cart check. What is the agent doing?'
  ],
  [
    'workerPrompt',
    4,
    'Можно уточнить задание: «Проверь и пустую корзину».',
    'Send a follow-up: “Check the empty cart too.”'
  ],
  ['terminal', 3, 'Откройте терминал проекта.', 'Open the project terminal.'],
  [
    'terminalTab',
    4,
    'В нашем примере тесты прошли. А что увидит покупатель?',
    'The tests passed. What will a customer see?'
  ],
  ['git', 3, 'Сначала загляните в «Изменения».', 'First, open Changes.'],
  ['gitFile', 4, 'Выберите файл, чтобы сравнить версии.', 'Choose a file to compare revisions.'],
  [
    'browser',
    5,
    'Попросите Prime запустить сайт и откройте его во встроенном браузере.',
    'Ask Prime to launch the site and open it in the built-in browser.'
  ],
  ['result', 3, 'Добавим капучино за 220 ₽.', 'Add a cappuccino for ₽220.'],
  ['addAgain', 2, 'И ещё один.', 'And one more.'],
  ['removeOne', 3, 'Два — 440 ₽. Убираем один.', 'Two cost ₽440. Remove one.'],
  ['total', 3, 'Снова 220 ₽. Корзина считает верно.', 'Back to ₽220. The total is correct.'],
  [
    'agents',
    4,
    'Для повторных проверок создайте своего агента.',
    'Create a custom agent for repeat checks.'
  ],
  ['agentList', 3, 'Перейдите в «Список агентов».', 'Open the agent list.'],
  [
    'newAgent',
    4,
    'Нажмите «Создать». Настройки разберём в главе «Свой агент».',
    'Click Create. The Custom agent chapter covers the setup.'
  ],
  [
    'tools',
    3,
    'Проверять сайт по расписанию? Откройте инструменты.',
    'Want scheduled checks? Open Project tools.'
  ],
  [
    'automations',
    4,
    'Выберите «Автоматизации» и задайте расписание.',
    'Choose Automations to set a schedule.'
  ],
  [
    'composer',
    5,
    'Теперь ваш проект. Начните с вопроса: «Как запустить его локально?»',
    'Your turn. Start with “How do I run this project locally?”'
  ]
]

const team: Cue[] = [
  [
    'composer',
    4,
    'Для разовой задачи не нужно создавать команду вручную.',
    'You don’t need to set up a team for a one-off job.'
  ],
  [
    'send',
    6,
    'Напишите: «Раздели меню и корзину между агентами. Затем проверь оформление заказа».',
    'Ask: “Split the menu and cart between agents. Then test checkout.”'
  ],
  ['workspace', 3, 'Раскройте рабочую область справа.', 'Expand the workspace on the right.'],
  ['chatAgents', 4, 'У каждого чата свой список агентов.', 'Each chat has its own agent list.'],
  [
    'worker',
    4,
    'На карточке — задача и статус. Нажмите, чтобы открыть переписку.',
    'The card shows the task and status. Click to open its chat.'
  ],
  [
    'workerPrompt',
    4,
    'Здесь можно уточнить задачу только этому агенту.',
    'Send a follow-up to this worker only.'
  ],
  [
    'workerStop',
    4,
    'Квадрат останавливает выбранного агента.',
    'The square stops the selected worker.'
  ],
  [
    'settings',
    3,
    'Чтобы ограничить число агентов, откройте настройки.',
    'Open Settings to limit the number of agents.'
  ],
  [
    'agentSettings',
    4,
    'Выберите «Оркестратор» и прокрутите до «Команды агентов».',
    'Open Orchestrator and scroll to Agent team.'
  ],
  [
    'parallel',
    5,
    'Выключатель запретит новые запуски. Текущие задачи продолжатся.',
    'Switch this off to prevent new runs. Active tasks will continue.'
  ],
  [
    'limit',
    5,
    'Задайте максимум помощников и нажмите Enter. Основной чат не считается.',
    'Enter the worker limit and press Enter. The main chat doesn’t count.'
  ]
]

const custom: Cue[] = [
  [
    'agents',
    4,
    'Сохраним проверку корзины. Откройте «Агенты» слева.',
    'Let’s save our cart check. Open Agents on the left.'
  ],
  ['agentList', 3, 'Перейдите в «Список агентов».', 'Open the agent list.'],
  ['newAgent', 3, 'Нажмите «Создать» рядом с поиском.', 'Click Create next to the search field.'],
  ['agentManual', 3, 'Выберите «Вручную».', 'Choose Manual.'],
  [
    'agentPreset',
    5,
    'Сначала выберите шаблон: он заменит инструкцию и настройки.',
    'Choose a template first. It replaces the instructions and settings.'
  ],
  ['agentName', 3, 'Назовите агента «Проверка корзины».', 'Name the agent “Cart check”.'],
  [
    'agentRole',
    6,
    'Воркер выполняет задачу, координатор распределяет работу, верификатор проверяет.',
    'A worker does the task, an orchestrator delegates and a verifier checks the result.'
  ],
  [
    'agentTrigger',
    4,
    'При ручном запуске вы сами решаете, когда начать.',
    'Use a manual trigger to decide when to start.'
  ],
  ['agentModel', 3, 'Оставьте автоподбор модели.', 'Keep automatic model selection.'],
  [
    'agentChain',
    4,
    'Выберите цепочку, в которой будет работать агент.',
    'Choose a workflow for your agent.'
  ],
  [
    'agentDescription',
    4,
    'Описание — короткая цель: «Проверка суммы заказа».',
    'Describe the goal: “Check the order total.”'
  ],
  [
    'agentPrompt',
    6,
    'А здесь нужны шаги: «Добавь два капучино, удали один и проверь сумму».',
    'Give the steps: “Add two cappuccinos, remove one and check the total.”'
  ],
  [
    'agentProject',
    4,
    'Проверьте, что агент привязан к папке сайта.',
    'Check that the agent is linked to the site folder.'
  ],
  [
    'agentCreate',
    4,
    'Нажмите «Создать агента». Он будет ждать вашей команды.',
    'Click Create agent. It will wait for your command.'
  ]
]

const schedule: Cue[] = [
  ['tools', 3, 'Откройте инструменты проекта.', 'Open Project tools.'],
  [
    'automations',
    4,
    'Для ежедневной проверки выберите «Автоматизации».',
    'Choose Automations for a daily check.'
  ],
  ['newAutomation', 3, 'Нажмите «Новая автоматизация».', 'Click New automation.'],
  ['autoName', 3, 'Дайте правилу имя «Утренняя проверка».', 'Name the rule “Morning check”.'],
  [
    'autoPrompt',
    5,
    'Задайте результат: «Проверь меню и корзину и пришли отчёт».',
    'Set the outcome: “Check the menu and cart and send a report.”'
  ],
  ['autoTrigger', 4, 'Выберите триггер «Ежедневно».', 'Choose the Daily trigger.'],
  ['autoTime', 3, 'Укажите 09:00 по местному времени.', 'Set 09:00 local time.'],
  [
    'autoEnabled',
    4,
    'Снимите флажок, если хотите запустить правило позже.',
    'Uncheck Enabled if you want to start later.'
  ],
  [
    'autoSave',
    5,
    'Сохраните правило. Для запуска по расписанию оставьте Prime открытым.',
    'Save the rule. Leave Prime running so the schedule can run.'
  ]
]

export function lessons(english: boolean) {
  function chapter(ru: string, en: string, cues: Cue[]) {
    return {
      title: english ? en : ru,
      steps: cues.map(([target, seconds, russian, translated]) => ({
        target,
        seconds,
        caption: english ? translated : russian
      }))
    }
  }
  return [
    chapter('Быстрый старт', 'Quick start', overview),
    chapter('Команда агентов', 'Agent team', team),
    chapter('Свой агент', 'Custom agent', custom),
    chapter('Автоматизации', 'Automations', schedule)
  ]
}
