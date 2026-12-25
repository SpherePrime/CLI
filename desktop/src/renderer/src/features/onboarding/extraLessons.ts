type Cue = [target: string, seconds: 2 | 3, russian: string, english: string]
type Chapter = [russian: string, english: string, steps: Cue[]]

const chapters: Chapter[] = [
  [
    'Чаты и поиск',
    'Chats and search',
    [
      ['extraProjectThread', 2, 'Новый чат проекта — здесь.', 'Start a project chat here.'],
      [
        'extraProjectSearch',
        3,
        'Чтобы вернуться к чату, введите часть названия.',
        'Find a past chat by typing part of its title.'
      ],
      ['extraFilteredThread', 2, 'Откройте найденный чат.', 'Open the matching chat.'],
      ['extraCommandSearch', 2, 'Поиск команд: Ctrl+K.', 'Find commands with Ctrl+K.'],
      ['extraCommandMatch', 2, 'Найдите «Выбрать модель».', 'Find Choose model.'],
      ['extraPersonalThread', 2, 'Начните личный чат.', 'Start a personal chat.'],
      [
        'extraPersonalProject',
        3,
        'Понадобились файлы? Нажмите «Выбрать проект».',
        'Need files? Click Choose project.'
      ],
      ['extraPickProject', 2, 'Выберите проект из списка.', 'Pick a project from the list.'],
      ['extraThreadMenu', 2, 'Откройте меню чата.', 'Open the chat menu.'],
      [
        'extraExportChat',
        3,
        'Сохраните переписку в формате Markdown.',
        'Export the conversation as Markdown.'
      ]
    ]
  ],
  [
    'Цель и контекст',
    'Goals and context',
    [
      ['extraChatModes', 2, 'Откройте режимы чата.', 'Open chat modes.'],
      ['extraGoalMode', 2, 'Выберите «Цель чата».', 'Select Chat goal.'],
      [
        'extraGoalText',
        3,
        'Опишите результат и способ его проверки.',
        'Describe the outcome and how to verify it.'
      ],
      ['extraGoalSave', 2, 'Сохраните цель на потом.', 'Save the goal for later.'],
      ['extraGoalRun', 2, 'Или начните сразу.', 'Or start now.'],
      [
        'extraMeter',
        3,
        'Нажмите на процент, чтобы увидеть расход контекста.',
        'Click the percentage to inspect context usage.'
      ],
      [
        'extraCompactChat',
        3,
        'Если места мало, сожмите контекст вручную.',
        'Running low on space? Compact the context.'
      ]
    ]
  ],
  [
    'От макета к файлам',
    'From design to files',
    [
      ['extraDesignerOpen', 2, 'Откройте «Дизайнер».', 'Open Designer.'],
      ['extraDesignInput', 2, 'Опишите экран и палитру.', 'Describe the screen and colors.'],
      [
        'extraDesignHandoff',
        3,
        'Подходит? Нажмите «Сделать этот дизайн».',
        'Like the design? Click Build this design.'
      ],
      [
        'extraDesignProject',
        3,
        'Выберите проект для нового чата с макетом.',
        'Pick a project for a new chat with the mockup.'
      ],
      ['extraDeskOpen', 2, 'Откройте рабочую область.', 'Open the workspace.'],
      ['extraReadmeFile', 2, 'Откройте README.md.', 'Open README.md.'],
      ['extraEditorSave', 2, 'Сохраните файл: Ctrl+S.', 'Save the file with Ctrl+S.']
    ]
  ],
  [
    'Запуск и проверка',
    'Run and inspect',
    [
      ['extraDockOpen', 2, 'Откройте инструменты проекта.', 'Open project tools.'],
      ['extraLaunchTab', 2, 'Перейдите в «Запуск».', 'Open the Launch tab.'],
      ['extraLaunchNew', 2, 'Добавьте команду запуска.', 'Add a launch command.'],
      [
        'extraLaunchSaved',
        3,
        'Выберите сохранённую команду для просмотра логов.',
        'Select a saved command to see its logs.'
      ],
      ['extraLaunchPreview', 2, 'Откройте предпросмотр.', 'Open the preview.'],
      [
        'extraWebAddress',
        3,
        'Введите адрес страницы и нажмите Enter.',
        'Enter a page address and press Enter.'
      ],
      [
        'extraWebSelect',
        3,
        'Включите выбор элемента и укажите его на странице.',
        'Enable the picker and select a page element.'
      ],
      [
        'extraAppTab',
        3,
        'Для настольного ПО откройте «Приложение».',
        'For a desktop app, open the App tab.'
      ],
      ['extraAppLink', 2, 'Раскройте список окон.', 'Expand the window list.'],
      [
        'extraAppAttach',
        3,
        'Подключите окно тестируемого приложения.',
        'Attach the window of the app under test.'
      ]
    ]
  ],
  [
    'SSH и GitHub',
    'SSH and GitHub',
    [
      ['extraRemoteOpen', 2, 'Откройте «SSH-серверы».', 'Open SSH servers.'],
      ['extraSshNew', 2, 'Добавьте сервер.', 'Add a server.'],
      ['extraSshHost', 2, 'Введите хост и порт.', 'Enter the host and port.'],
      ['extraSshUser', 2, 'Укажите имя пользователя.', 'Enter the username.'],
      ['extraSshPath', 2, 'Укажите удалённую папку.', 'Enter the remote folder.'],
      [
        'extraSshMethod',
        3,
        'Выберите способ входа и сохраните настройки.',
        'Choose an authentication method and save.'
      ],
      [
        'extraSshProject',
        3,
        'После подключения откройте удалённый проект.',
        'Once connected, open the remote project.'
      ],
      ['extraDockOpen', 2, 'Откройте инструменты проекта.', 'Open project tools.'],
      ['extraSourceTab', 2, 'Перейдите в GitHub.', 'Switch to GitHub.'],
      [
        'extraCommitPick',
        3,
        'Выберите коммит для просмотра изменений.',
        'Pick a commit to inspect its changes.'
      ],
      [
        'extraRevert',
        3,
        'Отмена коммита сохраняет более поздние изменения.',
        'Reverting a commit preserves later changes.'
      ],
      [
        'extraRestore',
        3,
        'Восстановление вернёт весь проект к выбранной версии.',
        'Restore returns the entire project to that revision.'
      ],
      ['extraSourceHub', 2, 'Откройте раздел GitHub.', 'Open the GitHub section.'],
      [
        'extraIssues',
        3,
        'Список задач репозитория находится в Issues.',
        'Find repository tasks under Issues.'
      ],
      [
        'extraSourcePr',
        3,
        'Чтобы предложить изменения, создайте pull request.',
        'Create a pull request to propose changes.'
      ]
    ]
  ],
  [
    'Подключения и навыки',
    'Connections and skills',
    [
      ['extraPreferences', 2, 'Откройте настройки.', 'Open Settings.'],
      ['extraProviderTab', 2, 'Выберите «Провайдеры».', 'Select Providers.'],
      ['extraProviderAdd', 2, 'Добавьте провайдера.', 'Add a provider.'],
      [
        'extraProviderType',
        3,
        'Выберите тип подключения и укажите адрес API.',
        'Select a connection type and enter the API URL.'
      ],
      ['extraProviderFormat', 2, 'Проверьте формат API.', 'Check the API format.'],
      ['extraProviderSave', 2, 'Сохраните подключение.', 'Save the connection.'],
      [
        'extraToolsTab',
        3,
        'Для внешних инструментов откройте MCP.',
        'Open MCP for external tools.'
      ],
      ['extraToolsScope', 2, 'Выберите область действия.', 'Choose the scope.'],
      [
        'extraToolsInspect',
        3,
        'Откройте инструменты и диагностику сервера.',
        'Inspect server tools and diagnostics.'
      ],
      [
        'extraSkillsTab',
        3,
        'Откройте Skills для настройки навыков.',
        'Open Skills to manage agent instructions.'
      ],
      [
        'extraSkillOpen',
        3,
        'Прочитайте инструкции выбранного навыка.',
        'Read the instructions for a skill.'
      ],
      [
        'extraSkillFolder',
        3,
        'Добавьте папку с каталогами навыков и SKILL.md.',
        'Add a folder of skill directories with SKILL.md files.'
      ]
    ]
  ],
  [
    'Голос и интерфейс',
    'Voice and interface',
    [
      ['extraPluginTab', 2, 'Откройте «Плагины».', 'Open Plugins.'],
      [
        'extraPluginEnable',
        3,
        'Включите плагин для локальной диктовки.',
        'Enable the local dictation plugin.'
      ],
      [
        'extraDictate',
        3,
        'Нажмите микрофон для голосового ввода.',
        'Click the microphone to dictate text.'
      ],
      ['extraPreferences', 2, 'Откройте настройки.', 'Open Settings.'],
      ['extraVoiceTab', 2, 'Выберите «Голос и речь».', 'Select Voice and speech.'],
      ['extraVoiceLanguage', 2, 'Задайте язык распознавания.', 'Set the recognition language.'],
      ['extraVoiceChoice', 2, 'Выберите голос ответа.', 'Choose a reply voice.'],
      ['extraVoiceListen', 2, 'Прослушайте пример.', 'Listen to a sample.'],
      [
        'extraUiLanguage',
        3,
        'В «Интерфейсе» выберите язык приложения.',
        'Set the app language under Interface.'
      ],
      ['extraUiTheme', 2, 'Выберите тему системы.', 'Match your system theme.'],
      ['extraKeysTab', 2, 'Откройте горячие клавиши.', 'Open keyboard shortcuts.'],
      [
        'extraKeyChange',
        3,
        'Нажмите на сочетание и введите новое.',
        'Click a shortcut and press a new key combination.'
      ],
      ['extraAboutTab', 2, 'Откройте «О приложении».', 'Open About.'],
      ['extraUpdateCheck', 2, 'Проверьте обновления.', 'Check for updates.']
    ]
  ]
]

export function extraLessons(english: boolean) {
  return chapters.map(([ru, en, cues]) => ({
    title: english ? en : ru,
    steps: cues.map(([target, seconds, russian, translated]) => ({
      target,
      seconds,
      caption: english ? translated : russian
    }))
  }))
}
