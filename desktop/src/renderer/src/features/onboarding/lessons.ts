import { extraLessons } from './extraLessons'
import {
  modelSetup,
  chatOptions,
  workbench,
  strategies,
  accountSetup,
  type Cue
} from './courseCues'

import { overview, approvals } from './quickCues'

import { team, custom, schedule } from './teamCues'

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
    chapter('Разрешения и команды', 'Approvals and commands', approvals),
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
