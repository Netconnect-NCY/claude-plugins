// The queue of each repo: unfinished runs in order, with what each waits for.
import type { QueueEntry } from '../../../types'
import { dependencyLine, queueRouting, queueStatus, queueTitle } from '../../queue'
import { STATES, stateOf } from '../legend'
import { badgeSpans, waitWhy } from '../badges'
import { heading, span, within, type Line } from '../line'
import type { PaneInput } from '../input'
import { ago, clock, riskText } from '../text'

/** The mark of a queue that is cut: the repo's own entries past the shown ones, or the repos past the shown ones. */
const partialBadge = span('partial', { bold: true, color: STATES.waiting.tone })

/** One queue entry: position, state mark and word, badges, who, title, requested routing, age; then why it waits, in plain words. */
export function queueLines(q: QueueEntry, now = Date.now()): Line[] {
  const s = queueStatus(q)
  const routing = queueRouting(q)
  const title = queueTitle(q.title)
  const why = waitWhy(q)
  const state = why?.state ?? stateOf(q.status)
  const detail = q.waiting_for_paths
    ? `${q.waiting_for_paths.blocking_pattern ? ` · ${q.waiting_for_paths.blocking_pattern}` : ''}${riskText(q.waiting_for_paths.conflict_risk, 'waits')}`
    : q.status === 'waiting_quota' ? ` · ${q.retry_at ? `retries ${clock(q.retry_at)}` : 'automatic retry pending'}`
    : q.status_reason === 'waiting_for_dependency' ? ` · ${dependencyLine(q.waiting_for_dependency) ?? 'waiting for its dependencies'}`
    : q.status_reason && q.status_reason !== 'waiting_for_paths' ? ` · ${q.status_reason}` : ''
  // a plain queued entry's first line already says it waits for a free place; every other wait gets its own line, why first
  const plain = why?.state.id === 'queued' && !detail
  const waits = why && !plain ? span(`     ${why.text}${detail}`, { color: why.state.tone })
    : detail ? span(`     ${detail.slice(3)}`, { dim: true }) : null
  return [
    { spans: [
      span('  '), span(String(q.position), { dim: true }), span(' '),
      span(`${s.glyph} ${s.word}`, { color: state.tone }),
      span(' · '), ...badgeSpans(q), q.mine ? span('you', { bold: true }) : span(q.requester ?? 'someone'),
      span(title ? ` · “${title}”` : ''),
      span(`${routing ? ` · ${routing}` : ''} · ${ago(q.since, now)}`, { dim: true }),
    ] },
    ...(waits ? [{ spans: [waits] }] : []),
  ]
}

/** One block per repo: its heading and entries; a short budget is shared out in order (a repo needs three rows to show), and the
 * repos left out are counted. */
export function queue(d: PaneInput, rows = Infinity): Line[] {
  const { repos, more_repos } = d.queue
  if (repos.length === 0 && more_repos === 0) return []
  const out: Line[] = []
  let left = rows - (more_repos > 0 ? 1 : 0)
  let shown = 0
  for (const r of repos) {
    // a repo's own share: what it needs, or what is left less the headings of the repos after it that still want room
    if (left < 3) break
    const head = heading(`${r.repo} queue`)
    if (r.more > 0) head.spans.push(span(' '), partialBadge, span(` +${r.more} more`, { dim: true }))
    const entries = r.entries.map(q => queueLines(q, d.now))
    const need = 1 + entries.reduce((n, e) => n + e.length, 0)
    const share = shown === repos.length - 1 || need <= left ? left : Math.max(3, Math.floor(left / (repos.length - shown)))
    out.push(head, ...within(entries, Math.min(need, share) - 1, d.cols))
    left -= Math.min(need, share)
    shown++
  }
  const hidden = repos.length - shown + more_repos
  const leftOut = `+${hidden} more repo${hidden === 1 ? '' : 's'}`
  if (more_repos > 0) out.push({ spans: [partialBadge, span(` ${leftOut}`)], dim: true })
  else if (hidden > 0) out.push({ spans: [span(leftOut, { dim: true })] })
  return out
}
