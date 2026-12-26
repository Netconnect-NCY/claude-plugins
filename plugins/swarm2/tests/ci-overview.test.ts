import { expect, test } from 'claude-code/testing'

import { ciGithubJobText, ciGithubStagesText, ciGithubText, ciHeaderText, ciJobResourcesText, ciJobText, ciResourcesText, ciStatsText, clusterCpuPressure, cpu, gib, parseCiOverview, type CiGithubJob } from '../hooks/ci-overview'
import { flat } from '../hooks/pane/line'
import { ci } from '../hooks/pane/sections/ci'
import { feedOf, inputOf, iso, texts } from './support/pane-fixtures'

const NOW = Date.parse('2026-11-29T12:00:00.000Z')
const ago = (s: number) => new Date(NOW - s * 1000).toISOString()
const GiB = 2 ** 30
const totals = (over: Record<string, unknown> = {}) => ({ pods: 1, cpu_cores: 1, memory_bytes: GiB, cpu_requests: 1, cpu_limits: 2, memory_requests: GiB,
  memory_limits: 2 * GiB, ...over })
const stats = { window_hours: 24 as const, runs: 37, passed: 33, failed: 3, cancelled: 1, pass_rate: 0.9167, wall_p50_s: 190, wall_p90_s: 320, avg_shard_s: 90,
  cpu: { known_shards: 400, run_cpu_s_avg: 1200.4, run_cpu_s_max: 2000, shard_cpu_s_avg: 75, shard_cpu_s_max: 120, throttled_pct: 0.4 } }
const running = { repo: 'Netconnect-NCY/swarm2-mcp', ref: 'feat/x', pr_number: 561, head: 'a1b2c3d', suite: 'full', state: 'running',
  queued_at: ago(200), started_at: ago(100), wants_shards: 16, shards_total: 16, shards_done: 12, shards_failed: 1, shards_running: 4,
  slowest_shard_s: 92, url: 'https://swarm2.example/me/projects/p/timings?run=r',
  resources: { pods: 16, cpu_cores: 38, memory_bytes: 22 * GiB, max_pod_memory_bytes: 2.5 * GiB, peak_cpu_cores: 41, peak_memory_bytes: 24 * GiB,
    peak_pod_memory_bytes: 3.1 * GiB, cpu_limits: 256, memory_limits: 128 * GiB, reported_shards: 12, cpu_seconds: 1000, throttled_seconds: 4 } }
const queued = { ...running, repo: 'acme/odoo-migration', ref: 'main', pr_number: null, head: '9f8e7d6', state: 'queued', started_at: null,
  wants_shards: 8, shards_total: null, shards_done: null, shards_failed: null, shards_running: 0, slowest_shard_s: null, queued_at: ago(40), resources: null }
const overview = (over: Record<string, unknown> = {}) => ({
  scope: 'org',
  verifier: { pod_slots: { used: 24, limit: 24 }, shard_pods: { running: 16, starting: 0 }, max_shards: 16, procs_per_shard_default: 8,
    policies: [{ repo: 'Netconnect-NCY/swarm2-mcp', policy_shards: 16, effective_shards: 16, procs_per_shard: null }],
    queued: 1, running: 1, hidden: 0, jobs: [running, queued], more: 0, last_24h: stats },
  github: { controls_runners: false, runner_queue: 'not_polled', queued: 1, running: 0,
    jobs: [{ repo: 'acme/app', ref: 'main', pr_number: 12, head: 'abcdef1', suite: 'full', state: 'queued', queued_at: ago(720), started_at: null,
      checked_at: ago(30), url: 'https://github.com/acme/app/actions/runs/1' }], more: 0 },
  resources: { sampled_at: ago(10), live_usage: 'ok',
    swarm2: { total: totals({ pods: 30, cpu_cores: 46.21, memory_bytes: 61 * GiB, cpu_limits: 212, memory_limits: 200 * GiB }),
      api_and_services: totals(), run_pods: totals(), shard_pods: totals() },
    org: null, cluster: { status: 'ok', cpu_cores: 208, memory_bytes: 920 * GiB, nodes: 3 } },
  ...over,
})

test('the header, job, 24 h, GitHub and resources lines read like the owner sketch', () => {
  const ov = parseCiOverview(overview())!
  expect(ciHeaderText(ov)).toBe('Swarm2 pods 24/24 slots · 16 shard pods running · 8 procs/shard · max 16 shards')
  expect(ciJobText(ov.verifier.jobs[0]!, ov, NOW)).toBe('swarm2-mcp #561 a1b2c3d  12/16 shards ✓11 ✗1  1m40s (slowest 1m32s)')
  expect(ciJobText(ov.verifier.jobs[1]!, ov, NOW)).toBe('odoo-migration main 9f8e7d6  queued 40s (wants 8 shard pods · 0 slots free)')
  expect(ciJobResourcesText(ov.verifier.jobs[0]!.resources)).toBe('16 pods · 38 CPU · 22 GiB now · peak 41 CPU · peak pod 3.1 GiB · 12 shards used 1000 CPU-s (0.4% throttled)')
  expect(ciStatsText(ov.verifier.last_24h)).toBe('24h: 37 runs · p50 3m10s · p90 5m20s · 92% pass · shard avg 1m30s · CPU/run avg 1200 s, max 2000 s · CPU/shard avg 75 s, max 120 s')
  expect(ciGithubText(ov, NOW)).toBe('GitHub CI (dispatched by Swarm2; runners not controlled): 1 queued 12m · 0 running')
  expect(ciGithubJobText(ov.github.jobs[0]!, NOW)).toBe('app #12 abcdef1 queued 12m') // a read under five minutes old shows nothing
  expect(ciResourcesText(ov)).toBe('Resources · Swarm2 pods: 46.2 CPU · 61 GiB (limits 212 CPU · 200 GiB) · cluster 208 CPU · 920 GiB · CI throttling 0.4%')
})

test('procs per shard: one agreed value, else the default marked as such', () => {
  const policies = (procs: (number | null)[]) => parseCiOverview(overview({ verifier: { ...overview().verifier,
    policies: procs.map((p, i) => ({ repo: `a/${i}`, policy_shards: 4, effective_shards: 4, procs_per_shard: p })) } }))!
  expect(ciHeaderText(policies([6, 6]))).toContain('6 procs/shard ·')
  expect(ciHeaderText(policies([6, null]))).toContain('8 procs/shard (default)')
  expect(ciHeaderText(policies([null]))).toContain('8 procs/shard ·')
  expect(ciHeaderText(policies([]))).toContain('8 procs/shard (default)')
})

test('without RBAC for metrics or nodes the pane says so; an org admin sees the organisation pods; a member only the throttling', () => {
  const blind = parseCiOverview(overview({ resources: { sampled_at: ago(5), live_usage: 'forbidden', org: null,
    swarm2: { ...overview().resources.swarm2, total: totals({ pods: 30, cpu_cores: null, memory_bytes: null, cpu_limits: 212, memory_limits: 200 * GiB }) },
    cluster: { status: 'forbidden', cpu_cores: null, memory_bytes: null, nodes: null } } }))!
  expect(ciResourcesText(blind)).toBe('Resources · Swarm2 pods: limits 212 CPU · 200 GiB · cluster no RBAC access · live usage no RBAC access · CI throttling 0.4%')
  const org = parseCiOverview(overview({ resources: { sampled_at: ago(5), live_usage: 'ok', swarm2: null, cluster: null,
    org: { run_pods: totals({ pods: 2, cpu_cores: 3, memory_bytes: 4 * GiB, cpu_limits: 16, memory_limits: 16 * GiB }),
      shard_pods: totals({ pods: 16, cpu_cores: 38, memory_bytes: 22 * GiB, cpu_limits: 256, memory_limits: 128 * GiB }) } } }))!
  expect(ciResourcesText(org)).toBe('Resources · org CI/run pods: 41 CPU · 26 GiB (limits 272 CPU · 144 GiB) · CI throttling 0.4%')
  const member = parseCiOverview(overview({ resources: null }))!
  expect(ciResourcesText(member)).toBe('Resources · CI throttling 0.4%')
  expect(ciJobResourcesText({ ...running.resources, pods: 3, cpu_cores: null, memory_bytes: null, peak_cpu_cores: null, peak_pod_memory_bytes: null,
    max_pod_memory_bytes: null, cpu_limits: 48, memory_limits: 24 * GiB, cpu_seconds: null, reported_shards: 0 })).toBe('3 pods · limits 48 CPU · 24 GiB')
})

test('an older server, a malformed value or a malformed job: nothing, or the rest without it', () => {
  expect(parseCiOverview(undefined)).toBeNull()
  expect(parseCiOverview({ verifier: {} })).toBeNull()
  const ov = parseCiOverview(overview({ verifier: { ...overview().verifier, jobs: [running, { ...queued, head: 'not-hex' }, { state: 'warp' }] } }))!
  expect(ov.verifier.jobs).toHaveLength(1)
  // GitHub runner control can never be claimed by a server value.
  expect(parseCiOverview(overview({ github: { ...overview().github, controls_runners: true } }))!.github.controls_runners).toBe(false)
  // Inconsistent shard counts are dropped as a set.
  const bad = parseCiOverview(overview({ verifier: { ...overview().verifier, jobs: [{ ...running, shards_done: 20 }] } }))!
  expect(ciJobText(bad.verifier.jobs[0]!, bad, NOW)).toBe('swarm2-mcp #561 a1b2c3d  starting shards  1m40s (slowest 1m32s)')
  expect(ciStatsText({ ...stats, runs: 0 })).toBe('24h: no finished verifier runs')
})

test('no throttling reads as the pod\'s own limit; node CPU pressure is one segment of the resources line, absent without it', () => {
  const ov = parseCiOverview(overview())!
  expect(ciJobResourcesText({ ...running.resources, throttled_seconds: 0 })).toContain('12 shards used 1000 CPU-s (throttled (own limit))')
  expect(ciJobResourcesText({ ...running.resources, throttled_seconds: 0.5 })).toContain('(0.1% throttled)')
  expect(ciJobResourcesText({ ...running.resources, throttled_seconds: 0.0001 })).toContain('(0% throttled)')
  const raw = overview({ resources: { ...overview().resources, cluster: { status: 'ok', cpu_cores: 208, memory_bytes: 920 * GiB, nodes: 3,
    cpu_pressure: { max: 0.914, avg: 0.62, nodes: 3 } } } })
  expect(clusterCpuPressure(raw)).toEqual({ max: 0.914, avg: 0.62, nodes: 3 })
  expect(ciResourcesText(ov, clusterCpuPressure(raw))).toBe('Resources · Swarm2 pods: 46.2 CPU · 61 GiB (limits 212 CPU · 200 GiB) · cluster 208 CPU · 920 GiB · node CPU pressure 91% max · 62% avg · CI throttling 0.4%')
  // Fail open: an older server, missing or malformed pressure reads as none, and the line is unchanged.
  expect(clusterCpuPressure(overview())).toBeNull()
  expect(clusterCpuPressure(overview({ resources: { ...overview().resources, cluster: { ...overview().resources.cluster, cpu_pressure: null } } }))).toBeNull()
  expect(clusterCpuPressure(overview({ resources: { ...overview().resources, cluster: { ...overview().resources.cluster, cpu_pressure: { max: 'hot', avg: 0.4, nodes: 2 } } } }))).toBeNull()
  expect(clusterCpuPressure(undefined)).toBeNull()
  expect(ciResourcesText(parseCiOverview(overview({ resources: null }))!, clusterCpuPressure(overview({ resources: null })))).toBe('Resources · CI throttling 0.4%')
})

test('units: CPU with one decimal, memory in GiB or MiB', () => {
  expect([cpu(46.21), cpu(212), cpu(0.25)]).toEqual(['46.2 CPU', '212 CPU', '0.3 CPU'])
  expect([gib(61 * GiB), gib(3.14 * GiB), gib(512 * 2 ** 20), gib(920 * GiB)]).toEqual(['61 GiB', '3.1 GiB', '512 MiB', '920 GiB'])
})

// ---- what each run tests ---------------------------------------------------------------------------------------------------------

const stage = (label: string, state: string, over: Record<string, unknown> = {}) =>
  ({ label, total: 1, done: state === 'passed' ? 1 : 0, failed: 0, running: state === 'running' ? 1 : 0, state, started_at: null, ...over })
const STAGES = [stage('typecheck', 'passed'), stage('tests', 'passed', { total: 16, done: 16 }), stage('secret scan', 'passed'),
  stage('worker image', 'running', { started_at: ago(240) }), stage('end-to-end', 'waiting', { total: 3 })]
const ghJob = (over: Record<string, unknown> = {}) => ({ repo: 'Netconnect-NCY/swarm2-mcp', ref: 'feat/x', pr_number: 12, head: '92555e8', suite: 'full', state: 'running',
  queued_at: ago(900), started_at: ago(600), checked_at: ago(30), url: 'https://github.com/acme/app/actions/runs/1', read_error: null, detail: 'running 23/27 jobs',
  title: 'Merge train and database pool fixes', stages: STAGES, ...over })
const withGithub = (jobs: Record<string, unknown>[], extra: Record<string, unknown> = {}) => parseCiOverview(overview({
  github: { controls_runners: false, runner_queue: 'not_polled', queued: 1, running: 1, jobs, more: 0, ...extra } }))!
const one = (over: Record<string, unknown> = {}) => withGithub([ghJob(over)])

test('a run with a title and stages: title and suite on its row, the stages on a second line', () => {
  const ov = one()
  const j = ov.github.jobs[0] as CiGithubJob
  expect(ciGithubJobText(j, NOW)).toBe('swarm2-mcp #12 92555e8 "Merge train and database pool fixes" full suite · running 23/27 jobs 10m')
  expect(ciGithubStagesText(j, NOW)).toBe('typecheck ✓ · tests 16/16 ✓ · secret scan ✓ · worker image running 4m · end-to-end waiting')
})

test('a failed stage shows ✗ and its count as soon as one job failed; skipped and waiting stages say so', () => {
  const j = one({ stages: [stage('tests', 'failed', { total: 16, done: 14, failed: 1, running: 2 }), stage('typecheck', 'failed', { failed: 1, done: 1 }),
    stage('worker image', 'skipped', { total: 0 }), stage('tests (extra)', 'running', { total: 4, done: 1, running: 2, started_at: ago(75) })] }).github.jobs[0] as CiGithubJob
  expect(ciGithubStagesText(j, NOW)).toBe('tests 14/16 ✗1 · typecheck ✗1 · worker image skipped · tests (extra) 1/4 running 1m15s')
})

test('an older server (no title, no stages): the row and the summary line are the same as before', () => {
  const old = withGithub([ghJob({ title: undefined, stages: undefined })])
  const j = old.github.jobs[0] as CiGithubJob
  expect(j.title ?? null).toBeNull()
  expect(ciGithubJobText(j, NOW)).toBe('swarm2-mcp #12 92555e8 running 23/27 jobs 10m')
  expect(ciGithubStagesText(j, NOW)).toBeNull()
  expect(ciGithubText(old, NOW)).toBe('GitHub CI (dispatched by Swarm2; runners not controlled): 1 queued · 1 running')
  // A new server whose jobs were not read yet sends null for both.
  expect(ciGithubStagesText(one({ title: null, stages: null }).github.jobs[0] as CiGithubJob, NOW)).toBeNull()
})

test('a new server the plugin does not fully know: malformed stages are dropped one by one, never trusted', () => {
  const j = one({ stages: [stage('ok', 'passed'), { ...stage('bad state', 'melting') }, stage('too many done', 'passed', { total: 1, done: 5 }),
    stage('failed beyond done', 'failed', { failed: 3, done: 1, total: 4 }), { label: 7 }, 'nope', null, stage('negative', 'passed', { total: -1 }), stage('last', 'waiting')] })
    .github.jobs[0] as CiGithubJob
  expect(j.stages!.map(s => s.label)).toEqual(['ok', 'last'])
  expect((one({ stages: 'tests' }).github.jobs[0] as CiGithubJob).stages).toBeNull()
  // At most twelve stages and a title of at most 120 characters, whatever was sent.
  const many = one({ stages: Array.from({ length: 20 }, (_, i) => stage(`s${i}`, 'waiting')), title: 'T'.repeat(500) }).github.jobs[0] as CiGithubJob
  expect(many.stages).toHaveLength(12)
  expect(many.title).toHaveLength(120)
})

test('hostile titles and job names: escape sequences, control characters and token shapes never reach the line', () => {
  const token = ['ghp', 'x'.repeat(36)].join('_')
  const evil = `\u001b[31mred\u001b[0m \u001b]0;owned\u0007${token}\u0000\u202e ${'long'.repeat(100)}`
  const j = one({ title: evil, stages: [stage(evil, 'failed', { failed: 1, done: 1 })] }).github.jobs[0] as CiGithubJob
  const out = `${ciGithubJobText(j, NOW)}\n${ciGithubStagesText(j, NOW)}`
  for (const bad of ['\u001b', '\u0000', '\u0007', '\u202e', token, 'x'.repeat(36), 'owned']) expect(out).not.toContain(bad)
  expect(out).toContain('red [redacted]')
  expect(j.title!.length).toBeLessThanOrEqual(120)
  expect(j.stages![0]!.label.length).toBeLessThanOrEqual(40)
  // A title that is only escape sequences is no title.
  expect((one({ title: '\u001b[0m\u0007' }).github.jobs[0] as CiGithubJob).title).toBeNull()
})

test('the summary line names the tested PRs: three at most, then +N, each once, only runs the server described', () => {
  const jobs = [12, 15, 15, 17, 18, 19].map((pr, i) => ghJob({ pr_number: pr, head: `abcdef${i}`, state: i ? 'queued' : 'running' }))
  const ov = withGithub([...jobs, ghJob({ pr_number: 99, title: undefined, stages: undefined }), ghJob({ pr_number: null })])
  expect(ciGithubText(ov, NOW)).toBe('GitHub CI (dispatched by Swarm2; runners not controlled): 1 queued 15m · 1 running · testing #12, #15, #17 +2')
  expect(ciGithubText(withGithub([ghJob(), ghJob({ pr_number: 15, state: 'queued' })]), NOW)).toContain('· testing #12, #15')
})

const paneOv = (jobs: Record<string, unknown>[], more = 0) => feedOf({ ci_overview: { ...overview(), github: { controls_runners: false, runner_queue: 'not_polled',
  queued: 0, running: jobs.length, jobs, more } } as never })
const pj = (n: number) => ghJob({ pr_number: n, head: `abcde0${n}`, queued_at: iso(900), started_at: iso(600), checked_at: iso(30) })

test('the pane draws the stages under their row; with too little room the stage lines go first, the rows and the verifier rows stay as they were', () => {
  const feed = paneOv([pj(1), pj(2)])
  const full = texts(ci(inputOf(feed)))
  expect(full.filter(l => l.startsWith('      typecheck ✓'))).toHaveLength(2)
  const rowIndex = full.findIndex(l => l.startsWith('  ▸ swarm2-mcp #1 '))
  expect(full[rowIndex + 1]).toMatch(/^ {6}typecheck ✓ · tests 16\/16 ✓ /)
  // Without stages (an older server) the same feed is drawn with exactly the rows and no second lines.
  const old = paneOv([pj(1), pj(2)].map(j => ({ ...j, title: undefined, stages: undefined })))
  const oldOut = ci(inputOf(old), 9)
  expect(texts(oldOut).some(l => l.includes('typecheck'))).toBe(false)
  for (const rows of [Infinity, 30, 12, 9, 7, 5, 4, 3, 2, 1, 0]) {
    const withStages = ci(inputOf(feed), rows), without = ci(inputOf(old), rows)
    // never more lines than without stages (when that is within budget), and never fewer verifier rows or GitHub rows than before
    if (rows <= 9) expect(withStages.length).toBeLessThanOrEqual(without.length)
    const verifier = (ls: typeof withStages) => texts(ls).filter(l => /^ {2}[▸⠋] (svc|odoo|swarm2-mcp #561)|^ {2}24h:/.test(l)).length
    expect(verifier(withStages)).toBe(verifier(without))
    const rowsOnly = (ls: typeof withStages) => texts(ls).filter(l => l.startsWith('  ▸ swarm2-mcp #')).length
    expect(rowsOnly(withStages)).toBe(rowsOnly(without))
    expect(texts(withStages).some(l => l.startsWith('GitHub CI'))).toBe(true)
  }
  // Just enough room for the rows: no stage line; a little more: the first run's stages only; unbounded: both.
  const stageLines = (rows: number) => texts(ci(inputOf(feed), rows)).filter(l => l.startsWith('      typecheck')).length
  expect([stageLines(9), stageLines(12), stageLines(Infinity)]).toEqual([0, 1, 2])
})

test('a failed stage makes its line red; a stage line is never wrapped past the row budget', () => {
  const failing = paneOv([ghJob({ stages: [stage('tests', 'failed', { total: 16, done: 14, failed: 1 })] })])
  const line = ci(inputOf(failing)).find(l => flat(l).trim().startsWith('tests 14/16'))!
  expect(flat(line)).toBe('      tests 14/16 ✗1')
  expect(line.spans[0]!.color).toBeDefined()
  expect(line.wrap).toBeFalsy()
})

test('the folded section carries the tested PRs on its summary line', () => {
  const folded = texts(ci(inputOf(paneOv([pj(1), pj(2), pj(3), pj(4), pj(5)]), { ciFolded: true })))
  expect(folded[0]).toMatch(/^▸ CI/)
  expect(folded[1]).toBe('GitHub CI (dispatched by Swarm2; runners not controlled): 0 queued · 5 running · testing #1, #2, #3 +2')
})
