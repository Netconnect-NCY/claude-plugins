// The Delivery Supervisor's latest checkpoint for the org, read off the raw feed: the server saves it per org at each tick.
import type { Feed } from '../../../types'
import type { PaneInput } from '../input'
import { STATES } from '../legend'
import { span, type Entry } from '../line'
import { clock } from '../text'

/** A tick older than this is stale: three default ticks (5 min, the default interval of src/controller/supervisor-run.ts), so one
 * or two missed ticks do not read as stale yet. */
export const SUPERVISOR_STALE_MS = 3 * 5 * 60_000

/** A tick stamped further ahead of the clock than this is malformed, not a tick to come. */
const FUTURE_SKEW_MS = 60_000

export interface SupervisorCheckpoint {
  at: string
  mode: 'observe' | 'act'
  decisions: number
  acted: number
  failed: number
  handlerErrors: number
}

const MODES = ['observe', 'act'] as const

const count = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0)

/** Validates the untrusted checkpoint: null when absent or malformed (or stamped in the future), so a bad value reads as no checkpoint. */
export function supervisorCheckpoint(raw: unknown, now = Date.now()): SupervisorCheckpoint | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const v = raw as Record<string, unknown>
  const mode = MODES.find(m => m === v.mode)
  if (!mode || typeof v.at !== 'string') return null
  const tick = Date.parse(v.at)
  if (Number.isNaN(tick) || tick > now + FUTURE_SKEW_MS) return null
  return { at: v.at, mode, decisions: count(v.decisions), acted: count(v.acted), failed: count(v.failed), handlerErrors: count(v.handlerErrors) }
}

/** The Supervisor line: mode, last tick and decisions; acted and failed in act mode or when non-zero. Failures are in a warning
 * tone, and a stale tick is dim. Null when the feed has no valid checkpoint. */
export function supervisorLine(d: PaneInput): Entry | null {
  const s = supervisorCheckpoint((d.feed as Feed & { supervisor?: unknown }).supervisor, d.now)
  if (!s) return null
  const parts = [`Delivery rules ${s.mode}`, `last tick ${clock(s.at)}`, `${s.decisions} decision${s.decisions === 1 ? '' : 's'}`]
  if (s.mode === 'act' || s.acted) parts.push(`${s.acted} acted`)
  if (s.mode === 'act' || s.failed) parts.push(`${s.failed} failed`)
  if (s.handlerErrors) parts.push(`${s.handlerErrors} handler error${s.handlerErrors === 1 ? '' : 's'}`)
  const warn = s.failed > 0 || s.handlerErrors > 0
  const stale = d.now - Date.parse(s.at) > SUPERVISOR_STALE_MS
  return { lines: [{ spans: [span(parts.join(' · '))], wrap: true, color: warn ? STATES.waiting.tone : undefined, dim: stale }] }
}
