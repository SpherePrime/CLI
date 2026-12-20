import { useState } from 'react'
import { Check, ChevronDown, ListChecks } from 'lucide-react'
import { useI18n } from '../../i18n'

type Todo = { content: string; status: string; active_form?: string }

export function TodoPanel({ todos }: { todos: Todo[] }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const done = todos.filter((todo) => todo.status === 'completed').length
  const activeIndex = todos.findIndex((todo) => todo.status === 'in_progress')
  const active = activeIndex >= 0 ? todos[activeIndex] : undefined
  const finished = done === todos.length
  const caption = finished
    ? t('План выполнен')
    : active
      ? t('Задача {current} из {total}', { current: activeIndex + 1, total: todos.length })
      : t('План · {total} задач', { total: todos.length })
  const headline = finished
    ? t('Все задачи выполнены')
    : active?.active_form ||
      active?.content ||
      todos.find((todo) => todo.status !== 'completed')?.content
  return (
    <section className={`todo-panel ${open ? 'open' : ''} ${finished ? 'finished' : ''}`}>
      <button
        className="todo-panel-head"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ListChecks className="todo-symbol" size={17} aria-hidden="true" />
        <span className="todo-panel-text">
          <small>{caption}</small>
          <span>{headline}</span>
        </span>
        <span className="todo-progress-cluster">
          <span className="todo-steps" aria-hidden="true">
            {todos.map((todo, index) => (
              <i key={index} className={todo.status} />
            ))}
          </span>
          <span className="todo-count">
            {done}/{todos.length}
          </span>
        </span>
        <ChevronDown size={15} className="todo-panel-chevron" />
      </button>
      {open && (
        <ol className="todo-timeline">
          {todos.map((todo, index) => (
            <li key={index} className={todo.status}>
              <span className="todo-marker">
                {todo.status === 'completed' ? <Check size={11} strokeWidth={3} /> : index + 1}
              </span>
              <span className="todo-content">
                {todo.status === 'in_progress' ? todo.active_form || todo.content : todo.content}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
