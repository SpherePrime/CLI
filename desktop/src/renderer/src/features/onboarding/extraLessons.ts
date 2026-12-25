type Cue = [target: string, seconds: 2 | 3, russian: string, english: string]
type Chapter = [russian: string, english: string, steps: Cue[]]

const chapters: Chapter[] = [
  [
    'Чаты и поиск',
    'Chats and search',
    [
      [
        'extraProjectThread',
        3,
        'Плюс создаёт чат в текущем проекте.',
        'Use + to start a chat in this project.'
      ],
      [
        'extraProjectSearch',
        3,
        'Введите WebSocket для поиска по названию.',
        'Type WebSocket to search chat titles.'
      ],
      [
        'extraFilteredThread',
        3,
        'Вернитесь к обсуждению WebSocket.',
        'Reopen the WebSocket conversation.'
      ],
      [
        'extraCommandSearch',
        3,
        'Откройте быстрые действия: Ctrl+K.',
        'Open quick actions with Ctrl+K.'
      ],
      [
        'extraCommandInput',
        3,
        'Введите «модель» для фильтрации команд.',
        'Type “model” to filter commands.'
      ],
      ['extraCommandMatch', 2, 'Откройте список моделей.', 'Open the model picker.'],
      ['extraPersonalThread', 3, 'Начните чат без проекта.', 'Start a chat without a project.'],
      [
        'extraPersonalProject',
        3,
        'Понадобились файлы? Нажмите «Выбрать проект».',
        'Need files? Click Choose project.'
      ],
      ['extraPickProject', 2, 'Выберите папку api-gateway.', 'Choose the api-gateway folder.'],
      ['extraThreadMenu', 2, 'Откройте меню чата.', 'Open the chat menu.'],
      [
        'extraExportChat',
        3,
        'Экспорт сохраняет переписку в Markdown.',
        'Export saves the conversation as Markdown.'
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
        'Опишите, как проверить поиск при пустом запросе.',
        'Specify how search should handle an empty query.'
      ],
      ['extraGoalSave', 3, '«Сохранить» оставит цель на потом.', 'Save keeps the goal for later.'],
      [
        'extraGoalRun',
        3,
        '«Начать» запустит работу над целью сразу.',
        'Start begins work on the goal immediately.'
      ],
      [
        'extraMeter',
        3,
        'Нажмите на процент, чтобы увидеть расход контекста.',
        'Click the percentage to inspect context usage.'
      ],
      [
        'extraCompactChat',
        3,
        'Сжатие освобождает место для продолжения чата.',
        'Compacting frees up context for more messages.'
      ]
    ]
  ],
  [
    'От макета к файлам',
    'From design to files',
    [
      ['extraDesignerOpen', 2, 'Откройте «Дизайнер».', 'Open Designer.'],
      [
        'extraDesignInput',
        3,
        'Опишите экран, фон и цвет главной кнопки.',
        'Describe the page, background and button color.'
      ],
      [
        'extraDesignHandoff',
        3,
        'Передайте готовый макет в разработку.',
        'Hand the finished mockup over for implementation.'
      ],
      [
        'extraDesignProject',
        3,
        'Выберите проект. Макет появится в новом чате.',
        'Pick a project to open a new chat with the mockup.'
      ],
      ['extraDeskOpen', 2, 'Откройте рабочую область.', 'Open the workspace.'],
      ['extraReadmeFile', 2, 'Откройте README.md.', 'Open README.md.'],
      [
        'extraEditorInput',
        3,
        'Обновите список функций прямо в README.',
        'Edit the feature list directly in the README.'
      ],
      [
        'extraEditorSave',
        3,
        'Сохраните правки кнопкой или Ctrl+S.',
        'Save your edits here or press Ctrl+S.'
      ]
    ]
  ],
  [
    'Запуск и проверка',
    'Run and inspect',
    [
      ['extraDockOpen', 2, 'Откройте инструменты проекта.', 'Open project tools.'],
      ['extraLaunchTab', 2, 'Перейдите в «Запуск».', 'Open the Launch tab.'],
      ['extraLaunchNew', 2, 'Откройте форму новой команды.', 'Open the new command form.'],
      [
        'extraLaunchDialog',
        3,
        'Введите команду, например npm run ui:preview.',
        'Enter a command such as npm run ui:preview.'
      ],
      [
        'extraLaunchSaved',
        3,
        'У выбранной команды видны статус и логи.',
        'The selected command shows its status and logs.'
      ],
      [
        'extraLaunchPreview',
        3,
        'Откройте сайт в браузере Prime.',
        'Preview the site in the Prime browser.'
      ],
      [
        'extraWebAddress',
        3,
        'Введите адрес страницы в строку браузера.',
        'Type the page URL in the address bar.'
      ],
      [
        'extraWebSelect',
        3,
        'Прицел позволяет выбрать элемент страницы.',
        'The picker lets you select an element on the page.'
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
        '«Подключить» связывает окно с текущей проверкой.',
        'Attach links the window to the current app test.'
      ]
    ]
  ],
  [
    'SSH и GitHub',
    'SSH and GitHub',
    [
      ['extraRemoteOpen', 2, 'Откройте «SSH-серверы».', 'Open SSH servers.'],
      ['extraSshNew', 2, 'Добавьте сервер.', 'Add a server.'],
      [
        'extraSshHost',
        3,
        'Введите адрес хоста. Проверьте порт SSH.',
        'Enter the hostname and check the SSH port.'
      ],
      ['extraSshUser', 2, 'Укажите пользователя сервера.', 'Enter the remote username.'],
      ['extraSshPath', 3, 'Введите путь к папке на сервере.', 'Type the remote project path.'],
      ['extraSshMethod', 3, 'Откройте список способов входа.', 'View authentication options.'],
      [
        'extraSshProject',
        3,
        'Откройте проект на подключённом сервере.',
        'Open a project on a connected server.'
      ],
      ['extraDockOpen', 2, 'Откройте инструменты проекта.', 'Open project tools.'],
      ['extraSourceTab', 2, 'Перейдите в GitHub.', 'Switch to GitHub.'],
      [
        'extraCommitPick',
        3,
        'Справа видны изменения выбранного коммита.',
        'The selected commit’s changes appear on the right.'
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
        'Переключитесь на задачи репозитория.',
        'Switch to the repository’s issues.'
      ],
      [
        'extraSourcePr',
        3,
        'Откройте форму и выберите разные ветки.',
        'Open the pull request form and choose distinct branches.'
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
        'Посмотрите доступные типы подключения.',
        'Review connection types.'
      ],
      [
        'extraProviderAddress',
        3,
        'Укажите ID, название и адрес API сервера.',
        'Enter the ID, name and server API URL.'
      ],
      [
        'extraProviderFormat',
        3,
        'Выберите формат API по документации провайдера.',
        'Match the API format to the provider’s documentation.'
      ],
      [
        'extraProviderSave',
        3,
        'Сохраните настройки после проверки адреса.',
        'Check the endpoint before saving the connection.'
      ],
      [
        'extraToolsTab',
        3,
        'Для внешних инструментов откройте MCP.',
        'Open MCP for external tools.'
      ],
      [
        'extraToolsScope',
        3,
        'Уточните, где будут доступны инструменты.',
        'Check where these tools will be available.'
      ],
      [
        'extraToolsInspect',
        3,
        'Раскройте диагностику подключённого сервера.',
        'Expand diagnostics for the connected server.'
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
        'Здесь можно прочитать инструкции навыка.',
        'Read the selected skill’s instructions here.'
      ],
      [
        'extraSkillPath',
        3,
        'Укажите папку с каталогами навыков.',
        'Enter the folder containing your skill directories.'
      ],
      [
        'extraSkillFolder',
        3,
        '«Добавить папку» подключает каталоги с SKILL.md.',
        'Add folder registers directories with SKILL.md files.'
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
        'Микрофон вводит надиктованный текст в чат.',
        'The microphone transcribes speech into the chat.'
      ],
      ['extraPreferences', 2, 'Откройте настройки.', 'Open Settings.'],
      ['extraVoiceTab', 2, 'Выберите «Голос и речь».', 'Select Voice and speech.'],
      ['extraVoiceLanguage', 2, 'Выберите язык устной речи.', 'Choose the language you speak.'],
      [
        'extraVoiceChoice',
        3,
        'Посмотрите доступные голоса для ответов.',
        'Review the voices available for spoken replies.'
      ],
      [
        'extraVoiceListen',
        3,
        'Здесь можно прослушать образец голоса.',
        'Preview the selected voice here.'
      ],
      [
        'extraUiLanguage',
        3,
        'В разделе «Интерфейс» откройте список языков.',
        'Open the language list under Interface.'
      ],
      ['extraUiTheme', 3, 'Синхронизируйте тему с системой.', 'Match your system theme.'],
      ['extraKeysTab', 2, 'Откройте горячие клавиши.', 'Open keyboard shortcuts.'],
      [
        'extraKeyChange',
        3,
        'Нажмите на сочетание и введите новое. Esc — отмена.',
        'Click a shortcut, then press new keys. Esc cancels.'
      ],
      ['extraAboutTab', 2, 'Откройте «О приложении».', 'Open About.'],
      [
        'extraUpdateCheck',
        3,
        'Здесь можно проверить обновления Prime Desktop.',
        'Check for Prime Desktop updates here.'
      ]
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
