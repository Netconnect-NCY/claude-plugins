import type { Deployment } from '../types'
import { moving } from './delivery'
import { deploymentPhase } from './toasts'
import { formatDuration } from './pane/format'

// The "deploying now" line: the active deploys with their phase word and elapsed time, the status line's "deploying <repo> 3m",
// and a finished line (ok or failed) that stays for ten minutes. Pure: the caller passes the feed's deployments and the clock.
// A deployment without a typical duration (typical_ms, not in every server's feed) or without a PR number shows without them.

/** A finished line stays this long after it finished; at exactly this age it is gone. */
export const FINISHED_TTL_MS = 10 * 60_000

const PHASE_WORD = new Map([
  ['queued', 'queued'], ['waiting_for_tests', 'waiting for tests'], ['awaiting_approval', 'awaiting approval'], ['building', 'building'], ['deploying', 'rolling out'], ['verifying', 'verifying'],
])

/** The short word for a phase: queued, waiting for tests, building, rolling out, verifying, awaiting approval; an unknown phase reads as it is. */
export function phaseWord(phase: string): string {
  return PHASE_WORD.get(phase) ?? phase.replace(/_/g, ' ')
}

/** A deployment as the feed sends it, plus an optional typical duration in milliseconds. */
export type DeployingInput = Deployment & { typical_ms?: number | null }

export type DeployingView = {
  deployment_id: string
  repo: string
  target: string
  pr_number: number | null
  word: string
  /** "3m" since it started; '' when the feed gives no time */
  elapsed: string
  /** "5m", or null when the feed sends no typical duration */
  typical: string | null
  /** The merge-train batch's members, or null for a deployment that is not a train */
  train: string | null
}

export type FinishedLine = { ok: boolean; text: string }

const short = (repo: string) => repo.slice(repo.lastIndexOf('/') + 1) || repo
const time = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isNaN(t) ? null : t
}
/** "swarm2-mcp #849", or the bare short repo name without a PR number. */
const subject = (d: DeployingInput) => `${short(d.repo)}${d.pr_number ? ` #${d.pr_number}` : ''}`

/** A train's members named before "+N more", and the longest title kept (the rest cut with an ellipsis). */
const TRAIN_SHOWN = 3
const TRAIN_TITLE_MAX = 30
const clip = (s: string, max: number) => s.length > max ? `${s.slice(0, max - 1)}…` : s

/** The batch that shipped a deployment, for the active line: "train a1b2c3d4 · 5 PRs: #101 Fix login, #102 Add x, #103 y, +2 more"; null without a train. */
export function trainText(d: DeployingInput): string | null {
  if (!d.train) return null
  const { batch_id_short, members } = d.train
  const total = d.train_members ?? members.length
  const names = members.slice(0, TRAIN_SHOWN).map(m => `#${m.pr_number}${m.title ? ` ${clip(m.title, TRAIN_TITLE_MAX)}` : ''}`)
  const more = members.length - TRAIN_SHOWN
  return `train ${batch_id_short} · ${total} ${total === 1 ? 'PR' : 'PRs'}${names.length ? `: ${names.join(', ')}` : ''}${more > 0 ? `, +${more} more` : ''}`
}

/** The deploys still moving, in feed order. Elapsed counts from the start, else the merge, else the last update. */
export function deployingNow(deployments: readonly DeployingInput[], now: number): DeployingView[] {
  return deployments.flatMap(d => {
    const phase = deploymentPhase(d)
    if (!PHASE_WORD.has(phase)) return []
    const since = time(d.started_at ?? d.merged_at ?? d.updated_at)
    const typical = d.typical_ms && Number.isFinite(d.typical_ms) && d.typical_ms > 0 ? formatDuration(d.typical_ms) : null
    return [{ deployment_id: d.deployment_id, repo: short(d.repo), target: d.target, pr_number: d.pr_number ?? null, word: phaseWord(phase),
      elapsed: since === null ? '' : formatDuration(Math.max(0, now - since)), typical, train: trainText(d) }]
  })
}

/** One active deploy: "swarm2-mcp #849 → prod rolling out 3m · typical 5m", a train's batch after it with " · ". */
export function deployingLine(v: DeployingView): string {
  const name = `${v.repo}${v.pr_number ? ` #${v.pr_number}` : ''}`
  const state = [v.word, v.elapsed].filter(Boolean).join(' ')
  return `${name} → ${v.target} ${state}${v.typical ? ` · typical ${v.typical}` : ''}${v.train ? ` · ${v.train}` : ''}`
}

/** The deploys that succeeded or failed within the last ten minutes: "swarm2-mcp #849 → prod ok 2m ago". */
export function finishedNow(deployments: readonly DeployingInput[], now: number): FinishedLine[] {
  return deployments.flatMap(d => {
    const phase = deploymentPhase(d)
    const at = time(d.finished_at ?? d.updated_at)
    if ((phase !== 'done' && phase !== 'failed') || at === null || now - at >= FINISHED_TTL_MS) return []
    const ok = phase === 'done'
    return [{ ok, text: `${subject(d)} → ${d.target} ${ok ? 'ok' : 'failed'} ${formatDuration(Math.max(0, now - at))} ago` }]
  })
}

/** The status line while anything deploys: "deploying swarm2-mcp 3m", with "+N" for the others; null when nothing does. */
export function statusLineText(deployments: readonly DeployingInput[], now: number): string | null {
  const [first, ...rest] = deployingNow(deployments.filter(moving), now)
  if (!first) return null
  return `deploying ${first.repo} ${first.elapsed}${rest.length ? ` +${rest.length}` : ''}`.trimEnd()
}
