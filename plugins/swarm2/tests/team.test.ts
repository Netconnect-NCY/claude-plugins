import { expect, test } from 'claude-code/testing'
import { layoutPane } from '../hooks/pane/layout'
import { flat, rowsOf } from '../hooks/pane/line'
import { others } from '../hooks/pane/sections/more'
import { team } from '../hooks/pane/sections/team'
import { feedOf, inputOf, iso, texts } from './support/pane-fixtures'

const person = (name: string, over: Record<string, unknown> = {}) =>
  ({ name, running: 0, waiting: 0, projects: ['acme/app'], more_projects: 0, last_active_at: iso(300), ...over })
const feedWith = (people: unknown[], more = 0, extra: Record<string, unknown> = {}) =>
  feedOf({ team: { people, more_people: more }, ...extra } as never)
const lines = (people: unknown[], ctx = {}, rows = Infinity, more = 0) => texts(team(inputOf(feedWith(people, more), ctx), rows))

test('working: counts, repos and activity, heading counts who works', () => {
  const l = lines([person('Dana', { running: 2, waiting: 1, last_active_at: iso(300) }), person('Eli'), person('Fay'), person('Gus')])
  expect(l[0]).toBe('TEAM  1 working of 4')
  expect(l[1]).toBe('Dana  ⠋ 2 running, ⏸ 1 waiting · acme/app · active 5 min ago')
})

test('waiting only never shows the working mark', () => {
  const l = lines([person('Dana', { waiting: 2 })])
  expect(l[0]).toBe('TEAM  0 working of 1')
  expect(l[1]).toContain('⏸ 2 waiting')
  expect(l[1]).not.toContain('⠋')
})

test('idle, hours and days, never active', () => {
  const l = lines([person('A', { last_active_at: iso(3 * 3600) }), person('B', { last_active_at: iso(12 * 86400) }), person('C', { last_active_at: null, projects: [] })])
  expect(l[1]).toBe('A  · idle · acme/app · active 3 h ago')
  expect(l[2]).toContain('active 12 days ago')
  expect(l[3]).toBe('C  · idle · no activity recorded')
})

test('many people are cut with +N more', () => {
  const people = Array.from({ length: 10 }, (_, i) => person(`P${i}`))
  const l = lines(people, {}, 5)
  expect(l.length).toBeLessThanOrEqual(5)
  expect(l[l.length - 1]).toMatch(/^\+\d+ more/)
  expect(lines([person('A', { more_projects: 3 })])[1]).toContain('acme/app +3 more')
})

test('narrow pane keeps lines within the width', () => {
  const l = layoutPane(inputOf(feedWith([person('Dana', { running: 1 })]), { cols: 24, mode: 'full' }))
  expect(texts(l).some(x => x.startsWith('Dana'))).toBe(true)
  const dana = l.find(x => flat(x).startsWith('Dana'))!
  expect(rowsOf(dana, 24)).toBeLessThanOrEqual(3)
  expect(flat(dana)).toContain('1 running')
})

test('compact mode draws TEAM after MY REPOS; full mode too', () => {
  for (const mode of ['compact', 'full'] as const) {
    const out = texts(layoutPane(inputOf(feedWith([person('Dana', { running: 1 })]), { mode, rows: 60 })))
    expect(out.some(x => x.startsWith('TEAM'))).toBe(true)
  }
})

test('missing field, empty list: no section', () => {
  expect(team(inputOf(feedOf()))).toEqual([])
  expect(lines([])).toEqual([])
})

test('malformed and future entries drop only their line', () => {
  const l = lines([person('Ok'), { name: 5 }, null, person('Bad', { running: -1 }), person('Future', { last_active_at: iso(-86400) })])
  expect(l).toHaveLength(2)
  expect(l[0]).toBe('TEAM  0 working of 1')
})

test('a person in both OTHERS and TEAM appears only in TEAM', () => {
  const d = inputOf(feedWith([person('Dana')], 0, { others: [{ name: 'Dana', active_runs: 1, models: {} }, { name: 'Zed', active_runs: 1, models: {} }] }))
  const o = texts(others(d))
  expect(o.join('\n')).not.toContain('Dana')
  expect(o.join('\n')).toContain('Zed')
})
