import type { Deployment } from '../types'
import { deploymentPhase, observationLabel, oneLine } from './toasts'
import { formatDuration } from './pane/format'

// The DELIVERY section of the pane (README "Pane"): one summary line and one row per change (its most
// decisive deployment, the others folded into a "+N replaced" suffix), newest first. Pure: the pane
// passes the feed's deployments and the clock. A feed from an older server (no DELIVERY fields) keeps the old row text.

export const DELIVERY_ROWS = 10
const DONE = new Set(['succeeded', 'failed', 'cancelled', 'superseded', 'outcome_unknown'])
const DAY = 86_400_000

export type DeliveryRow = {
  /** ✓ live, ✗ failed, ? outcome unknown, ↷ replaced by a newer deploy, • skipped or cancelled, ⏸ awaiting approval;
   * null = running (the pane draws its spinner) */
  mark: string | null
  color: 'green' | 'red' | 'yellow' | undefined
  /** the whole row dim (a skipped deploy) */
  dim: boolean
  /** the text after the mark */
  text: string
}

export type DeliverySection = { summary: string; header: string | null; rows: DeliveryRow[]; more: number }

const two = (n: number) => (n < 10 ? `0${n}` : String(n))
const time = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isNaN(t) ? null : t
}

/** Local HH:MM, with an MM-DD date prefix when it is not today. */
export function stamp(iso: string | null | undefined, now: number): string {
  const t = time(iso)
  if (t === null) return '?'
  const d = new Date(t), today = new Date(now)
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`
  return d.toDateString() === today.toDateString() ? hm : `${two(d.getMonth() + 1)}-${two(d.getDate())} ${hm}`
}

/** A duration as 45s, 8m or 1h07. */
export function span(ms: number): string {
  return formatDuration(Math.max(0, ms))
}

/** True when the server sent any DELIVERY field for the row. */
export function enriched(d: Deployment): boolean {
  return ['pr_number', 'title', 'via', 'merged_at', 'started_at', 'finished_at', 'carried', 'reason_text', 'main_ahead']
    .some(k => (d as Record<string, unknown>)[k] !== undefined)
}

const shortRepo = (repo: string) => repo.slice(repo.lastIndexOf('/') + 1)
const prs = (list: number[], count: number) =>
  `${list.map(n => `#${n}`).join(', ')}${count > list.length ? `, +${count - list.length}` : ''}`

/** A succeeded record that no deploy ran for ("skipped: no deployable changes"): finished, never ✓. */
const skippedRun = (d: Deployment) => d.status === 'succeeded' && /^skipped\b/i.test(d.reason_text ?? d.reason ?? '')
/** The change reached its target. */
const live = (d: Deployment) => d.status === 'succeeded' && !skippedRun(d)
/** Already_live is a server reason prefixed with its code: "already_live: the target's deployed revision equals the merge SHA …". */
const duplicate = (d: Deployment) => d.status === 'superseded' && /^already_live\b/i.test(d.reason ?? '')
/** Finished: the pane draws no spinner for it. */
export const settled = (d: Deployment) => DONE.has(d.status) || skippedRun(d)

/** The row as older plugins drew it: `✓ owner/repo → prod 00:45`. */
export function legacyRow(d: Deployment, now: number): DeliveryRow {
  const tail = d.source === 'external' ? `external · ${observationLabel(d)}`
    : live(d) ? stamp(d.updated_at, now).slice(-5) : deploymentPhase(d)
  return {
    ...look(d),
    text: `${d.repo} → ${d.target} ${tail}${d.reason ? ` · ${oneLine(d.reason, 200)}` : ''}`
      + `${d.pipeline_url && !settled(d) ? ` · ${d.pipeline_url}` : ''}`,
  }
}

/** The mark, colour and dimming of a row; a row still moving has no mark (the pane's spinner). */
function look(d: Deployment): Pick<DeliveryRow, 'mark' | 'color' | 'dim'> {
  if (live(d)) return { mark: '✓', color: 'green', dim: false }
  if (d.status === 'failed') return { mark: '✗', color: 'red', dim: false }
  if (d.status === 'outcome_unknown') return { mark: '?', color: 'red', dim: false }
  if (d.status === 'superseded') return { mark: '↷', color: undefined, dim: true }
  if (settled(d)) return { mark: '•', color: undefined, dim: true }
  if (d.status === 'awaiting_approval') return { mark: '⏸', color: 'yellow', dim: false }
  return { mark: null, color: 'yellow', dim: false }
}

/** Still moving: the pane draws its spinner for it, and the status line and activity check count it. A waiting row has its mark. */
export const moving = (d: Deployment) => look(d).mark === null

function how(d: Deployment): string | null {
  if (d.via === 'train') return d.train_members ? `train (${d.train_members} change${d.train_members === 1 ? '' : 's'})` : 'train'
  if (d.via === 'direct') return 'direct'
  if (d.via === 'human') return 'human merge'
  return null
}

const sameChange = (a: Deployment, b: Deployment) => a.repo === b.repo
  && ((a.pr_number !== undefined && a.pr_number === b.pr_number) || (!!a.merge_sha && a.merge_sha === b.merge_sha))
const sameDeploy = (a: Deployment, b: Deployment) => sameChange(a, b) && a.target === b.target
const label = (d: Deployment) => (d.pr_number ? `#${d.pr_number}` : (d.merge_sha ?? '').slice(0, 8) || 'a newer deploy')

/** The later live deploy that carried this deploy's merge: same merge, or listing its PR among the merges it carried. */
function successor(d: Deployment, all: readonly Deployment[]): Deployment | undefined {
  const from = time(d.started_at ?? d.updated_at) ?? 0
  return all.filter(o => o !== d && live(o) && o.repo === d.repo && o.target === d.target
    && (time(o.finished_at ?? o.updated_at) ?? 0) >= from
    && ((!!d.merge_sha && o.merge_sha === d.merge_sha) || (d.pr_number !== undefined && !!o.carried?.pr_numbers.includes(d.pr_number))))
    .sort((a, b) => (time(a.finished_at ?? a.updated_at) ?? 0) - (time(b.finished_at ?? b.updated_at) ?? 0))[0]
}

/** A row the same change's live deploy makes redundant, so the change shows one current line: a waiting deploy (the change is
 * already live), or a settled one that started before that live deploy finished. Failures stay: a failed attempt is news. */
function redundant(d: Deployment, all: readonly Deployment[]): boolean {
  if (live(d) || d.status === 'failed' || d.status === 'outcome_unknown') return false
  return all.some(o => o !== d && live(o) && sameDeploy(d, o)
    && (d.status === 'awaiting_approval' || (settled(d) && (time(o.finished_at ?? o.updated_at) ?? 0) >= (time(d.started_at ?? d.updated_at) ?? 0))))
}

/** Why a finished deploy did not go live: a skip, a supersede (by the newer deploy that went live), an unknown outcome or a failure;
 * a replaced revision_mismatch failure names when its successor went live. */
function why(d: Deployment, now: number, all: readonly Deployment[]): string | null {
  if (skippedRun(d)) return oneLine(d.reason_text ?? d.reason ?? 'skipped', 120)
  if (duplicate(d)) {
    const twin = all.find(o => o !== d && live(o) && sameDeploy(d, o))
    return `already live via ${twin ? `${label(twin)} at ${stamp(twin.finished_at ?? twin.updated_at, now)}` : 'an earlier deploy'}`
  }
  if (d.status === 'superseded' || d.status === 'cancelled') {
    const next = successor(d, all)
    if (next) return `${d.status === 'superseded' ? 'superseded by' : 'went live with'} ${label(next)} at ${stamp(next.finished_at ?? next.updated_at, now)}`
    if (d.status === 'superseded') return d.reason_text ?? 'superseded by a newer deploy'
  }
  if (d.status === 'failed' && d.replaced_live_at) return `replaced by a newer deploy (its code went live at ${stamp(d.replaced_live_at, now)})`
  if (d.reason_text) return d.reason_text
  if (d.status === 'cancelled') return 'cancelled'
  if (d.status === 'outcome_unknown') return 'outcome unknown'
  if (d.status === 'failed') return d.reason ? `failed: ${oneLine(d.reason, 120)}` : 'failed'
  return null
}

/** One DELIVERY row: `✓ 00:45 #849 Finish NCI deployment observability · merged 00:37 → live 8m · direct · +2 carried (#846, #787)`. */
export function deliveryRow(d: Deployment, now: number, withRepo: boolean, all: readonly Deployment[] = []): DeliveryRow {
  if (!enriched(d)) return legacyRow(d, now)
  const done = settled(d)
  const at = live(d) ? d.finished_at ?? d.updated_at : d.started_at ?? d.updated_at
  const what = [d.pr_number ? `#${d.pr_number}` : null, d.title ? oneLine(d.title, 80) : null].filter(Boolean).join(' ')
    || (d.merge_sha ? d.merge_sha.slice(0, 8) : '')
  const head = [stamp(at, now), withRepo ? shortRepo(d.repo) : null, what, d.target !== 'prod' ? `→ ${d.target}` : null]
    .filter(Boolean).join(' ')
  const parts = [head]
  if (d.source === 'external') parts.push(`external · ${observationLabel(d)}`)
  if (live(d)) {
    const merged = time(d.merged_at), liveAt = time(d.finished_at)
    if (merged !== null) parts.push(`merged ${stamp(d.merged_at, now)}${liveAt !== null ? ` → live ${span(liveAt - merged)}` : ''}`)
    const via = how(d)
    if (via) parts.push(via)
    if (d.carried && d.carried.count > 0) parts.push(`+${d.carried.count} carried (${prs(d.carried.pr_numbers, d.carried.count)})`)
  } else if (done) {
    const reason = why(d, now, all)
    if (reason) parts.push(reason)
  } else {
    const since = time(d.started_at ?? d.updated_at)
    parts.push(`${deploymentPhase(d).replace(/_/g, ' ')}${since !== null ? ` ${span(now - since)}` : ''}`)
    if (d.pipeline_url) parts.push(d.pipeline_url)
  }
  return { ...look(d), text: parts.join(' · ') }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** `DELIVERY · 24 h: 10 live · 2 skipped · 0 failed · median merge→live 4m · main ahead of prod: 1 (#850)`; the median and the
 * main-ahead part only when the server sends what they need. */
export function deliverySummary(deployments: readonly Deployment[], now: number): string {
  const day = deployments.filter(d => { const t = time(d.finished_at ?? d.updated_at); return t !== null && now - t < DAY })
  const n = (status: string) => day.filter(d => d.status === status).length
  const parts = [`24 h: ${day.filter(live).length} live`, `${day.filter(d => d.status === 'cancelled' || skippedRun(d)).length} skipped`,
    `${n('failed')} failed`]
  const lags = day.flatMap(d => {
    const merged = time(d.merged_at), liveAt = time(d.finished_at)
    return live(d) && merged !== null && liveAt !== null && liveAt >= merged ? [liveAt - merged] : []
  })
  if (lags.length) parts.push(`median merge→live ${span(median(lags))}`)
  const lives = deployments.filter(d => live(d) && d.main_ahead)
  const latest = lives.find(d => d.target === 'prod') ?? lives[0]
  if (latest?.main_ahead) {
    const a = latest.main_ahead
    parts.push(a.count === 0 ? `${latest.target} = main` : `main ahead of ${latest.target}: ${a.count} (${prs(a.pr_numbers, a.count)})`)
  }
  return `DELIVERY · ${parts.join(' · ')}`
}

/** The rows of each change (repo plus PR, or merge SHA without a PR), in the order of each change's newest row. */
function byChange(sorted: readonly Deployment[]): Deployment[][] {
  const groups = new Map<string, Deployment[]>()
  for (const d of sorted) {
    const key = d.pr_number !== undefined && d.pr_number !== null ? `${d.repo}#${d.pr_number}`
      : d.merge_sha ? `${d.repo}@${d.merge_sha}` : d.deployment_id
    const g = groups.get(key)
    if (g) g.push(d)
    else groups.set(key, [d])
  }
  return [...groups.values()]
}

/** The change's one line: live, then failed or unknown, skipped, deploying, awaiting approval, and last a replaced row;
 * the newest row of the best rank (the group is newest first). A redeploy that started after the live one finished leads. */
function decisive(group: readonly Deployment[]): Deployment {
  const lastLive = Math.max(-Infinity, ...group.filter(live).map(o => time(o.finished_at ?? o.updated_at) ?? 0))
  const rank = (d: Deployment) => {
    const m = look(d).mark
    return m === null && (time(d.started_at ?? d.updated_at) ?? 0) > lastLive && lastLive > -Infinity ? -1 : m === '✓' ? 0 : m === '✗' || m === '?' ? 1 : m === '•' ? 2 : m === null ? 3 : m === '⏸' ? 4 : 5
  }
  return group.reduce((best, d) => (rank(d) < rank(best) ? d : best))
}

/** The whole section: newest first, at most DELIVERY_ROWS rows plus a count of the rest; the repository named once as a group
 * header when every row is the same one, else (short) on each row. */
export function deliverySection(deployments: readonly Deployment[], now: number, max = DELIVERY_ROWS): DeliverySection {
  const shown = deployments.filter(d => !redundant(d, deployments))
  const sorted = [...shown].sort((a, b) =>
    (time(b.finished_at ?? b.started_at ?? b.updated_at) ?? 0) - (time(a.finished_at ?? a.started_at ?? a.updated_at) ?? 0))
  const repos = new Set(sorted.map(d => d.repo))
  const one = repos.size === 1 && sorted.some(enriched)
  const changes = byChange([...deployments].sort((a, b) =>
    (time(b.finished_at ?? b.started_at ?? b.updated_at) ?? 0) - (time(a.finished_at ?? a.started_at ?? a.updated_at) ?? 0)))
  const rows: DeliveryRow[] = []
  const passed: Deployment[][] = []
  for (const g of changes) {
    const lead = decisive(g)
    if (lead.status === 'superseded') { passed.push(g); continue }
    const row = deliveryRow(lead, now, !one, deployments), rest = g.length - 1
    rows.push(rest > 0 ? { ...row, text: `${row.text} · +${rest} replaced` } : row)
  }
  // Two or more changes that only ever got superseded (or were already live) fold into one dim line; a single one keeps its row.
  if (passed.length === 1) {
    const g = passed[0]!, row = deliveryRow(decisive(g), now, !one, deployments), rest = g.length - 1
    rows.push(rest > 0 ? { ...row, text: `${row.text} · +${rest} replaced` } : row)
  } else if (passed.length > 1) rows.push({ mark: '↷', color: undefined, dim: true, text: `${passed.length} superseded` })
  return {
    summary: deliverySummary(sorted, now),
    header: one ? sorted[0]!.repo : null,
    rows: rows.slice(0, max),
    more: Math.max(0, rows.length - max),
  }
}
