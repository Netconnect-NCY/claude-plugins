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
import { STATES, stateOf, type Tone } from '../legend'
import { heading, rowsOf, span, within, type Entry, type Line, type Span } from '../line'
import type { PaneInput } from '../input'
import { agentAsks } from './needs-you'
import { ago, outcome, phaseBar, riskText, short, waitingLine } from '../text'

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

/** One active run under its repo: who started it, the phase bar, then its lifecycle and workers. */
export function runDetail(r: Run, indent: string, d: PaneInput): Line[] {
  const paths = waitingForPaths(r)
  const cost = runCostText(r)
  const out: Line[] = [{ spans: [
    span(indent),
    span(r.status === 'waiting_quota' ? STATES.waiting.glyph : d.spin, { color: STATES.working.tone }),
    span(` ${r.mine ? 'you' : (r.requester ?? 'someone')} · ${phaseBar(r.phase, false)} ${r.phase === 'waiting_quota' ? 'waiting for quota' : paths ? 'waiting for paths' : r.phase}`),
    span(` ${short(r.run_id)}${r.started_at ? ` · ${ago(r.started_at, d.now)}` : ''}${r.provider ? ` · ${r.provider}` : ''}${r.attempt && r.attempt > 1 ? ` #${r.attempt}` : ''}`
      + `${r.validation_tier ? ` · tests ${r.validation_tier}` : ''}${cost ? ` · ${cost}` : ''}`, { dim: true }),
  ] }]
  out.push(...lifecycleBlock(r, `${indent}  `, d.now, paths))
  if (r.status === 'waiting_quota' && !r.lifecycle) {
    out.push({ spans: [span(`${indent}  ${r.quota_resume_at ? `Earliest automatic retry ${r.quota_resume_at}` : 'Automatic retry pending'}`, { color: STATES.waiting.tone })] })
  }
  if (r.routing) out.push({ spans: [span(`${indent}  ⇢ ${routingLine(r.routing)}`, { dim: true })] })
  if (r.goal) out.push({ spans: [span(`${indent}  “${r.goal}”`, { dim: true })] })
  for (const w of r.workers) out.push({ spans: [span(`${indent}  ${w.model ?? w.vendor} ▸ ${w.last_action ?? 'starting'}`, { dim: true })] })
  if (paths) out.push({ spans: [span(`${indent}  ${waitingLine(r.waiting_for_paths)}`, { color: STATES.waiting.tone })] })
  if (r.status !== 'queued' && r.parallel_risk) {
    out.push({ spans: [span(`${indent}  ↔ started next to another run${riskText(r.parallel_risk, 'parallel')}`, { color: 'cyan' })] })
  }
  const asks = agentAsks(r)
  if (asks.length > 0) out.push({ spans: [span(`${indent}  ? ${asks.length} open agent question${asks.length === 1 ? '' : 's'} · see NEEDS YOU`, { color: STATES.attention.tone })] })
  if (r.status_reason && !paths) out.push({ spans: [span(`${indent}  ${r.status_reason}`, { color: STATES.waiting.tone })] })
  if (r.pr_url) out.push({ spans: [span(`${indent}  ${r.pr_url}`, { dim: true })] })
  const ci = r.lifecycle ? null : ciLine(r, d.now)
  if (ci) out.push({ spans: [span(`${indent}  ⛭ ${ci.text}`, { color: ci.color })] })
  return out
}

/** A run on a repo the project list does not name (or every run, from an older server): the repo heads it. */
function runBlock(r: Run, d: PaneInput): Line[] {
  return [{ spans: [span(`${d.spin} `, { color: STATES.working.tone }), span(r.repo, { semibold: true })] }, ...runDetail(r, '  ', d)]
}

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
  const train = trainLines(p.train?.detail, d.now)
  const autopilot = autopilotRowLabel(p)
  const out: Line[] = [{ spans: [
    span(`${p.active_runs > 0 ? d.spin : '·'} `, { color: p.active_runs > 0 ? STATES.working.tone : undefined, dim: p.active_runs === 0 }),
    span(p.repo, { semibold: true }),
    span(` ${p.role} · ${p.active_runs > 0 ? `${p.active_runs} running` : 'idle'}`, { dim: true }),
    ...(autopilot ? [span(` · ${autopilot}`, { color: STATES.waiting.tone })] : []),
    ...(p.train?.line && !train ? [span(` · ${p.train.line}`, { color: p.train.held ? STATES.failed.tone : 'cyan' })] : []),
  ] }]
  // The merge train's own lines (docs/TRAIN.md "Pane"): wrapped, never cut off; an older server's one-line summary stays above.
  for (const l of train ?? []) out.push({ spans: [span(`    ${l.text}`, { color: l.color, dim: l.dim })], wrap: true })
  if (p.members.length > 0 || p.more_members > 0 || (p.pending_invites ?? 0) > 0) {
    const spans: Span[] = [span('    ')]
    p.members.forEach((m, i) => {
      if (i > 0) spans.push(span(' · ', { dim: true }))
      if (m.active_runs > 0) spans.push(span(`${d.spin} `, { color: STATES.working.tone }))
      spans.push(span(m.name, { color: m.active_runs > 0 ? STATES.working.tone : undefined }))
      if (m.you) spans.push(span(' (you)', { bold: true }))
      spans.push(span(` ${m.role}${m.branch_scope && m.branch_scope.length > 0 ? ` (${m.branch_scope.join(',')})` : ''}${m.active_runs > 1 ? ` ×${m.active_runs}` : ''}`, { dim: true }))
    })
    if (p.more_members > 0) spans.push(span(`${p.members.length > 0 ? ' · ' : ''}+${p.more_members} more`, { dim: true }))
    if ((p.pending_invites ?? 0) > 0) spans.push(span(` · ${p.pending_invites} invite${p.pending_invites === 1 ? '' : 's'} pending`, { dim: true }))
    out.push({ spans })
  }
  return out
}

function finishedLines(r: Run, d: PaneInput): Line[] {
  const state = stateOf(r.status === 'succeeded' || r.status === 'failed' ? r.status : 'info')
  const ci = r.lifecycle ? null : ciLine(r, d.now)
  return [
    { spans: [
      span(`${r.status === 'succeeded' || r.status === 'failed' ? state.glyph : STATES.info.glyph} `, { color: r.status === 'succeeded' || r.status === 'failed' ? state.tone : STATES.waiting.tone }),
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
  const waiting = d.mine.filter(r => r.status === 'waiting_quota').length
  const executing = d.mine.length - waiting
  const counts = [executing ? `${executing} running` : '', waiting ? `${waiting} waiting for quota` : ''].filter(Boolean).join(' · ')
  const extra = projects ? `${projects.length} repo${projects.length === 1 ? '' : 's'}${counts ? ` · ${counts}` : ''}` : (counts || 'idle')
  const entries: Entry[] = []
  for (const p of projects ?? []) {
    const own = d.mine.filter(r => r.repo === p.repo)
    entries.push({ lines: [...repoHead(p, d), ...(p.active_runs > 0 || own.length ? [] : settingsLines(p, d))], rank: p.active_runs > 0 || own.length ? 0 : IDLE_RANK })
    for (const r of own) entries.push({ lines: runDetail(r, '    ', d), rank: 0 })
    if (p.active_runs > 0 || own.length) {
      const s = settingsLines(p, d)
      if (s.length) entries.push({ lines: s, rank: 2 })
    }
  }
  for (const r of d.mine.filter(r => !listed.has(r.repo))) entries.push({ lines: runBlock(r, d), rank: 0 })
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
