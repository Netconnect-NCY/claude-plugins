// NEEDS YOU: the top blocker and every attention item. This section is never cut: its budget is only what the others share.
import { topBlockerLines } from '../../top-blocker'
import { STATES } from '../legend'
import { heading, span, type Line } from '../line'
import type { PaneInput } from '../input'
import type { Attention } from '../../../types'

const kindTone = (kind: string) => (kind === 'notice' || kind === 'plugin_outdated' ? STATES.attention.tone : kind.endsWith('blocked') ? STATES.failed.tone : STATES.attention.tone)
/** The item's colour: by its level when present (decide red, review yellow, ambient none), else by kind. */
const toneOf = (n: Attention) => n.level === 'decide' ? STATES.failed.tone : n.level === 'review' ? STATES.attention.tone
  : n.level === 'ambient' ? STATES.info.tone : kindTone(n.kind)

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
      out.push({ spans: [span(`! ${n.level ? `[${n.level}] ` : ''}${n.text}${n.url ? ` ${n.url}` : ''}`, { color: toneOf(n) })], wrap: true })
    }
  }
  return out
}
