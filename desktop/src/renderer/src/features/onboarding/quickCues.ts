import type { Cue } from './courseCues'

export const overview: Cue[] = [
  ['intro', 2, 'Быстрый старт', 'Quick start'],
  [
    'openFolder',
    3,
    'Есть проект? Значок папки открывает его с диска.',
    'Already have a project? Use the folder to open it.'
  ],
  ['addProject', 2, 'Для нового проекта нажмите плюс.', 'Click the plus to start a new project.'],
  [
    'projectName',
    3,
    'Имя проекта станет названием новой папки.',
    'The project name becomes the new folder name.'
  ],
  ['closeProject', 2, 'Вернёмся к открытому проекту.', 'Return to the open project.'],
  ['project', 2, 'Здесь собраны чаты этого проекта.', 'This project’s chats appear here.'],
  [
    'newChat',
    3,
    'Для отдельной задачи создайте новый чат.',
    'Start a new chat for a separate task.'
  ],
  [
    'draft',
    3,
    'Опишите задачу: «Запусти тесты проекта».',
    'Describe the task: “Run the project tests.”'
  ],
  [
    'attach',
    3,
    'Скрепка добавляет к запросу файл или снимок.',
    'Use the paperclip to attach a file or screenshot.'
  ],
  ['model', 2, 'Нажмите на модель перед отправкой.', 'Click the model before sending.'],
  [
    'modelMenu',
    3,
    'Под уровнем рассуждений откройте список моделей.',
    'Open the model list under the reasoning level.'
  ],
  [
    'modelChoice',
    3,
    'На вкладке «Основная» выберите модель для чата.',
    'Choose the chat model on the Main tab.'
  ],
  [
    'permissions',
    3,
    'Щит определяет, когда Prime спросит разрешение.',
    'Use the shield to choose when Prime asks permission.'
  ],
  [
    'askInfo',
    3,
    'С подтверждением Prime ждёт одобрения защищённых действий.',
    'Approval mode pauses before protected actions.'
  ],
  [
    'fullAccess',
    3,
    'Для доверенной задачи выберите «Полный доступ».',
    'For a trusted task, choose Full access.'
  ],
  [
    'fullShield',
    3,
    'Теперь не нужно подтверждать каждое действие.',
    'You no longer need to approve each action.'
  ],
  [
    'confirmAccess',
    3,
    'Чтобы проверять команды до запуска, верните подтверждения.',
    'Switch back to review commands before they run.'
  ],
  ['send', 2, 'Отправьте задачу стрелкой.', 'Send the task with the arrow.'],
  ['quickWorkspace', 2, 'Откройте рабочую область справа.', 'Open the workspace on the right.'],
  ['files', 2, 'Во вкладке «Файлы» видно дерево проекта.', 'Files shows the project tree.'],
  ['git', 2, 'Откройте изменения текущей сессии.', 'Inspect this session’s changes.'],
  ['gitFile', 3, 'Выберите файл для сравнения версий.', 'Select a file to compare revisions.']
]

export const approvals: Cue[] = [
  [
    'approvalCard',
    3,
    'Пример: Prime ждёт разрешения запустить тесты.',
    'Example: Prime needs permission to run tests.'
  ],
  [
    'approvalDetails',
    3,
    'Раскройте параметры и проверьте команду.',
    'Expand the parameters to inspect the command.'
  ],
  [
    'approvalCommand',
    3,
    'Запустится npm run test:unit. Проверьте и папку.',
    'This runs npm run test:unit. Check the folder too.'
  ],
  ['denyOnce', 3, '«Запретить» отменяет это действие.', 'Deny blocks this action.'],
  [
    'allowSession',
    3,
    '«На сессию» запоминает разрешение до конца сеанса.',
    'Allow for session remembers approval for this session.'
  ],
  ['allowOnce', 3, '«Разрешить» одобряет только этот запуск.', 'Allow approves just this run.'],
  [
    'quickTerminal',
    3,
    'Для ручного запуска откройте терминал проекта.',
    'Open the project terminal to run commands yourself.'
  ],
  [
    'terminalOutput',
    3,
    'Здесь проверяйте вывод команды и ошибки.',
    'Review command output and errors here.'
  ],
  [
    'quickAuto',
    3,
    'Регулярные проверки можно запускать по расписанию.',
    'Schedule recurring checks under Automations.'
  ]
]
