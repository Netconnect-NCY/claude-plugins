// What a pane section produces: lines of coloured spans, drawn by register.tsx. Sections are pure functions of the feed, a
// line budget and the clock, so their output is tested as text.
import { STATES, type Background, type Tone } from './legend'
import { endsWithUrl, fitLine, moreText } from './format'

export interface Span {
  text: string
  color?: Tone | undefined
  /** a filled background (the urgent badge); NO_COLOR draws none, the text stays */
  backgroundColor?: Background | undefined
  dim?: boolean
  bold?: boolean
  semibold?: boolean
}

/** A pressable fold toggle: the CI section, the legend, or one repo's settings. */
export type Toggle = { kind: 'ci' } | { kind: 'legend' } | { kind: 'mode' } | { kind: 'settings'; repo: string }

export interface Line {
  spans: Span[]
  /** wrapped over several rows instead of cut at the pane's edge */
  wrap?: boolean
  /** the whole line dim, bold or in a colour (its spans may differ) */
  dim?: boolean
  bold?: boolean
  color?: Tone | undefined
  /** a pressable fold toggle drawn inside the line: `spans` before index `at` are text ahead of the button, the rest follow it */
  button?: { toggle: Toggle; label: Span[]; at: number; dim?: boolean }
}

export const span = (text: string, o: Omit<Span, 'text'> = {}): Span => ({ text, ...o })
export const line = (...spans: (Span | string)[]): Line => ({ spans: spans.map(s => (typeof s === 'string' ? { text: s } : s)) })
export const flat = (l: Line): string => {
  const parts = l.spans.map(s => s.text)
  if (l.button) parts.splice(l.button.at, 0, l.button.label.map(s => s.text).join(''))
  return parts.join('')
}
export const blank = (): Line => ({ spans: [{ text: ' ' }] })

/** The client name of a task or run row is cut to this many characters. */
const CLIENT_NAME_MAX = 32

// Credential-shaped or address-bearing names are dropped whole, as the server drops them: a partial secret is still a secret.
const CLIENT_UNSAFE: RegExp[] = [
  /\b(?:gh[pousr]_|github_pat_|sk-|xox[abprs]-|AKIA)[A-Za-z0-9_-]{8,}/,
  /\b(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /(?:password|passwd|secret|token|api[_-]?key|authorization|cookie)\s*[:=]/i,
  /(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)/,
  /\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,}/i,
  /[A-Za-z0-9+/_=]{32,}/,
  /:\/\/[^\s/?#@]+@/,
]

const unsafe = (s: string): boolean => CLIENT_UNSAFE.some(p => p.test(s))

/** The client of a task or run row as one short line, `name (label)`, such as `claude-code (declared)`. Only the name and the label
 * are shown, never the version or the other fields. Null when the client is missing or nothing usable is left: the row then renders
 * nothing extra. Never throws, so a bad client cannot block the row. */
export function clientText(client: unknown): string | null {
  try {
    if (typeof client !== 'object' || client === null) return null
    const { name, label } = client as { name?: unknown; label?: unknown }
    if (typeof name !== 'string') return null
    // A control character can split a credential prefix (`sk\u0007-...`), so the raw name and the name without controls are both checked
    if (unsafe(name) || unsafe(name.replace(/\p{Cc}/gu, ''))) return null
    const clean = name.replace(/\p{Cc}/gu, ' ').trim()
    if (clean === '' || unsafe(clean)) return null
    const short = [...clean].slice(0, CLIENT_NAME_MAX).join('').trimEnd()
    return label === 'declared' || label === 'verified' ? `${short} (${label})` : short
  } catch {
    return null
  }
}

/** A section heading: bold cyan, with a dim remark. */
export const heading = (title: string, extra?: string): Line =>
  ({ spans: [{ text: title }, ...(extra ? [{ text: ` ${extra}`, dim: true }] : [])], bold: true, color: STATES.shipping.tone })

/** The dim "+N more" line closing a truncated section. */
export const moreLine = (n: number, indent = ''): Line => ({ spans: [{ text: `${indent}${moreText(n)}`, dim: true }] })

/** A wrapped line is budgeted at no more than this many rows: in a pane too narrow to read, the sections are not starved by it. */
export const WRAP_BUDGET_ROWS = 3

/** The rows a line takes in a pane `cols` wide: one, unless it wraps (budgeted at up to WRAP_BUDGET_ROWS). */
export function rowsOf(l: Line, cols: number): number {
  if (!l.wrap) return 1
  return Math.min(WRAP_BUDGET_ROWS, Math.max(1, Math.ceil(flat(l).length / Math.max(1, cols))))
}

export interface Entry {
  lines: Line[]
  /** what is dropped first when the section is cut: a higher rank goes before a lower one (default 0) */
  rank?: number
}

/**
 * The lines of a section within `rows` rows. The section's entries have one or more lines each; when they do not all fit, whole
 * entries are dropped from the end (those of the highest rank first) and "+N more" closes the section, counted within `rows`.
 * `extra` is how many entries the feed itself left out already. Never empty when there are entries: if not even the first
 * of the lowest rank fits, its first lines are shown and every entry is counted as more.
 */
export function within(entries: readonly (Entry | Line[])[], rows: number, cols: number, extra = 0, indent = ''): Line[] {
  const list = entries.map((e): Entry => (Array.isArray(e) ? { lines: e } : e as Entry))
  return within_(list, rows, cols, extra, indent).map(l => fitSpans(l, cols))
}

function within_(list: Entry[], rows: number, cols: number, extra: number, indent: string): Line[] {
  const cost = (ls: readonly Line[]) => ls.reduce((n, l) => n + rowsOf(l, cols), 0)
  const total = cost(list.flatMap(e => e.lines))
  if (total + (extra > 0 ? 1 : 0) <= rows) return [...list.flatMap(e => e.lines), ...(extra > 0 ? [moreLine(extra, indent)] : [])]
  // keep the entries of the lowest rank, in the feed's order, as long as they fit beside the closing line
  const order = list.map((e, i) => ({ e, i })).sort((x, y) => (x.e.rank ?? 0) - (y.e.rank ?? 0) || x.i - y.i)
  const keep = new Set<number>()
  let used = 0
  let blocked = Infinity
  for (const { e, i } of order) {
    // once an entry does not fit, no later one of its rank or a higher one is kept either
    if ((e.rank ?? 0) >= blocked) continue
    if (used + cost(e.lines) > rows - 1) { blocked = e.rank ?? 0; continue }
    keep.add(i)
    used += cost(e.lines)
  }
  if (keep.size === 0) {
    const first = order[0]?.e.lines ?? []
    const out: Line[] = []
    let room = Math.max(0, rows - 1)
    for (const l of first) {
      if (rowsOf(l, cols) > room) break
      out.push(l)
      room -= rowsOf(l, cols)
    }
    return [...out, moreLine(list.length + extra, indent)]
  }
  return [...list.filter((_, i) => keep.has(i)).flatMap(e => e.lines), moreLine(list.length - keep.size + extra, indent)]
}

/** The spans cut to their first `n` characters. */
function firstChars(spans: readonly Span[], n: number): Span[] {
  const out: Span[] = []
  let left = n
  for (const s of spans) {
    if (left <= 0) break
    out.push(s.text.length <= left ? s : { ...s, text: s.text.slice(0, left) })
    left -= s.text.length
  }
  return out
}

/** A line that ends with a link and is too long for `cols` columns, fitted by fitLine: the link is dropped whole (or cut in the
 * middle when it is the whole line), never left half at the end. Any other line is the host's to cut at the edge. The styling of the
 * surviving characters stays; a wrapped line is never cut. */
export function fitSpans(l: Line, cols: number): Line {
  const text = flat(l)
  if (l.wrap || l.button || cols <= 0 || text.length <= cols || !endsWithUrl(text)) return l
  const fitted = fitLine(text, cols)
  if (fitted === text) return l
  let common = 0
  while (common < fitted.length && fitted[common] === text[common]) common++
  const spans = firstChars(l.spans, common)
  const rest = fitted.slice(common)
  const last = spans[spans.length - 1]
  if (!last) return { ...l, spans: [{ text: rest }] }
  spans[spans.length - 1] = { ...last, text: last.text + rest }
  return { ...l, spans }
}
