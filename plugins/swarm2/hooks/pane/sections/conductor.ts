// QUEUE CONDUCTOR: which client holds the queue conductor lease of each project, one line per project with a holder. Advisory display
// only. The feed's optional `queue_conductors` is untrusted (the label and the holder are written by users): an older server omits it, a
// non-array reads as absent, a malformed entry drops only its own line, and nothing is drawn without a live holder.
import type { QueueConductor } from '../../../types'
import { formatDuration, truncateEnd } from '../format'
import { heading, span, within, type Line } from '../line'
import type { PaneInput } from '../input'

/** At most this many entries are read from the feed (the server sends at most 20). */
const MAX_ENTRIES = 50
/** A label or holder is cut to this many characters. */
const TEXT_MAX = 60
// ANSI escape sequences (CSI, OSC) whole, then every control, format (bidi, zero-width, joiners) and line-separator character.
const ESCAPES = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u009b[0-9;?]*[ -/]*[@-~]/g
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu

/** One line of user text: no escapes, controls, bidi or zero-width characters, whitespace collapsed, cut to `max` characters. */
export function cleanText(v: unknown, max = TEXT_MAX): string {
  if (typeof v !== 'string') return ''
  const text = v.slice(0, 2000).replace(ESCAPES, ' ').replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim()
  return truncateEnd(text, max)
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The valid entries of the feed's `queue_conductors`, in the server's order; undefined for a missing or non-array field. */
export function parseQueueConductors(v: unknown): QueueConductor[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out: QueueConductor[] = []
  for (const raw of v.slice(0, MAX_ENTRIES) as unknown[]) {
    if (!isObj(raw)) continue
    const { project_id, repo, mode, label, holder, expires_at } = raw
    if (typeof project_id !== 'string' || project_id === '' || (mode !== 'advisory' && mode !== 'enforced')) continue
    if (typeof expires_at !== 'string' || !Number.isFinite(Date.parse(expires_at))) continue
    const r = cleanText(repo, 100), l = cleanText(label), h = cleanText(holder)
    if (r === '' || l === '' || h === '') continue
    out.push({ project_id, repo: r, mode, label: l, holder: h, expires_at })
  }
  return out
}

export function conductor(d: PaneInput, rows = Infinity): Line[] {
  const live = (parseQueueConductors(d.queueConductors) ?? []).filter(c => Date.parse(c.expires_at) > d.now)
  if (live.length === 0) return []
  const entries = live.map((c): Line[] => {
    // the time left always stays; the text before it is shortened to what the pane's width leaves
    const left = `  ${formatDuration(Date.parse(c.expires_at) - d.now)} left`
    const text = truncateEnd(`${c.repo} ${c.label} · ${c.holder}`, Math.max(1, d.cols - left.length - 1))
    return [{ spans: [span(text), span(left, { dim: true })] }]
  })
  return [heading('QUEUE CONDUCTOR'), ...within(entries, rows - 1, d.cols)]
}
