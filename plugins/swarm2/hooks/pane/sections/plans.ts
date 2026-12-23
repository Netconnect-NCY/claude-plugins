// The plans and tasks the owner may act on, then those the planners work on, then the running ones.
import type { PlanTask } from '../../../types'
import { queueTitle } from '../../queue'
import { line, moreLine, span, type Line } from '../line'
import type { PaneInput } from '../input'
import { badgeSpans } from '../badges'
import { two } from '../text'

/** More plans than this collapse to one count line. */
export const COLLAPSE_PLANS = 6

/** What a task says and who it waits for: 0 = the owner, 1 = a planner slot or planner, 2 = its running blocks. */
function planOf(t: PlanTask): { t: PlanTask; rank: number; word: string } | null {
  if (t.state === 'awaiting_confirmation' || t.state_reason === 'input_required') return { t, rank: 0, word: 'needs your answer' }
  if (t.state === 'plan_ready') {
    const at = t.auto_start_at ? new Date(t.auto_start_at) : null
    const word = at && !Number.isNaN(at.getTime())
      ? `plan ready: starts at ${two(at.getHours())}:${two(at.getMinutes())} or accept`
      : 'plan ready: accept'
    return { t, rank: 0, word }
  }
  if (t.state === 'awaiting_owner') return { t, rank: 0, word: 'waiting for owner approval' }
  if (t.state === 'planning') {
    return { t, rank: 1, word: t.state_reason?.startsWith('queued') ? 'planning: waiting for a planner slot' : 'planning: planner running' }
  }
  if (t.state === 'running') {
    const known = t.steps_done != null && t.steps_total != null
    return { t, rank: 2, word: known ? `running: block ${t.steps_done! + 1}/${t.steps_total}` : 'running' }
  }
  return null
}

/** One plan: the urgent badge in front when it has one, its status in words, the background mark when it has one, the waiting reason when it has one, then its title, dim. */
export function planLine(t: PlanTask, word: string): Line {
  const title = queueTitle(t.title)
  const background = t.priority === 'background' ? span(' · background') : null
  // a planner's reason is already in its status word, and input_required is the question itself; any other reason is shown as the server wrote it
  const said = t.state === 'planning' || t.state_reason === 'input_required'
  const reason = t.state_reason && !said ? span(` · ${t.state_reason}`) : null
  return line(span('  '), ...badgeSpans({ priority: t.priority, restarted: (t as { restarted?: unknown }).restarted }), span(word), ...[background, reason].filter(s => s !== null), span(title ? ` · “${title}”` : '', { dim: true }))
}

/** The plans of the feed, human-blocked first; more than six collapse to one count line; a short budget keeps what fits with "+N more". */
export function plans(d: PaneInput, rows = Infinity): Line[] {
  const shown = d.tasks.map(planOf).filter(p => p !== null).sort((a, b) => a.rank - b.rank)
  if (shown.length === 0 || rows <= 0) return []
  if (shown.length > COLLAPSE_PLANS) {
    const planning = shown.filter(p => p.rank === 1).length
    const waiting = shown.filter(p => p.rank === 0).length
    return [line(`${shown.length} plans · ${planning} planning · ${waiting} waiting for you`)]
  }
  const lines = shown.map(p => planLine(p.t, p.word))
  if (lines.length <= rows) return lines
  const keep = Math.max(0, rows - 1)
  return [...lines.slice(0, keep), moreLine(lines.length - keep, '  ')]
}
