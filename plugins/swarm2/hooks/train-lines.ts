// The merge train's own lines under a project header in the Swarm2 pane (docs/TRAIN.md "Pane"), from the control feed's optional
// Project.train.detail (docs/contracts/control-feed.d.ts TrainDetail). Pure: the feed value is untrusted, anything malformed yields
// null and the pane falls back to the one-line summary on the header (as for an older server without the field).
import { elapsed } from './ci'
import { STATES, type Tone } from './pane/legend'

/** Colours from the pane's one table (pane/legend.ts STATES): the train is on its way to main (cyan), held red, notices yellow. */
export type TrainLineColor = Tone | undefined
export interface TrainLine { text: string; color: TrainLineColor; dim?: boolean }

const record = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
const str = (v: unknown) => typeof v === 'string' && v ? v : null
const time = (v: unknown) => { const s = str(v); const t = s ? Date.parse(s) : NaN; return Number.isNaN(t) ? null : t }
const prs = (v: unknown) => (Array.isArray(v) ? v : []).filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const prList = (list: number[]) => list.length ? ` (${list.slice(0, 12).map(n => `#${n}`).join(', ')}${list.length > 12 ? `, +${list.length - 12}` : ''})` : ''
const hhmm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const minutes = (m: number) => m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`

const RESULT: Record<string, string> = { green: '✓', flaky_green: '✓ (flaky)', red: '✗ red', interaction: '✗ interaction', main_red: '✗ main red',
  released: 'released per-PR', abandoned: 'abandoned' }

/** "train_requeue_cap" → "requeue cap". */
const reasonText = (r: string) => r.replace(/^train_/, '').replace(/_/g, ' ')

interface Left { pr: number | null; reason: string }
/** The batch's members that left it (the feed's current.evicted); null when an older server omits it. */
const lefts = (v: unknown): Left[] | null => Array.isArray(v)
  ? v.map(record).flatMap(e => e && str(e.reason) ? [{ pr: prs([e.pr])[0] ?? null, reason: str(e.reason)! }] : []) : null

/** "5 evicted: member ineligible ×5 (#2162, #2163); batch red ×1 (#2164)": grouped by reason, in the order they first left. */
function leftText(evicted: Left[]): string {
  const groups = new Map<string, { count: number; prs: number[] }>()
  for (const e of evicted) {
    const g = groups.get(e.reason) ?? { count: 0, prs: [] }
    g.count++
    if (e.pr !== null) g.prs.push(e.pr)
    groups.set(e.reason, g)
  }
  return `${evicted.length} evicted: ${[...groups].map(([reason, g]) => `${reasonText(reason)} ×${g.count}${prList(g.prs)}`).join('; ')}`
}

/** The batch's members: the PR list as before, or with the feed's evicted list " · 3 of 8 (#…) · 5 evicted: …". */
const roster = (members: number[], evicted: Left[] | null) => evicted === null ? prList(members)
  : ` · ${members.length} of ${members.length + evicted.length}${prList(members)}${evicted.length ? ` · ${leftText(evicted)}` : ''}`

function ciText(ci: Record<string, unknown> | null, now: number): string | null {
  if (!ci) return null
  const status = str(ci.status)
  const started = time(ci.started_at), queued = time(ci.dispatched_at)
  if (status === 'completed') return null
  if (status !== 'in_progress' || started === null) return `CI queued (waiting for pod slots${queued !== null ? ` ${elapsed(now - queued)}` : ''})`
  const total = num(ci.shards_total), done = num(ci.shards_done)
  return `CI${total ? ` ${done ?? 0}/${total} shards` : ' running'} ${elapsed(now - started)}`
}

/** The train block's lines, or null when the feed carries no (well-formed) detail. */
export function trainLines(detail: unknown, now = Date.now()): TrainLine[] | null {
  const d = record(detail)
  const today = record(d?.today)
  const batchMax = num(d?.batch_max), maxWait = num(d?.max_wait_minutes)
  if (!d || !today || batchMax === null || maxWait === null) return null
  const lines: TrainLine[] = []

  // L1: mode, parameters, the last finished batch.
  const last = record(d.last)
  let l1 = d.merge_mode === 'per_pr' ? '🚂 train · per PR (switched off, finishing)'
    : `🚂 train · batched (max ${batchMax}, seals after ${maxWait} min${d.start_when_idle === true ? ', starts when idle' : ''})`
  if (last) {
    const result = str(last.result) ?? '?', size = num(last.size) ?? 0
    const at = time(last.merged_at) ?? time(last.at)
    const merged = result === 'green' || result === 'flaky_green'
    l1 += ` · last batch ${RESULT[result] ?? result} ${plural(size, 'change')}${merged ? ' merged' : ''}${at !== null ? ` ${hhmm(at)}` : ''}`
  }
  lines.push({ text: l1, color: STATES.shipping.tone })

  // L2: the batch in flight.
  const cur = record(d.current)
  if (cur) {
    const phase = str(cur.phase)
    const members = prs(cur.members)
    const evicted = lefts(cur.evicted)
    const id = (str(cur.batch_id) ?? '').slice(0, 8)
    let text: string
    if (phase === 'merging') text = `merging batch ${id}${roster(members, evicted)}`
    else if (phase === 'done' || phase === 'held') text = `${phase === 'held' ? 'held' : 'deploying'} batch ${id}${roster(members, evicted)}`
    else {
      const ci = ciText(record(cur.ci), now)
      text = ci?.startsWith('CI queued') ? `sealed, ${ci} · batch ${id}${roster(members, evicted)}`
        : `${phase === 'main_check' ? 'checking main for' : 'building'} batch ${id}${evicted === null ? ` · ${plural(members.length, 'member')}${prList(members)}` : roster(members, evicted)}${ci ? ` · ${ci}` : ''}`
    }
    lines.push({ text, color: STATES.shipping.tone })
  }

  // L3: the waiting cohort. Per-PR mode with no batch in flight has no seal to wait for: the changes are finishing.
  const waiting = prs(d.waiting_prs)
  const seals = time(d.seals_at)
  if (d.merge_mode === 'per_pr' && !cur) {
    if (waiting.length) lines.push({ text: `${waiting.length} finishing per PR${prList(waiting)}`, color: undefined })
  } else if (waiting.length || seals !== null) {
    let text = `${waiting.length} waiting${prList(waiting)}`
    if (d.release_requested === true) text += ' · releasing now'
    else if (seals !== null) text += ` · next seals in ${Math.max(0, Math.ceil((seals - now) / 60_000))}m (or at ${plural(batchMax, 'change')})`
    lines.push({ text, color: undefined })
  }

  // An urgent merge hold keeping the train waiting, when the feed names its PR (an older or current server may omit it).
  const hold = prs([d.urgent_hold_pr])[0]
  if (hold !== undefined) lines.push({ text: `waits for urgent #${hold}`, color: STATES.waiting.tone })

  for (const h of (Array.isArray(d.held) ? d.held : []).map(record)) {
    if (!h) continue
    const sha = str(h.sha)
    lines.push({ text: `held: ${str(h.branch) ?? 'main'} red${sha ? ` at ${sha.slice(0, 7)}` : ''} (release with swarm_train_release)`, color: STATES.failed.tone })
  }

  const evicted = (Array.isArray(d.evicted_hour) ? d.evicted_hour : []).map(record)
    .flatMap(e => e && str(e.reason) && num(e.count) ? [{ reason: reasonText(str(e.reason)!), count: num(e.count)! }] : [])
  if (evicted.length) {
    const total = evicted.reduce((a, e) => a + e.count, 0)
    lines.push({ text: `evicted last hour: ${total} (${evicted.map(e => `${e.reason} ${e.count}`).join(', ')})`, color: STATES.attention.tone })
  }

  const batches = num(today.batches) ?? 0
  if (batches > 0) {
    const median = num(today.median_minutes)
    lines.push({ text: `today: ${plural(batches, 'batch')}`.replace(/batchs$/, 'batches') + `, ${plural(num(today.merged) ?? 0, 'change')} merged, ${num(today.red) ?? 0} red`
      + (median !== null ? `, median batch time ${minutes(median)}` : ''), color: undefined, dim: true })
  }
  return lines
}
