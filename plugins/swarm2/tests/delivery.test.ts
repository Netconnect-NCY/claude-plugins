import { expect, test } from 'claude-code/testing'

import { deliveryRow, deliverySection, deliverySummary, legacyRow, moving, settled, stamp } from '../hooks/delivery'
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
  expect(legacyRow(dep({ status: 'superseded', reason: ALREADY }), NOW)).toMatchObject({ mark: '↷', dim: true })
  expect(legacyRow(dep({ status: 'succeeded', reason: 'skipped: no deployable changes' }), NOW)).toMatchObject({ mark: '•', dim: true })
  expect(deliveryRow(dep({ status: 'failed', phase: 'failed', reason: 'timeout' }), NOW, true).text).toBe('Netconnect-NCY/swarm2-mcp → prod failed · timeout')
  expect(deliverySection([old], NOW).header).toBeNull()
})

const ALREADY = 'already_live: the target\'s deployed revision equals the merge SHA (deployment 1f2e3d4c)'
const BRANCH = 'superseded: branch moved; Autopilot retargeted to main (deployment 9a8b7c6d)'

test('a superseded duplicate reads "already live via" the live deploy: dim ↷, never a spinner', () => {
  const liveWith = live({ pr_number: 886, merge_sha: 'b'.repeat(40), finished_at: at(3, 55) })
  const dup = dep({ status: 'superseded', phase: 'done', reason: ALREADY, pr_number: 886, merge_sha: 'b'.repeat(40), started_at: at(3, 55) })
  expect(deliveryRow(dup, NOW, false, [dup, liveWith])).toEqual({ mark: '↷', color: undefined, dim: true,
    text: '03:55 #886 · already live via #886 at 03:55' })
  expect(deliveryRow(dup, NOW, false, [dup])).toMatchObject({ mark: '↷', dim: true, text: '03:55 #886 · already live via an earlier deploy' })
  expect(deliveryRow({ ...dup, reason: 'already_live' }, NOW, false, [dup])).toMatchObject({ mark: '↷', dim: true })
})

test('a superseded deploy reads "superseded by" the newer deploy that went live, else its reason, never a spinner', () => {
  const liveWith = live({ pr_number: 886, merge_sha: 'b'.repeat(40), finished_at: at(3, 55), carried: { count: 1, pr_numbers: [863] } })
  const older = dep({ status: 'superseded', phase: 'done', reason: BRANCH, pr_number: 863, merge_sha: 'c'.repeat(40), started_at: at(3, 36) })
  expect(deliveryRow(older, NOW, false, [older, liveWith])).toEqual({ mark: '↷', color: undefined, dim: true,
    text: '03:36 #863 · superseded by #886 at 03:55' })
  expect(deliveryRow(older, NOW, false, [older])).toMatchObject({ mark: '↷', dim: true, text: '03:36 #863 · superseded by a newer deploy' })
  expect(deliveryRow({ ...older, reason_text: 'superseded by a newer deploy' }, NOW, false, [older]).text)
    .toBe('03:36 #863 · superseded by a newer deploy')
})

test('a cancelled deploy is settled: dim bullet, no spinner, plain words', () => {
  const liveWith = live({ pr_number: 886, merge_sha: 'b'.repeat(40), finished_at: at(3, 55), carried: { count: 1, pr_numbers: [863] } })
  const cancelled = dep({ status: 'cancelled', phase: 'failed', pr_number: 863, merge_sha: 'c'.repeat(40), started_at: at(3, 36) })
  expect(deliveryRow(cancelled, NOW, false, [cancelled, liveWith]).text).toBe('03:36 #863 · went live with #886 at 03:55')
  expect(deliveryRow(cancelled, NOW, false, [cancelled])).toMatchObject({ mark: '•', dim: true, text: '03:36 #863 · cancelled' })
})

test('an unknown outcome is settled with a "?" mark, not a spinner', () => {
  expect(deliveryRow(dep({ status: 'outcome_unknown', phase: 'outcome_unknown', pr_number: 870, started_at: at(2, 10) }), NOW, false))
    .toEqual({ mark: '?', color: 'red', dim: false, text: '02:10 #870 · outcome unknown' })
})

test('a succeeded record skipped by the server ("skipped: no deployable changes") is a dim bullet and counts as skipped, not live', () => {
  const skipped = dep({ status: 'succeeded', phase: 'done', reason: 'skipped: no deployable changes', pr_number: 871, started_at: at(1, 5),
    finished_at: at(1, 6) })
  expect(deliveryRow(skipped, NOW, false, [skipped])).toEqual({ mark: '•', color: undefined, dim: true,
    text: '01:05 #871 · skipped: no deployable changes' })
  expect(settled(skipped)).toBe(true)
  expect(deliverySummary([skipped, live()], NOW)).toBe('DELIVERY · 24 h: 1 live · 1 skipped · 0 failed · median merge→live 8m')
})

test('every finished deploy state has a mark and no spinner; running and waiting ones keep the spinner', () => {
  for (const status of ['succeeded', 'failed', 'cancelled', 'superseded', 'outcome_unknown']) {
    const row = deliveryRow(live({ status: status as Deployment['status'] }), NOW, false)
    expect(row.mark).not.toBeNull()
    expect(settled(dep({ status: status as Deployment['status'] }))).toBe(true)
  }
  for (const status of ['queued', 'blocked', 'deploying', 'verifying']) {
    expect(settled(dep({ status: status as Deployment['status'] }))).toBe(false)
    expect(deliveryRow(dep({ status: status as Deployment['status'], phase: status, pr_number: 907, started_at: at(0, 51) }), NOW, false).mark).toBeNull()
  }
  expect(deliveryRow(dep({ status: 'awaiting_approval', phase: 'awaiting_approval', pr_number: 907, started_at: at(0, 51) }), NOW, false).mark).toBe('⏸')
  // a waiting row never counts as moving, whatever phase the server sends with it
  expect(moving(dep({ status: 'awaiting_approval', phase: 'queued', pr_number: 907 }))).toBe(false)
  expect(moving(dep({ status: 'deploying', phase: 'deploying', pr_number: 907 }))).toBe(true)
})

test('once a newer deploy of the same change is live, older settled rows of it collapse; failures stay', () => {
  const ok = live({ pr_number: 886, merge_sha: 'b'.repeat(40), finished_at: at(3, 55) })
  const dup = dep({ status: 'superseded', reason: ALREADY, pr_number: 886, merge_sha: 'b'.repeat(40), started_at: at(3, 55) })
  const older = dep({ status: 'superseded', reason: BRANCH, pr_number: 886, merge_sha: 'd'.repeat(40), started_at: at(3, 30) })
  const stuck = dep({ status: 'deploying', phase: 'deploying', pr_number: 886, merge_sha: 'e'.repeat(40), started_at: at(3, 40) })
  const failed = dep({ status: 'failed', phase: 'failed', pr_number: 886, merge_sha: 'f'.repeat(40), started_at: at(3, 20), reason_text: 'failed: timed out' })
  const waiting = dep({ status: 'awaiting_approval', phase: 'awaiting_approval', pr_number: 886, merge_sha: 'a'.repeat(40), started_at: at(3, 58),
    reason: 'autopilot_awaiting_ci' })
  const section = deliverySection([ok, dup, older, stuck, failed, waiting], NOW)
  // one line per change: the live deploy, with the other rows of the same PR folded into it
  expect(section.rows.map(r => r.mark)).toEqual(['✓'])
  expect(section.rows[0]!.text).toStartWith('03:55 #886 ')
  expect(section.rows[0]!.text).toEndWith('· +5 replaced')
  // a newer failure is not hidden by the live deploy that followed it
  const later = dep({ status: 'failed', phase: 'failed', pr_number: 900, started_at: at(4, 0), reason_text: 'failed: timed out' })
  expect(deliverySection([ok, later], NOW).rows).toHaveLength(2)
  // a deploy that started after the live one finished is not an older row
  const next = dep({ status: 'deploying', phase: 'deploying', pr_number: 886, merge_sha: 'g'.repeat(40), started_at: at(4, 1) })
  expect(deliverySection([ok, next], NOW).rows.map(r => r.mark)).toEqual([null])
  expect(deliverySection([ok, next], NOW).rows[0]!.text).toEndWith('· +1 replaced')
})

test('one line per change: superseded rows fold into the live row', () => {
  const sup = (m: number) => dep({ status: 'superseded', phase: 'done', pr_number: 849, started_at: at(0, m), finished_at: at(0, m) })
  const s = deliverySection([sup(30), sup(31), live()], NOW)
  expect(s.rows.length).toBe(1)
  expect(s.rows[0]).toMatchObject({ mark: '✓' })
  expect(s.rows[0]!.text).toEndWith('· +2 replaced')
})

test('one line per change: a change with only superseded rows shows one dim line', () => {
  const sup = (m: number) => dep({ status: 'superseded', phase: 'done', pr_number: 1228, title: 'Triage', started_at: at(0, m),
    finished_at: at(0, m), reason_text: 'superseded by a newer deploy' })
  const s = deliverySection([sup(50), sup(51), sup(52)], NOW)
  expect(s.rows.length).toBe(1)
  expect(s.rows[0]).toMatchObject({ mark: '↷', dim: true })
  expect(s.rows[0]!.text).toStartWith('00:52 #1228 Triage')
})

test('one line per change: two different PRs give two lines', () => {
  const s = deliverySection([live(), dep({ status: 'failed', phase: 'failed', pr_number: 850, merge_sha: 'b'.repeat(40),
    started_at: at(0, 48), finished_at: at(0, 50) })], NOW)
  expect(s.rows.map(r => r.mark)).toEqual(['✗', '✓'])
})

test('two or more changes left only superseded or already live collapse into one dim "N superseded" line', () => {
  const sup = (pr: number, reason: string | null = null) => dep({ status: 'superseded', phase: 'done', pr_number: pr, merge_sha: String(pr).repeat(10),
    started_at: at(0, 30), finished_at: at(0, 30), reason })
  const s = deliverySection([live(), sup(901), sup(902, ALREADY), sup(903)], NOW)
  expect(s.rows.map(r => r.mark)).toEqual(['✓', '↷'])
  expect(s.rows[1]).toEqual({ mark: '↷', color: undefined, dim: true, text: '3 superseded' })
  // a single superseded change keeps its own row
  const single = deliverySection([live(), sup(901)], NOW)
  expect(single.rows).toHaveLength(2)
  expect(single.rows[1]!.text).toStartWith('00:30 #901')
  // none: no collapsed line, the other rows unchanged
  const none = deliverySection([live()], NOW)
  expect(none.rows).toEqual([deliveryRow(live(), NOW, false, [live()])])
})
