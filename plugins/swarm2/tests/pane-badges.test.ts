import { expect, test } from 'claude-code/testing'
import { badgeSpans, tryLabel, urgentBadge, waitWhy } from '../hooks/pane/badges'
import { BADGES, STATES, legendLines, paint, paintBg, setNoColor, stateOf, type StateId } from '../hooks/pane/legend'
import { flat, type Line, type Span } from '../hooks/pane/line'
import { runDetail, runs } from '../hooks/pane/sections/runs'
import { queueLines } from '../hooks/pane/sections/queue'
import { parseQueue } from '../hooks/queue'
import { trainLines } from '../hooks/train-lines'
import type { QueueEntry } from '../types'
import { NOW, feedOf, inputOf, iso, project, run, texts } from './support/pane-fixtures'

const words = (spans: readonly Span[]) => spans.map(s => s.text).join('')
const entry = (over: Record<string, unknown> = {}): QueueEntry => ({
  position: 1, run_id: '0b1c2d3e-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'task', status: 'queued', status_reason: null, requester: 'Edi', mine: false,
  provider: null, model: null, effort: null, waiting_for_paths: null, retry_at: null, since: iso(300), ...over,
} as QueueEntry)
const colours = (lines: readonly Line[]) => lines.flatMap(l => [l.color, ...l.spans.map(s => s.color)])

test('every state has its mark and its tone from the one table', () => {
  const expected: Record<StateId, [string, string | undefined]> = {
    done: ['✓', 'green'], failed: ['✗', 'red'], working: ['⠋', 'magenta'], waiting: ['⏸', 'yellow'], queued: ['·', 'yellow'],
    attention: ['!', 'yellow'], needsYou: ['!', 'red'], shipping: ['⇶', 'cyan'], idle: ['·', undefined], info: ['•', undefined], unknown: ['?', undefined],
  }
  for (const [id, [glyph, tone]] of Object.entries(expected)) expect([STATES[id as StateId].glyph, STATES[id as StateId].tone]).toEqual([glyph, tone])
  expect(stateOf('running').id).toBe('working')
  expect(stateOf('waiting_quota').id).toBe('waiting')
  expect(stateOf('queued').id).toBe('queued')
  expect(stateOf('merging').id).toBe('shipping')
  expect(stateOf('in_train').id).toBe('shipping')
  expect(stateOf('awaiting_approval').id).toBe('needsYou')
  expect(stateOf('succeeded').id).toBe('done')
  expect(stateOf('failed').id).toBe('failed')
  expect(stateOf('cancelled').id).toBe('idle')
})

test('badges: urgent filled dark on orange, try n/m and restarted blue; try wins over restarted', () => {
  const urgent = badgeSpans({ priority: 'urgent' })
  expect(words(urgent)).toBe(' ⚡ URGENT  ')
  expect(urgent[0]).toMatchObject({ color: 'black', backgroundColor: 'orange', bold: true })
  expect(words(badgeSpans({ attempt: 2, max_attempts: 3 }))).toBe('↻ try 2/3 ')
  expect(badgeSpans({ attempt: 2, max_attempts: 3 })[0]!.color).toBe('blue')
  expect(words(badgeSpans({ attempt: 2 }))).toBe('↻ try 2 ')
  expect(words(badgeSpans({ restarted: true }))).toBe('↻ restarted ')
  expect(badgeSpans({ restarted: true })[0]!.color).toBe(BADGES.restarted.color)
  expect(words(badgeSpans({ attempt: 3, max_attempts: 3, restarted: true }))).toBe('↻ try 3/3 ')
  expect(words(badgeSpans({ priority: 'urgent', attempt: 2, max_attempts: 2, restarted: true }))).toBe(' ⚡ URGENT  ↻ try 2/2 ')
  expect(badgeSpans({ attempt: 1, max_attempts: 3 })).toEqual([])
  expect(words(urgentBadge())).toBe(' ⚡ URGENT  ')
  // only the urgent badge is filled
  expect(badgeSpans({ attempt: 2, restarted: true }).every(s => s.backgroundColor === undefined)).toBe(true)
})

test('older server: no badge fields means no badge, for runs and queue entries', () => {
  const d = inputOf(feedOf({ runs: [run(1)] }))
  const text = texts(runs(d)).join('\n')
  expect(text).not.toContain('URGENT')
  expect(text).not.toContain('↻')
  const q = parseQueue({ repos: [{ repo: 'acme/app', more: 0, entries: [entry()] }], more_repos: 0 })
  expect('priority' in q.repos[0]!.entries[0]!).toBe(false)
  expect(texts(queueLines(q.repos[0]!.entries[0]!, NOW)).join('')).not.toContain('URGENT')
})

test('malformed badge values are ignored', () => {
  for (const priority of ['URGENT', true, 1, 'high', null]) expect(badgeSpans({ priority })).toEqual([])
  for (const restarted of ['yes', 1, 'true', false]) expect(badgeSpans({ restarted })).toEqual([])
  expect(tryLabel('2', 3)).toBeNull()
  expect(tryLabel(2.5, 3)).toBeNull()
  expect(tryLabel(2, -1)).toBe('↻ try 2')
  expect(tryLabel(2, '3')).toBe('↻ try 2')
  expect(tryLabel(4, 3)).toBe('↻ try 4')
  expect(badgeSpans(null)).toEqual([])
  expect(badgeSpans('urgent')).toEqual([])
  const q = parseQueue({ repos: [{ repo: 'acme/app', more: 0, entries: [entry({ priority: 'URGENT', restarted: 'yes' })] }], more_repos: 0 })
  const e = q.repos[0]!.entries[0]! as Record<string, unknown>
  expect([e.priority, e.restarted]).toEqual([undefined, undefined])
  const ok = parseQueue({ repos: [{ repo: 'acme/app', more: 0, entries: [entry({ priority: 'urgent', restarted: true })] }], more_repos: 0 })
  expect(ok.repos[0]!.entries[0]).toMatchObject({ priority: 'urgent', restarted: true })
})

test('the run line: badges in front of the task, the old dim #N gone where the try badge replaces it', () => {
  const d = inputOf(feedOf())
  const head = flat(runDetail(run(1, { attempt: 2, max_attempts: 3, priority: 'urgent' }), '', d)[0]!)
  expect(head).toStartWith('⠋  ⚡ URGENT  ↻ try 2/3 you · ')
  expect(head).not.toMatch(/ #2\b/)
  expect(flat(runDetail(run(2, { restarted: true }), '', d)[0]!)).toStartWith('⠋ ↻ restarted you · ')
})

test('waiting is never magenta and never spins: queued, quota, paths, dependency, approval', () => {
  const d = inputOf(feedOf())
  const waiting = [
    run(1, { status: 'queued', phase: 'queued' }),
    run(2, { status: 'waiting_quota', phase: 'waiting_quota' }),
    run(3, { status: 'queued', status_reason: 'waiting_for_paths', waiting_for_paths: { blocking_run_id: '0b1c2d3e-aaaa-4aaa-8aaa-aaaaaaaaaaaa', blocking_pattern: 'src/**' } }),
    run(4, { status: 'queued', status_reason: 'waiting_for_dependency' }),
    run(5, { status: 'awaiting_approval', phase: 'awaiting_approval' }),
  ]
  for (const r of waiting) {
    const lines = runDetail(r, '', d)
    expect(lines[0]!.spans[1]!.text).not.toBe(d.spin)
    expect(colours(lines)).not.toContain('magenta')
  }
  expect(runDetail(run(6), '', d)[0]!.spans[1]).toMatchObject({ text: d.spin, color: 'magenta' })
  for (const status of ['queued', 'waiting_quota', 'awaiting_approval']) {
    expect(colours(queueLines(entry({ status }), NOW))).not.toContain('magenta')
  }
  expect(colours(queueLines(entry({ status: 'queued', status_reason: 'waiting_for_paths',
    waiting_for_paths: { blocking_run_id: '0b1c2d3e-aaaa-4aaa-8aaa-aaaaaaaaaaaa', blocking_pattern: null } }), NOW))).not.toContain('magenta')
})

test('every waiting line says why in plain words; only your approval is red', () => {
  const why = (status: string, status_reason: string | null = null, w: { blocking_run_id: string } | null = null) => waitWhy({ status, status_reason, waiting_for_paths: w })
  expect(why('queued', 'waiting_for_paths', { blocking_run_id: '0b1c2d3e-aaaa' })).toMatchObject({ text: 'waits for files used by run 0b1c2d3e', state: { tone: 'yellow' } })
  expect(why('queued', 'waiting_for_dependency')).toMatchObject({ text: 'waits for another task', state: { tone: 'yellow' } })
  expect(why('queued')).toMatchObject({ text: 'waits for a free place', state: { tone: 'yellow' } })
  expect(why('waiting_for_capacity')).toMatchObject({ text: 'waits for a free place', state: { tone: 'yellow' } })
  expect(why('waiting_quota')).toMatchObject({ text: 'waits for AI quota', state: { tone: 'yellow' } })
  expect(why('awaiting_approval')).toMatchObject({ text: 'waits for your approval', state: { tone: 'red' } })
  expect(why('running')).toBeNull()
  const approval = queueLines(entry({ status: 'awaiting_approval' }), NOW)
  expect(approval[1]!.spans[0]).toMatchObject({ text: '     waits for your approval', color: 'red' })
  const quota = queueLines(entry({ status: 'waiting_quota' }), NOW)
  expect(quota[1]!.spans[0]).toMatchObject({ text: '     waits for AI quota · automatic retry pending', color: 'yellow' })
  const d = inputOf(feedOf())
  expect(texts(runDetail(run(1, { status: 'waiting_quota', phase: 'waiting_quota' }), '', d))).toContain('  waits for AI quota')
})

test('MY REPOS: urgent runs first, and never dropped before normal ones when the rows are short', () => {
  const normal = [1, 2, 3].map(n => run(n, { goal: `normal ${n}` }))
  const urgent = run(9, { goal: 'urgent one', priority: 'urgent' })
  const feed = feedOf({ runs: [...normal, urgent], projects: [project('acme/app', { active_runs: 4 })] })
  const all = texts(runs(inputOf(feed)))
  const at = (s: string) => all.findIndex(l => l.includes(s))
  expect(at('URGENT')).toBeGreaterThan(-1)
  expect(at('URGENT')).toBeLessThan(at('normal 1'))
  for (const rows of [6, 8, 10]) {
    const cut = texts(runs(inputOf(feed), rows))
    expect(cut.some(l => l.includes('URGENT'))).toBe(true)
    expect(cut.some(l => l.includes('urgent one'))).toBe(true)
    expect(cut.length).toBeLessThanOrEqual(rows)
  }
  // the queue keeps the server's order: urgent only gets the badge
  const q = parseQueue({ repos: [{ repo: 'acme/app', more: 0, entries: [entry({ position: 1 }), entry({ position: 2, priority: 'urgent' })] }], more_repos: 0 })
  expect(q.repos[0]!.entries.map(e => e.position)).toEqual([1, 2])
})

test('a narrow pane keeps the badge at the front of the line', () => {
  const d = inputOf(feedOf({ runs: [run(1, { priority: 'urgent', attempt: 2, max_attempts: 3 })] }), { cols: 24 })
  const line = texts(runs(d)).find(l => l.includes('URGENT'))!
  expect(line.trimStart()).toMatch(/^⠋ {2}⚡ URGENT {2}↻ try 2\/3/)
})

test('NO_COLOR: the same words, no colour and no background', () => {
  const r = run(1, { priority: 'urgent', attempt: 2, max_attempts: 3, status: 'waiting_quota', phase: 'waiting_quota' })
  const coloured = texts(runDetail(r, '', inputOf(feedOf())))
  setNoColor('1')
  try {
    expect(texts(runDetail(r, '', inputOf(feedOf())))).toEqual(coloured)
    expect(paint('magenta')).toBeUndefined()
    expect(paintBg(BADGES.urgent.background)).toBeUndefined()
    expect(legendLines(true).length).toBeLessThanOrEqual(8)
  } finally {
    setNoColor(undefined)
  }
  expect(paintBg('orange')).toBeDefined()
})

test('the open legend explains the badges within 8 lines', () => {
  const lines = legendLines(true)
  expect(lines.length).toBeLessThanOrEqual(8)
  const text = lines.join('\n')
  for (const word of ['⚡ URGENT', '↻ try', '↻ restarted', 'magenta', 'yellow', 'cyan', 'green', 'red', 'dim']) expect(text).toContain(word)
})

test('the train line says which urgent PR it waits for when the feed supplies it; malformed ignored', () => {
  const detail = { merge_mode: 'train', batch_max: 5, max_wait_minutes: 10, start_when_idle: false, last: null, current: null, waiting_prs: [3],
    seals_at: null, release_requested: false, held: [], evicted_hour: [], today: { batches: 0, merged: 0, red: 0, median_minutes: null } }
  expect(trainLines({ ...detail, urgent_hold_pr: 42 }, NOW)!.map(l => l.text)).toContain('waits for urgent #42')
  for (const bad of ['42', -1, 1.5, null]) expect(trainLines({ ...detail, urgent_hold_pr: bad }, NOW)!.some(l => l.text.includes('urgent'))).toBe(false)
  expect(trainLines(detail, NOW)!.some(l => l.text.includes('urgent'))).toBe(false)
})

test('a repo and its members never spin while every active run waits; one working run spins again', () => {
  const members = [{ name: 'Edi', role: 'owner', you: true, active_runs: 1 }]
  const head = (over: Record<string, unknown>, active = 1) => runs(inputOf(feedOf({
    runs: [run(1, over)], projects: [project('acme/app', { active_runs: active, members })] }))).slice(1, 3)
  const spin = inputOf(feedOf()).spin
  for (const [status, words] of [['queued', '0 running · 1 queued'], ['waiting_quota', '0 running · 1 waiting for quota'], ['awaiting_approval', '0 running · 1 waiting for approval']] as const) {
    const lines = head({ status, phase: status })
    expect(colours(lines)).not.toContain('magenta')
    expect(texts(lines).join('')).not.toContain(spin)
    expect(texts(lines)[0]).toContain(words)
  }
  expect(colours(head({}))).toContain('magenta')
  // a run the feed does not list may be working or not: nothing is claimed
  const unknown = head({ status: 'queued', phase: 'queued' }, 2)
  expect(texts(unknown)[0]).toContain('2 unfinished · status not reported')
  expect(texts(unknown).join('')).not.toContain(spin)
})

test('MY REPOS: an urgent run in a later repo comes first and survives the shortest pane', () => {
  const feed = feedOf({ runs: [run(1, { goal: 'normal' }), run(2, { repo: 'acme/zeta', priority: 'urgent' })],
    projects: [project('acme/app', { active_runs: 1 }), project('acme/zeta', { active_runs: 1 })] })
  const all = texts(runs(inputOf(feed)))
  expect(all.findIndex(l => l.includes('URGENT'))).toBeLessThan(all.findIndex(l => l.includes('acme/app')))
  for (const rows of [3, 4, 5]) expect(texts(runs(inputOf(feed), rows))[1]).toContain('acme/zeta')
  const loose = feedOf({ runs: [run(1), run(2, { repo: 'acme/zeta', priority: 'urgent' })], projects: [project('acme/app', { active_runs: 1 })] })
  expect(texts(runs(inputOf(loose), 3)).join()).toContain('acme/zeta')
  expect(texts(runs(inputOf(loose), 3)).join()).not.toContain('acme/app')
})
