import type { ControlSpeed, ControlSpeedProject, ControlSpeedRun, ControlSpeedStage, ControlSpeedWait } from '../../types'
import { formatDuration } from './format'

// The control feed's `speed` (run timings): validated here, drawn by the speed section.

export const SPEED_MAX = 5
const speedText = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) || null : null)
const seconds = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const speedRecord = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
/** Only absolute http(s) links are drawn; anything else is dropped. */
const link = (v: unknown): string | null => {
  const s = speedText(v, 500)
  return s && /^https?:\/\/\S+$/.test(s) ? s : null
}
const list = <T,>(v: unknown, one: (x: unknown) => T | null, max = SPEED_MAX): T[] =>
  Array.isArray(v) ? v.flatMap(x => { const y = one(x); return y ? [y] : [] }).slice(0, max) : []

function speedStage(value: unknown): ControlSpeedStage | null {
  const v = speedRecord(value)
  const stage = speedText(v?.stage, 60)
  const count = seconds(v?.count)
  const p50 = seconds(v?.p50)
  const p90 = seconds(v?.p90)
  return stage && count && p50 !== null && p90 !== null ? { stage, count, p50, p90 } : null
}

function speedRun(value: unknown): ControlSpeedRun | null {
  const v = speedRecord(value)
  const run_id = speedText(v?.run_id, 64)
  const repo = speedText(v?.repo, 200)
  const total = seconds(v?.total_seconds)
  const url = link(v?.url)
  if (!v || !run_id || !repo || total === null || !url) return null
  const d = speedRecord(v.deploy)
  const status = speedText(d?.status, 40)
  return {
    run_id, repo, outcome: speedText(v.outcome, 40) ?? 'unknown', total_seconds: total, stages: list(v.stages, speedStage, 20),
    deploy: d && status ? { seconds: seconds(d.seconds), status, environment: speedText(d.environment, 60) } : null, url,
  }
}

function speedWait(value: unknown): ControlSpeedWait | null {
  const v = speedRecord(value)
  const stage = speedText(v?.stage, 60)
  const secs = seconds(v?.seconds)
  const repo = speedText(v?.repo, 200)
  const url = link(v?.url)
  if (!v || !stage || secs === null || !repo || !url) return null
  const own = v.own === true
  // another user's wait never carries a run id, whatever the server sent
  return { stage, seconds: secs, repo, own, run_id: own ? speedText(v.run_id, 64) : null, url }
}

function speedProject(value: unknown): ControlSpeedProject | null {
  const v = speedRecord(value)
  const project_id = speedText(v?.project_id, 64)
  const repo = speedText(v?.repo, 200)
  const runs = seconds(v?.runs)
  const p50 = seconds(v?.p50)
  const p90 = seconds(v?.p90)
  const url = link(v?.url)
  return project_id && repo && runs !== null && p50 !== null && p90 !== null && url ? { project_id, repo, runs, p50, p90, url } : null
}

/** Validates the untrusted, optional `speed` of the control feed. An older server omits it and anything malformed reads as null
 * (nothing drawn); a malformed run, wait or project is dropped alone. Bounded like the server's own caps. */
export function parseSpeed(value: unknown): ControlSpeed | null {
  const v = speedRecord(value)
  const days = seconds(v?.window_days)
  if (!v || !days) return null
  const a = speedRecord(v.aggregate)
  const aggregateRuns = seconds(a?.runs)
  return {
    window_days: days, since: speedText(v.since, 40) ?? '', until: speedText(v.until, 40) ?? '',
    runs: list(v.runs, speedRun),
    aggregate: a && aggregateRuns !== null ? { runs: aggregateRuns, stages: list(a.stages, speedStage, 20), url: link(a.url) } : null,
    top_waits: list(v.top_waits, speedWait),
    slow_projects: list(v.slow_projects, speedProject),
    org_url: link(v.org_url),
  }
}

/** "45s", "12m", "1h05": a stage or run duration given in seconds. */
export function duration(s: number): string {
  return formatDuration(s * 1000)
}

/** The slowest stages first (by p50), at most `n`: "executing 12m · verifying 3m", or p50/p90 for an aggregate. */
export function stagesText(stages: ControlSpeedStage[], n: number, spread: boolean): string {
  return [...stages].sort((x, y) => y.p50 - x.p50).slice(0, n)
    .map(s => spread ? `${s.stage} ${duration(s.p50)}/${duration(s.p90)}` : `${s.stage} ${duration(s.p50)}`).join(' · ')
}
