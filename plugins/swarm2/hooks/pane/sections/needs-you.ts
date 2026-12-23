// NEEDS YOU: the top blocker and every attention item. This section is never cut: its budget is only what the others share.
import { topBlockerLines } from '../../top-blocker'
import { STATES } from '../legend'
import { heading, span, type Line } from '../line'
import type { PaneInput } from '../input'
import type { Attention, Run } from '../../../types'
import { short } from '../text'

const kindTone = (kind: string) => (kind === 'notice' || kind === 'plugin_outdated' ? STATES.attention.tone : kind.endsWith('blocked') ? STATES.needsYou.tone : STATES.attention.tone)
/** The item's colour from the pane's table: by its level when present (decide: needs you, red; review: a notice, yellow; ambient none), else by kind. */
const toneOf = (n: Attention) => n.level === 'decide' ? STATES.needsYou.tone : n.level === 'review' ? STATES.attention.tone
  : n.level === 'ambient' ? STATES.info.tone : kindTone(n.kind)

/** One open agent question of a run (Agent Protocol v1): its index, the agent's text and the attempt it belongs to. */
export interface AgentAsk { index: number; text: string; attempt_id: string }

const MAX_ASK_CHARS = 120
const MAX_ASKS_PER_RUN = 3
const MAX_ASKS = 5
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The open agent questions a run's feed row carries in `agent_asks` (an older server sends none: nothing is drawn). Anything malformed, already
 * answered or without a valid attempt id is left out; the text is data from the agent: one line, control characters dropped, cut short.
 */
export function agentAsks(r: Run): AgentAsk[] {
  const raw = (r as { agent_asks?: unknown }).agent_asks
  if (!Array.isArray(raw)) return []
  const out: AgentAsk[] = []
  for (const a of raw) {
    if (!a || typeof a !== 'object') continue
    const { index, text, attempt_id, answered } = a as Record<string, unknown>
    if (answered === true || !Number.isInteger(index) || (index as number) < 0 || typeof text !== 'string' || typeof attempt_id !== 'string' || !ID.test(attempt_id)) continue
    const line = text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!line) continue
    out.push({ index: index as number, text: line.length > MAX_ASK_CHARS ? `${line.slice(0, MAX_ASK_CHARS - 1)}…` : line, attempt_id })
    if (out.length === MAX_ASKS_PER_RUN) break
  }
  return out
}

/** The section's lines, all of them whatever the budget (`rows` is accepted for the common section signature and ignored). */
export function needsYou(d: PaneInput, _rows = Infinity): Line[] {
  const out: Line[] = []
  if (d.blocker) {
    out.push(heading('TOP BLOCKER'))
    topBlockerLines(d.blocker, d.now).forEach((text, i) => {
      out.push({ spans: [span(`${i === 0 ? '! ' : '  '}${text}`, { color: i === 0 ? STATES.needsYou.tone : undefined, dim: i === 1 })], wrap: true })
    })
  }
  const asking = d.mine.map(r => ({ r, asks: agentAsks(r) })).filter(x => x.asks.length > 0)
  if (asking.length > 0) {
    out.push(heading('AGENT ASKS'))
    let shown = 0
    for (const { r, asks } of asking) {
      for (const a of asks) {
        if (shown === MAX_ASKS) break
        shown++
        out.push({ spans: [span(`? ${r.repo} ${short(r.run_id)} asks #${a.index}: ${a.text}`, { color: STATES.needsYou.tone })], wrap: true })
      }
    }
    const total = asking.reduce((n, x) => n + x.asks.length, 0)
    if (total > shown) out.push({ spans: [span(`  +${total - shown} more open question${total - shown === 1 ? '' : 's'}`, { dim: true })] })
    out.push({ spans: [span('  Ask the user, then answer with swarm_run_reply (run_id, attempt_id, question_index); never answer for them.', { dim: true })], wrap: true })
  }
  if (d.feed.attention.length > 0) {
    out.push(heading('NEEDS YOU'))
    for (const n of d.feed.attention) {
      out.push({ spans: [span(`! ${n.level ? `[${n.level}] ` : ''}${n.text}${n.url ? ` ${n.url}` : ''}`, { color: toneOf(n) })], wrap: true })
    }
  }
  return out
}
