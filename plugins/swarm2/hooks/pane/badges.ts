// What kind of task it is (badges) and why a task waits, in plain words: one helper shared by MY REPOS, the queue and the plans.
// Colours come from legend.ts; this file only picks which badge or state applies. The feed fields are untrusted and optional: an
// older server omits them (no badge) and a malformed value is ignored.
import { BADGES, STATES, type PaneState } from './legend'
import { span, type Span } from './line'
import { short } from './text'

const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)

/** True when the feed marks the task urgent (priority 'urgent'; anything else is normal). */
export const isUrgent = (x: unknown): boolean =>
  typeof x === 'object' && x !== null && (x as { priority?: unknown }).priority === 'urgent'

/** The try badge's label: "↻ try 2/3" from the second attempt on ("↻ try 2" when the maximum is unknown), else null. */
export function tryLabel(attempt: unknown, max: unknown): string | null {
  const n = int(attempt)
  if (n === null || n < 2) return null
  const m = int(max)
  return `${BADGES.try.label} ${n}${m !== null && m >= n ? `/${m}` : ''}`
}

/** The urgent badge alone, followed by a space (a hotfix is urgent by definition). */
export function urgentBadge(): Span[] {
  const u = BADGES.urgent
  return [span(` ${u.label} `, { color: u.color, backgroundColor: u.background, bold: u.bold }), span(' ')]
}

/** The badges in front of a task, each followed by a space: "⚡ URGENT", then "↻ try n/m" or (only without one) "↻ restarted". */
export function badgeSpans(x: unknown): Span[] {
  if (typeof x !== 'object' || x === null) return []
  const v = x as { attempt?: unknown; max_attempts?: unknown; restarted?: unknown }
  const out: Span[] = []
  if (isUrgent(x)) out.push(...urgentBadge())
  const tried = tryLabel(v.attempt, v.max_attempts)
  if (tried) out.push(span(tried, { color: BADGES.try.color }), span(' '))
  else if (v.restarted === true) out.push(span(BADGES.restarted.label, { color: BADGES.restarted.color }), span(' '))
  return out
}

/** Urgent tasks first, the rest in their own order (a stable sort). */
export const urgentFirst = <T>(list: readonly T[]): T[] =>
  list.map((x, i) => ({ x, i })).sort((a, b) => Number(isUrgent(b.x)) - Number(isUrgent(a.x)) || a.i - b.i).map(e => e.x)

export interface WaitInput {
  status: string
  status_reason?: string | null
  waiting_for_paths?: { blocking_run_id: string } | null
}

/** Why a task waits, in plain words, and the state it draws in: files used by run X, another task, a free place, AI quota, or your
 * approval (the only one in red: it waits for you). Null when the task is not waiting. */
export function waitWhy(w: WaitInput): { text: string; state: PaneState } | null {
  const reason = w.status_reason ?? ''
  if (w.status.startsWith('awaiting') && reason.startsWith('autopilot_awaiting_ci')) return { text: 'waits for its tests', state: STATES.waiting }
  if (w.status === 'awaiting_approval' || w.status.startsWith('awaiting')) return { text: 'waits for your approval', state: STATES.needsYou }
  if (w.status === 'waiting_quota') return { text: 'waits for AI quota', state: STATES.waiting }
  if (w.status === 'waiting_for_capacity') return { text: 'waits for a free place', state: STATES.waiting }
  if (w.status !== 'queued') return null
  if (reason === 'waiting_for_paths') {
    const id = w.waiting_for_paths?.blocking_run_id
    return { text: id ? `waits for files used by run ${short(id)}` : 'waits for files used by another run', state: STATES.waiting }
  }
  if (reason === 'waiting_for_dependency') return { text: 'waits for another task', state: STATES.waiting }
  return { text: 'waits for a free place', state: STATES.queued }
}

/** The mark and tone a task's state draws with: the spinner only when it is working now; never for a queued or waiting one. */
export function markOf(state: PaneState, spin: string): Span {
  return span(state.id === 'working' ? spin : state.glyph, { color: state.tone, dim: state.tone === undefined })
}
