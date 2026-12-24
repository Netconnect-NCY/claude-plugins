// UNRESOLVED WORK: every plan, change and attention item that still needs an end, in numbers, however short the lists of the feed are.
// Never more than six lines; without the field (an older server, a failed read) nothing is drawn.
import type { Unresolved, UnresolvedSubject } from '../../../types'
import { formatDuration, hhmm, truncateEnd, truncateMiddle } from '../format'
import { STATES } from '../legend'
import { heading, span, type Line } from '../line'
import type { PaneInput } from '../input'
import { short } from '../text'

export const UNRESOLVED_TOOL = 'swarm_unresolved_work'
const DAY_MS = 86_400_000

/** The first text that fits `cols`, else the last (shortest) one. */
const fitting = (cols: number, ...texts: string[]): string => texts.find(t => t.length <= cols) ?? texts.at(-1)!

/** The time of the numbers: a clock time today, an age once it is a day old. */
function asOf(u: Unresolved, now: number): string {
  const at = Date.parse(u.as_of)
  return now - at >= DAY_MS ? `as of ${formatDuration(now - at)} ago` : `as of ${hhmm(at)}`
}

function ages(u: Unresolved, cols: number): string {
  const all: [string, number][] = [['<24h', u.by_age.under_24h], ['1-7d', u.by_age['1_to_7d']], ['7-30d', u.by_age['7_to_30d']], ['>30d', u.by_age.over_30d]]
  const text = (list: [string, number][], sep: string) => `  ${list.map(([label, n]) => `${label}: ${n}`).join(sep)}`
  const some = all.filter(([, n]) => n > 0)
  return fitting(cols, text(all, ' · '), text(some, ' · '), text(some, ' '))
}

/** "  oldest 45d00 · failed · acme/app change 1a2b3c4d": the age and state first, the repo shortened when the pane is narrow. */
function subjectText(label: string, s: UnresolvedSubject, d: PaneInput): string {
  const head = `  ${label} ${formatDuration(Math.max(0, d.now - Date.parse(s.since)))} · ${s.state.replace(/_/g, ' ')}`
  const tail = ` ${s.kind} ${short(s.id)}`
  const room = d.cols - head.length - tail.length - 3
  return room >= Math.min(8, s.repo.length) ? `${head} · ${truncateMiddle(s.repo, room)}${tail}` : fitting(d.cols, `${head} ·${tail}`, truncateEnd(head, d.cols))
}

/** What the header says when the section has no room: "121 unresolved", nothing without unresolved work. */
export function unresolvedHeaderText(d: PaneInput): string {
  const u = d.unresolved
  return u && (u.total > 0 || u.partial) ? `${u.total} unresolved${u.partial ? ' (partial)' : ''}` : ''
}

/** The section within `rows`: cut short, the least telling lines go first and nothing is counted as "more" (the total says it all). */
export function unresolved(d: PaneInput, rows = Infinity): Line[] {
  const u = d.unresolved
  if (!u || rows <= 0) return []
  const time = asOf(u, d.now)
  const facts = [
    String(u.total),
    u.partial ? 'partial' : '',
    u.raw_attention !== u.total ? `${u.raw_attention} attention item${u.raw_attention === 1 ? '' : 's'}` : '',
    u.needs_evidence_check > 0 ? `${u.needs_evidence_check} to check for delivery` : '',
  ].filter(Boolean)
  const title = 'UNRESOLVED WORK'
  // each extra fact stays only whole; the total and the partial marker are never dropped
  const least = u.partial ? 2 : 1
  while (facts.length > least && `${title} ${facts.join(' · ')}`.length > d.cols) facts.pop()
  if (u.total === 0) return [heading(title, [...facts, time].join(' · '))]
  const head = heading(`${title} ${facts.join(' · ')}`.length > d.cols ? 'UNRESOLVED' : title, facts.join(' · '))
  const { oldest_actionable: oldest, newest_actionable: newest } = u
  const dim = (text: string): Line => ({ spans: [span(text, { dim: true })] })
  // in drawing order; `rank` is who stays when the rows are short (0 first)
  const lines: { rank: number; line: Line }[] = [
    { rank: 0, line: head },
    { rank: 2, line: { spans: [span(ages(u, d.cols), { color: STATES.waiting.tone })] } },
    ...(oldest ? [{ rank: 3, line: { spans: [span(subjectText('oldest', oldest, d))] } }] : []),
    ...(newest && newest.id !== oldest?.id ? [{ rank: 5, line: { spans: [span(subjectText('newest', newest, d))] } }] : []),
    { rank: 1, line: dim(fitting(d.cols, `  ${time} · full list: ${UNRESOLVED_TOOL}`, `  ${time} ${UNRESOLVED_TOOL}`, `  ${UNRESOLVED_TOOL}`)) },
    { rank: 4, line: dim(`  ${u.url}`) },
  ]
  const kept = new Set([...lines].sort((a, b) => a.rank - b.rank).slice(0, rows))
  return lines.filter(l => kept.has(l)).map(l => l.line)
}
