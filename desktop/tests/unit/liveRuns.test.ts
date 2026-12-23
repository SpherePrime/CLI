import { expect, it } from 'vitest'
import type { CustomAgentRun } from '../../src/shared/customAgents'
import {
  appendRunStep,
  mergeRunSnapshot
} from '../../src/renderer/src/features/customAgents/liveRuns'

const step = {
  kind: 'assistant_text',
  title: '',
  detail: 'Первая',
  sequence: 1,
  timestamp: 10,
  status: 'ok'
}
const run = { id: 'a', status: 'running', steps: [step], resolved_model: 'model' } as CustomAgentRun

it('ignores a replayed step already in the snapshot', () => {
  expect(appendRunStep(run, step).steps).toEqual([step])
})

it('keeps new live text while an earlier refresh completes', () => {
  const next = { ...step, sequence: 2, detail: ' часть' }
  const live = appendRunStep(run, next)
  expect(mergeRunSnapshot(live, run).steps).toEqual([step, next])
  expect(mergeRunSnapshot(live, { ...run, status: 'passed', output_text: 'Итог' }).status).toBe(
    'passed'
  )
})

it('does not reopen completed runs on late dispatch responses', () => {
  const done = { ...run, status: 'passed' as const }
  expect(mergeRunSnapshot(done, run)).toBe(done)
})
