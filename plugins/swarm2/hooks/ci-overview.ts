import type { CiJobResources, CiOverview, CiOverviewJob, CiOverviewStats, CiPodTotals } from '../types'
import { elapsed } from './ci'

// The pane's CI section from the control feed's ci_overview (docs/contracts/control-feed.d.ts CiOverview):
//   CI · Swarm2 pods 18/24 slots · 16 shard pods running · 8 procs/shard · max 16 shards
//     ▸ swarm2-mcp #561 a1b2c3d  12/16 shards ✓11 ✗1  1m40s (slowest 1m32s)
//     ▸ odoo-migration main 9f8e7d6  queued 40s (wants 8 shard pods · 0 slots free)
//     24h: 37 runs · p50 3m10s · p90 5m20s · 92% pass
//   GitHub CI (dispatched by Swarm2; runners not controlled): 1 queued 12m · 0 running
//   Resources · Swarm2 pods: 46.2 CPU · 61 GiB (limits 212 CPU · 200 GiB) · cluster 208 CPU · 920 GiB · CI throttling 0.4%
// Parsed again here: a value stored by an earlier build, or sent by another server version, is not trusted. An older server omits it.

const MAX_JOBS = 10
const MAX_POLICIES = 20
const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)
const amount = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const time = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)
const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) || null : null
const link = (v: unknown): string | null => {
  const s = text(v, 2048)
  return s && /^https?:\/\/\S+$/.test(s) ? s : null
}
/** Untrusted repository text (a PR title, a job name): escape sequences and control characters out, token shapes redacted, cut. */
const safe = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const plain = v.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, ' ').replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,})/g, '[redacted]')
  return plain.replace(/\s+/g, ' ').trim().slice(0, max).trim() || null
}
const MAX_STAGES = 12
const STAGE_STATES = ['waiting', 'running', 'passed', 'failed', 'skipped'] as const
/** What one stage of a GitHub run shows: counts of its jobs (skipped ones are not counted), its state and when its oldest running job started. */
export interface CiGithubStage { label: string; total: number; done: number; failed: number; running: number; state: (typeof STAGE_STATES)[number]; started_at: string | null }
function stage(value: unknown): CiGithubStage | null {
  const v = record(value)
  const label = safe(v?.label, 40)
  const state = STAGE_STATES.find(s => s === v?.state)
  const total = count(v?.total), done = count(v?.done), failed = count(v?.failed), running = count(v?.running)
  if (!v || !label || !state || total === null || done === null || failed === null || running === null) return null
  if (done > total || failed > done || running > total) return null
  return { label, total, done, failed, running, state, started_at: time(v.started_at) }
}
const list = <T,>(v: unknown, one: (x: unknown) => T | null, max: number): T[] =>
  Array.isArray(v) ? v.flatMap(x => { const y = one(x); return y ? [y] : [] }).slice(0, max) : []
const SOURCE = ['ok', 'forbidden', 'unavailable', 'error'] as const
const source = (v: unknown) => SOURCE.find(s => s === v) ?? 'unavailable'

function totals(value: unknown): CiPodTotals | null {
  const v = record(value)
  const pods = count(v?.pods)
  if (!v || pods === null) return null
  return { pods, cpu_cores: amount(v.cpu_cores), memory_bytes: amount(v.memory_bytes), cpu_requests: amount(v.cpu_requests) ?? 0,
    cpu_limits: amount(v.cpu_limits), memory_requests: amount(v.memory_requests) ?? 0, memory_limits: amount(v.memory_limits) }
}

function jobResources(value: unknown): CiJobResources | null {
  const v = record(value)
  if (!v) return null
  return { pods: count(v.pods), cpu_cores: amount(v.cpu_cores), memory_bytes: amount(v.memory_bytes), max_pod_memory_bytes: amount(v.max_pod_memory_bytes),
    peak_cpu_cores: amount(v.peak_cpu_cores), peak_memory_bytes: amount(v.peak_memory_bytes), peak_pod_memory_bytes: amount(v.peak_pod_memory_bytes),
    cpu_limits: amount(v.cpu_limits), memory_limits: amount(v.memory_limits), reported_shards: count(v.reported_shards) ?? 0,
    cpu_seconds: amount(v.cpu_seconds), throttled_seconds: amount(v.throttled_seconds) }
}

function job(value: unknown): CiOverviewJob | null {
  const v = record(value)
  const repo = text(v?.repo, 200)
  const head = text(v?.head, 7)
  const queued = time(v?.queued_at)
  if (!v || !repo || !head || !/^[0-9a-f]{7}$/.test(head) || !queued) return null
  const total = count(v.shards_total)
  const done = total === null ? null : count(v.shards_done)
  const failed = total === null ? null : count(v.shards_failed)
  const shards = total !== null && total > 0 && done !== null && done <= total && (failed ?? 0) <= total
  const pr = count(v.pr_number)
  return {
    repo, ref: text(v.ref, 120) ?? '', pr_number: pr && pr > 0 ? pr : null, head, suite: v.suite === 'quick' ? 'quick' : 'full',
    state: v.state === 'running' ? 'running' : 'queued', queued_at: queued, started_at: time(v.started_at), wants_shards: count(v.wants_shards),
    shards_total: shards ? total : null, shards_done: shards ? done : null, shards_failed: shards ? failed : null, shards_running: count(v.shards_running) ?? 0,
    slowest_shard_s: amount(v.slowest_shard_s), url: link(v.url) ?? '', resources: jobResources(v.resources),
  }
}

function stats(value: unknown): CiOverviewStats {
  const v = record(value)
  const c = record(v?.cpu)
  const rate = amount(v?.pass_rate)
  return {
    window_hours: 24, runs: count(v?.runs) ?? 0, passed: count(v?.passed) ?? 0, failed: count(v?.failed) ?? 0, cancelled: count(v?.cancelled) ?? 0,
    pass_rate: rate !== null && rate <= 1 ? rate : null, wall_p50_s: amount(v?.wall_p50_s), wall_p90_s: amount(v?.wall_p90_s), avg_shard_s: amount(v?.avg_shard_s),
    cpu: { known_shards: count(c?.known_shards) ?? 0, run_cpu_s_avg: amount(c?.run_cpu_s_avg), run_cpu_s_max: amount(c?.run_cpu_s_max),
      shard_cpu_s_avg: amount(c?.shard_cpu_s_avg), shard_cpu_s_max: amount(c?.shard_cpu_s_max), throttled_pct: amount(c?.throttled_pct) },
  }
}

/** A well-formed ci_overview, else null (an older server omits it; a malformed job or policy is dropped alone). */
export function parseCiOverview(value: unknown): CiOverview | null {
  const v = record(value)
  const ver = record(v?.verifier)
  const slots = record(ver?.pod_slots)
  const used = count(slots?.used)
  const limit = count(slots?.limit)
  if (!v || !ver || used === null || limit === null) return null
  const gh = record(v.github)
  const shardPods = record(ver.shard_pods)
  const res = record(v.resources)
  const sw = record(res?.swarm2)
  const org = record(res?.org)
  const cluster = record(res?.cluster)
  return {
    scope: v.scope === 'org' ? 'org' : 'projects',
    verifier: {
      pod_slots: { used, limit }, shard_pods: { running: count(shardPods?.running) ?? 0, starting: count(shardPods?.starting) ?? 0 },
      max_shards: count(ver.max_shards) ?? 0, procs_per_shard_default: count(ver.procs_per_shard_default) ?? 8,
      policies: list(ver.policies, p => {
        const x = record(p)
        const repo = text(x?.repo, 200)
        const policy = count(x?.policy_shards)
        const effective = count(x?.effective_shards)
        return repo && policy !== null && effective !== null ? { repo, policy_shards: policy, effective_shards: effective, procs_per_shard: count(x?.procs_per_shard) } : null
      }, MAX_POLICIES),
      queued: count(ver.queued) ?? 0, running: count(ver.running) ?? 0, hidden: count(ver.hidden) ?? 0,
      jobs: list(ver.jobs, job, MAX_JOBS), more: count(ver.more) ?? 0, last_24h: stats(ver.last_24h),
    },
    github: {
      controls_runners: false, runner_queue: 'not_polled', queued: count(gh?.queued) ?? 0, running: count(gh?.running) ?? 0,
      jobs: list(gh?.jobs, j => {
        const x = record(j)
        const repo = text(x?.repo, 200)
        const head = text(x?.head, 7)
        const queued = time(x?.queued_at)
        if (!x || !repo || !head || !queued) return null
        const pr = count(x.pr_number)
        return { repo, ref: text(x.ref, 120) ?? '', pr_number: pr && pr > 0 ? pr : null, head, suite: x.suite === 'quick' ? 'quick' as const : 'full' as const,
          state: x.state === 'running' ? 'running' as const : 'queued' as const, queued_at: queued, started_at: time(x.started_at),
          checked_at: time(x.checked_at), url: link(x.url), read_error: text(x.read_error, 200), detail: text(x.detail, 200),
          // additive (an older server omits both): the PR's title and what the run tests, each parsed again
          title: safe(x.title, 120), stages: Array.isArray(x.stages) ? list(x.stages, stage, MAX_STAGES) : null }
      }, MAX_JOBS),
      more: count(gh?.more) ?? 0,
    },
    resources: res && time(res.sampled_at) ? {
      sampled_at: time(res.sampled_at)!, live_usage: source(res.live_usage),
      swarm2: sw && totals(sw.total) ? { total: totals(sw.total)!, api_and_services: totals(sw.api_and_services) ?? totals({ pods: 0 })!,
        run_pods: totals(sw.run_pods) ?? totals({ pods: 0 })!, shard_pods: totals(sw.shard_pods) ?? totals({ pods: 0 })! } : null,
      org: org && totals(org.run_pods) && totals(org.shard_pods) ? { run_pods: totals(org.run_pods)!, shard_pods: totals(org.shard_pods)! } : null,
      cluster: cluster ? { status: source(cluster.status), cpu_cores: amount(cluster.cpu_cores), memory_bytes: amount(cluster.memory_bytes), nodes: count(cluster.nodes) } : null,
    } : null,
  }
}

/** "46.2 CPU": cores with one decimal under 100. */
export function cpu(n: number): string {
  return `${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10} CPU`
}
/** "61 GiB", "3.1 GiB", "512 MiB". */
export function gib(bytes: number): string {
  const g = bytes / 2 ** 30
  if (g >= 1) return `${g >= 100 ? Math.round(g) : Math.round(g * 10) / 10} GiB`
  return `${Math.round(bytes / 2 ** 20)} MiB`
}
const short = (repo: string) => repo.slice(repo.lastIndexOf('/') + 1) || repo
const secs = (s: number) => elapsed(s * 1000)

/** The procs per shard to show: one value when every visible policy agrees, else the default (scripts' own value unknown). */
function procs(ov: CiOverview): string {
  const known = [...new Set(ov.verifier.policies.map(p => p.procs_per_shard ?? ov.verifier.procs_per_shard_default))]
  return known.length === 1 ? `${known[0]} procs/shard` : `${ov.verifier.procs_per_shard_default} procs/shard (default)`
}

/** "Swarm2 pods 18/24 slots · 16 shard pods running (2 starting) · 8 procs/shard · max 16 shards" */
export function ciHeaderText(ov: CiOverview): string {
  const v = ov.verifier
  const pods = `${v.shard_pods.running} shard pod${v.shard_pods.running === 1 ? '' : 's'} running${v.shard_pods.starting ? ` (${v.shard_pods.starting} starting)` : ''}`
  return `Swarm2 pods ${v.pod_slots.used}/${v.pod_slots.limit} slots · ${pods} · ${procs(ov)} · max ${v.max_shards} shards`
}

/** One active job: "swarm2-mcp #561 a1b2c3d  12/16 shards ✓11 ✗1  1m40s (slowest 1m32s)" or "… queued 40s (wants 8 shard pods · 0 slots free)". */
export function ciJobText(j: CiOverviewJob, ov: CiOverview, now = Date.now()): string {
  const name = `${short(j.repo)} ${j.pr_number ? `#${j.pr_number}` : j.ref} ${j.head}${j.suite === 'quick' ? ' quick' : ''}`
  if (j.state === 'queued') {
    const free = Math.max(0, ov.verifier.pod_slots.limit - ov.verifier.pod_slots.used)
    const wants = j.wants_shards ? `wants ${j.wants_shards} shard pod${j.wants_shards === 1 ? '' : 's'} · ` : ''
    return `${name}  queued ${elapsed(now - Date.parse(j.queued_at))} (${wants}${free} slot${free === 1 ? '' : 's'} free)`
  }
  const shards = j.shards_total !== null
    ? `${j.shards_done}/${j.shards_total} shards ✓${(j.shards_done ?? 0) - (j.shards_failed ?? 0)}${j.shards_failed ? ` ✗${j.shards_failed}` : ''}`
    : 'starting shards'
  const slowest = j.slowest_shard_s !== null ? ` (slowest ${secs(j.slowest_shard_s)})` : ''
  return `${name}  ${shards}  ${elapsed(now - Date.parse(j.started_at ?? j.queued_at))}${slowest}`
}

/** A running job's pods: "16 pods · 38 CPU · 22 GiB now · peak 41 CPU · peak pod 3.1 GiB · reported 1200 CPU-s (0.4% throttled)"; null when nothing is known. */
export function ciJobResourcesText(r: CiJobResources | null): string | null {
  if (!r) return null
  const parts: string[] = []
  if (r.pods !== null) parts.push(`${r.pods} pod${r.pods === 1 ? '' : 's'}`)
  if (r.cpu_cores !== null && r.memory_bytes !== null) parts.push(`${cpu(r.cpu_cores)} · ${gib(r.memory_bytes)} now`)
  else if (r.pods && r.cpu_limits !== null) parts.push(`limits ${cpu(r.cpu_limits)}${r.memory_limits !== null ? ` · ${gib(r.memory_limits)}` : ''}`)
  if (r.peak_cpu_cores !== null) parts.push(`peak ${cpu(r.peak_cpu_cores)}`)
  const podPeak = r.peak_pod_memory_bytes ?? r.max_pod_memory_bytes
  if (podPeak !== null && r.pods) parts.push(`peak pod ${gib(podPeak)}`)
  if (r.cpu_seconds !== null) {
    const share = r.cpu_seconds > 0 && r.throttled_seconds !== null ? Math.round((r.throttled_seconds / r.cpu_seconds) * 1000) / 10 : null
    const pct = share === null ? '' : ` (${r.throttled_seconds === 0 ? 'throttled (own limit)' : `${share}% throttled`})`
    parts.push(`${r.reported_shards} shard${r.reported_shards === 1 ? '' : 's'} used ${Math.round(r.cpu_seconds)} CPU-s${pct}`)
  }
  return parts.length ? parts.join(' · ') : null
}

/** "24h: 37 runs · p50 3m10s · p90 5m20s · 92% pass · shard avg 1m30s · CPU/run avg 1200 s, max 2000 s · CPU/shard avg 75 s, max 120 s" */
export function ciStatsText(s: CiOverviewStats): string {
  if (!s.runs) return '24h: no finished verifier runs'
  const parts = [`${s.runs} run${s.runs === 1 ? '' : 's'}`]
  if (s.wall_p50_s !== null) parts.push(`p50 ${secs(s.wall_p50_s)}`)
  if (s.wall_p90_s !== null) parts.push(`p90 ${secs(s.wall_p90_s)}`)
  if (s.pass_rate !== null) parts.push(`${Math.round(s.pass_rate * 100)}% pass`)
  if (s.avg_shard_s !== null) parts.push(`shard avg ${secs(s.avg_shard_s)}`)
  if (s.cpu.run_cpu_s_avg !== null) parts.push(`CPU/run avg ${Math.round(s.cpu.run_cpu_s_avg)} s, max ${Math.round(s.cpu.run_cpu_s_max ?? 0)} s`)
  if (s.cpu.shard_cpu_s_avg !== null) parts.push(`CPU/shard avg ${Math.round(s.cpu.shard_cpu_s_avg)} s, max ${Math.round(s.cpu.shard_cpu_s_max ?? 0)} s`)
  return `24h: ${parts.join(' · ')}`
}

/** "GitHub CI (dispatched by Swarm2; runners not controlled): 1 queued 12m · 0 running" */
export function ciGithubText(ov: CiOverview, now = Date.now()): string {
  const g = ov.github
  const oldest = g.jobs.filter(j => j.state === 'queued').map(j => Date.parse(j.queued_at)).sort((a, b) => a - b)[0]
  const prs = testedPrs(g.jobs)
  const testing = prs.length ? ` · testing ${prs.slice(0, MAX_TESTED).map(n => `#${n}`).join(', ')}${prs.length > MAX_TESTED ? ` +${prs.length - MAX_TESTED}` : ''}` : ''
  return `GitHub CI (dispatched by Swarm2; runners not controlled): ${g.queued} queued${oldest !== undefined ? ` ${elapsed(now - oldest)}` : ''} · ${g.running} running${testing}`
}
const MAX_TESTED = 3
/** The PRs of the listed runs whose title or stages the server sent (a newer server), each once, in the feed's order. */
function testedPrs(jobs: readonly CiOverview['github']['jobs'][number][]): number[] {
  const out: number[] = []
  for (const j of jobs as readonly CiGithubJob[]) {
    if (j.pr_number && (j.title || j.stages?.length) && !out.includes(j.pr_number)) out.push(j.pr_number)
  }
  return out
}

/** A read older than this shows its age and reason; a fresher one shows none (src/ci/github-run-state.ts READ_STALE_AFTER_MS). */
const READ_STALE_AFTER_MS = 5 * 60_000
/** A dispatched GitHub run as parsed here: the feed's fields plus the read failure and the job-derived state (older servers omit both). */
export type CiGithubJob = CiOverview['github']['jobs'][number] & { read_error?: string | null; detail?: string | null; title?: string | null; stages?: CiGithubStage[] | null }

/**
 * One dispatched GitHub run: "swarm2-mcp #561 a1b2c3d running 23/24 jobs 4m", or with a read older than five minutes
 * "… queued 58m · read 12m ago (rate limited; retry in 4m)". `detail` (derived from the run's jobs) replaces the bare state.
 */
export function ciGithubJobText(j: CiGithubJob, now = Date.now()): string {
  const since = j.state === 'running' && j.started_at ? j.started_at : j.queued_at
  const reason = j.read_error ? ` (${j.read_error})` : ''
  const age = j.checked_at ? now - Date.parse(j.checked_at) : null
  const read = age === null ? ` · not read back yet${reason}` : age > READ_STALE_AFTER_MS ? ` · read ${elapsed(age)} ago${reason}` : ''
  // a title (newer servers) comes after the head, with the suite before the state: swarm2-mcp #12 92555e8 "Fix the pool" full suite · running 23/27 jobs 10m
  const title = j.title ? ` "${j.title}" ${j.suite} suite ·` : ''
  return `${short(j.repo)} ${j.pr_number ? `#${j.pr_number}` : j.ref} ${j.head}${title} ${j.detail ?? j.state} ${elapsed(now - Date.parse(since))}${read}`
}

/**
 * What the run tests, one entry per stage in GitHub's order: "typecheck ✓ · tests 16/16 ✓ · secret scan ✓ · worker image running 4m ·
 * end-to-end waiting"; a failed stage shows ✗ and its count at once ("tests 14/16 ✗1"). null when the server sent no stages.
 */
export function ciGithubStagesText(j: CiGithubJob, now = Date.now()): string | null {
  if (!j.stages?.length) return null
  return j.stages.map(s => {
    const n = s.total > 1 ? ` ${s.done}/${s.total}` : ''
    const since = s.started_at ? Date.parse(s.started_at) : NaN
    switch (s.state) {
      case 'passed': return `${s.label}${n} ✓`
      case 'failed': return `${s.label}${n} ✗${s.failed}`
      case 'running': return `${s.label}${n} running${Number.isNaN(since) ? '' : ` ${elapsed(now - since)}`}`
      case 'skipped': return `${s.label} skipped`
      default: return `${s.label} waiting`
    }
  }).join(' · ')
}

const usageText = (t: CiPodTotals) => {
  const limits = t.cpu_limits !== null && t.memory_limits !== null ? `limits ${cpu(t.cpu_limits)} · ${gib(t.memory_limits)}` : `requests ${cpu(t.cpu_requests)} · ${gib(t.memory_requests)}`
  return t.cpu_cores !== null && t.memory_bytes !== null ? `${cpu(t.cpu_cores)} · ${gib(t.memory_bytes)} (${limits})` : limits
}
const sum = (a: CiPodTotals, b: CiPodTotals): CiPodTotals => ({
  pods: a.pods + b.pods, cpu_cores: a.cpu_cores === null || b.cpu_cores === null ? null : a.cpu_cores + b.cpu_cores,
  memory_bytes: a.memory_bytes === null || b.memory_bytes === null ? null : a.memory_bytes + b.memory_bytes,
  cpu_requests: a.cpu_requests + b.cpu_requests, cpu_limits: a.cpu_limits === null || b.cpu_limits === null ? null : a.cpu_limits + b.cpu_limits,
  memory_requests: a.memory_requests + b.memory_requests,
  memory_limits: a.memory_limits === null || b.memory_limits === null ? null : a.memory_limits + b.memory_limits,
})
const WHY: Record<string, string> = { forbidden: 'no RBAC access', unavailable: 'not available', error: 'read failed' }

/** The cluster's node CPU pressure: usage / allocatable over the nodes with live metrics (the server's cluster.cpu_pressure). */
export interface ClusterCpuPressure { max: number; avg: number; nodes: number }
/**
 * Read from the raw ci_overview, apart from parseCiOverview (which keeps the typed shape): a value an older build stored is not trusted.
 * null when the server sends none (no node metrics, or an older server) or it is malformed.
 */
export function clusterCpuPressure(value: unknown): ClusterCpuPressure | null {
  const p = record(record(record(record(value)?.resources)?.cluster)?.cpu_pressure)
  const max = amount(p?.max), avg = amount(p?.avg), nodes = count(p?.nodes)
  return max !== null && avg !== null && nodes !== null ? { max, avg, nodes } : null
}
const percent = (ratio: number) => `${Math.round(ratio * 100)}%`

/**
 * "Resources · Swarm2 pods: 46.2 CPU · 61 GiB (limits 212 CPU · 200 GiB) · cluster 208 CPU · 920 GiB · node CPU pressure 91% max · 62% avg
 * · CI throttling 0.4%". A platform administrator sees Swarm2's pods and the cluster, an organisation owner/admin the organisation's pods;
 * others only the live-usage note. null when the server samples no pods and there is no throttling figure.
 */
export function ciResourcesText(ov: CiOverview, pressure: ClusterCpuPressure | null = null): string | null {
  const r = ov.resources
  const throttling = ov.verifier.last_24h.cpu.throttled_pct
  const parts: string[] = []
  if (r?.swarm2) parts.push(`Swarm2 pods: ${usageText(r.swarm2.total)}`)
  else if (r?.org) parts.push(`org CI/run pods: ${usageText(sum(r.org.run_pods, r.org.shard_pods))}`)
  if (r?.cluster) parts.push(r.cluster.status === 'ok' && r.cluster.cpu_cores !== null && r.cluster.memory_bytes !== null
    ? `cluster ${cpu(r.cluster.cpu_cores)} · ${gib(r.cluster.memory_bytes)}` : `cluster ${WHY[r.cluster.status] ?? 'not available'}`)
  if (pressure) parts.push(`node CPU pressure ${percent(pressure.max)} max · ${percent(pressure.avg)} avg`)
  if (r && r.live_usage !== 'ok') parts.push(`live usage ${WHY[r.live_usage] ?? 'not available'}`)
  if (throttling !== null) parts.push(`CI throttling ${throttling}%`)
  return parts.length ? `Resources · ${parts.join(' · ')}` : null
}
