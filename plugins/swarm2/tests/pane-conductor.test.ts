import { expect, test } from 'claude-code/testing'
import type { QueueConductor } from '../types'
import { layoutPane } from '../hooks/pane/layout'
import { conductor, parseQueueConductors } from '../hooks/pane/sections/conductor'
import { flat } from '../hooks/pane/line'
import { attention, feedOf, inputOf, NOW, project, run, texts } from './support/pane-fixtures'

const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString()
const entry = (n: number, over: object = {}): QueueConductor => ({ project_id: `p${n}`, repo: `acme/app${n}`, mode: 'advisory', label: 'alex-laptop', holder: 'alex', expires_at: at(12), ...over } as QueueConductor)
const show = (v: unknown, ctx: object = {}, rows = Infinity) => texts(conductor(inputOf(feedOf({ queue_conductors: v as QueueConductor[] }), ctx), rows))

test('a holder: heading, then repo, label, holder and the time left', () => {
  const lines = show([entry(1)])
  expect(lines).toEqual(['QUEUE CONDUCTOR', 'acme/app1 alex-laptop · alex  12m left'])
})

test('nobody, an empty array, a missing field (older server) and a non-array draw nothing', () => {
  for (const v of [undefined, [], null, 'x', 5, {}, { length: 1 }]) expect(show(v)).toEqual([])
})

test('an expired lease is not drawn; with none left there is no section', () => {
  expect(show([entry(1, { expires_at: at(-1) }), entry(2, { expires_at: at(0) })])).toEqual([])
  expect(show([entry(1, { expires_at: at(-5) }), entry(2)])).toEqual(['QUEUE CONDUCTOR', 'acme/app2 alex-laptop · alex  12m left'])
})

test('malformed entries drop only their own line', () => {
  const bad = [null, 3, 'x', [], {}, entry(1, { project_id: 5 }), entry(2, { mode: 'off' }), entry(3, { label: '' }), entry(4, { holder: 7 }),
    entry(5, { expires_at: 'soon' }), entry(6, { repo: '\u0007' })]
  expect(parseQueueConductors([...bad, entry(9)])!.map(c => c.project_id)).toEqual(['p9'])
  expect(show([...bad, entry(9)])).toEqual(['QUEUE CONDUCTOR', 'acme/app9 alex-laptop · alex  12m left'])
})

test('a narrow pane shortens the text but keeps the time left on one row', () => {
  const long = entry(1, { repo: 'acme/a-very-long-repository-name', label: 'a-rather-long-client-label', holder: 'someone-with-a-long-name' })
  for (const cols of [20, 28, 36, 48]) {
    const lines = show([long], { cols })
    expect(lines).toHaveLength(2)
    expect(lines[1]!.length).toBeLessThanOrEqual(cols)
    expect(lines[1]).toContain('12m left')
  }
})

test('more entries than rows: the "+N more" line', () => {
  const lines = show([entry(1), entry(2), entry(3), entry(4)], {}, 3)
  expect(lines).toEqual(['QUEUE CONDUCTOR', 'acme/app1 alex-laptop · alex  12m left', '+3 more'])
})

test('a hostile label: escapes, newlines, bidi and zero-width characters are gone, and one row stays one row', () => {
  const hostile = '\u001b[31mred\u001b]0;title\u0007\nsecond\u202Eevil\u200Bz\u2028x ' + 'y'.repeat(500)
  for (const cols of [30, 80]) {
    const lines = show([entry(1, { label: hostile, holder: 'a\u001b[2Jb\u2066c' })], { cols })
    expect(lines).toHaveLength(2)
    expect(lines.join('\n')).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/)
    expect(lines[1]).not.toContain('[31m')
    expect(lines[1]!.length).toBeLessThanOrEqual(cols)
    expect(lines[1]).toContain('12m left')
  }
  expect(show([entry(1, { label: hostile })], { cols: 200 })[1]).toContain('red second evil z x yyy')
})

// ---- layout: the conductor gives way

const full = () => feedOf({
  runs: [run(1), run(2)], projects: [project('acme/app')], attention: [attention(1)],
  queue_conductors: [entry(1), entry(2), entry(3)],
  team: { people: [{ name: 'sam', running: 1, waiting: 0, projects: ['acme/app'], more_projects: 0, last_active_at: at(-3) }], more_people: 0 },
} as never)
const withoutField = () => { const f = full() as never as Record<string, unknown>; delete f.queue_conductors; return f as never as ReturnType<typeof full> }
const marks = (ls: string[]) => ({
  needs: ls.some(l => l.includes('waits for approval')), team: ls.some(l => l.startsWith('TEAM')), unresolved: ls.some(l => l.startsWith('UNRESOLVED')),
})

test('for every pane height the needs-you and team sections (and unresolved) are shown whenever they are shown without a conductor', () => {
  const unresolved = { total: 3, needs_evidence_check: 0, raw_attention: 3, by_age: { under_24h: 3, '1_to_7d': 0, '7_to_30d': 0, over_30d: 0 }, by_project: [], more_projects: 0,
    oldest_actionable: null, newest_actionable: null, as_of: at(-2), partial: false, url: 'https://swarm2.example/me/attention?view=unresolved' }
  let sawConductor = false
  for (const rows of [8, 10, 12, 14, 16, 18, 20, 24, 30, 40, 60]) {
    for (const cols of [40, 80]) {
      const base = layoutPane(inputOf({ ...withoutField(), unresolved } as never, { rows, cols })).map(flat)
      const withIt = layoutPane(inputOf({ ...full(), unresolved } as never, { rows, cols })).map(flat)
      const a = marks(base), b = marks(withIt)
      for (const k of ['needs', 'team', 'unresolved'] as const) if (a[k]) expect([rows, cols, k, b[k]]).toEqual([rows, cols, k, true])
      if (withIt.some(l => l.startsWith('QUEUE CONDUCTOR'))) sawConductor = true
    }
  }
  expect(sawConductor).toBe(true)
})
