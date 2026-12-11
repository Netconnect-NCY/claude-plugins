// The pane's head: the environment badge with the roll-up of what is going on, a stale marker when the feed stopped
// arriving, then the warnings (local edits ON, the feed's error).
import { moving } from '../delivery'
import { STATES } from './legend'
import { formatDuration } from './format'
import { span, type Line, type Span } from './line'
import type { PaneInput } from './input'

/** The roll-up parts, most urgent first: what needs the viewer, what runs, what waits, what deploys. */
export function rollUp(d: PaneInput): string[] {
  const f = d.feed
  const waiting = f.runs.filter(r => r.status === 'waiting_quota').length
  const running = d.mine.filter(r => r.status !== 'waiting_quota').length + f.others.reduce((n, o) => n + o.active_runs, 0)
  const deploying = f.deployments.filter(moving).length
  const needs = f.attention.length + (d.blocker ? 1 : 0)
  return [
    needs ? `${needs} need${needs === 1 ? 's' : ''} you` : '',
    running ? `${running} running` : '',
    waiting ? `${waiting} waiting for quota` : '',
    deploying ? `${deploying} deploying` : '',
  ].filter(Boolean)
}

/** How long the feed has been silent, in whole minutes once past one ("stale 1m" at 95 s), seconds before that. */
const staleAge = (ms: number): number => (ms >= 60_000 ? ms - (ms % 60_000) : ms)

/** The header lines: the badge and roll-up (with the stale marker), then each warning. */
export function header(d: PaneInput): Line[] {
  const env = d.env
  const parts = rollUp(d)
  const checked = d.feed.checkedAt !== null ? Date.parse(d.feed.checkedAt) : NaN
  const spans: Span[] = [
    span(`● ${env.name}`, { bold: true, color: env.name === 'PROD' ? undefined : env.name === 'DEV' ? STATES.done.tone : STATES.waiting.tone }),
    span(` · ${parts.length ? parts.join(' · ') : 'idle'}`, { dim: parts.length === 0, color: d.feed.attention.length || d.blocker ? undefined : undefined }),
  ]
  if (d.stale) spans.push(span(` · ⚠ stale ${formatDuration(staleAge(d.now - checked))}`, { bold: true, color: STATES.waiting.tone }))
  const out: Line[] = [{ spans }]
  if (d.local) out.push({ spans: [span('⚠ local edits ON — writes to Swarm2 repos are allowed in this session (/swarm2-local off)', { bold: true, color: STATES.failed.tone })], wrap: true })
  if (d.feed.error) out.push({ spans: [span(d.feed.error, { color: STATES.waiting.tone })], wrap: true })
  return out
}
