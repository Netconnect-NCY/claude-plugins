import { expect, test } from 'claude-code/testing'

import { formatMergeSteps, lifecycleLine, parseLifecycle, parseMergeSteps } from '../hooks/lifecycle'

const NOW = Date.parse('2026-11-29T12:00:00.000Z')
const ago = (s: number) => new Date(NOW - s * 1000).toISOString()
const merging = (mergeSteps?: unknown, stage = 'merging') =>
  lifecycleLine({ lifecycle: { stage, detail: 'CI full suite passed; merging the pull request', since: ago(540), ...(mergeSteps ? { mergeSteps } : {}) } as never }, NOW)

test('older servers without mergeSteps render exactly as before', () => {
  expect(merging()?.text).toBe('⤵ merging ▰▰▰▰▰▱▱▱ · CI full suite passed; merging the pull request · 9m')
})

test('each sub-step reads as its own phrase on the merging line', () => {
  expect(merging({ step: 'refresh_requested', since: ago(20) })?.text).toBe('⤵ merging · waiting: main moved, updating branch from main · 20s')
  expect(merging({ step: 'ci_queued', updated: true, head: 'abc1234', runner: 'verifier', since: ago(60) }, 'ci')?.text)
    .toBe('⤵ merging · updated from main (abc1234) · CI queued: waiting for pod slots · 1m')
  expect(merging({ step: 'ci_running', updated: true, runner: 'verifier', shards: { done: 6, total: 16 }, since: ago(130) }, 'ci')?.text)
    .toBe('⤵ merging · CI on updated branch 6/16 shards · 2m10s')
  expect(merging({ step: 'ci_running', runner: 'github', since: ago(30) }, 'ci')?.text).toBe('⤵ merging · CI running · 30s')
  expect(merging({ step: 'ci_passed', pr: 872 })?.text).toBe('⤵ merging · CI passed · merging pull request #872 · 9m')
})

test('refresh count above one, blocker in plain words, merged hands over to deploy', () => {
  expect(formatMergeSteps({ step: 'ci_queued', updated: true, refreshes: 2, head: 'abc1234', runner: 'github' }))
    .toBe('updated from main 2x (abc1234) · CI queued: waiting for a GitHub runner')
  const blocked = merging({ step: 'ci_failed', blocker: 'test X failed (flaky re-run 1/1)' }, 'ci')
  expect(blocked?.text).toBe('⤵ merging · blocked: test X failed (flaky re-run 1/1) · 9m')
  expect(blocked?.color).toBe('red')
  expect(merging({ step: 'merged', head: 'abc1234' }, 'merged')?.text).toBe('⤵ merging · merged abc1234 · deploying · 9m')
})

test('parsing drops malformed merge steps and keeps the lifecycle', () => {
  expect(parseMergeSteps({ step: 'nope' })).toBeUndefined()
  expect(parseMergeSteps({ step: 'ci_running', shards: { done: 9, total: 3 }, refreshes: 1, head: 'zz' })).toEqual({ step: 'ci_running', since: null })
  const l = parseLifecycle({ stage: 'ci', detail: 'x', since: null, mergeSteps: { step: 'bad' } })
  expect(l).toEqual({ stage: 'ci', detail: 'x', since: null })
})
