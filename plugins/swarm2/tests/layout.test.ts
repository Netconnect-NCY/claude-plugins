import { expect, test } from 'claude-code/testing'
import { layoutPane } from '../hooks/pane/layout'
import { flat, rowsOf } from '../hooks/pane/line'
import { setNoColor } from '../hooks/pane/legend'
import { account, attention, deployment, feedOf, inputOf, iso, project, run, texts } from './support/pane-fixtures'

const busy = () => feedOf({
  accounts: Array.from({ length: 5 }, (_, i) => account(i + 1)),
  projects: Array.from({ length: 6 }, (_, i) => project(`acme/repo${i}`, { active_runs: i < 2 ? 1 : 0, path_conflict_mode: 'wait' })),
  runs: [run(1, { repo: 'acme/repo0' }), run(2, { repo: 'acme/repo1' }),
    run(3, { repo: 'acme/repo0', status: 'succeeded', phase: 'done', merge_status: 'merged', pr_url: 'https://github.com/acme/repo0/pull/3' })],
  attention: Array.from({ length: 4 }, (_, i) => attention(i + 1)),
  deployments: Array.from({ length: 6 }, (_, i) => deployment(i + 1)),
  checkedAt: iso(2),
})

const rowsUsed = (d: ReturnType<typeof inputOf>) => layoutPane(d).reduce((n, l) => n + rowsOf(l, d.cols), 0)

test('layout at bodyRows 24: within the budget, header first, NEEDS YOU whole, the footer pinned last', () => {
  const d = inputOf(busy(), { rows: 24 })
  const lines = layoutPane(d)
  const shown = texts(lines)
  expect(rowsUsed(d)).toBeLessThanOrEqual(24)
  expect(shown[0]).toMatch(/^● PROD · 4 need you/)
  expect(shown.filter(l => l.startsWith('! acme/app change'))).toHaveLength(4)
  expect(shown.some(l => /^\+\d+ more/.test(l.trim()))).toBe(true)
  expect(shown.at(-1)).toMatch(/^updated .* · plugin v0\.6\.4  ▸ legend$/)
  expect(shown.at(-2)).toMatch(/plan_only/)
  expect(shown.join('\n')).toMatch(/conflict wait/)
})

test('layout: the plans section sits after the runs and stays within the budget', () => {
  const feed = feedOf({
    runs: [run(1)],
    tasks: [{ id: 't1', title: 'plan', state: 'plan_ready', state_reason: null, auto_start_at: null }],
  })
  const d = inputOf(feed, { rows: 24 })
  const shown = texts(layoutPane(d))
  expect(rowsUsed(d)).toBeLessThanOrEqual(24)
  expect(shown.findIndex(l => l.includes('plan ready: accept'))).toBeGreaterThan(shown.findIndex(l => l.includes('acme/app')))
})

test('layout at bodyRows 60: every section in full, no +N more, sections apart by a blank row', () => {
  const d = inputOf(busy(), { rows: 60 })
  const shown = texts(layoutPane(d))
  expect(rowsUsed(d)).toBeLessThanOrEqual(60)
  expect(shown).toContain('MY ACCOUNTS')
  expect(shown.some(l => l.startsWith('MY REPOS'))).toBe(true)
  expect(shown.filter(l => /^\s*\+\d+ more/.test(l))).toEqual([])
  expect(shown.filter(l => l.trim() === '').length).toBeGreaterThan(0)
  expect(shown.at(-1)).toMatch(/▸ legend$/)
})

test('layout: NEEDS YOU is never cut, even when it alone is taller than the pane', () => {
  const many = feedOf({ attention: Array.from({ length: 30 }, (_, i) => attention(i + 1)) })
  const shown = texts(layoutPane(inputOf(many, { rows: 10 })))
  expect(shown.filter(l => l.startsWith('! acme/app change'))).toHaveLength(30)
  expect(shown.at(-1)).toMatch(/▸ legend$/)
})

test('layout: a stale feed marks the header, a fresh one does not', () => {
  expect(flat(layoutPane(inputOf(feedOf({ checkedAt: iso(120) }), { rows: 24 }))[0]!)).toMatch(/⚠ stale 2m$/)
  expect(flat(layoutPane(inputOf(feedOf({ checkedAt: iso(5) }), { rows: 24 }))[0]!)).not.toMatch(/stale/)
})

test('layout: no line of a narrow pane ends in half a link', () => {
  const d = inputOf(busy(), { rows: 60, cols: 36 })
  for (const l of texts(layoutPane(d))) expect(l).not.toMatch(/(^|\s)https?:\/\/\S*…$/)
})

test('layout: NO_COLOR keeps the text and drops the colours of the legend', () => {
  setNoColor('1')
  try {
    const shown = texts(layoutPane(inputOf(busy(), { rows: 60, legendOpen: true })))
    expect(shown.join('\n')).toMatch(/NO_COLOR is set/)
  } finally {
    setNoColor(undefined)
  }
})

for (const rows of [10, 24, 60]) {
  test(`layout full mode at bodyRows ${rows}: every section whole in priority order, no +N more, footer last`, () => {
    const d = inputOf(busy(), { rows, mode: 'full' })
    const shown = texts(layoutPane(d))
    expect(shown.filter(l => /^\s*\+\d+ more/.test(l))).toEqual([])
    const repos = shown.findIndex(l => l.startsWith('MY REPOS'))
    const accounts = shown.indexOf('MY ACCOUNTS')
    expect(repos).toBeGreaterThan(0)
    expect(accounts).toBeGreaterThan(repos)
    expect(shown.filter(l => l.startsWith('! acme/app change'))).toHaveLength(4)
    expect(shown.at(-1)).toMatch(/▸ legend$/)
    // the row count does not cut anything: only the blank gaps differ
    expect(shown.filter(l => l.trim() !== '')).toEqual(texts(layoutPane(inputOf(busy(), { rows: 3, mode: 'full' }))).filter(l => l.trim() !== ''))
  })
}

test('layout compact: omitted sections are named', () => {
  const shown = texts(layoutPane(inputOf(busy(), { rows: 14, mode: 'compact' })))
  const line = shown.find(l => /^\+\d+ more sections?: /.test(l))
  expect(line).toBeDefined()
})

test('layout: the mode toggle is on the omitted-sections line in compact and before the footer in full', () => {
  const compact = layoutPane(inputOf(busy(), { rows: 14, mode: 'compact' }))
  const more = compact.find(l => l.button?.toggle.kind === 'mode')
  expect(more && flat(more)).toMatch(/^\+\d+ more sections?: .*▾ show all$/)
  const full = layoutPane(inputOf(busy(), { rows: 24, mode: 'full' }))
  const i = full.findIndex(l => l.button?.toggle.kind === 'mode')
  expect(flat(full[i]!)).toBe('▴ fit to pane')
  expect(full[i + 1]!.button?.toggle).not.toEqual({ kind: 'mode' })
})
