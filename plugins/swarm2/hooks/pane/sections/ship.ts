// DELIVERY ("ship"): one summary line, then one row per change on its way to production.
import { STATES } from '../legend'
import { urgentBadge } from '../badges'
import { heading, span, within, type Line } from '../line'
import type { LiveCounts, PaneInput } from '../input'
import { formatDuration } from '../format'
import { clock } from '../text'
import type { Deployment } from '../../../types'

/** Hotfix lines shown under the DELIVERY heading; the feed sends them newest first and the rest are left out. */
export const HOTFIX_LINES = 3

/** The optional `hotfix` of a feed row (the lane's stage and seconds from approval to production). An older server sends none. */
interface HotfixFields { stage?: unknown; time_to_prod_s?: unknown }

/** One line per hotfix row: `HOTFIX #12 · stage deployed · to prod 8m`. A malformed field is left out, never shown. */
function hotfixLines(deployments: readonly Deployment[]): Line[] {
  return deployments.flatMap((d): Line[] => {
    const hf = (d as { hotfix?: HotfixFields | null }).hotfix
    if (!hf || typeof hf !== 'object') return []
    const stage = typeof hf.stage === 'string' && /^[a-z_]{1,32}$/.test(hf.stage) ? `stage ${hf.stage.replace(/_/g, ' ')}` : ''
    const toProd = formatDuration(typeof hf.time_to_prod_s === 'number' ? hf.time_to_prod_s * 1000 : NaN)
    const what = `HOTFIX${d.pr_number ? ` #${d.pr_number}` : ''}`
    return [{ spans: [...urgentBadge(), span([what, stage, toProd ? `to prod ${toProd}` : ''].filter(Boolean).join(' · '))] }]
  }).slice(0, HOTFIX_LINES)
}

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
  const head: Line[] = [summary, ...(dl.header ? [{ spans: [span(dl.header, { dim: true })] }] : []), ...hotfixLines(d.feed.deployments)]
  return [...head, ...within(rowsOut, rows - head.length, d.cols, dl.more)]
}
