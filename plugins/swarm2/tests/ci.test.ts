import { expect, test } from 'claude-code/testing'

import { ciLine, ciQueueText, delivering, elapsed, parseCi, parseTrain } from '../hooks/ci'

const NOW = Date.parse('2026-11-29T12:00:00.000Z')
const ago = (s: number) => new Date(NOW - s * 1000).toISOString()
const ci = (over: Record<string, unknown> = {}) => ({
  state: 'queued', runner: 'verifier', suite: 'full', queued_at: ago(120), started_at: null, shards_total: null, shards_done: null,
  shards_failed: null, conclusion: null, url: 'https://swarm2.example/me/projects/p/timings?run=r', ...over,
})
const line = (c: unknown, merge_status: string | null = 'pending', train?: unknown) =>
  ciLine({ ci: c as never, train: train as never, merge_status }, NOW)?.text ?? null

test('each CI state reads as one short line', () => {
  expect(line(ci())).toBe('CI queued 2m (waiting for pod slots)')
  expect(line(ci({ runner: 'github', queued_at: ago(45) }))).toBe('CI queued 45s (waiting for a GitHub runner)')
  expect(line(ci({ state: 'running', started_at: ago(100), shards_total: 8, shards_done: 3, shards_failed: 0 }))).toBe('CI running 3/8 shards 1m40s')
  expect(line(ci({ state: 'running', started_at: ago(100), shards_total: 8, shards_done: 5, shards_failed: 1 }))).toBe('CI running 5/8 shards 1m40s · 1 failing')
  expect(line(ci({ state: 'running', runner: 'github', started_at: ago(4000) }))).toBe('CI running 1h07')
  expect(line(ci({ state: 'passed', conclusion: 'success' }))).toBe('CI passed → merging')
  expect(line(ci({ state: 'passed', conclusion: 'success' }), 'merge_blocked')).toBe('CI passed')
  expect(line(ci({ state: 'failed', conclusion: 'failure', shards_total: 8, shards_done: 8, shards_failed: 2 }), 'merge_blocked')).toBe('CI failed (2 shards)')
  expect(line(ci({ state: 'failed', conclusion: 'failure', shards_total: 4, shards_done: 4, shards_failed: 1 }))).toBe('CI failed (1 shard)')
  expect(line(ci({ state: 'failed', runner: 'github', conclusion: 'failure' }))).toBe('CI failed')
  expect(line(ci({ state: 'cancelled', conclusion: 'cancelled' }))).toBe('CI cancelled')
  expect(ciLine({ ci: ci() as never, merge_status: 'pending' }, NOW)?.color).toBe('yellow')
  expect(ciLine({ ci: ci({ state: 'running', started_at: ago(5) }) as never, merge_status: 'pending' }, NOW)?.color).toBe('magenta')
  expect(ciLine({ ci: ci({ state: 'failed' }) as never, merge_status: 'pending' }, NOW)?.color).toBe('red')
})

test('the merge-train state joins the line; a merged change, no CI and no train draw nothing', () => {
  const inBatch = { state: 'in_batch', phase: 'main_check', batch_pr_number: 57 }
  expect(line(ci({ state: 'running', started_at: ago(30), shards_total: 3, shards_done: 1, shards_failed: 0 }), 'pending', inBatch))
    .toBe('CI running 1/3 shards 30s · train batch #57 main check')
  expect(line(ci({ state: 'passed' }), null, { state: 'in_batch', phase: 'merging', batch_pr_number: null })).toBe('CI passed → merging · train batch merging')
  expect(line(undefined, 'pending', { state: 'queued_in_train', phase: null, batch_pr_number: null })).toBe('train: waiting for the next batch')
  expect(ciLine({ train: { state: 'queued_in_train', phase: null, batch_pr_number: null }, merge_status: 'pending' }, NOW)?.color).toBe('cyan')
  expect(line(undefined, 'pending', { state: 'evicted', phase: 'done', batch_pr_number: 9 })).toBe('left the train (own PR)')
  expect(line(ci({ state: 'passed' }), 'merged')).toBeNull()
  expect(line(undefined, 'merged_in_batch', { state: 'delivered_in_batch', phase: 'done', batch_pr_number: 9 })).toBeNull()
  expect(line(undefined, 'pending')).toBeNull()
})

test('malformed or older-server values are dropped, never thrown; shard counts only as a consistent set', () => {
  for (const value of [undefined, null, 1, 'x', [], {}, ci({ state: 'waiting' }), ci({ queued_at: 'yesterday' })]) {
    expect(parseCi(value)).toBeUndefined()
  }
  expect(parseCi(ci({ state: 'running', shards_total: 8, shards_done: 9, shards_failed: 0 }))).toMatchObject({ shards_total: null, shards_done: null })
  expect(parseCi(ci({ url: 'javascript:alert(1)', conclusion: 'x'.repeat(80) }))).toMatchObject({ url: '', conclusion: 'x'.repeat(40) })
  for (const value of [undefined, null, {}, { state: 'derailed' }]) expect(parseTrain(value)).toBeUndefined()
  expect(parseTrain({ state: 'in_batch', phase: 'warp', batch_pr_number: -1 })).toEqual({ state: 'in_batch', phase: null, batch_pr_number: null })
})

test('delivering: undelivered finished runs with a CI or train line; elapsed and the capacity summary', () => {
  expect(delivering({ ci: ci() as never, merge_status: 'pending' })).toBe(true)
  expect(delivering({ ci: ci({ state: 'failed' }) as never, merge_status: 'merge_blocked' })).toBe(true)
  expect(delivering({ ci: ci({ state: 'passed' }) as never, merge_status: 'merged' })).toBe(false)
  expect(delivering({ merge_status: 'pending' })).toBe(false)
  expect([elapsed(5_000), elapsed(120_000), elapsed(100_000), elapsed(900_000), elapsed(3_900_000)]).toEqual(['5s', '2m', '1m40s', '15m', '1h05'])
  expect(ciQueueText({ queued: 2, running: 1 })).toBe('CI 2 waiting for pod slots · 1 running')
  expect(ciQueueText({ queued: 0, running: 3 })).toBe('CI 3 running')
  for (const value of [undefined, null, { queued: 0, running: 0 }, { queued: -1 }]) expect(ciQueueText(value)).toBeNull()
})
