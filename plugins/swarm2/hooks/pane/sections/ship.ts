// DELIVERY ("ship"): one summary line, then one row per change on its way to production.
import { STATES } from '../legend'
import { heading, span, within, type Line } from '../line'
import type { PaneInput } from '../input'

/** The summary heading and the change rows (the repo once, dim, when every row is the same one); the rest as "+N more". */
export function ship(d: PaneInput, rows = Infinity): Line[] {
  const dl = d.delivery
  if (!dl) return []
  const rowsOut = dl.rows.map((r): Line[] => [{ spans: [
    span(`${r.mark ?? d.spin} `, { color: r.color }),
    r.dim ? span(r.text) : span(r.text, { dim: r.color !== STATES.failed.tone }),
  ], dim: r.dim }])
  const head: Line[] = [heading(dl.summary), ...(dl.header ? [{ spans: [span(dl.header, { dim: true })] }] : [])]
  return [...head, ...within(rowsOut, rows - head.length, d.cols, dl.more)]
}
