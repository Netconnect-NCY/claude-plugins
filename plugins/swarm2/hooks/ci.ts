import type { Run, RunCi, RunTrain } from '../types'

// A run's CI and merge-train delivery in one short pane line (the control feed's Run.ci / Run.train, docs/contracts/control-feed.d.ts):
//   CI queued 2m (waiting for pod slots) · CI running 3/8 shards 1m40s · CI passed → merging · CI failed (2 shards)
// Parsed again here: a value stored by an earlier build, or sent by another server version, is not trusted.

const CI_STATES = ['queued', 'running', 'passed', 'failed', 'cancelled'] as const
const TRAIN_STATES = ['queued_in_train', 'in_batch', 'delivered_in_batch', 'evicted'] as const
const TRAIN_PHASES = ['building', 'verifying', 'rerun', 'main_check', 'merging', 'held', 'done'] as const

const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const time = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)
const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) || null : null
/** Only absolute http(s) links, as the speed section. */
const link = (v: unknown): string | null => {
  const s = text(v, 2048)
  return s && /^https?:\/\/\S+$/.test(s) ? s : null
}

/** A well-formed Run.ci, else undefined (an older server omits it). Shard counts are kept only as a consistent set. */
export function parseCi(value: unknown): RunCi | undefined {
  const v = record(value)
  const state = CI_STATES.find(s => s === v?.state)
  const queued = time(v?.queued_at)
  if (!v || !state || !queued) return undefined
  const total = count(v.shards_total)
  const done = total === null ? null : count(v.shards_done)
  const failed = total === null ? null : count(v.shards_failed)
  const shards = total !== null && total > 0 && done !== null && done <= total && (failed ?? 0) <= total
  return {
    state, runner: v.runner === 'verifier' ? 'verifier' : 'github', suite: v.suite === 'quick' ? 'quick' : 'full',
    queued_at: queued, started_at: time(v.started_at),
    shards_total: shards ? total : null, shards_done: shards ? done : null, shards_failed: shards ? failed : null,
    conclusion: text(v.conclusion, 40), url: link(v.url) ?? '',
  }
}

/** A well-formed Run.train, else undefined. */
export function parseTrain(value: unknown): RunTrain | undefined {
  const v = record(value)
  const state = TRAIN_STATES.find(s => s === v?.state)
  if (!v || !state) return undefined
  const pr = v.batch_pr_number
  return { state, phase: TRAIN_PHASES.find(p => p === v.phase) ?? null,
    batch_pr_number: typeof pr === 'number' && Number.isInteger(pr) && pr > 0 ? pr : null }
}

/** "45s", "2m", "1m40s", "1h05": how long a CI job has waited or run (seconds shown under ten minutes). */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 600) return s % 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s / 60}m`
  if (s < 3600) return `${Math.round(s / 60)}m`
  return `${Math.floor(s / 3600)}h${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function ciText(ci: RunCi, mergePending: boolean, now: number): string {
  switch (ci.state) {
    case 'queued':
      return `CI queued ${elapsed(now - Date.parse(ci.queued_at))} (${ci.runner === 'verifier' ? 'waiting for pod slots' : 'waiting for a GitHub runner'})`
    case 'running': {
      const shards = ci.shards_total !== null ? ` ${ci.shards_done}/${ci.shards_total} shards` : ''
      const failing = ci.shards_failed ? ` · ${ci.shards_failed} failing` : ''
      return `CI running${shards} ${elapsed(now - Date.parse(ci.started_at ?? ci.queued_at))}${failing}`
    }
    case 'passed': return mergePending ? 'CI passed → merging' : 'CI passed'
    case 'failed': return `CI failed${ci.shards_failed ? ` (${plural(ci.shards_failed, 'shard')})` : ''}`
    case 'cancelled': return 'CI cancelled'
  }
}

function trainText(t: RunTrain): string {
  const batch = `batch${t.batch_pr_number ? ` #${t.batch_pr_number}` : ''}`
  switch (t.state) {
    case 'queued_in_train': return 'train: waiting for the next batch'
    case 'in_batch': return `train ${batch}${t.phase ? ` ${t.phase.replace('_', ' ')}` : ''}`
    case 'delivered_in_batch': return `delivered in ${batch}`
    case 'evicted': return 'left the train (own PR)'
  }
}

export type CiLine = { text: string; color: 'yellow' | 'magenta' | 'green' | 'red' | 'cyan' }

/**
 * The run's delivery line, or null when there is nothing to say: no CI job and no train, or the change is already merged (its outcome
 * says so). Colours: yellow waiting, magenta running, green passed, red failed, cyan train only.
 */
export function ciLine(r: Pick<Run, 'ci' | 'train' | 'merge_status'>, now = Date.now()): CiLine | null {
  const ci = parseCi(r.ci)
  const train = parseTrain(r.train)
  if (r.merge_status === 'merged' || r.merge_status === 'merged_in_batch') return null
  if (!ci && !train) return null
  const parts = [ci ? ciText(ci, r.merge_status === 'pending' || train?.state === 'in_batch', now) : null, train ? trainText(train) : null]
  const color = !ci ? 'cyan' : ci.state === 'queued' ? 'yellow' : ci.state === 'running' ? 'magenta' : ci.state === 'passed' ? 'green'
    : ci.state === 'failed' ? 'red' : 'yellow'
  return { text: parts.filter(Boolean).join(' · '), color }
}

/** A finished run that is not delivered yet and has a CI or train line (CI queued, running, passed and merging, or failed): the pane
 * lists it before the plain finished runs, so the line someone waits for is never cut off. */
export function delivering(r: Pick<Run, 'ci' | 'train' | 'merge_status'>): boolean {
  return ciLine(r) !== null
}

/** "CI 2 waiting for pod slots · 1 running": the organisation's verifier jobs; null when none (or an older server). */
export function ciQueueText(value: unknown): string | null {
  const v = record(value)
  const queued = count(v?.queued) ?? 0
  const running = count(v?.running) ?? 0
  if (!queued && !running) return null
  return `CI ${[queued ? `${queued} waiting for pod slots` : '', running ? `${running} running` : ''].filter(Boolean).join(' · ')}`
}
