import type { ConflictRisk, Queue, QueueEntry, RepoQueue, TaskBadges, WaitingForDependency, WaitingForPaths } from '../types'

export const QUEUE_MAX_REPOS = 10
export const QUEUE_MAX_ENTRIES = 20
const TITLE_CHARS = 48

const text = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) || null : null)
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0)
const time = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)
const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null

function paths(value: unknown): WaitingForPaths | null {
  const v = record(value)
  const id = text(v?.blocking_run_id, 64)
  return v && id ? { blocking_run_id: id, blocking_pattern: text(v.blocking_pattern, 512), ...riskOf(v.conflict_risk) } : null
}

const DEP_STATES = ['succeeded', 'merged', 'deployed'] as const
const DEP_STATUSES = ['waiting', 'met', 'unsatisfiable', 'overridden'] as const
/** Well-formed start-after dependencies (at most 10), else nothing: older servers omit the field. */
export function dependenciesOf(value: unknown): { waiting_for_dependency?: WaitingForDependency[] } {
  if (!Array.isArray(value)) return {}
  const deps = value.slice(0, 10).flatMap((x): WaitingForDependency[] => {
    const d = record(x)
    const ref = text(d?.ref, 80)
    const state = DEP_STATES.find(s => s === d?.state)
    const status = DEP_STATUSES.find(s => s === d?.status)
    if (!d || !ref || !state || !status) return []
    return [{ ref, state, target: d.target === 'prod' || d.target === 'dev' ? d.target : null, status }]
  })
  return deps.length ? { waiting_for_dependency: deps } : {}
}

/** "waiting for pr:512 deployed (prod), run:1a2b3c4d succeeded": what a gated run still waits for (met ones are left out). */
export function dependencyLine(deps: readonly WaitingForDependency[] | undefined): string | null {
  const open = (deps ?? []).filter(d => d.status !== 'met' && d.status !== 'overridden')
  if (!open.length) return deps?.length ? 'dependencies met; starts shortly' : null
  const one = (d: WaitingForDependency) => {
    const ref = d.ref.replace(/^(run|task):([0-9a-f]{8})[0-9a-f-]*$/i, '$1:$2')
    return `${ref} ${d.state}${d.target ? ` (${d.target})` : ''}${d.status === 'unsatisfiable' ? ' — can never be met' : ''}`
  }
  return `waiting for ${open.map(one).join(', ')}`
}

/** A well-formed conflict_risk (score 0..100, band, up to 4 short reasons), else nothing: older servers omit it. */
export function riskOf(value: unknown): { conflict_risk?: ConflictRisk } {
  const r = record(value)
  const band = r?.band === 'low' || r?.band === 'medium' || r?.band === 'high' ? r.band : null
  const score = r?.score
  if (!r || !band || typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > 100) return {}
  const reasons = Array.isArray(r.reasons) ? r.reasons.filter((x): x is string => typeof x === 'string').slice(0, 4).map(x => x.slice(0, 300)) : []
  return { conflict_risk: { score, band, reasons } }
}

function entry(value: unknown): (QueueEntry & TaskBadges) | null {
  const v = record(value)
  if (!v) return null
  const run_id = text(v.run_id, 64)
  const status = text(v.status, 40)
  const since = time(v.since)
  if (!run_id || !status || !since || count(v.position) === 0) return null
  return {
    position: count(v.position), run_id, title: text(v.title, 120), status, status_reason: text(v.status_reason, 300),
    requester: text(v.requester, 120), mine: v.mine === true, provider: text(v.provider, 120), model: text(v.model, 120),
    effort: text(v.effort, 40), waiting_for_paths: paths(v.waiting_for_paths), ...dependenciesOf(v.waiting_for_dependency), retry_at: time(v.retry_at), since,
    ...(v.priority === 'urgent' ? { priority: 'urgent' as const } : {}), ...(v.restarted === true ? { restarted: true as const } : {}),
  }
}

function repoQueue(value: unknown): RepoQueue | null {
  const v = record(value)
  const repo = text(v?.repo, 200)
  if (!v || !repo || !Array.isArray(v.entries)) return null
  const all = v.entries.flatMap(e => { const x = entry(e); return x ? [x] : [] })
  const entries = all.slice(0, QUEUE_MAX_ENTRIES)
  const more = count(v.more) + all.length - entries.length
  return entries.length || more ? { repo, entries, more } : null
}

/** Validates the untrusted, optional `queue` of the control feed. An older server omits it and anything malformed becomes an empty
 * queue (nothing drawn) rather than an error; a malformed repo or entry is dropped alone. Bounded like the server's own caps. */
export function parseQueue(value: unknown): Queue {
  const v = record(value)
  if (!v || !Array.isArray(v.repos)) return { repos: [], more_repos: 0 }
  const all = v.repos.flatMap(r => { const x = repoQueue(r); return x ? [x] : [] })
  const repos = all.slice(0, QUEUE_MAX_REPOS)
  return { repos, more_repos: count(v.more_repos) + all.length - repos.length }
}

/** The glyph and word a queue line shows for an entry's status. */
export function queueStatus(e: Pick<QueueEntry, 'status' | 'status_reason'>): { glyph: string; word: string } {
  if (e.status === 'queued' && e.status_reason === 'waiting_for_paths') return { glyph: '⧗', word: 'waiting for paths' }
  if (e.status === 'queued') return { glyph: '·', word: 'queued' }
  if (e.status === 'waiting_quota') return { glyph: '⏸', word: 'waiting for quota' }
  if (e.status === 'running') return { glyph: '▶', word: 'running' }
  if (e.status === 'verifying') return { glyph: '◎', word: 'verifying' }
  if (e.status.startsWith('awaiting') && e.status_reason?.startsWith('autopilot_awaiting_ci')) return { glyph: '⧗', word: 'waiting for tests' }
  if (e.status.startsWith('awaiting')) return { glyph: '⚑', word: 'awaiting approval' }
  return { glyph: '•', word: e.status.replace(/_/g, ' ') }
}

/** The title cut to fit one pane line beside the other fields. */
export function queueTitle(title: string | null): string | null {
  if (!title) return null
  return title.length > TITLE_CHARS ? `${title.slice(0, TITLE_CHARS - 1)}…` : title
}

/** provider / model / effort, or null when the viewer may not see them (or none was chosen). */
export function queueRouting(e: Pick<QueueEntry, 'provider' | 'model' | 'effort'>): string | null {
  return [e.provider, e.model, e.effort].filter(Boolean).join(' / ') || null
}

/** The plan facts of a feed task (`tasks`): all optional, an older server omits them; malformed ones are left out. */
export type PlanFacts = { queue_position?: number; project_share?: number; lane?: 'normal' | 'urgent'; pr_published?: boolean; conflicting?: boolean }

export function planFacts(value: unknown): PlanFacts {
  const v = record(value)
  if (!v) return {}
  return {
    ...(count(v.queue_position) ? { queue_position: count(v.queue_position) } : {}),
    ...(count(v.project_share) ? { project_share: count(v.project_share) } : {}),
    ...(v.lane === 'normal' || v.lane === 'urgent' ? { lane: v.lane } : {}),
    ...(typeof v.pr_published === 'boolean' ? { pr_published: v.pr_published } : {}),
    ...(typeof v.conflicting === 'boolean' ? { conflicting: v.conflicting } : {}),
  }
}

/** "#2 in queue · share 3 · ⚡ urgent · PR published · conflicts": the facts a plan line shows; null when there are none. */
export function planFactsText(f: PlanFacts): string | null {
  const parts = [
    f.queue_position ? `#${f.queue_position} in queue` : null,
    f.project_share ? `share ${f.project_share}` : null,
    f.lane === 'urgent' ? '⚡ urgent' : null,
    f.pr_published ? 'PR published' : null,
    f.conflicting ? 'conflicts' : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}
