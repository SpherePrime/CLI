import { extraLessons } from './extraLessons'
import {
  modelSetup,
  chatOptions,
  workbench,
  strategies,
  accountSetup,
  type Cue
} from './courseCues'

const overview: Cue[] = [
  ['intro', 2, 'Быстрый старт', 'Quick start'],
  [
    'addProject',
    3,
    'Плюс рядом с «Проекты» создаёт проект.',
    'Use the plus next to Projects to create a project.'
  ],
  [
    'openFolder',
    3,
    'Есть готовый проект? Откройте его папку.',
    'Already have a project? Open its folder.'
  ],
  ['project', 2, 'Выберите проект слева.', 'Select the project on the left.'],
  ['newChat', 3, 'Нажмите плюс рядом с «Чаты проекта».', 'Click the plus next to Project chats.'],
  ['draft', 3, 'Напишите вопрос о проекте.', 'Ask a question about the project.'],
  ['attach', 2, 'Скрепка добавляет файлы.', 'Attach files with the paperclip.'],
  ['model', 2, 'Нажмите на модель.', 'Click the current model.'],
  [
    'modelMenu',
    3,
    'Под уровнем рассуждений нажмите название.',
    'Click the name below the reasoning level.'
  ],
  ['modelChoice', 2, 'Выберите модель из списка.', 'Pick a model from the list.'],
  ['permissions', 2, 'Щит открывает настройки доступа.', 'Click the shield for permissions.'],
  [
    'confirmAccess',
    3,
    'Выберите «С подтверждением» для контроля действий.',
    'Choose confirmation mode to review actions.'
  ],
  ['send', 2, 'Стрелка отправляет запрос.', 'Send with the arrow.'],
  ['workspace', 3, 'Раскройте рабочую область справа.', 'Open the workspace on the right.'],
  ['files', 2, 'Здесь находятся файлы проекта.', 'Browse project files here.'],
  ['git', 2, 'Откройте «Изменения».', 'Open Changes.'],
  ['gitFile', 3, 'Выберите файл для сравнения версий.', 'Select a file to compare revisions.'],
  ['chatAgents', 3, 'Здесь видны агенты текущего чата.', 'See the agents in this chat.'],
  [
    'worker',
    3,
    'Нажмите на задачу, чтобы увидеть ход работы.',
    'Open a task to follow its progress.'
  ],
  ['terminal', 3, 'Откройте терминал верхней кнопкой.', 'Open the terminal from the top bar.'],
  ['terminalTab', 2, 'Здесь можно запускать команды.', 'Run project commands here.'],
  [
    'automations',
    3,
    '«Автоматизации» запускают задачи по расписанию.',
    'Use Automations for scheduled tasks.'
  ],
  ['newAutomation', 3, 'Создайте правило или вернитесь к чату.', 'Create a rule or return to chat.']
]
const team: Cue[] = [
  [
    'composer',
    3,
    'В чате попросите разделить работу между агентами.',
    'Ask Prime to split work between agents.'
  ],
  ['workspace', 2, 'Откройте рабочую область.', 'Open the workspace.'],
  ['chatAgents', 2, 'Выберите «Агенты».', 'Select Agents.'],
  ['worker', 3, 'На карточке видны задача и статус.', 'Each card shows a task and its status.'],
  [
    'workerPrompt',
    3,
    'Здесь можно уточнить задачу этому агенту.',
    'Send this agent a follow-up here.'
  ],
  ['workerStop', 2, 'Квадрат останавливает агента.', 'The square stops the agent.'],
  ['settings', 2, 'Откройте настройки.', 'Open Settings.'],
  [
    'agentSettings',
    3,
    'В «Оркестраторе» найдите «Команду агентов».',
    'Find Agent team under Orchestrator.'
  ],
  ['parallel', 3, 'Здесь можно запретить новые запуски.', 'Disable new agent runs here.'],
  ['limit', 3, 'Введите лимит агентов и нажмите Enter.', 'Enter the agent limit and press Enter.']
]
const custom: Cue[] = [
  ['agents', 2, 'Откройте «Агенты» слева.', 'Open Agents on the left.'],
  [
    'agentCanvas',
    3,
    'В конструкторе соедините агентов в цепочку.',
    'Connect agents in the workflow builder.'
  ],
  [
    'agentRuns',
    3,
    '«Миссии чата» показывают запуски и их результаты.',
    'Chat missions show runs and their results.'
  ],
  [
    'agentMemory',
    3,
    'В «Памяти» храните общие инструкции для агентов.',
    'Keep shared agent instructions in Memory.'
  ],
  [
    'agentWorkflow',
    3,
    'Запускайте готовые цепочки из монитора.',
    'Run saved workflows from the monitor.'
  ],
  ['agentList', 2, 'Перейдите в «Список агентов».', 'Open the agent list.'],
  ['newAgent', 2, 'Нажмите «Создать».', 'Click Create.'],
  ['agentManual', 2, 'Выберите «Вручную».', 'Choose Manual.'],
  [
    'agentPreset',
    3,
    'Начните с шаблона, затем измените настройки.',
    'Choose a preset before editing settings.'
  ],
  ['agentName', 2, 'Дайте агенту имя.', 'Name your agent.'],
  ['agentRole', 3, 'Для выполнения задач выберите «Воркер».', 'Choose Worker to carry out tasks.'],
  [
    'agentTrigger',
    3,
    'Для запуска по команде оставьте «Вручную».',
    'Keep Manual to run on demand.'
  ],
  ['agentModel', 2, 'Оставьте автоподбор модели.', 'Keep automatic model selection.'],
  ['agentChain', 2, 'Выберите цепочку.', 'Select a workflow.'],
  ['agentDescription', 2, 'Кратко опишите цель.', 'Describe the goal briefly.'],
  [
    'agentPrompt',
    3,
    'Укажите действия и ожидаемый результат.',
    'Specify the steps and expected result.'
  ],
  ['agentProject', 3, 'Проверьте привязку к проекту.', 'Check the linked project.'],
  ['agentCreate', 2, 'Нажмите «Создать агента».', 'Click Create agent.']
]
const schedule: Cue[] = [
  ['tools', 2, 'Откройте инструменты проекта.', 'Open Project tools.'],
  ['automations', 2, 'Выберите «Автоматизации».', 'Select Automations.'],
  ['newAutomation', 2, 'Нажмите «Новая автоматизация».', 'Click New automation.'],
  ['autoName', 2, 'Назовите правило.', 'Name the rule.'],
  ['autoPrompt', 3, 'Опишите задачу и формат отчёта.', 'Describe the task and report format.'],
  [
    'autoTrigger',
    3,
    'Можно выбрать расписание или запуск по событию.',
    'Choose a schedule or an event trigger.'
  ],
  ['autoTrigger', 2, 'Выберите «Ежедневно».', 'Choose Daily.'],
  ['autoTime', 3, 'Задайте время в своём часовом поясе.', 'Set the time in your time zone.'],
  ['autoEnabled', 2, 'Проверьте, что правило включено.', 'Check that the rule is enabled.'],
  ['autoSave', 3, 'Сохраните и оставьте Prime открытым.', 'Save and leave Prime running.'],
  ['autoRun', 2, 'Для проверки запустите правило вручную.', 'Run the rule manually to test it.'],
  ['autoPause', 2, 'Приостановите ненужное расписание.', 'Pause a schedule you no longer need.'],
  [
    'autoReport',
    3,
    'Из истории откройте чат с результатом запуска.',
    'Open a run’s chat from the history to see its result.'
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
  const extra = extraLessons(english)
  return [
    chapter('Быстрый старт', 'Quick start', overview),
    ...extra.slice(0, 2),
    chapter('Модели и рассуждения', 'Models and reasoning', modelSetup),
    chapter('Режимы чата и голос', 'Chat modes and voice', chatOptions),
    ...extra.slice(2, 5),
    chapter('Задачи, команды и окна', 'Tasks, teams and windows', workbench),
    chapter('Стратегии оркестратора', 'Orchestrator strategies', strategies),
    chapter('Команда агентов', 'Agent team', team),
    chapter('Свой агент', 'Custom agent', custom),
    chapter('Автоматизации', 'Automations', schedule),
    ...extra.slice(5),
    chapter('Аккаунт и настройки Prime', 'Account and Prime settings', accountSetup)
  ]
}
