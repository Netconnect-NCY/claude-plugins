// MY REPOS: each repo (train, members, its running runs, settings), runs on repos the project list does not name, and the
// finished runs still being delivered.
import type { ProjectRow, Run } from '../../../types'
import { autopilotRowLabel } from '../../autopilot'
import { ciLine, delivering } from '../../ci'
import { inFlight, lifecycleLine, parseRelease, releaseLines } from '../../lifecycle'
import { routingLine } from '../../routing'
import { isDefaultSetting, parseSettings, settingLine } from '../../settings'
import { trainLines } from '../../train-lines'
import { runCostText } from '../../cost'
import { activityParts, feedActivity, formerText, groupActivity, groupState, groupText, proven, type Activity } from '../execution'
import { STATES, stateOf, type Tone } from '../legend'
import { badgeSpans, isUrgent, markOf, urgentFirst, waitWhy } from '../badges'
import { heading, rowsOf, span, within, type Entry, type Line, type Span } from '../line'
import type { PaneInput } from '../input'
import { agentAsks } from './needs-you'
import { ago, outcome, phaseBar, riskText, short } from '../text'

/** The rank of a repo with nothing running: the first thing cut. */
const IDLE_RANK = 3

const waitingForPaths = (r: Run) => r.status === 'queued' && r.status_reason === 'waiting_for_paths'

/** The run's lifecycle: stage icon, label, progress, detail and elapsed time; then what comes next or blocks it, when the server
 * says. Nothing without a lifecycle (an older server): the CI/train line stands in. */
export function lifecycleBlock(r: Run, indent: string, now: number, skipNext = false): Line[] {
  const l = lifecycleLine(r, now)
  if (!l) return []
  return [
    { spans: [span(`${indent}${l.text}`, { color: l.color as Tone | undefined })] },
    ...(l.next && !skipNext ? [{ spans: [span(`${indent}  ↳ ${l.next}`, { dim: true })] }] : []),
  ]
}

/** A merged run's release observation: intended vs observed revision and its source, then the health result apart. */
export function releaseBlock(r: Run, now: number): Line[] {
  const l = releaseLines(r, now)
  if (!l) return []
  const rel = parseRelease((r.deploy as { release?: unknown } | undefined)?.release)
  if (rel?.observed_revision && (rel.observation === 'exact' || rel.observation === 'contained')) {
    // "observed 1a2b3c4 · exact" / "· contained" (a later observed revision that contains the merge), then "health: ok"
    l.release = l.release.replace(/ · observed [0-9a-f]{7} [^·]*[^\s·]/, ` · observed ${rel.observed_revision.slice(0, 7)} · ${rel.observation}`)
  }
  l.health = l.health.replace('health: healthy', 'health: ok')
  return [
    { spans: [span(`  ${l.release}`, { color: l.color as Tone | undefined })] },
    ...(l.health ? [{ spans: [span(`    ${l.health}${l.url ? ` · ${l.url}` : ''}`, { dim: true })] }]
      : l.url ? [{ spans: [span(`    ${l.url}`, { dim: true })] }] : []),
  ]
}

/** What the feed says about the runs of the repo `r` belongs to; null without a project row or its counts. */
const repoActivity = (r: Run, d: PaneInput): Activity | null => {
  const p = (d.feed.projects ?? []).find(x => x.repo === r.repo)
  return p ? proven(p) : null
}

/** A run's state: why it waits when it waits (never the working tone), else its status. A row recorded as running does not say
 * whether a worker is alive, so it spins only when the repo's counts leave no doubt (or the server reports none). */
function runState(r: Run, d: PaneInput) {
  const state = waitWhy(r)?.state ?? stateOf(r.status)
  if (state.id !== 'working') return state
  const a = repoActivity(r, d)
  if (!a || (a.executing > 0 && a.no_live_worker + a.post_processing === 0)) return state
  if (a.executing > 0 || (a.no_live_worker > 0 && a.post_processing > 0)) return STATES.unknown
  return a.no_live_worker > 0 ? STATES.attention : a.post_processing > 0 ? STATES.shipping : STATES.unknown
}

/** One active run under its repo: its state mark, badges, who started it, the phase bar, then why it waits, its lifecycle and workers. */
export function runDetail(r: Run, indent: string, d: PaneInput): Line[] {
  const paths = waitingForPaths(r)
  const cost = runCostText(r)
  const why = waitWhy(r)
  const state = runState(r, d)
  const out: Line[] = [{ spans: [
    span(indent),
    markOf(state, d.spin),
    span(' '),
    ...badgeSpans(r),
    span(`${r.mine ? 'you' : (r.requester ?? 'someone')} · ${phaseBar(r.phase, false)} ${r.phase === 'waiting_quota' ? 'waiting for quota' : paths ? 'waiting for paths' : r.phase}`),
    span(` ${short(r.run_id)}${r.started_at ? ` · ${ago(r.started_at, d.now)}` : ''}${r.provider ? ` · ${r.provider}` : ''}`
      + `${r.validation_tier ? ` · tests ${r.validation_tier}` : ''}${cost ? ` · ${cost}` : ''}`, { dim: true }),
  ] }]
  if (state.id === 'attention') out.push({ spans: [span(`${indent}  no live worker`, { color: state.tone })] })
  if (why && !paths) out.push({ spans: [span(`${indent}  ${why.text}`, { color: why.state.tone })] })
  out.push(...lifecycleBlock(r, `${indent}  `, d.now, paths))
  if (r.status === 'waiting_quota' && !r.lifecycle) {
    out.push({ spans: [span(`${indent}  ${r.quota_resume_at ? `Earliest automatic retry ${r.quota_resume_at}` : 'Automatic retry pending'}`, { color: STATES.waiting.tone })] })
  }
  if (r.routing) out.push({ spans: [span(`${indent}  ⇢ ${routingLine(r.routing)}`, { dim: true })] })
  if (r.goal) out.push({ spans: [span(`${indent}  “${r.goal}”`, { dim: true })] })
  for (const w of r.workers) out.push({ spans: [span(`${indent}  ${w.model ?? w.vendor} ▸ ${w.last_action ?? 'starting'}`, { dim: true })] })
  if (paths && why) {
    const w = r.waiting_for_paths
    out.push({ spans: [span(`${indent}  ${why.text}${w?.blocking_pattern ? ` (${w.blocking_pattern})` : ''}${riskText(w?.conflict_risk, 'waits')}; it starts automatically, do not resubmit`, { color: why.state.tone })] })
  }
  if (r.status !== 'queued' && r.parallel_risk) {
    out.push({ spans: [span(`${indent}  ↔ started next to another run${riskText(r.parallel_risk, 'parallel')}`, { color: STATES.shipping.tone })] })
  }
  const asks = agentAsks(r)
  if (asks.length > 0) out.push({ spans: [span(`${indent}  ? ${asks.length} open agent question${asks.length === 1 ? '' : 's'} · see NEEDS YOU`, { color: STATES.needsYou.tone })] })
  if (r.status_reason && !paths) out.push({ spans: [span(`${indent}  ${r.status_reason}`, { color: STATES.waiting.tone })] })
  if (r.pr_url) out.push({ spans: [span(`${indent}  ${r.pr_url}`, { dim: true })] })
  const ci = r.lifecycle ? null : ciLine(r, d.now)
  if (ci) out.push({ spans: [span(`${indent}  ⛭ ${ci.text}`, { color: ci.color })] })
  return out
}

/** A run on a repo the project list does not name (or every run, from an older server): the repo heads it. */
function runBlock(r: Run, d: PaneInput): Line[] {
  return [{ spans: [markOf(runState(r, d), d.spin), span(' '), span(r.repo, { semibold: true })] }, ...runDetail(r, '  ', d)]
}

/** The rank of an active run: an urgent one is kept the longest when the rows are short. */
const runRank = (r: Run) => (isUrgent(r) ? -1 : 0)

/** The project's effective settings: one pressable line, collapsed; expanded, one line per setting (how to change it dim). An
 * older server sends none: nothing is drawn. */
function settingsLines(p: ProjectRow, d: PaneInput): Line[] {
  const settings = parseSettings(p.settings)
  if (!settings.length) return []
  const expanded = d.opened.has(p.repo)
  return [
    { spans: [span('    ')], button: { toggle: { kind: 'settings', repo: p.repo }, at: 1, dim: true,
      label: [span(`${expanded ? '▾' : '▸'} Settings `), span(`(${settings.length})`, { dim: true })] } },
    ...(expanded ? settings.map((s): Line => ({ spans: [
      span(`      ${settingLine(s)}`),
      ...(isDefaultSetting(s) ? [span(' (default)', { dim: true })] : []),
      ...(s.how_to_change ? [span(` · ${s.how_to_change}`, { dim: true })] : []),
    ] })) : []),
  ]
}

function repoHead(p: ProjectRow, d: PaneInput): Line[] {
  const known = d.mine.filter(r => r.repo === p.repo)
  const activity = groupActivity(p, known)
  const state = groupState(activity)
  const train = trainLines(p.train?.detail, d.now)
  const autopilot = autopilotRowLabel(p)
  const out: Line[] = [{ spans: [
    markOf(state, d.spin),
    span(' '),
    span(p.repo, { semibold: true }),
    span(` ${p.role} · ${groupText(activity)}${formerText(p)}`, { dim: true }),
    ...(autopilot ? [span(` · ${autopilot}`, { color: STATES.waiting.tone })] : []),
    ...(p.train?.line && !train ? [span(` · ${p.train.line}`, { color: p.train.held ? STATES.failed.tone : STATES.shipping.tone })] : []),
  ] }]
  // The merge train's own lines (docs/TRAIN.md "Pane"): wrapped, never cut off; an older server's one-line summary stays above.
  for (const l of train ?? []) out.push({ spans: [span(`    ${l.text}`, { color: l.color, dim: l.dim })], wrap: true })
  if (p.members.length > 0 || p.more_members > 0 || (p.pending_invites ?? 0) > 0) {
    const spans: Span[] = [span('    ')]
    p.members.forEach((m, i) => {
      if (i > 0) spans.push(span(' · ', { dim: true }))
      // the runs this member requested, whoever maintains the project
      const own = groupActivity(m, known.filter(r => (m.you ? r.mine : r.requester === m.name)))
      const busy = m.active_runs > 0 ? groupState(own) : null
      if (busy) spans.push(markOf(busy, d.spin), span(' '))
      spans.push(span(m.name, { color: busy?.tone }))
      if (m.you) spans.push(span(' (you)', { bold: true }))
      spans.push(span(` ${m.role}${m.branch_scope && m.branch_scope.length > 0 ? ` (${m.branch_scope.join(',')})` : ''}${m.active_runs > 1 ? ` ×${m.active_runs}` : ''}${own.executing > 0 && own.executing < m.active_runs ? ` (${own.executing} running)` : ''}`, { dim: true }))
    })
    if (p.more_members > 0) spans.push(span(`${p.members.length > 0 ? ' · ' : ''}+${p.more_members} more`, { dim: true }))
    if ((p.pending_invites ?? 0) > 0) spans.push(span(` · ${p.pending_invites} invite${p.pending_invites === 1 ? '' : 's'} pending`, { dim: true }))
    out.push({ spans })
  }
  return out
}

function finishedLines(r: Run, d: PaneInput): Line[] {
  const state = r.status === 'succeeded' || r.status === 'failed' ? stateOf(r.status) : r.status === 'cancelled' ? STATES.idle : STATES.info
  const ci = r.lifecycle ? null : ciLine(r, d.now)
  return [
    { spans: [
      span(`${state.glyph} `, { color: state.tone, dim: state.tone === undefined }),
      span(r.repo),
      span(` ${short(r.run_id)} ${outcome(r)}${r.pr_url ? ` ${r.pr_url}` : ''}`, { dim: true }),
    ] },
    ...(ci ? [{ spans: [span(`  ⛭ ${ci.text}`, { color: ci.color })] }] : []),
    ...lifecycleBlock(r, '  ', d.now),
    ...releaseBlock(r, d.now),
  ]
}

/** MY REPOS, cut to `rows`: idle repos and finished runs go first, the runs that are moving last. */
export function runs(d: PaneInput, rows = Infinity): Line[] {
  const f = d.feed
  const projects = f.projects
  const listed = new Set((projects ?? []).map(p => p.repo))
  const counts = activityParts(feedActivity(f), false).join(' · ')
  const extra = projects ? `${projects.length} repo${projects.length === 1 ? '' : 's'}${counts ? ` · ${counts}` : ''}` : (counts || 'idle')
  const entries: Entry[] = []
  // Urgent first across the whole section: runs of unlisted repos, then the repos, each group in the feed's own order.
  const loose = urgentFirst(d.mine.filter(r => !listed.has(r.repo)))
  const pushLoose = (list: readonly Run[]) => { for (const r of list) entries.push({ lines: runBlock(r, d), rank: runRank(r) }) }
  pushLoose(loose.filter(isUrgent))
  const hot = new Set(d.mine.filter(isUrgent).map(r => r.repo))
  for (const p of [...(projects ?? []).filter(p => hot.has(p.repo)), ...(projects ?? []).filter(p => !hot.has(p.repo))]) {
    const own = urgentFirst(d.mine.filter(r => r.repo === p.repo))
    entries.push({ lines: [...repoHead(p, d), ...(p.active_runs > 0 || own.length ? [] : settingsLines(p, d))], rank: own.some(isUrgent) ? -1 : p.active_runs > 0 || own.length ? 0 : IDLE_RANK })
    for (const r of own) entries.push({ lines: runDetail(r, '    ', d), rank: runRank(r) })
    if (p.active_runs > 0 || own.length) {
      const s = settingsLines(p, d)
      if (s.length) entries.push({ lines: s, rank: 2 })
    }
  }
  pushLoose(loose.filter(r => !isUrgent(r)))
  for (const r of d.finished) entries.push({ lines: finishedLines(r, d), rank: (r.lifecycle ? inFlight(r) : delivering(r)) ? 1 : 2 })
  const body: Line[] = []
  if (!projects && d.mine.length === 0 && d.finished.length === 0) body.push({ spans: [span('Nothing on your repos in the last 24 h.', { dim: true })] })
  if (projects && projects.length === 0) body.push({ spans: [span('You are not a member of any project yet.', { dim: true })] })
  // Cut short, the idle repos go first and all together: one arbitrary idle repo out of many only gets in the way of the runs.
  const room = rows - 1 - body.length
  const cost = entries.reduce((n, e) => n + e.lines.reduce((m, l) => m + rowsOf(l, d.cols), 0), 0)
  const idle = cost > room ? entries.filter(e => e.rank === IDLE_RANK) : []
  const shown = idle.length > 0 ? entries.filter(e => e.rank !== IDLE_RANK) : entries
  return [heading('MY REPOS', extra), ...body, ...within(shown, room, d.cols, idle.length)]
}
