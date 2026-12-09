import {
  ArrowUpRight,
  LayoutDashboard,
  LayoutTemplate,
  Palette,
  Smartphone,
  Sparkles
} from 'lucide-react'
import { shortcutLabel } from '../../../../shared/keybindings'
import type { Workspace } from '../../app/useWorkspace'
import { useI18n } from '../../i18n'
import { useShortcuts } from '../shortcuts/shortcutStore'
import './designer.css'

export function DesignerWelcome({
  workspace: w,
  openCommands
}: {
  workspace: Workspace
  openCommands: () => void
}) {
  const { t } = useI18n()
  const shortcuts = useShortcuts()
  const starters = [
    {
      icon: LayoutTemplate,
      title: t('Главный экран сайта'),
      description: t('Композиция, типографика и акценты'),
      prompt: t(
        'Спроектируй главный экран (hero) современного сайта: продумай композицию, палитру, типографику и сгенерируй визуальный концепт через generate_image для: '
      )
    },
    {
      icon: LayoutDashboard,
      title: t('Интерфейс дашборда'),
      description: t('Сетка виджетов и состояния данных'),
      prompt: t(
        'Разработай UI-концепт дашборда: иерархию блоков, компоненты, палитру и визуальный макет через generate_image для: '
      )
    },
    {
      icon: Smartphone,
      title: t('Мобильный экран'),
      description: t('Навигация, карточки и сценарии'),
      prompt: t(
        'Спроектируй мобильный экран приложения с акцентом на эргономику и чистую иерархию и сгенерируй концепт через generate_image для: '
      )
    },
    {
      icon: Sparkles,
      title: t('Фирменный стиль и арт'),
      description: t('Палитра, образы и иллюстрации'),
      prompt: t(
        'Предложи визуальное направление, палитру и сгенерируй иллюстрацию через generate_image для: '
      )
    }
  ]

  return (
    <section className="welcome designer-welcome" aria-labelledby="designer-welcome-title">
      <div className="welcome-content">
        <header className="designer-stage">
          <div className="designer-stage-copy">
            <div className="eyebrow">
              <Palette size={14} aria-hidden="true" />
              {t('СТУДИЯ ДИЗАЙНА')}
            </div>
            <h1 id="designer-welcome-title">
              {t('От идеи до макета.')}
              <br />
              <em>{t('И сразу в код.')}</em>
            </h1>
            <p>{t('Продумывайте интерфейсы, визуальные системы и иллюстрации в отдельном пространстве.')}</p>
            <div className="welcome-actions">
              <button
                className="primary open-project"
                disabled={w.loading || w.info.runtime !== 'ready'}
                onClick={() => void w.newDesignerChat()}
              >
                <Palette size={16} aria-hidden="true" />
                {t('Новый дизайн')}
              </button>
              <button className="welcome-command" onClick={openCommands}>
                {t('Быстрые действия')}
                <kbd>{shortcutLabel(shortcuts.commands)}</kbd>
              </button>
            </div>
          </div>
          <div className="designer-stage-specimen" aria-hidden="true">
            <svg viewBox="0 0 240 180" fill="none">
              <path className="specimen-guides" d="M26 50H216M26 130H216M78 20V160M163 20V160M26 90H216M120 20V160" />
              <path className="specimen-frame" d="M78 50H163V130H78Z" />
              <path className="specimen-mark" d="M84 118L108 65M109 118L133 65M134 118L158 65" />
              <path className="specimen-handles" d="M76 48h4v4h-4zM161 48h4v4h-4zM76 128h4v4h-4zM161 128h4v4h-4z" />
              <path className="specimen-cursor" d="M173 113v24l7-7 9 2z" />
            </svg>
          </div>
        </header>
        <div className="starter-grid designer-templates">
          {starters.map((item, index) => (
            <button
              key={item.title}
              style={{ '--card-index': index } as React.CSSProperties}
              onClick={() =>
                window.dispatchEvent(new CustomEvent('prime:draft', { detail: item.prompt }))
              }
            >
              <span className="starter-icon">
                <item.icon size={19} aria-hidden="true" />
              </span>
              <strong>{item.title}</strong>
              <span>{item.description}</span>
              <ArrowUpRight className="starter-arrow" size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
