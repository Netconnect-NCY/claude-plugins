// DELIVERY ("ship"): one summary line, then one row per change on its way to production.
import { STATES } from '../legend'
import { heading, span, within, type Line } from '../line'
import type { LiveCounts, PaneInput } from '../input'
import { clock } from '../text'

/** The DELIVERY heading with the control feed's live merge counts. A pane too narrow for it drops " · last: …" first, then " (24h N)". */
function liveHeading(live: LiveCounts, cols: number): Line {
  const today = `· live today ${live.today}`
  const day = ` (24h ${live.last_24h})`
  const last = live.last ? ` · last: #${live.last.pr_number} ${clock(live.last.at)}` : ''
  const fitting = [today + day + last, today + day, today].find(extra => `DELIVERY ${extra}`.length <= cols)
  return heading('DELIVERY', fitting ?? today)
}

/** The summary heading and the change rows (the repo once, dim, when every row is the same one); the rest as "+N more". */
export function ship(d: PaneInput, rows = Infinity): Line[] {
  const dl = d.delivery
  if (!dl) return []
  const rowsOut = dl.rows.map((r): Line[] => [{ spans: [
    span(`${r.mark ?? d.spin} `, { color: r.color }),
    r.dim ? span(r.text) : span(r.text, { dim: r.color !== STATES.failed.tone }),
  ], dim: r.dim }])
  const summary = d.live ? liveHeading(d.live, d.cols) : heading(dl.summary)
  const head: Line[] = [summary, ...(dl.header ? [{ spans: [span(dl.header, { dim: true })] }] : [])]
  return [...head, ...within(rowsOut, rows - head.length, d.cols, dl.more)]
}
