// What the unfinished runs really do. `active_runs` counts queued and waiting runs too, so it never means work by itself: the feed's
// `execution` counts say it, and on an older server only the listed runs do. Whatever neither covers is "not reported", never running.
import type { Feed, MemberExecution, ProjectRow, Run } from '../../types'
import { STATES, stateOf, type PaneState } from './legend'
import { isActive } from './text'

const PARTS = ['executing', 'queued', 'waiting_quota', 'waiting_approval', 'no_live_worker', 'post_processing'] as const
const WAITS = ['queued_dependency', 'queued_paths'] as const

/** Counts of unfinished runs; `unreported` are those nothing tells about. */
export type Activity = MemberExecution & { unreported: number }

export const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

const none = (): Activity => ({
  executing: 0, queued: 0, queued_dependency: 0, queued_paths: 0, waiting_quota: 0, waiting_approval: 0, no_live_worker: 0, post_processing: 0, unreported: 0,
})
const reported = (a: Activity): number => PARTS.reduce((n, k) => n + a[k], 0)

/** The validated `execution` of `active` unfinished runs; null (not reported) when it is missing, malformed or does not add up. */
export function parseExecution(value: unknown, active: number): MemberExecution | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const out: Activity = none()
  for (const k of [...PARTS, ...WAITS]) {
    const n = v[k]
    if (!isCount(n)) return null
    out[k] = n
  }
  if (reported(out) !== active || out.queued_dependency + out.queued_paths > out.queued) return null
  const { unreported: _, ...counts } = out
  return counts
}

/** The counts the server reported for a project or a member, or null. */
export function proven(x: { active_runs: number; execution?: unknown }): Activity | null {
  const e = parseExecution(x.execution, x.active_runs)
  return e && { ...e, unreported: 0 }
}

/** What the listed runs prove by themselves: a waiting run waits, one recorded as running counts as running. */
function listedActivity(runs: readonly Run[]): Activity {
  const a = none()
  for (const r of runs) {
    if (r.status === 'waiting_quota') a.waiting_quota++
    else if (r.status.startsWith('awaiting')) a.waiting_approval++
    else if (r.status === 'queued' || r.status === 'waiting_for_capacity') {
      a.queued++
      if (r.status_reason === 'waiting_for_dependency') a.queued_dependency++
      if (r.status_reason === 'waiting_for_paths') a.queued_paths++
    } else if (stateOf(r.status).id === 'working') a.executing++
    else a.unreported++
  }
  return a
}

/** The activity of one project or member: its reported counts, else its listed runs, with the runs those do not cover as unreported. */
export function groupActivity(x: { active_runs: number; execution?: unknown }, listed: readonly Run[]): Activity {
  const told = proven(x)
  if (told) return told
  const a = listedActivity(listed)
  return { ...a, unreported: Math.max(a.unreported, x.active_runs - reported(a)) }
}

/** The mark of a group: the spinner only for work that is proven, and only when no run of the group is unreported. */
export function groupState(a: Activity): PaneState {
  if (a.unreported > 0) return STATES.unknown
  if (a.executing > 0) return STATES.working
  if (a.waiting_approval > 0) return STATES.needsYou
  if (a.no_live_worker > 0) return STATES.attention
  if (a.post_processing > 0) return STATES.shipping
  return a.queued + a.waiting_quota > 0 ? STATES.waiting : STATES.idle
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

function waits(a: Activity): string[] {
  const why = [a.queued_dependency > 0 ? `${a.queued_dependency} waiting for another task` : '', a.queued_paths > 0 ? `${a.queued_paths} waiting for paths` : ''].filter(Boolean).join(', ')
  return [
    a.queued > 0 ? `${a.queued} queued${why ? ` (${why})` : ''}` : '',
    ...stalls(a),
  ].filter(Boolean)
}

const stalls = (a: Activity): string[] => [
  a.waiting_quota > 0 ? `${a.waiting_quota} waiting for quota` : '',
  a.waiting_approval > 0 ? `${a.waiting_approval} waiting for approval` : '',
  a.no_live_worker > 0 ? `${a.no_live_worker} with no live worker` : '',
  a.post_processing > 0 ? `${a.post_processing} finishing` : '',
]

/** A repo's runs in words: "0 running · 5 queued (5 waiting for another task)", "5 unfinished · status not reported" or "idle". */
export function groupText(a: Activity): string {
  const total = reported(a) + a.unreported
  if (total === 0) return 'idle'
  if (a.unreported > 0) return `${total} unfinished · status not reported`
  return [`${a.executing} running`, ...waits(a)].join(' · ')
}

/** " · 2 requested by former members", or nothing. */
export function formerText(p: ProjectRow): string {
  const n: unknown = proven(p) && p.execution?.former_member_runs
  return isCount(n) && n > 0 && n <= p.active_runs ? ` · ${n} requested by former members` : ''
}

export type FeedActivity = Activity & { others: number }

/** All runs the feed tells about: every project by its own counts, then the listed runs of repos no project row names. `others` are
 * other people's runs outside the viewer's projects: a bare number. */
export function feedActivity(f: Pick<Feed, 'runs' | 'projects' | 'others'>): FeedActivity {
  const active = f.runs.filter(isActive)
  const projects = f.projects ?? []
  const named = new Set(projects.map(p => p.repo))
  const groups = [...projects.map(p => groupActivity(p, active.filter(r => r.repo === p.repo))), listedActivity(active.filter(r => !named.has(r.repo)))]
  const sum = none()
  for (const g of groups) for (const k of Object.keys(sum) as (keyof Activity)[]) sum[k] += g[k]
  return { ...sum, others: f.others.reduce((n, o) => n + o.active_runs, 0) }
}

/** The roll-up of the header, the status line and the MY REPOS heading: only what is there, running first. */
export function activityParts(a: FeedActivity, withOthers = true): string[] {
  return [
    a.executing > 0 ? `${a.executing} running` : '',
    a.queued > 0 ? `${a.queued} queued` : '',
    ...stalls(a),
    a.unreported > 0 ? `${a.unreported} not reported` : '',
    withOthers && a.others > 0 ? `${plural(a.others, 'run')} by others` : '',
  ].filter(Boolean)
}
