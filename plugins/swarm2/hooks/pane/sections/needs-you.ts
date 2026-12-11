// NEEDS YOU: the top blocker and every attention item. This section is never cut: its budget is only what the others share.
import { topBlockerLines } from '../../top-blocker'
import { STATES } from '../legend'
import { heading, span, type Line } from '../line'
import type { PaneInput } from '../input'

const toneOf = (kind: string) => (kind === 'notice' || kind === 'plugin_outdated' ? STATES.attention.tone : kind.endsWith('blocked') ? STATES.failed.tone : STATES.attention.tone)

/** The section's lines, all of them whatever the budget (`rows` is accepted for the common section signature and ignored). */
export function needsYou(d: PaneInput, _rows = Infinity): Line[] {
  const out: Line[] = []
  if (d.blocker) {
    out.push(heading('TOP BLOCKER'))
    topBlockerLines(d.blocker, d.now).forEach((text, i) => {
      out.push({ spans: [span(`${i === 0 ? '! ' : '  '}${text}`, { color: i === 0 ? STATES.failed.tone : undefined, dim: i === 1 })], wrap: true })
    })
  }
  if (d.feed.attention.length > 0) {
    out.push(heading('NEEDS YOU'))
    for (const n of d.feed.attention) {
      out.push({ spans: [span(`! ${n.text}${n.url ? ` ${n.url}` : ''}`, { color: toneOf(n.kind) })], wrap: true })
    }
  }
  return out
}
