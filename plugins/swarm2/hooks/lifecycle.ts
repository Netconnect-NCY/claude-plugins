import { elapsed } from './ci'
import type { LifecycleStage, Run, RunDeploy, RunLifecycle } from '../types'

// A run's whole lifecycle in the pane (the control feed's Run.lifecycle / Run.deploy, docs/contracts/control-feed.d.ts): one primary line
//   ⚙ coding ▰▰▱▱▱▱▱▱ · claude-sonnet-4-5, attempt 2/3, 3 workers · 4m12s
//   ⇡ deploying ▰▰▰▰▰▰▰▱ · deploy to prod via Bunnyshell, pipeline running · 2m00s
// and, when the server says what comes next or what blocks it, a second one
//     ↳ awaiting owner approval: https://…/deploy
// Parsed again here: a value stored by an earlier build, or sent by another server version, is not trusted.

export const STAGES: readonly LifecycleStage[] = ['queued', 'waiting_for_paths', 'waiting_for_dependency', 'waiting_quota', 'waiting_for_capacity',
  'awaiting_approval', 'starting', 'coding', 'verifying', 'publishing', 'ci', 'in_train', 'merging', 'merged', 'deploy_queued',
  'deploy_awaiting_approval', 'deploying', 'deploy_verifying', 'deployed', 'finished', 'failed', 'cancelled', 'needs_attention']
const DEPLOY_STATUSES: readonly RunDeploy['status'][] = ['queued', 'awaiting_approval', 'blocked', 'deploying', 'verifying', 'succeeded', 'failed',
  'cancelled', 'outcome_unknown', 'superseded']

type Color = 'yellow' | 'magenta' | 'cyan' | 'green' | 'red' | undefined
/** icon, label and colour of a stage: waits yellow, work magenta, delivery cyan, done green, failures red, cancelled plain. */
const LOOK: Record<LifecycleStage, { icon: string; label: string; color: Color }> = {
  queued: { icon: '⧗', label: 'queued', color: 'yellow' },
  waiting_for_paths: { icon: '⧗', label: 'waiting for paths', color: 'yellow' },
  waiting_for_dependency: { icon: '⧗', label: 'waiting for dependencies', color: 'yellow' },
  waiting_quota: { icon: '⏸', label: 'waiting for quota', color: 'yellow' },
  waiting_for_capacity: { icon: '⧗', label: 'waiting for capacity', color: 'yellow' },
  awaiting_approval: { icon: '⏸', label: 'awaiting approval', color: 'yellow' },
  starting: { icon: '◌', label: 'starting', color: 'magenta' },
  coding: { icon: '⚙', label: 'coding', color: 'magenta' },
  verifying: { icon: '◎', label: 'verifying', color: 'magenta' },
  publishing: { icon: '⇪', label: 'publishing', color: 'cyan' },
  ci: { icon: '⛭', label: 'CI', color: 'cyan' },
  in_train: { icon: '⇶', label: 'in merge train', color: 'cyan' },
  merging: { icon: '⤵', label: 'merging', color: 'cyan' },
  merged: { icon: '✓', label: 'merged', color: 'green' },
  deploy_queued: { icon: '⧗', label: 'deploy queued', color: 'yellow' },
  deploy_awaiting_approval: { icon: '⏸', label: 'deploy awaiting approval', color: 'yellow' },
  deploying: { icon: '⇡', label: 'deploying', color: 'magenta' },
  deploy_verifying: { icon: '♥', label: 'health check', color: 'magenta' },
  deployed: { icon: '✔', label: 'deployed', color: 'green' },
  finished: { icon: '✓', label: 'finished', color: 'green' },
  failed: { icon: '✗', label: 'failed', color: 'red' },
  cancelled: { icon: '⊘', label: 'cancelled', color: undefined },
  needs_attention: { icon: '!', label: 'needs attention', color: 'red' },
}
/** Stages of a finished run whose delivery is still moving (or waits for someone): listed first among the finished runs. */
const IN_FLIGHT = new Set<LifecycleStage>(['publishing', 'ci', 'in_train', 'merging', 'deploy_queued', 'deploy_awaiting_approval', 'deploying',
  'deploy_verifying', 'needs_attention'])
/** The milestone each stage reaches, of eight: started, coded, verified, PR, CI/train/merge, merged, deploying, deployed. */
const MILESTONE: Partial<Record<LifecycleStage, number>> = { starting: 1, coding: 2, verifying: 3, publishing: 4, ci: 5, in_train: 5, merging: 5,
  merged: 6, deploy_queued: 7, deploy_awaiting_approval: 7, deploying: 7, deploy_verifying: 7, deployed: 8, finished: 8 }

const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const time = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)
const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) || null : null
const link = (v: unknown): string | null => {
  const s = text(v, 2048)
  return s && /^https?:\/\/\S+$/.test(s) ? s : null
}

/** A well-formed Run.lifecycle, else undefined (an older server omits it). */
export function parseLifecycle(value: unknown): RunLifecycle | undefined {
  const v = record(value)
  const stage = STAGES.find(s => s === v?.stage)
  const detail = text(v?.detail, 300)
  if (!v || !stage || !detail) return undefined
  const next = text(v.next, 300)
  return { stage, detail, since: time(v.since), ...(next ? { next } : {}) }
}

/** A well-formed Run.deploy, else undefined. */
export function parseDeploy(value: unknown): RunDeploy | undefined {
  const v = record(value)
  const status = DEPLOY_STATUSES.find(s => s === v?.status)
  if (!v || !status || (v.target !== 'dev' && v.target !== 'prod')) return undefined
  const revision = typeof v.revision === 'string' && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(v.revision) ? v.revision : null
  return {
    target: v.target, status,
    provider: v.provider === 'github_actions' || v.provider === 'external' ? v.provider : 'bunnyshell',
    observed: v.observed === true, started_at: time(v.started_at), finished_at: time(v.finished_at), revision,
    reason: text(v.reason, 80), pipeline_url: link(v.pipeline_url), approval_url: link(v.approval_url),
  }
}

/** "▰▰▰▱▱▱▱▱": how far along the whole path the stage is; '' for the waits before a start and for failures. */
export function progressBar(stage: LifecycleStage): string {
  const n = MILESTONE[stage]
  return n === undefined ? '' : '▰'.repeat(n) + '▱'.repeat(8 - n)
}

export type LifecycleLine = { text: string; color: Color; next: string | null }

/** The run's lifecycle lines, or null without a (well-formed) lifecycle: the pane then draws what an older server sent. */
export function lifecycleLine(r: Pick<Run, 'lifecycle'>, now = Date.now()): LifecycleLine | null {
  const l = parseLifecycle(r.lifecycle)
  if (!l) return null
  const look = LOOK[l.stage]
  const bar = progressBar(l.stage)
  const since = l.since ? elapsed(now - Date.parse(l.since)) : null
  return { text: [`${look.icon} ${look.label}${bar ? ` ${bar}` : ''}`, l.detail, since].filter(Boolean).join(' · '), color: look.color, next: l.next ?? null }
}

/** A finished run whose delivery still moves or waits for someone (PR, CI, train, merge, deploy, or needs attention): the pane lists
 * it first among the finished runs, so a merged run never drops out of sight before its deploy settles. */
export function inFlight(r: Pick<Run, 'lifecycle'>): boolean {
  const l = parseLifecycle(r.lifecycle)
  return l !== undefined && IN_FLIGHT.has(l.stage)
}

/** "deploys: 1 running · 2 awaiting approval · 1 queued" for CAPACITY; null when none (or an older server). */
export function deploySummaryText(value: unknown): string | null {
  const v = record(value)
  const n = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0)
  const parts = [n(v?.running) ? `${n(v?.running)} running` : '', n(v?.awaiting_approval) ? `${n(v?.awaiting_approval)} awaiting approval` : '',
    n(v?.queued) ? `${n(v?.queued)} queued` : ''].filter(Boolean)
  return parts.length ? `deploys: ${parts.join(' · ')}` : null
}
