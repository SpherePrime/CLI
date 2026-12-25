type Cue = [target: string, seconds: number, russian: string, english: string]

const overview: Cue[] = [
  [
    'result',
    5,
    'Соберём сайт кофейни «Зёрна». От первой идеи дойдём до проверки корзины.',
    'Let’s build a coffee shop site, from the first idea to testing the cart.'
  ],
  [
    'addProject',
    5,
    'Для новой папки нажмите плюс «Новый проект». Для обсуждения идеи хватит личного чата.',
    'Click New project for a new folder. Use a personal chat to brainstorm.'
  ],
  [
    'openFolder',
    4,
    'Папка уже есть? Вместо плюса нажмите «Открыть папку».',
    'Already have a folder? Click Open folder instead of the plus.'
  ],
  [
    'project',
    6,
    'Выберите coffee-shop. Проверьте папку перед началом работы: именно здесь Prime будет менять файлы.',
    'Select coffee-shop. Check the folder first: this is where Prime will edit files.'
  ],
  [
    'newChat',
    5,
    'Создайте чат для сайта. Для другой задачи заведите отдельный чат в том же проекте.',
    'Start a chat for the site. Use another chat in the same project for a different task.'
  ],
  [
    'draft',
    5,
    'Начните с результата: «Создай сайт кофейни „Зёрна“ с меню и корзиной».',
    'Start with the outcome: “Build a coffee shop site with a menu and a shopping cart.”'
  ],
  [
    'attach',
    6,
    'Есть эскиз? Прикрепите его и уточните, что взять за основу: цвета, шрифт или сетку.',
    'Have a sketch? Attach it here and say what to borrow: colors, type or the layout of the menu.'
  ],
  [
    'model',
    4,
    'Откройте настройки модели и уровня рассуждений.',
    'Open the model and reasoning controls.'
  ],
  [
    'modelMenu',
    4,
    'Нажмите на название модели, чтобы открыть список.',
    'Click the model name to open the list.'
  ],
  [
    'modelChoice',
    5,
    'Выберите модель для чата. Если текущая подходит, просто закройте список.',
    'Choose a model for this chat. If the current one works for you, close the list.'
  ],
  [
    'permissions',
    4,
    'Откройте «Режим доступа» перед отправкой задачи.',
    'Open access settings before sending the request.'
  ],
  [
    'confirmAccess',
    5,
    'Выберите «С подтверждением», чтобы проверять запросы на действия.',
    'Choose the confirmation mode to review action requests.'
  ],
  [
    'composer',
    7,
    'Добавьте критерий готовности: «Положи два капучино в корзину, убери один и проверь сумму».',
    'Define success: “Add two cappuccinos to the cart, remove one and check the total.”'
  ],
  [
    'send',
    5,
    'Отправьте задачу. Если Prime попросит уточнить детали, ответьте в этом чате.',
    'Send the request. Answer any follow-up questions in this chat.'
  ],
  [
    'workspace',
    4,
    'Если панель скрыта, нажмите «Показать рабочую область».',
    'If the panel is hidden, click Show workspace.'
  ],
  [
    'chatAgents',
    7,
    'Откройте агентов чата. Для сложной задачи Prime может поручить меню и корзину разным исполнителям.',
    'Open the chat’s agents. For a complex task, Prime can delegate the menu and cart to different workers.'
  ],
  [
    'worker',
    6,
    'Выберите агента, чтобы посмотреть его задание и ход работы.',
    'Select a worker to see its work, such as how it checks the order total.'
  ],
  [
    'terminal',
    6,
    'Откройте терминал проекта. Если сборка не удалась, передайте сообщение об ошибке в чат.',
    'Open the terminal to see command output. If a build fails, share the error in the chat.'
  ],
  [
    'git',
    5,
    'Если в проекте есть Git, откройте изменения и сравните файлы до и после правок.',
    'If the project uses Git, open the changes and compare files before and after the edit.'
  ],
  [
    'gitFile',
    6,
    'Нажмите на изменённый файл, чтобы сравнить версии.',
    'Select a changed file to compare revisions.'
  ],
  [
    'browser',
    6,
    'Попросите Prime запустить сайт. Затем откройте «Браузер» и введите адрес из ответа.',
    'Ask Prime to start the site. Open Browser and enter the address from the reply.'
  ],
  [
    'result',
    6,
    'Нажмите плюс дважды. За два капучино по 220 ₽ в корзине должно быть 440 ₽.',
    'Click plus twice. Two cappuccinos at ₽220 each should total ₽440.'
  ],
  [
    'agents',
    7,
    'Часто повторяете эту проверку? В разделе агентов можно сохранить инструкцию для отдельного специалиста.',
    'Repeat this check often? Open Agents to give a dedicated specialist a reusable instruction.'
  ],
  ['agentList', 4, 'Перейдите в «Список агентов».', 'Open the agent list.'],
  [
    'newAgent',
    5,
    'Создайте агента для проверки корзины. Подробно разберём поля в главе «Свой агент».',
    'Create a cart tester. The “Custom agent” chapter walks you through each field.'
  ],
  ['tools', 4, 'Откройте «Инструменты проекта».', 'Open Project tools.'],
  [
    'automations',
    7,
    'Чтобы получать отчёт каждое утро, откройте автоматизации проекта. Для запуска по расписанию оставьте Prime открытым.',
    'Open project automations for a daily report. Leave Prime running so the schedule can run.'
  ],
  [
    'composer',
    7,
    'Теперь попробуйте со своим проектом. Безопасный старт: «Объясни, как запустить проект. Пока ничего не меняй».',
    'Try your own project. A safe first request: “Explain how to run this project. Don’t change anything yet.”'
  ]
]

const team: Cue[] = [
  [
    'composer',
    7,
    'Для разовой задачи создавать агентов вручную не нужно. Опишите, какие части можно делать независимо.',
    'No need to create agents for a one-off job. Describe which parts can be done independently.'
  ],
  [
    'send',
    8,
    'Например: «Раздели меню и корзину между агентами. Затем попроси отдельного агента проверить оформление заказа».',
    'For example: “Split the menu and cart between agents. Then have a separate agent test checkout.”'
  ],
  [
    'workspace',
    4,
    'Если панель скрыта, нажмите «Показать рабочую область».',
    'If the panel is hidden, click Show workspace.'
  ],
  [
    'chatAgents',
    6,
    'Вернитесь в чат, из которого отправили задачу, и откройте его список агентов.',
    'Return to the chat where you sent the request and open its agent list.'
  ],
  [
    'worker',
    7,
    'Откройте карточку агента. Сверьте его задачу с результатом: проверил ли он сумму после удаления напитка?',
    'Open an agent card. Compare its assignment with the result: did it check the total after removing a drink?'
  ],
  [
    'workerPrompt',
    6,
    'Уточните задание прямо здесь: «Проверь ещё и пустую корзину».',
    'Add a follow-up here: “Test the empty cart too.”'
  ],
  [
    'workerStop',
    5,
    'Чтобы прервать работу этого агента, нажмите кнопку остановки.',
    'Use Stop to interrupt this worker.'
  ],
  [
    'settings',
    5,
    'Нужно ограничить параллельную работу? Откройте настройки.',
    'Want to limit parallel work? Open Settings.'
  ],
  [
    'agentSettings',
    6,
    'Выберите «Оркестратор». Здесь задаются настройки агентов для всех проектов и чатов.',
    'Select Orchestrator to manage agent settings across all projects and chats.'
  ],
  [
    'parallel',
    7,
    '«Параллельные агенты» разрешает запуск помощников. Отключение не остановит уже начатые задания.',
    'Parallel agents allows new workers to start. Turning it off won’t stop work already in progress.'
  ],
  [
    'limit',
    7,
    'Введите, например, 2 и нажмите Enter. Это максимум помощников, а не обязательное число. Основной чат не считается.',
    'Enter 2 and press Enter. That’s a limit, not a required count. The main chat doesn’t count toward it.'
  ]
]

const custom: Cue[] = [
  [
    'agents',
    6,
    'Откройте раздел «Агенты». Создадим специалиста, который запомнит, как проверять корзину.',
    'Open Agents to create a specialist that remembers how to test the cart.'
  ],
  ['agentList', 4, 'Перейдите в «Список агентов».', 'Open the agent list.'],
  [
    'newAgent',
    5,
    'Нажмите «Создать». Для нашей проверки достаточно одного исполнителя.',
    'Start creating an agent. One worker is enough for this check.'
  ],
  [
    'agentManual',
    5,
    'Выберите «Вручную», чтобы задать роль и инструкцию самостоятельно.',
    'Choose Manual to set the role and instructions yourself.'
  ],
  [
    'agentPreset',
    6,
    'Сначала выберите шаблон. Он подставит начальные настройки и заменит текст инструкции.',
    'Choose a template first. It supplies initial settings and replaces the instructions.'
  ],
  [
    'agentName',
    5,
    'Назовите агента «Проверка корзины», чтобы легко найти его в списке.',
    'Name the agent “Cart check” so it’s easy to find.'
  ],
  [
    'agentRole',
    8,
    'Выберите «Воркер» для выполнения задачи. Координатор распределяет работу, а верификатор оценивает результат.',
    'Choose Worker to do the task. An orchestrator distributes work, while a verifier evaluates results.'
  ],
  [
    'agentTrigger',
    6,
    'Для первого запуска выберите «Вручную». Так вы решаете, когда начать проверку.',
    'For a first run, choose Manual. You decide when to start the check.'
  ],
  [
    'agentModel',
    5,
    'Оставьте автоподбор модели, если конкретная модель не нужна.',
    'Keep automatic selection unless you need a specific model.'
  ],
  [
    'agentChain',
    6,
    'Проверьте цепочку. Это группа, в которой будет работать агент.',
    'Check the workflow. This is the group the agent will work in.'
  ],
  [
    'agentDescription',
    5,
    'В описании укажите цель в одну строку: «Проверка суммы заказа».',
    'Summarize the goal in one line: “Check the order total.”'
  ],
  [
    'agentPrompt',
    8,
    'В системном промпте задайте шаги: «Добавь два капучино, удали один и проверь сумму». Попросите указать обе суммы в отчёте.',
    'In the system prompt, write: “Add two cappuccinos, remove one and check the total.” Ask for both totals in the report.'
  ],
  [
    'agentProject',
    6,
    'Сверьте путь к проекту. Оставьте привязку, если агент нужен именно для сайта кофейни.',
    'Verify the project path. Keep the link if this agent is specifically for the coffee shop site.'
  ],
  [
    'agentCreate',
    5,
    'Нажмите «Создать агента». При ручном запуске он будет ждать вашей команды.',
    'Click Create agent. With a manual trigger, creating the agent and running it are separate actions.'
  ]
]

const schedule: Cue[] = [
  ['tools', 4, 'Откройте «Инструменты проекта».', 'Open Project tools.'],
  [
    'expandTools',
    4,
    'Разверните панель, чтобы увидеть всю форму.',
    'Expand the panel to see the full form.'
  ],
  [
    'automations',
    6,
    'Проверять сайт каждое утро можно и без своего агента. Откройте автоматизации в нужном проекте.',
    'You can check the site every morning without a custom agent. Open Automations in the project.'
  ],
  [
    'newAutomation',
    5,
    'Создайте автоматизацию. Она задаёт, что сделать и когда начать.',
    'Create an automation. It defines what to do and when to start.'
  ],
  [
    'autoName',
    5,
    'Назовите правило «Утренняя проверка». Это имя поможет найти его в списке.',
    'Name the rule “Morning check” so you can find it in the list.'
  ],
  [
    'autoPrompt',
    7,
    'В поле «Задача для Prime» напишите: «Проверь меню и корзину на сайте кофейни и пришли отчёт».',
    'In the task field, enter: “Check the coffee shop menu and cart and send a report.”'
  ],
  [
    'autoTrigger',
    7,
    'Выберите триггер «Ежедневно». Для проверки после правок вместо этого выберите «Изменение файлов».',
    'Choose Daily as the trigger. To check after edits instead, choose File changes.'
  ],
  [
    'autoTime',
    6,
    'Укажите 09:00. Время местное — проверьте часовой пояс под полем.',
    'Set 09:00. This uses local time, so check the time zone below.'
  ],
  [
    'autoEnabled',
    6,
    'Проверьте флажок «Включено». Снимите его, если пока хотите только сохранить правило.',
    'Check Enabled. Clear it if you just want to save the rule for later.'
  ],
  [
    'autoSave',
    7,
    'Нажмите «Сохранить». Оставьте Prime Desktop запущенным: пропущенные запуски не повторяются.',
    'Click Save. Leave Prime Desktop running: missed runs won’t be replayed.'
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
