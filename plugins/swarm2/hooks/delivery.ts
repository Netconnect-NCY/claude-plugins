import type { Deployment } from '../types'
import { deploymentPhase, observationLabel, oneLine } from './toasts'

// The DELIVERY section of the pane (README "Pane"): one summary line and one row per deployment, newest first. Pure: the pane
// passes the feed's deployments and the clock. A feed from an older server (no DELIVERY fields) keeps the old row text.

export const DELIVERY_ROWS = 10
const DONE = new Set(['succeeded', 'failed', 'cancelled', 'superseded'])
const DAY = 86_400_000

export type DeliveryRow = {
  /** ✓ live, ✗ failed, • skipped; null = running (the pane draws its spinner) */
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
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.round(s / 60)}m`
  return `${Math.floor(s / 3600)}h${two(Math.round((s % 3600) / 60) % 60)}`
}

/** True when the server sent any DELIVERY field for the row. */
export function enriched(d: Deployment): boolean {
  return ['pr_number', 'title', 'via', 'merged_at', 'started_at', 'finished_at', 'carried', 'reason_text', 'main_ahead']
    .some(k => (d as Record<string, unknown>)[k] !== undefined)
}

const shortRepo = (repo: string) => repo.slice(repo.lastIndexOf('/') + 1)
const prs = (list: number[], count: number) =>
  `${list.map(n => `#${n}`).join(', ')}${count > list.length ? `, +${count - list.length}` : ''}`

/** The row as older plugins drew it: `✓ owner/repo → prod 00:45`. */
export function legacyRow(d: Deployment, now: number): DeliveryRow {
  const tail = d.source === 'external' ? `external · ${observationLabel(d)}`
    : d.status === 'succeeded' ? stamp(d.updated_at, now).slice(-5) : deploymentPhase(d)
  return {
    mark: d.status === 'succeeded' ? '✓' : d.status === 'failed' ? '✗' : DONE.has(d.status) ? '•' : null,
    color: d.status === 'succeeded' ? 'green' : d.status === 'failed' ? 'red' : 'yellow',
    dim: false,
    text: `${d.repo} → ${d.target} ${tail}${d.reason ? ` · ${oneLine(d.reason, 200)}` : ''}`
      + `${d.pipeline_url && !DONE.has(d.status) ? ` · ${d.pipeline_url}` : ''}`,
  }
}

function how(d: Deployment): string | null {
  if (d.via === 'train') return d.train_members ? `train (${d.train_members} change${d.train_members === 1 ? '' : 's'})` : 'train'
  if (d.via === 'direct') return 'direct'
  if (d.via === 'human') return 'human merge'
  return null
}

const sameChange = (a: Deployment, b: Deployment) => a.repo === b.repo
  && ((a.pr_number !== undefined && a.pr_number === b.pr_number) || (!!a.merge_sha && a.merge_sha === b.merge_sha))

/** The later succeeded deploy that carried this deploy's merge: same merge, or listing its PR among the merges it carried. */
function successor(d: Deployment, all: readonly Deployment[]): Deployment | undefined {
  const from = time(d.started_at ?? d.updated_at) ?? 0
  return all.filter(o => o !== d && o.status === 'succeeded' && o.repo === d.repo && o.target === d.target
    && (time(o.finished_at ?? o.updated_at) ?? 0) >= from
    && ((!!d.merge_sha && o.merge_sha === d.merge_sha) || (d.pr_number !== undefined && !!o.carried?.pr_numbers.includes(d.pr_number))))
    .sort((a, b) => (time(a.finished_at ?? a.updated_at) ?? 0) - (time(b.finished_at ?? b.updated_at) ?? 0))[0]
}

const duplicate = (d: Deployment) => d.status === 'superseded' && d.reason === 'already_live'

/** Why a skipped, superseded or failed deploy did not go live; a replaced revision_mismatch failure names when its successor went live. */
function why(d: Deployment, now: number, all: readonly Deployment[]): string | null {
  if (d.status === 'superseded' || d.status === 'cancelled') {
    const twin = all.find(o => o !== d && o.status === 'succeeded' && sameChange(d, o))
    if (duplicate(d)) return `duplicate record, already live (${stamp(twin?.finished_at ?? d.finished_at ?? d.started_at ?? d.updated_at, now)})`
    const next = successor(d, all)
    if (next) return `went live with ${next.pr_number ? `#${next.pr_number}` : (next.merge_sha ?? '').slice(0, 8) || 'a newer deploy'} at ${stamp(next.finished_at ?? next.updated_at, now)}`
    if (d.status === 'superseded') return d.reason_text ?? 'superseded'
  }
  if (d.status === 'failed' && d.replaced_live_at) return `replaced by a newer deploy (its code went live at ${stamp(d.replaced_live_at, now)})`
  if (d.reason_text) return d.reason_text
  if (d.status === 'cancelled') return 'cancelled'
  if (d.status === 'failed') return d.reason ? `failed: ${oneLine(d.reason, 120)}` : 'failed'
  return null
}

/** One DELIVERY row: `✓ 00:45 #849 Finish NCI deployment observability · merged 00:37 → live 8m · direct · +2 carried (#846, #787)`. */
export function deliveryRow(d: Deployment, now: number, withRepo: boolean, all: readonly Deployment[] = []): DeliveryRow {
  if (!enriched(d)) return legacyRow(d, now)
  const done = DONE.has(d.status)
  const at = d.status === 'succeeded' ? d.finished_at ?? d.updated_at : d.started_at ?? d.updated_at
  const what = [d.pr_number ? `#${d.pr_number}` : null, d.title ? oneLine(d.title, 80) : null].filter(Boolean).join(' ')
    || (d.merge_sha ? d.merge_sha.slice(0, 8) : '')
  const head = [stamp(at, now), withRepo ? shortRepo(d.repo) : null, what, d.target !== 'prod' ? `→ ${d.target}` : null]
    .filter(Boolean).join(' ')
  const parts = [head]
  if (d.source === 'external') parts.push(`external · ${observationLabel(d)}`)
  if (d.status === 'succeeded') {
    const merged = time(d.merged_at), live = time(d.finished_at)
    if (merged !== null) parts.push(`merged ${stamp(d.merged_at, now)}${live !== null ? ` → live ${span(live - merged)}` : ''}`)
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
  return {
    mark: d.status === 'succeeded' ? '✓' : d.status === 'failed' ? '✗' : done ? '•' : null,
    color: d.status === 'succeeded' ? 'green' : d.status === 'failed' ? 'red' : done ? undefined : 'yellow',
    dim: d.status === 'cancelled' || d.status === 'superseded',
    text: parts.join(' · '),
  }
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
  const parts = [`24 h: ${n('succeeded')} live`, `${n('cancelled')} skipped`, `${n('failed')} failed`]
  const lags = day.flatMap(d => {
    const merged = time(d.merged_at), live = time(d.finished_at)
    return d.status === 'succeeded' && merged !== null && live !== null && live >= merged ? [live - merged] : []
  })
  if (lags.length) parts.push(`median merge→live ${span(median(lags))}`)
  const lives = deployments.filter(d => d.status === 'succeeded' && d.main_ahead)
  const latest = lives.find(d => d.target === 'prod') ?? lives[0]
  if (latest?.main_ahead) {
    const a = latest.main_ahead
    parts.push(a.count === 0 ? `${latest.target} = main` : `main ahead of ${latest.target}: ${a.count} (${prs(a.pr_numbers, a.count)})`)
  }
  return `DELIVERY · ${parts.join(' · ')}`
}

/** The whole section: newest first, at most DELIVERY_ROWS rows plus a count of the rest; the repository named once as a group
 * header when every row is the same one, else (short) on each row. */
export function deliverySection(deployments: readonly Deployment[], now: number, max = DELIVERY_ROWS): DeliverySection {
  // a duplicate already_live record adds nothing when the same change has a succeeded row
  const shown = deployments.filter(d => !(duplicate(d) && deployments.some(o => o.status === 'succeeded' && sameChange(d, o))))
  const sorted = [...shown].sort((a, b) =>
    (time(b.finished_at ?? b.started_at ?? b.updated_at) ?? 0) - (time(a.finished_at ?? a.started_at ?? a.updated_at) ?? 0))
  const repos = new Set(sorted.map(d => d.repo))
  const one = repos.size === 1 && sorted.some(enriched)
  return {
    summary: deliverySummary(sorted, now),
    header: one ? sorted[0]!.repo : null,
    rows: sorted.slice(0, max).map(d => deliveryRow(d, now, !one, deployments)),
    more: Math.max(0, sorted.length - max),
  }
}
