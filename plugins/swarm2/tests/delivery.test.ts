import { expect, test } from 'claude-code/testing'

import { deliveryRow, deliverySection, deliverySummary, legacyRow, stamp } from '../hooks/delivery'
import type { Deployment } from '../types'

// Local wall-clock times, so the expected HH:MM do not depend on the machine's time zone.
const NOW = new Date(2026, 11, 8, 0, 53).getTime()
const at = (h: number, m: number, day = 8) => new Date(2026, 11, day, h, m).toISOString()
const dep = (over: Partial<Deployment> = {}): Deployment => ({
  deployment_id: crypto.randomUUID(), repo: 'Netconnect-NCY/swarm2-mcp', target: 'prod', status: 'succeeded', phase: 'done',
  pipeline_url: null, reason: null, updated_at: at(0, 45), source: 'swarm', outcome: null, merge_sha: 'a'.repeat(40), ...over,
})
const live = (over: Partial<Deployment> = {}) => dep({ pr_number: 849, title: 'Finish NCI deployment observability', via: 'direct',
  merged_at: at(0, 37), started_at: at(0, 40), finished_at: at(0, 45), ...over })

test('a live deploy names its change, merge→live time and how it reached main', () => {
  expect(deliveryRow(live(), NOW, false)).toEqual({ mark: '✓', color: 'green', dim: false,
    text: '00:45 #849 Finish NCI deployment observability · merged 00:37 → live 8m · direct' })
  expect(deliveryRow(live({ via: 'train', train_members: 1 }), NOW, false).text).toEndWith('· train (1 change)')
  expect(deliveryRow(live({ via: 'human' }), NOW, false).text).toEndWith('· human merge')
  expect(deliveryRow(live({ carried: { count: 2, pr_numbers: [846, 787] } }), NOW, false).text)
    .toEndWith('· direct · +2 carried (#846, #787)')
  expect(deliveryRow(live(), NOW, true).text).toStartWith('00:45 swarm2-mcp #849 ')
})

test('skipped rows are dim, failed rows red with a plain reason, running rows show phase and elapsed time', () => {
  expect(deliveryRow(dep({ status: 'cancelled', phase: 'failed', pr_number: 827, title: 'Docs', started_at: at(0, 24),
    reason_text: 'skipped: no API changes' }), NOW, false)).toEqual({ mark: '•', color: undefined, dim: true,
    text: '00:24 #827 Docs · skipped: no API changes' })
  const failed = deliveryRow(dep({ status: 'failed', phase: 'failed', pr_number: 830, started_at: at(0, 10), reason_text: 'failed: timed out' }), NOW, false)
  expect(failed).toMatchObject({ mark: '✗', color: 'red', text: '00:10 #830 · failed: timed out' })
  expect(deliveryRow(dep({ status: 'failed', phase: 'failed', pr_number: 831, started_at: at(0, 10), replaced_live_at: at(0, 30),
    reason_text: 'replaced by a newer deploy (its code went live at 23:30 UTC)' }), NOW, false).text)
    .toBe('00:10 #831 · replaced by a newer deploy (its code went live at 00:30)')
  expect(deliveryRow(dep({ status: 'deploying', phase: 'deploying', pr_number: 852, started_at: at(0, 51) }), NOW, false))
    .toMatchObject({ mark: null, color: 'yellow', text: '00:51 #852 · deploying 2m' })
})

test('times from another day carry a date prefix', () => {
  expect(stamp(at(20, 37, 7), NOW)).toBe('12-07 20:37')
  expect(stamp(at(0, 5), NOW)).toBe('00:05')
  expect(deliveryRow(live({ finished_at: at(20, 37, 7), merged_at: at(20, 30, 7) }), NOW, false).text)
    .toStartWith('12-07 20:37 #849 Finish NCI deployment observability · merged 12-07 20:30 → live 7m')
})

test('newest first, ten rows and a "+N more" count, the repository once when all rows share it', () => {
  const rows = Array.from({ length: 13 }, (_, i) => live({ pr_number: 800 + i, finished_at: at(0, i) }))
  const one = deliverySection(rows, NOW)
  expect(one.header).toBe('Netconnect-NCY/swarm2-mcp')
  expect(one.rows).toHaveLength(10)
  expect(one.rows[0]!.text).toStartWith('00:12 #812 ')
  expect(one.more).toBe(3)
  const two = deliverySection([live(), live({ repo: 'acme/web', finished_at: at(0, 50) })], NOW)
  expect(two.header).toBeNull()
  expect(two.rows.map(r => r.text.slice(0, 15))).toEqual(['00:50 web #849 ', '00:45 swarm2-mc'])
})

test('the summary header counts the last 24 hours, the median merge→live time and how far main is ahead of prod', () => {
  const rows = [
    live({ main_ahead: { count: 1, pr_numbers: [850] } }),
    live({ merged_at: at(0, 20), finished_at: at(0, 22) }),
    live({ merged_at: at(0, 0), finished_at: at(0, 4) }),
    dep({ status: 'cancelled', reason_text: 'skipped: no API changes' }),
    dep({ status: 'succeeded', updated_at: at(0, 30, 6) }),
  ]
  expect(deliverySummary(rows, NOW)).toBe('DELIVERY · 24 h: 3 live · 1 skipped · 0 failed · median merge→live 4m · main ahead of prod: 1 (#850)')
  expect(deliverySummary([live({ main_ahead: { count: 0, pr_numbers: [] } })], NOW)).toEndWith('· prod = main')
  expect(deliverySummary([dep()], NOW)).toBe('DELIVERY · 24 h: 1 live · 0 skipped · 0 failed')
})

test('a feed from an older server, without the DELIVERY fields, still renders the old row', () => {
  const old = dep()
  for (const k of ['source', 'outcome', 'merge_sha'] as const) delete old[k]
  expect(deliveryRow(old, NOW, false)).toEqual(legacyRow(old, NOW))
  expect(deliveryRow(old, NOW, false)).toMatchObject({ mark: '✓', color: 'green', text: 'Netconnect-NCY/swarm2-mcp → prod 00:45' })
  expect(deliveryRow(dep({ status: 'failed', phase: 'failed', reason: 'timeout' }), NOW, true).text).toBe('Netconnect-NCY/swarm2-mcp → prod failed · timeout')
  expect(deliverySection([old], NOW).header).toBeNull()
})

test('superseded and cancelled deploys are settled: dim bullet, no spinner, plain words', () => {
  const liveWith = live({ pr_number: 886, merge_sha: 'b'.repeat(40), finished_at: at(3, 55), carried: { count: 1, pr_numbers: [863] } })
  const dup = dep({ status: 'superseded', phase: 'done', reason: 'already_live', pr_number: 886, merge_sha: 'b'.repeat(40), started_at: at(3, 55) })
  expect(deliveryRow(dup, NOW, false, [dup])).toEqual({ mark: '•', color: undefined, dim: true,
    text: '03:55 #886 · duplicate record, already live (03:55)' })
  const older = dep({ status: 'superseded', phase: 'done', pr_number: 863, merge_sha: 'c'.repeat(40), started_at: at(3, 36) })
  expect(deliveryRow(older, NOW, false, [older, liveWith])).toMatchObject({ mark: '•', dim: true,
    text: '03:36 #863 · went live with #886 at 03:55' })
  const cancelled = { ...older, status: 'cancelled' }
  expect(deliveryRow(cancelled, NOW, false, [cancelled, liveWith]).text).toBe('03:36 #863 · went live with #886 at 03:55')
  expect(deliveryRow(older, NOW, false, [older]).text).toBe('03:36 #863 · superseded')
  expect(deliveryRow(cancelled, NOW, false, [cancelled])).toMatchObject({ mark: '•', text: '03:36 #863 · cancelled' })
})

test('a duplicate already_live record is hidden when the same change has a succeeded row; running rows keep the spinner', () => {
  const ok = live({ pr_number: 886, merge_sha: 'b'.repeat(40), finished_at: at(3, 55) })
  const dup = dep({ status: 'superseded', reason: 'already_live', pr_number: 886, merge_sha: 'b'.repeat(40), started_at: at(3, 55) })
  expect(deliverySection([ok, dup], NOW).rows).toHaveLength(1)
  expect(deliverySection([dup], NOW).rows).toHaveLength(1)
  expect(deliveryRow(dep({ status: 'deploying', phase: 'verifying', pr_number: 907, started_at: at(0, 51) }), NOW, false))
    .toMatchObject({ mark: null, color: 'yellow', text: '00:51 #907 · verifying 2m' })
})
