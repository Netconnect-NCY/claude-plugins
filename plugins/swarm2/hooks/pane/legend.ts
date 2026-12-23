// The pane's vocabulary of state: one table of glyphs, words and colours shared by every section and by the folded legend.
// A section never picks a colour for a state itself, it asks for the state. NO_COLOR (no-color.org) turns every colour off:
// the glyph and the word still say the same.

/** Usage window share (percent used) at which the window text and the account dot turn yellow. */
export const USAGE_WARN_PCT = 80
/** Usage window share (percent used) at which the window text turns red. */
export const USAGE_CRITICAL_PCT = 90

export type Tone = 'green' | 'yellow' | 'red' | 'magenta' | 'blue' | 'cyan' | 'black'

/** A span's filled background: only the urgent badge has one. */
export type Background = 'orange'
const BACKGROUNDS: Readonly<Record<Background, string>> = { orange: '#ff8700' }

export type StateId = 'done' | 'failed' | 'working' | 'waiting' | 'queued' | 'attention' | 'needsYou' | 'shipping' | 'idle' | 'info' | 'unknown'

export interface PaneState {
  readonly id: StateId
  /** the mark drawn before a line; working draws the pane's spinner instead */
  readonly glyph: string
  readonly tone: Tone | undefined
  readonly word: string
}

export const STATES: Readonly<Record<StateId, PaneState>> = {
  done: { id: 'done', glyph: '✓', tone: 'green', word: 'succeeded' },
  failed: { id: 'failed', glyph: '✗', tone: 'red', word: 'failed' },
  working: { id: 'working', glyph: '⠋', tone: 'magenta', word: 'running' },
  waiting: { id: 'waiting', glyph: '⏸', tone: 'yellow', word: 'waiting' },
  queued: { id: 'queued', glyph: '·', tone: 'yellow', word: 'queued' },
  attention: { id: 'attention', glyph: '!', tone: 'yellow', word: 'notice' },
  needsYou: { id: 'needsYou', glyph: '!', tone: 'red', word: 'needs you' },
  shipping: { id: 'shipping', glyph: '⇶', tone: 'cyan', word: 'on its way to main' },
  idle: { id: 'idle', glyph: '·', tone: undefined, word: 'idle' },
  info: { id: 'info', glyph: '•', tone: undefined, word: 'info' },
  unknown: { id: 'unknown', glyph: '?', tone: undefined, word: 'unknown' },
}

const DONE = new Set(['succeeded', 'merged', 'live', 'ok', 'passed', 'success', 'done', 'deployed', 'healthy'])
const FAILED = new Set(['failed', 'error', 'blocked', 'merge_blocked', 'red', 'main_red', 'exhausted', 'invalid', 'interrupted', 'outcome_unknown'])
const WORKING = new Set(['running', 'executing', 'verifying', 'deploying', 'merging', 'in_progress', 'preparing', 'pushing', 'publishing'])
const WAITING = new Set(['waiting_quota', 'waiting_for_paths', 'waiting_for_dependency', 'waiting_for_capacity', 'awaiting_approval', 'cooling',
  'degraded', 'held', 'paused'])
const QUEUED = new Set(['queued', 'pending'])
const SHIPPING = new Set(['publishing', 'published', 'in_train', 'merging', 'pr_open', 'ci'])
const NEEDS_YOU = new Set(['awaiting_approval', 'needs_attention', 'input_required', 'awaiting_confirmation', 'awaiting_owner'])
const IDLE = new Set(['idle', 'cancelled', 'canceled', 'replaced', 'superseded'])

/** The state a server status word stands for. */
export function stateOf(status: string | null | undefined): PaneState {
  const s = (status ?? '').toLowerCase()
  if (DONE.has(s)) return STATES.done
  if (FAILED.has(s)) return STATES.failed
  if (NEEDS_YOU.has(s)) return STATES.needsYou
  if (SHIPPING.has(s)) return STATES.shipping
  if (WORKING.has(s)) return STATES.working
  if (IDLE.has(s)) return STATES.idle
  if (WAITING.has(s) || s.startsWith('awaiting') || s.startsWith('waiting')) return STATES.waiting
  if (QUEUED.has(s)) return STATES.queued
  return s ? STATES.info : STATES.unknown
}

// NO_COLOR is read once at session start (the plugin has no ambient environment) and can be set by a test.
let noColorSet: boolean | undefined

/** Sets whether colours are off, from the NO_COLOR variable's value: present and not empty means off. */
export function setNoColor(value: string | boolean | null | undefined): void {
  noColorSet = typeof value === 'boolean' ? value : value === null || value === undefined ? undefined : value !== ''
}

/** True when NO_COLOR asks for no colour. */
export function noColor(): boolean {
  if (noColorSet !== undefined) return noColorSet
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  return typeof env?.NO_COLOR === 'string' && env.NO_COLOR !== ''
}

/** The colour to draw: the tone itself, or none under NO_COLOR. */
export const paint = (t: Tone | undefined): Tone | undefined => (noColor() ? undefined : t)

/** The background to draw (a terminal colour), or none under NO_COLOR. */
export const paintBg = (b: Background | undefined): string | undefined => (noColor() || !b ? undefined : BACKGROUNDS[b])

export type BadgeId = 'urgent' | 'try' | 'restarted'
export interface BadgeLook { readonly id: BadgeId; readonly label: string; readonly color: Tone; readonly background?: Background; readonly bold?: boolean }

/** What kind of task it is, drawn before the task: only urgent is filled (dark text on orange). */
export const BADGES: Readonly<Record<BadgeId, BadgeLook>> = {
  urgent: { id: 'urgent', label: '⚡ URGENT', color: 'black', background: 'orange', bold: true },
  try: { id: 'try', label: '↻ try', color: 'blue' },
  restarted: { id: 'restarted', label: '↻ restarted', color: 'blue' },
}

export interface LegendEntry {
  readonly topic: string
  readonly meaning: string
}

export const LEGEND: readonly LegendEntry[] = [
  { topic: 'account ●', meaning: `green healthy · yellow cooling/degraded/usage ≥${USAGE_WARN_PCT}% · red exhausted/invalid (re-link) · plain unknown` },
  { topic: 'usage', meaning: `blue time to reset · yellow ≥${USAGE_WARN_PCT}% · red ≥${USAGE_CRITICAL_PCT}% · green ✓ just reset` },
  { topic: 'colour', meaning: `magenta spinner working now · yellow ${STATES.waiting.glyph}/${STATES.queued.glyph} waiting by itself · cyan ${STATES.shipping.glyph} on its way to main, headings · green ${STATES.done.glyph} done` },
  { topic: 'colour', meaning: `red ${STATES.failed.glyph} failed or ${STATES.needsYou.glyph} needs your decision · dim details, idle, cancelled, replaced · TEAM: ${STATES.working.glyph} running, ${STATES.waiting.glyph} waiting (not running), idle` },
  { topic: 'badges', meaning: `${BADGES.urgent.label} urgent task · ${BADGES.try.label} 2/3 another attempt in the same run · ${BADGES.restarted.label} continues an earlier run` },
  { topic: 'env badge', meaning: 'PROD default · DEV green · others yellow' },
]

export const LEGEND_FOLDED = '▸ legend'
export const LEGEND_OPEN = '▾ legend (press to fold)'
const MAX_LINES = 8

/** The legend as text lines: the one folded line, or the header plus one line per entry (never more than 8). */
export function legendLines(expanded: boolean): string[] {
  if (!expanded) return [LEGEND_FOLDED]
  const lines = [LEGEND_OPEN, ...LEGEND.map(e => `  ${e.topic}: ${e.meaning}`)]
  if (noColor()) lines.push('  NO_COLOR is set: colours are off, the marks and words stay')
  return lines.slice(0, MAX_LINES)
}
