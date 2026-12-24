import { expect, test } from 'claude-code/testing'
import type { Unresolved } from '../types'
import { layoutPane } from '../hooks/pane/layout'
import { rowsOf } from '../hooks/pane/line'
import { unresolved } from '../hooks/pane/sections/unresolved'
import { parseUnresolved } from '../hooks/pane/unresolved'
import { attention, feedOf, inputOf, iso, NOW, project, run, texts } from './support/pane-fixtures'

const DAY = 86_400
const subject = (n: number, over: object = {}) => ({ kind: 'change', id: `0000000${n}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, project_id: 'p1', repo: 'acme/app', state: 'no_live_worker', since: iso(n * DAY), ...over })
const summary = (over: object = {}): Unresolved => ({
  total: 121, needs_evidence_check: 0, raw_attention: 16, by_age: { under_24h: 0, '1_to_7d': 1, '7_to_30d': 0, over_30d: 120 },
  by_project: [{ project_id: 'p1', repo: 'acme/app', total: 121, raw_attention: 16 }], more_projects: 0,
  oldest_actionable: subject(9, { state: 'failed' }), newest_actionable: subject(3), as_of: iso(120), partial: false,
  url: 'https://swarm2.example/me/attention?view=unresolved', ...over,
} as Unresolved)
const clock = (at: number) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const TIME = clock(NOW - 120_000)
const show = (u: unknown, ctx: object = {}, rows = Infinity) => texts(unresolved(inputOf(feedOf({ unresolved: u as Unresolved }), ctx), rows))

test('a large total: exact number, attention items, ages, both ends, the time, the tool and the link in six lines', () => {
  expect(show(summary())).toEqual([
    'UNRESOLVED WORK 121 · 16 attention items',
    '  <24h: 0 · 1-7d: 1 · 7-30d: 0 · >30d: 120',
    '  oldest 9d00 · failed · acme/app change 00000009',
    '  newest 3d00 · no live worker · acme/app change 00000003',
    `  as of ${TIME} · full list: swarm_unresolved_work`,
    '  https://swarm2.example/me/attention?view=unresolved',
  ])
  expect(show(summary({ total: 987_654, needs_evidence_check: 7, partial: true })).length).toBeLessThanOrEqual(6)
  expect(show(summary({ raw_attention: 121 }))[0]).toBe('UNRESOLVED WORK 121')
})

test('partial numbers are marked; an old summary shows its age', () => {
  expect(show(summary({ partial: true, needs_evidence_check: 7 }))[0]).toBe('UNRESOLVED WORK 121 · partial · 16 attention items · 7 to check for delivery')
  expect(show(summary({ as_of: iso(2 * DAY) })).join('\n')).toContain('as of 2d00 ago')
})

test('zero is one short line; a missing or malformed field shows nothing', () => {
  const zero = { total: 0, raw_attention: 0, by_age: { under_24h: 0, '1_to_7d': 0, '7_to_30d': 0, over_30d: 0 }, by_project: [], oldest_actionable: null, newest_actionable: null }
  expect(show(summary(zero))).toEqual([`UNRESOLVED WORK 0 · as of ${TIME}`])
  expect(show(summary({ ...zero, partial: true }))).toEqual([`UNRESOLVED WORK 0 · partial · as of ${TIME}`])
  for (const bad of [undefined, null, 5, [], {}, summary({ total: '121' }), summary({ total: -1 }), summary({ by_age: { under_24h: 1 } }), summary({ partial: 'no' }), summary({ as_of: 'soon' }),
    summary({ url: 'javascript:alert(1)' }), summary({ oldest_actionable: { id: 1 } }), summary({ by_project: [null] }), summary({ newest_actionable: subject(1, { repo: 'a\u001b[31m' }) })]) {
    expect(parseUnresolved(bad)).toBeUndefined()
    expect(show(bad)).toEqual([])
  }
  // a state code this pane does not know still reads
  expect(show(summary({ oldest_actionable: subject(9, { state: 'brand_new' }) }))[2]).toContain('brand new')
})

test('narrow panes keep the total, the partial marker, the age and state, and the tool name whole', () => {
  for (const cols of [28, 36, 48]) {
    const lines = show(summary({ partial: true, newest_actionable: subject(3, { repo: 'acme/a-very-long-repository-name' }) }), { cols })
    expect(lines.length).toBeLessThanOrEqual(6)
    for (const l of lines.filter(l => !l.includes('http'))) expect(l.length).toBeLessThanOrEqual(cols)
    expect(lines[0]).toMatch(/^UNRESOLVED( WORK)? 121 · partial/)
    expect(lines.join('\n')).toContain('>30d: 120')
    expect(lines.join('\n')).toContain('oldest 9d00 · failed')
    expect(lines.join('\n')).toContain('swarm_unresolved_work')
  }
})

test('cut short, the total and the tool stay and no "+N more" is claimed', () => {
  for (const rows of [1, 2, 3, 4, 5]) {
    const lines = show(summary(), {}, rows)
    expect(lines).toHaveLength(rows)
    expect(lines[0]).toContain('121')
    expect(lines.join('\n')).not.toMatch(/\+\d+ more/)
  }
  expect(show(summary(), {}, 3).at(-1)).toContain('swarm_unresolved_work')
})

test('compact layout: with room the section shows; without, the header says how many, whatever the width', () => {
  const feed = (u?: Unresolved) => feedOf({ runs: [run(1)], projects: [project('acme/app', { active_runs: 1 })], attention: [1, 2, 3].map(n => attention(n)), ...(u ? { unresolved: u } : {}) })
  const roomy = texts(layoutPane(inputOf(feed(summary()), { rows: 60 })))
  expect(roomy.some(l => l.startsWith('UNRESOLVED WORK 121'))).toBe(true)
  expect(roomy[0]).not.toContain('unresolved')
  for (const cols of [30, 80]) {
    const d = inputOf(feed(summary()), { rows: 10, cols })
    const lines = layoutPane(d), shown = texts(lines)
    expect(shown.some(l => l.startsWith('UNRESOLVED'))).toBe(false)
    expect(shown[0]!.slice(0, cols)).toContain('121 unresolved')
    if (cols === 80) expect(lines.reduce((n, l) => n + rowsOf(l, cols), 0)).toBeLessThanOrEqual(10)
  }
  expect(texts(layoutPane(inputOf(feed(), { rows: 10 })))[0]).not.toContain('unresolved')
  expect(texts(layoutPane(inputOf(feed(summary()), { rows: 10, mode: 'full' }))).some(l => l.startsWith('UNRESOLVED WORK 121'))).toBe(true)
})
