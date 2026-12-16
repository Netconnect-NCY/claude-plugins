import { expect, test } from 'claude-code/testing'
import type { PlanTask } from '../types'
import { footer, settingsFooterLine } from '../hooks/pane/footer'
import { header, rollUp } from '../hooks/pane/header'
import { layoutPane } from '../hooks/pane/layout'
import { flat, rowsOf } from '../hooks/pane/line'
import { accounts } from '../hooks/pane/sections/accounts'
import { ci } from '../hooks/pane/sections/ci'
import { deployingPinned } from '../hooks/pane/sections/deploying'
import { capacity, messages, others, speed } from '../hooks/pane/sections/more'
import { needsYou } from '../hooks/pane/sections/needs-you'
import { plans } from '../hooks/pane/sections/plans'
import { queue } from '../hooks/pane/sections/queue'
import { runs } from '../hooks/pane/sections/runs'
import { ship } from '../hooks/pane/sections/ship'
import { NOW, account, attention, deployment, feedOf, inputOf, iso, project, run, texts } from './support/pane-fixtures'

const last = (lines: readonly { spans: { text: string }[] }[]) => lines.at(-1)!.spans.map(s => s.text).join('')
const MORE = /^\s*(partial )?\+\d+ more/

const topBlocker = {
  id: 'b1', kind: 'pr_blocked', repo: 'acme/app', reason: 'CI red on main', since: iso(3600), age_seconds: 3600, responsible_role: 'owner',
  action: { label: 'Open', url: 'https://swarm2.example/me/blockers/b1' },
}

test('needs-you is never cut: every item is drawn whatever the budget, the blocker first', () => {
  const d = inputOf(feedOf({ attention: Array.from({ length: 12 }, (_, i) => attention(i + 1)) }), { blocker: topBlocker })
  for (const rows of [Infinity, 24, 3, 1, 0]) {
    const lines = texts(needsYou(d, rows))
    expect(lines.filter(l => l.startsWith('! acme/app change'))).toHaveLength(12)
    expect(lines[0]).toBe('TOP BLOCKER')
    expect(lines).toContain('NEEDS YOU')
    expect(lines.some(l => MORE.test(l))).toBe(false)
  }
  expect(needsYou(inputOf(feedOf()), 5)).toEqual([])
})

test('needs-you keeps an item\'s link whole: the line wraps instead of being cut', () => {
  const url = 'https://swarm2.example/me/approvals/0123456789abcdef0123456789abcdef'
  const lines = needsYou(inputOf(feedOf({ attention: [attention(1, { url })] }), { cols: 30 }))
  const item = lines.find(l => flat(l).startsWith('! acme/app'))!
  expect(item.wrap).toBe(true)
  expect(flat(item).endsWith(url)).toBe(true)
})

test('accounts: in full when they fit, one line each when short, then cut with +N more within the budget', () => {
  const d = inputOf(feedOf({ accounts: Array.from({ length: 6 }, (_, i) => account(i + 1)) }))
  const full = texts(accounts(d))
  expect(full[0]).toBe('MY ACCOUNTS')
  expect(full).toHaveLength(1 + 6 * 2 + 2)
  expect(full.filter(l => /5h .* 34%/.test(l))).toHaveLength(6)
  const compact = accounts(d, 9)
  expect(compact.length).toBeLessThanOrEqual(9)
  expect(texts(compact).join('\n')).toMatch(/Claude 1 · 5h 34% · 7d 61%/)
  const cut = accounts(d, 4)
  expect(cut.length).toBeLessThanOrEqual(4)
  expect(last(cut)).toMatch(MORE)
  expect(cut.map(l => rowsOf(l, 80)).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(4)
})

test('accounts: the pool has its own heading and a third of a short budget; an unhealthy account says why', () => {
  const pool = Array.from({ length: 4 }, (_, i) => account(10 + i, { owner: `pool · dana${i}` }))
  const d = inputOf(feedOf({ pool: { enabled: true }, accounts: [account(1, { health: 'invalid', last_error: 'token revoked', health_since: iso(7200), attention: true }), ...pool] }))
  const full = texts(accounts(d))
  expect(full).toContain('ORG POOL — ON 4 accounts')
  expect(full.join('\n')).toMatch(/↯ token revoked since 2h00 — replace the credential to repair/)
  const short = texts(accounts(d, 9))
  expect(short.length).toBeLessThanOrEqual(9)
  expect(short.some(l => l.startsWith('ORG POOL'))).toBe(true)
})

test('runs: idle repos and old finished runs go first when the budget is short, running work stays', () => {
  const repos = Array.from({ length: 8 }, (_, i) => project(`acme/repo${i}`, { active_runs: i === 7 ? 1 : 0 }))
  const d = inputOf(feedOf({ projects: repos, runs: [run(1, { repo: 'acme/repo7', phase: 'verifying' }), run(2, { repo: 'acme/repo7', status: 'succeeded', phase: 'done', merge_status: 'merged' })] }))
  const natural = texts(runs(d))
  expect(natural[0]).toMatch(/^MY REPOS 8 repos · 1 running/)
  expect(natural.join('\n')).toMatch(/acme\/repo0/)
  const cut = runs(d, 6)
  expect(cut.length).toBeLessThanOrEqual(6)
  const shown = texts(cut).join('\n')
  expect(shown).toMatch(/acme\/repo7 owner · 1 running/)
  expect(shown).toMatch(/you · \[#{4}/)
  expect(shown).not.toMatch(/acme\/repo0/)
  expect(last(cut)).toMatch(MORE)
})

test('runs: the settings of a repo fold and unfold as before', () => {
  const p = project('acme/app', { settings: [{ key: 'auto_pr', label: 'Auto PR', value: true, default: false, source: 'project', how_to_change: 'swarm_settings_set' }] })
  const folded = texts(runs(inputOf(feedOf({ projects: [p] }))))
  expect(folded.join('\n')).toMatch(/▸ Settings \(1\)/)
  expect(folded.join('\n')).not.toMatch(/Auto PR/)
  const open = texts(runs(inputOf(feedOf({ projects: [p] }), { opened: new Set(['acme/app']) })))
  expect(open.join('\n')).toMatch(/▾ Settings \(1\)/)
  expect(open.join('\n')).toMatch(/Auto PR: on · swarm_settings_set/)
})

test('runs: a finished run ending in a link never leaves half of it when the pane is narrow', () => {
  const url = 'https://github.com/acme/app/pull/1234567890'
  const d = inputOf(feedOf({ runs: [run(1, { status: 'succeeded', phase: 'done', merge_status: 'pending', pr_url: url })] }), { cols: 40 })
  const finished = texts(runs(d)).find(l => l.includes('✓ acme/app'))!
  expect(finished).toBeDefined()
  expect(finished).not.toMatch(/https?:\/\/\S*…?$/)
})

const queueEntry = (n: number) => ({
  position: n, run_id: `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, title: `task ${n}`, status: 'queued', status_reason: null, requester: 'Edi',
  mine: false, provider: null, model: null, effort: null, waiting_for_paths: null, retry_at: null, since: iso(300),
})

test('queue: each repo its heading and entries; a short budget cuts entries and repos with +N more', () => {
  const repo = (name: string, n: number) => ({ repo: name, more: 0, entries: Array.from({ length: n }, (_, i) => queueEntry(i + 1)) })
  const d = inputOf(feedOf({ queue: { repos: [repo('acme/a', 4), repo('acme/b', 4), repo('acme/c', 4)], more_repos: 1 } }))
  const natural = texts(queue(d))
  expect(natural.filter(l => / queue$/.test(l))).toHaveLength(3)
  expect(natural.at(-1)).toBe('partial +1 more repo')
  const cut = queue(d, 8)
  expect(cut.map(l => rowsOf(l, 80)).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(8)
  expect(texts(cut).some(l => MORE.test(l))).toBe(true)
  expect(texts(cut).join('\n')).toMatch(/acme\/a queue/)
  expect(queue(inputOf(feedOf()), 8)).toEqual([])
})

const planTask = (n: number, over: Partial<PlanTask> = {}): PlanTask => ({
  id: `t${n}`, title: `plan ${n}`, state: 'running', state_reason: null, auto_start_at: null, steps_done: 0, steps_total: 3, ...over,
})

test('plans: each state in words, the human-blocked first, then the planning, then the running', () => {
  const d = inputOf(feedOf({ tasks: [
    planTask(1, { state: 'running', steps_done: 1, steps_total: 4 }),
    planTask(2, { state: 'planning', state_reason: 'queued behind 3 planners' }),
    planTask(3, { state: 'plan_ready', auto_start_at: iso(-3600) }),
    planTask(4, { state: 'awaiting_owner' }),
    planTask(5, { state: 'awaiting_confirmation' }),
    planTask(6, { state: 'planning', state_reason: 'planner working' }),
  ] }))
  const lines = texts(plans(d))
  expect(lines).toHaveLength(6)
  expect(lines[0]).toMatch(/^ {2}plan ready: starts at \d\d:\d\d or accept · “plan 3”$/)
  expect(lines[1]).toBe('  waiting for owner approval · “plan 4”')
  expect(lines[2]).toBe('  needs your answer · “plan 5”')
  expect(lines[3]).toBe('  planning: waiting for a planner slot · “plan 2”')
  expect(lines[4]).toBe('  planning: planner running · “plan 6”')
  expect(lines[5]).toBe('  running: block 2/4 · “plan 1”')
})

test('plans: a plan ready without auto_start_at waits for the accept; input_required is a question', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { state: 'plan_ready' }), planTask(2, { state: 'running', state_reason: 'input_required' })] }))
  expect(texts(plans(d))).toEqual(['  plan ready: accept · “plan 1”', '  needs your answer · “plan 2”'])
})

test('plans: more than six collapse to one count line; a short budget keeps what fits with +N more', () => {
  const many = Array.from({ length: 7 }, (_, i) => planTask(i + 1, { state: i < 2 ? 'plan_ready' : i < 4 ? 'planning' : 'running' }))
  const d = inputOf(feedOf({ tasks: many }))
  expect(texts(plans(d))).toEqual(['7 plans · 2 planning · 2 waiting for you'])
  const six = inputOf(feedOf({ tasks: many.slice(0, 6) }))
  expect(texts(plans(six))).toHaveLength(6)
  const cut = texts(plans(six, 3))
  expect(cut).toHaveLength(3)
  expect(cut.at(-1)).toMatch(MORE)
  expect(plans(six, 0)).toEqual([])
  expect(plans(inputOf(feedOf()))).toEqual([])
})

const ciOverview = {
  scope: 'org',
  verifier: {
    pod_slots: { used: 18, limit: 24 }, shard_pods: { running: 16, starting: 0 }, max_shards: 16, procs_per_shard_default: 8, policies: [],
    queued: 1, running: 3, hidden: 0, more: 0,
    jobs: Array.from({ length: 3 }, (_, i) => ({ repo: `acme/svc${i}`, ref: 'main', pr_number: null, head: `a1b2c3${i}`, suite: 'full', state: 'running',
      queued_at: iso(200), started_at: iso(100), wants_shards: 8, shards_total: 8, shards_done: 3, shards_failed: 0, shards_running: 5, slowest_shard_s: 40,
      url: 'https://swarm2.example/me/projects/p/timings', resources: null })),
    last_24h: { window_hours: 24, runs: 37, passed: 33, failed: 3, cancelled: 1, pass_rate: 0.91, wall_p50_s: 190, wall_p90_s: 320, avg_shard_s: 90,
      cpu: { known_shards: 0, run_cpu_s_avg: null, run_cpu_s_max: null, shard_cpu_s_avg: null, shard_cpu_s_max: null, throttled_pct: null } },
  },
  github: { controls_runners: false, runner_queue: 'not_polled', queued: 2, running: 0, more: 4,
    jobs: [{ repo: 'acme/app', ref: 'main', pr_number: 12, head: 'abcdef1', suite: 'full', state: 'queued', queued_at: iso(720), started_at: null, checked_at: null,
      url: 'https://github.com/acme/app/actions/runs/123456789' }] },
  resources: null,
}

test('ci: folds to its two summary lines; unfolded it is cut to the budget with +N more', () => {
  const feed = feedOf({ ci_overview: ciOverview as never })
  const open = ci(inputOf(feed))
  expect(open[0]!.button?.toggle).toEqual({ kind: 'ci' })
  expect(flat(open[0]!)).toMatch(/^▾ CI · Swarm2 pods 18\/24 slots/)
  expect(texts(open).filter(l => /\bsvc\d/.test(l))).toHaveLength(3)
  const folded = ci(inputOf(feed, { ciFolded: true }))
  expect(folded).toHaveLength(2)
  expect(flat(folded[0]!)).toMatch(/^▸ CI/)
  const cut = ci(inputOf(feed), 5)
  expect(cut.length).toBeLessThanOrEqual(5)
  expect(texts(cut).some(l => MORE.test(l))).toBe(true)
  expect(texts(cut).some(l => l.startsWith('GitHub CI'))).toBe(true)
  expect(ci(inputOf(feedOf()))).toEqual([])
})

test('ship: summary and one row per change, the rest as +N more counting those the section already left out', () => {
  const d = inputOf(feedOf({ deployments: Array.from({ length: 14 }, (_, i) => deployment(i + 1)) }))
  const natural = texts(ship(d))
  expect(natural[0]).toMatch(/^DELIVERY · 24 h: 14 live/)
  expect(natural.at(-1)).toBe('+4 more')
  const cut = ship(d, 6)
  expect(cut.length).toBeLessThanOrEqual(6)
  expect(last(cut)).toMatch(MORE)
  expect(texts(cut)[0]).toMatch(/^DELIVERY/)
  expect(ship(inputOf(feedOf()))).toEqual([])
})

const moving = (n: number, over: Record<string, unknown> = {}) =>
  deployment(n, { status: 'deploying', phase: 'deploying', finished_at: null, started_at: iso(180), repo: 'acme/app', ...over })

test('deploying now: moving deploys and recent finished ones are pinned, capped to two of each with +N more', () => {
  expect(deployingPinned(inputOf(feedOf()))).toEqual([])
  expect(deployingPinned(inputOf(feedOf({ deployments: [deployment(1, { finished_at: iso(601) })] })))).toEqual([])
  const one = deployingPinned(inputOf(feedOf({ deployments: [moving(1)] })))
  expect(texts(one)).toEqual(['DEPLOYING NOW', 'app #1 → prod rolling out 3m'])
  const many = texts(deployingPinned(inputOf(feedOf({ deployments: [moving(1), moving(2), moving(3)] }))))
  expect(many).toEqual(['DEPLOYING NOW', 'app #1 → prod rolling out 3m', 'app #2 → prod rolling out 3m', '+1 more'])
  const finished = texts(deployingPinned(inputOf(feedOf({ deployments: [1, 2, 3].map(n => deployment(n, { finished_at: iso(60) })) }))))
  expect(finished).toEqual(['RECENTLY DEPLOYED', 'app #1 → prod ok 1m ago', 'app #2 → prod ok 1m ago', '+1 more'])
  const failed = deployingPinned(inputOf(feedOf({ deployments: [deployment(5, { status: 'failed', phase: 'failed', finished_at: iso(120) })] })))
  expect(failed[1]!.spans[0]!.color).toBe('red')
})

test('deploying now: the pinned lines stay above NEEDS YOU and are not cut by a short pane', () => {
  const d = inputOf(feedOf({ deployments: [moving(1)], attention: Array.from({ length: 12 }, (_, i) => attention(i + 1)) }), { rows: 8 })
  const lines = texts(layoutPane(d))
  expect(lines.indexOf('DEPLOYING NOW')).toBeGreaterThan(-1)
  expect(lines.indexOf('DEPLOYING NOW')).toBeLessThan(lines.indexOf('NEEDS YOU'))
  expect(lines).toContain('app #1 → prod rolling out 3m')
  expect(lines.filter(l => l.startsWith('! acme/app change'))).toHaveLength(12)
})

test('the smaller sections are cut with +N more and draw nothing without data', () => {
  const messageOf = (id: number) => ({ id, repo: 'acme/app', from: 'dana@example.com', from_run_id: null, body: `hello ${id}`, created_at: iso(60 * id) })
  const feed = feedOf({
    others: Array.from({ length: 5 }, (_, i) => ({ name: `Dana ${i}`, active_runs: i + 1, models: { 'claude-opus-5-5': 1 } })),
    messages: Array.from({ length: 9 }, (_, i) => messageOf(i + 1)),
    capacity: { org_active: 3, org_limit: 3, queued: 1, pods: 3, today: [{ name: 'you', tokens: 1000, cost_usd: 3.1 }], models: [] } as never,
  })
  const d = inputOf(feed)
  expect(texts(others(d, 4)).length).toBeLessThanOrEqual(4)
  expect(last(others(d, 4))).toMatch(MORE)
  expect(texts(messages(d)).at(0)).toBe('MESSAGES 9 in 24 h')
  expect(messages(d, 4).length).toBeLessThanOrEqual(4)
  expect(last(messages(d, 4))).toMatch(MORE)
  expect(texts(capacity(d))[1]).toBe('org 3/3 running · 1 queued · 3 pods')
  expect(capacity(d, 2).length).toBeLessThanOrEqual(2)
  expect(last(capacity(d, 2))).toMatch(MORE)
  expect([others, messages, capacity, speed].map(f => f(inputOf(feedOf()), 5))).toEqual([[], [], [], []])
})

test('header: the roll-up of what needs you and what runs, and a stale marker once the feed is older than 30 s', () => {
  const feed = feedOf({ runs: [run(1), run(2, { status: 'waiting_quota', phase: 'waiting_quota' })], attention: [attention(1), attention(2)], checkedAt: iso(2) })
  const fresh = header(inputOf(feed))
  expect(flat(fresh[0]!)).toBe('● PROD · 2 need you · 1 running · 1 waiting for quota')
  expect(rollUp(inputOf(feedOf()))).toEqual([])
  expect(flat(header(inputOf(feedOf()))[0]!)).toBe('● PROD · idle')
  const stale = header(inputOf({ ...feed, checkedAt: iso(95) }))
  expect(flat(stale[0]!)).toBe('● PROD · 2 need you · 1 running · 1 waiting for quota · ⚠ stale 1m')
  expect(flat(header(inputOf({ ...feed, checkedAt: iso(29) }))[0]!)).not.toMatch(/stale/)
  expect(flat(header(inputOf(feedOf({ checkedAt: null })))[0]!)).not.toMatch(/stale/)
  const warned = texts(header(inputOf(feedOf({ error: 'Swarm2 unreachable' }), { local: true })))
  expect(warned).toHaveLength(3)
  expect(warned[1]).toMatch(/^⚠ local edits ON/)
  expect(warned[2]).toBe('Swarm2 unreachable')
})

test('footer: the settings of each active repo, then updated, plugin version and the legend toggle', () => {
  const projects = [
    project('acme/app', { active_runs: 1, path_conflict_mode: 'wait', autopilot: true, plan_only: true, train: { line: 'train', waiting: 0, held: false },
      settings: [{ key: 'auto_merge', label: 'Auto merge', value: true, default: false, source: 'project', how_to_change: '' }] }),
    project('acme/idle'),
  ]
  const d = inputOf(feedOf({ projects, runs: [run(1)], checkedAt: new Date(2026, 11, 10, 9, 41).toISOString() }), { pollNote: ' · last try: timeout after 20s' })
  const lines = footer(d)
  expect(flat(lines[0]!)).toBe('acme/app · conflict wait · autopilot on · auto-merge on · merge train · plan_only on')
  expect(lines).toHaveLength(2)
  expect(flat(lines[1]!)).toBe('updated 09:41 · last try: timeout after 20s · plugin v0.6.4  ▸ legend')
  expect(lines[1]!.button?.toggle).toEqual({ kind: 'legend' })
  // older server: no fields; a quiet pane lists every repo
  const old = footer(inputOf(feedOf({ projects: [project('acme/idle')] })))
  expect(flat(old[0]!)).toBe('acme/idle · conflict auto · autopilot off · auto-merge ? · merge per_pr · plan_only off')
  expect(flat(settingsFooterLine(project('acme/x', { settings: [{ key: 'path_conflict_mode', label: 'x', value: 'parallel_rebase', default: 'auto', source: 'project', how_to_change: '' }] }))))
    .toMatch(/conflict parallel_rebase/)
  const longName = flat(settingsFooterLine(project(`acme/${'very-long-service-name-'.repeat(3)}`)))
  expect(longName.split(' · ')[0]!.length).toBeLessThanOrEqual(28)
  expect(longName).toMatch(/^acme\/.*…/)
})

test('footer: three repos at most, the rest counted; the open legend adds its lines', () => {
  const d = inputOf(feedOf({ projects: Array.from({ length: 5 }, (_, i) => project(`acme/r${i}`, { active_runs: 1 })) }), { legendOpen: true })
  const lines = texts(footer(d))
  expect(lines.filter(l => l.includes('plan_only'))).toHaveLength(3)
  expect(lines).toContain('+2 more')
  expect(lines.some(l => l.includes('▾ legend'))).toBe(true)
  expect(lines.join('\n')).toMatch(/env badge: PROD default/)
})

test('time stays the injected clock', () => {
  expect(NOW).toBe(Date.parse('2026-12-10T12:00:00Z'))
})
