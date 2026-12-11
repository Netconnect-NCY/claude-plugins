// Text helpers shared by every pane section: the one duration formatter and the truncation helpers. Pure.

const two = (n: number) => (n < 10 ? `0${n}` : String(n))

/**
 * "45s", "8m", "1h07", "2d03": a duration given in milliseconds. `precise` keeps the seconds under ten minutes ("1m40s"),
 * which is how a CI job is timed. "" for a negative or invalid duration.
 */
export function formatDuration(ms: number, precise = false): string {
  if (!Number.isFinite(ms) || ms < 0) return ''
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (precise && s < 600) return s % 60 ? `${Math.floor(s / 60)}m${two(s % 60)}s` : `${s / 60}m`
  if (s < 3600 && Math.round(s / 60) < 60) return `${Math.round(s / 60)}m`
  const minutes = Math.round(s / 60)
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h${two(minutes % 60)}`
  return `${Math.floor(hours / 24)}d${two(hours % 24)}`
}

/** Local HH:MM of a time in milliseconds, "?" when it is not one. */
export function hhmm(at: number | null | undefined): string {
  if (at === null || at === undefined || !Number.isFinite(at)) return '?'
  const d = new Date(at)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

/** The text cut to `max` characters with the end replaced by an ellipsis ("deploy to pro…"). */
export function truncateEnd(text: string, max: number): string {
  if (max <= 0) return ''
  if (text.length <= max) return text
  return max === 1 ? '…' : `${text.slice(0, max - 1)}…`
}

/** The text cut to `max` characters with the middle replaced by an ellipsis, keeping both ends ("acme/ap…-service"). */
export function truncateMiddle(text: string, max: number): string {
  if (max <= 0) return ''
  if (text.length <= max) return text
  if (max <= 2) return truncateEnd(text, max)
  const keep = max - 1
  const head = Math.ceil(keep / 2)
  return `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`
}

/** "+3 more" (the line every truncated section ends with). */
export const moreText = (n: number): string => `+${n} more`

const TRAILING_URL = /\s*https?:\/\/\S*$/

/** True when the last word of the text is a link (whole or cut). */
export const endsWithUrl = (text: string): boolean => /(^|\s)https?:\/\/\S*$/.test(text)

/**
 * A line fitted to `cols` columns. A line that fits is returned as it is. One that does not is cut at its end, but a link at
 * its end is never left half there: it is dropped whole and the text before it is cut instead. A line that is nothing but a
 * link is cut in the middle so both ends of it stay readable.
 */
export function fitLine(text: string, cols: number): string {
  if (cols <= 0 || text.length <= cols) return text
  const urlOnly = /^\s*https?:\/\/\S+$/.test(text)
  if (urlOnly) {
    const indent = /^\s*/.exec(text)![0]
    return indent + truncateMiddle(text.slice(indent.length), Math.max(1, cols - indent.length))
  }
  let head = text
  while (endsWithUrl(head)) head = head.replace(TRAILING_URL, '')
  let cut = truncateEnd(head, cols)
  // a link the cut ran through is never the end of the line
  while (endsWithUrl(cut.replace(/…$/, ''))) cut = truncateEnd(cut.replace(/…$/, '').replace(TRAILING_URL, ''), cols)
  return cut
}
