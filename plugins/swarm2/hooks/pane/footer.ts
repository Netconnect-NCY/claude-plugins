// The pane's pinned foot: the settings that steer each active repo, when the feed was last updated, the plugin version and the
// legend. It is always drawn, whatever the budget of the sections above it.
import type { ProjectRow } from '../../types'
import { parseSettings } from '../settings'
import { LEGEND_FOLDED, legendLines } from './legend'
import { hhmm, truncateMiddle } from './format'
import { span, type Line, type Span } from './line'
import type { PaneInput } from './input'
import { deliveryModesLabel } from '../delivery-modes'

/** Repos shown in the settings footer; the rest are counted. */
export const FOOTER_REPOS = 3
const REPO_CHARS = 28

const onOff = (v: boolean | undefined): string => (v === true ? 'on' : 'off')

/** Repos with work going on: running runs, queued runs. When none has, every repo is listed (a quiet project's settings still matter). */
export function activeRepos(d: PaneInput): ProjectRow[] {
  const all = d.feed.projects ?? []
  const busy = new Set([...d.mine.map(r => r.repo), ...d.queue.repos.map(r => r.repo)])
  const active = all.filter(p => p.active_runs > 0 || busy.has(p.repo))
  return active.length ? active : all
}

/** The path conflict mode of a project: its own field, else the settings entry of an older plugin contract, else auto. */
export function conflictMode(p: ProjectRow): string {
  if (p.path_conflict_mode) return p.path_conflict_mode
  const entry = parseSettings(p.settings).find(s => s.key === 'path_conflict_mode')
  return typeof entry?.value === 'string' ? entry.value : 'auto'
}

/** How the project merges: the merge train's detail, else the train summary, else a PR at a time. */
export function mergeMode(p: ProjectRow): string {
  const entry = parseSettings(p.settings).find(s => s.key === 'merge_mode')
  if (typeof entry?.value === 'string') return entry.value
  const detail = p.train?.detail as { merge_mode?: unknown } | undefined
  if (detail && typeof detail.merge_mode === 'string') return detail.merge_mode
  return p.train ? 'train' : 'per_pr'
}

/** One repo's settings: "acme/app · conflict wait · autopilot off · auto-merge on · merge train · plan_only off". */
export function settingsFooterLine(p: ProjectRow): Line {
  const autoMerge = parseSettings(p.settings).find(s => s.key === 'auto_merge')
  // Train batch/wait and CI source only: conflict and merge mode are already shown above.
  const batched = p.merge_mode === 'train' && (p.train_batch_max != null || p.train_max_wait_minutes != null)
  const delivery = deliveryModesLabel({ merge_mode: batched ? 'train' : undefined, train_batch_max: p.train_batch_max,
    train_max_wait_minutes: p.train_max_wait_minutes, ci_source: p.ci_source })
  const part = (label: string, value: string, on = false): Span[] => [span(' · ', { dim: true }), span(`${label} `, { dim: true }), span(value, { bold: on })]
  return { wrap: true, spans: [
    span(truncateMiddle(p.repo, REPO_CHARS), { semibold: true }),
    ...part('conflict', conflictMode(p)),
    ...part('autopilot', p.autopilot === true ? (p.autopilot_drifted === true ? 'on (drifted)' : 'on') : 'off', p.autopilot === true),
    ...part('auto-merge', autoMerge ? onOff(autoMerge.value === true) : '?', autoMerge?.value === true),
    ...part('merge', mergeMode(p)),
    ...part('plan_only', onOff(p.plan_only), p.plan_only === true),
    ...(delivery ? [span(' · ', { dim: true }), span(delivery, { dim: true })] : []),
  ] }
}

export function settingsFooter(d: PaneInput): Line[] {
  const repos = activeRepos(d)
  return [...repos.slice(0, FOOTER_REPOS).map(settingsFooterLine),
    ...(repos.length > FOOTER_REPOS ? [{ spans: [span(`+${repos.length - FOOTER_REPOS} more`, { dim: true })] }] : [])]
}

/** The footer: settings per active repo, then "updated HH:MM · plugin vX   ▸ legend", then the legend when it is open. */
export function footer(d: PaneInput): Line[] {
  const f = d.feed
  const at = f.checkedAt !== null ? Date.parse(f.checkedAt) : NaN
  const updated = [
    f.checkedAt ? `updated ${hhmm(at)}` : '',
    d.pollNote.replace(/^ · /, ''),
    f.source === 'status' ? 'basic feed' : '',
    `plugin v${d.pluginVersion}`,
  ].filter(Boolean).join(' · ')
  const spans: Span[] = [span(updated, { dim: true }), ...(d.newest ? [span(` (latest v${d.newest})`, { color: 'yellow' })] : []), span('  ')]
  const out: Line[] = [...settingsFooter(d), {
    spans, button: { toggle: { kind: 'legend' }, at: spans.length, dim: true, label: [span(d.legendOpen ? '▾ legend' : LEGEND_FOLDED, { dim: true })] },
  }]
  if (d.legendOpen) out.push(...legendLines(true).slice(1).map((text): Line => ({ spans: [span(text, { dim: true })] })))
  return out
}
