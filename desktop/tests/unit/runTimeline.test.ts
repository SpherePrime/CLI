import { expect, it } from 'vitest'
import { runTimeline, stepActivity } from '../../src/renderer/src/features/orchestrator/runTimeline'

it('describes the action rather than printing raw arguments or text fragments', () => {
  expect(stepActivity(step('tool_call', '{"file_path":"src/report.ts"}'))).toContain('report.ts')
  expect(stepActivity(step('assistant_text', 'кусок'))).not.toContain('кусок')
})

function step(kind: string, detail: string, call_id = '') {
  return { kind, title: 'view', detail, call_id, status: 'ok', timestamp: 100 }
}

it('joins streamed text and shows the final response only once', () => {
  const steps = [
    step('assistant_text', 'Проверяю'),
    step('assistant_text', ' файл'),
    step('llm_step', 'tool_calls'),
    step('tool_call', '{}'),
    step('tool_result', 'ok'),
    step('assistant_text', 'Готово'),
    step('llm_step', 'stop')
  ]
  expect(runTimeline(steps, 'Готово')).toMatchObject([
    { kind: 'text', text: 'Проверяю файл' },
    { kind: 'tool', part: { data: { input: '{}', result: { content: 'ok' } } } },
    { kind: 'text', text: 'Готово' }
  ])
})

it('pairs parallel calls by ID without completing the wrong card', () => {
  const steps = [
    step('tool_call', 'first', 'a'),
    step('tool_call', 'second', 'b'),
    { ...step('tool_result', 'missing', 'b'), status: 'failed' }
  ]
  const items = runTimeline(steps, '')
  expect(items[0]).not.toHaveProperty('part.data.result')
  expect(items[1]).toMatchObject({
    part: { data: { result: { is_error: true, content: 'missing' } } }
  })
})

it('keeps output from older runs without streamed text', () => {
  expect(runTimeline([], 'Ответ')).toMatchObject([{ kind: 'text', text: 'Ответ' }])
})
