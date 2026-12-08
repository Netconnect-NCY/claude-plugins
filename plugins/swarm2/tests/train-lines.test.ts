import { expect, test } from 'claude-code/testing'
import { trainLines } from '../hooks/train-lines'

const now = Date.parse('2026-12-08T04:20:00Z')
const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString()
const base = {
  merge_mode: 'train', batch_max: 5, max_wait_minutes: 10, start_when_idle: true,
  last: { batch_id: 'aaaa', result: 'green', size: 3, merged_at: at(15), at: at(20) },
  current: { batch_id: 'fb4cad02-1111-4111-8111-111111111111', state: 'dispatched', phase: 'verifying', members: [866, 869, 870],
    ci: { status: 'in_progress', dispatched_at: at(3), started_at: new Date(now - 130_000).toISOString(), shards_total: 16, shards_done: 6 } },
  waiting_prs: [868, 872], seals_at: new Date(now + 6 * 60_000 - 1000).toISOString(), release_requested: false,
  held: [], evicted_hour: [], today: { batches: 9, merged: 17, red: 1, median_minutes: 6.2 },
}
const texts = (d: unknown) => trainLines(d, now)?.map(l => l.text)

test('a train project: settings and last batch, the building batch with CI shards, the waiting cohort and today', () => {
  const t = texts(base)!
  expect(t[0]).toMatch(/^🚂 train · batched \(max 5, seals after 10 min, starts when idle\) · last batch ✓ 3 changes merged \d\d:\d\d$/)
  expect(t[1]).toBe('building batch fb4cad02 · 3 members (#866, #869, #870) · CI 6/16 shards 2m10s')
  expect(t[2]).toBe('2 waiting (#868, #872) · next seals in 6m (or at 5 changes)')
  expect(t[3]).toBe('today: 9 batches, 17 changes merged, 1 red, median batch time 6m')
  expect(t).toHaveLength(4)
})

test('a sealed batch waiting for pod slots, merging and deploying', () => {
  const queued = { ...base.current, ci: { ...base.current.ci, status: 'queued', started_at: null, dispatched_at: at(1) } }
  expect(texts({ ...base, current: queued })![1]).toBe('sealed, CI queued (waiting for pod slots 1m) · batch fb4cad02 (#866, #869, #870)')
  expect(texts({ ...base, current: { ...base.current, phase: 'merging' } })![1]).toStartWith('merging')
  expect(texts({ ...base, current: { ...base.current, phase: 'done' } })![1]).toStartWith('deploying')
})

test('held and evictions get their own lines; per-PR mode says so', () => {
  const t = trainLines({ ...base, merge_mode: 'per_pr', held: [{ branch: 'main', sha: 'abc1234def' }],
    evicted_hour: [{ reason: 'train_requeue_cap', count: 2 }, { reason: 'train_batch_red', count: 1 }, { reason: 'train_conflict', count: 1 }] }, now)!
  expect(t[0]!.text).toStartWith('🚂 train · per PR')
  expect(t.find(l => l.color === 'red')!.text).toBe('held: main red at abc1234 (release with swarm_train_release)')
  expect(t.map(l => l.text)).toContain('evicted last hour: 4 (requeue cap 2, batch red 1, conflict 1)')
})

test('an older server without detail, or a malformed one, yields null (the header keeps the one-line summary)', () => {
  expect(trainLines(undefined, now)).toBeNull()
  expect(trainLines({ batch_max: 'x' }, now)).toBeNull()
  const t = texts({ ...base, last: null, current: null, waiting_prs: [], seals_at: null, today: { batches: 0, merged: 0, red: 0, median_minutes: null } })!
  expect(t).toEqual(['🚂 train · batched (max 5, seals after 10 min, starts when idle)'])
})
