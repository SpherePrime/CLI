import { memo } from 'react'
import { CheckCircle2, LoaderCircle, TriangleAlert } from 'lucide-react'
import type { CustomAgentRun } from '../../../../shared/customAgents'
import { visibleMessageText } from '../../../../shared/messages'
import { MarkdownText } from '../chat/MarkdownText'
import { ToolCard } from '../chat/ToolCard'
import { formatTimestamp, isActiveRunStatus, runStatusMeta } from '../customAgents/presentation'
import { runTimeline } from './runTimeline'

export const RunConversation = memo(function RunConversation({ run }: { run: CustomAgentRun }) {
  const running = isActiveRunStatus(run.status)
  const items = runTimeline(run.steps || [], run.output_text)
  const last = items.at(-1)
  return (
    <div className="ah-conversation" role="log" aria-label="Ход работы агента">
      {items.map((item, index) => {
        if (item.kind === 'tool') {
          return <ToolCard key={index} part={item.part} messageFinished={!running} />
        }
        if (item.kind === 'text') {
          return (
            <div className="markdown" key={index}>
              <MarkdownText text={visibleMessageText(item.text, 'assistant')} />
            </div>
          )
        }
        const { step } = item
        const Icon = step.status === 'failed' ? TriangleAlert : CheckCircle2
        return (
          <div className={`ah-step-item is-${step.status}`} key={index}>
            <Icon size={14} />
            <div className="ah-step-main">
              <strong>{step.title}</strong>
              {step.detail && <p>{step.detail}</p>}
            </div>
            <span className="ah-step-time">{formatTimestamp(step.timestamp)}</span>
          </div>
        )
      })}
      {running && (
        <div className="ah-msg-label">
          <LoaderCircle size={13} className="ca-spin" />
          {run.status !== 'running'
            ? runStatusMeta(run.status).label
            : last?.kind === 'text'
              ? 'Пишет ответ…'
              : items.some(
                    (item) =>
                      item.kind === 'tool' &&
                      item.part.type === 'tool_call' &&
                      !item.part.data.result
                  )
                ? 'Выполняет действие…'
                : 'Готовит следующий шаг…'}
        </div>
      )}
      {!running && !items.length && !run.error && (
        <div className="ah-steps-empty">Нет записанных действий</div>
      )}
    </div>
  )
})
