// The smaller sections: OTHERS, SPEED, MESSAGES, CAPACITY & COST. Each is cut to its budget with "+N more".
import { oneLine } from '../../toasts'
import { baselineText, costFootnote, todayCostText } from '../../cost'
import { ciQueueText } from '../../ci'
import { deploySummaryText } from '../../lifecycle'
import { STATES } from '../legend'
import { heading, span, within, type Entry, type Line } from '../line'
import { SHOWN_MESSAGES, type PaneInput } from '../input'
import { duration, stagesText } from '../speed'
import { clock, money, short, tokens } from '../text'
import { supervisorLine } from './supervisor'
import { teamNames } from './team'

/** Other people's runs, one line each. The feed says how many are unfinished, not whether they run, so nothing here spins. */
export function others(d: PaneInput, rows = Infinity): Line[] {
  const inTeam = teamNames(d.feed, d.now)
  const list = d.feed.others.filter(o => !inTeam.has(o.name.trim().toLowerCase()))
  if (list.length === 0) return []
  const entries = list.map((o): Line[] => [{ spans: [
    span(`${o.name} `), span(o.active_runs ? STATES.info.glyph : STATES.idle.glyph, { dim: true }),
    span(` ${o.active_runs} run${o.active_runs === 1 ? '' : 's'}`),
    span(Object.entries(o.models).map(([m, n]) => ` · ${m}×${n}`).join(''), { dim: true }),
  ] }])
  return [heading('OTHERS'), ...within(entries, rows - 1, d.cols)]
}

/** The project messages of the last 24 h, newest first. */
export function messages(d: PaneInput, rows = Infinity): Line[] {
  const all = d.feed.messages ?? []
  const list = all.slice(0, SHOWN_MESSAGES)
  if (list.length === 0) return []
  const entries = list.map((m): Line[] => [{ spans: [
    span(`${clock(m.created_at)} `, { dim: true }), span(m.from), span(` ${m.repo}`, { dim: true }), span(` ${oneLine(m.body, 200)}`),
  ] }])
  return [heading('MESSAGES', all.length > SHOWN_MESSAGES ? `${all.length} in 24 h` : undefined), ...within(entries, rows - 1, d.cols)]
}

/** Run timings: own runs with stages, the aggregate, the top waits and the slow projects, each with its link. */
export function speed(d: PaneInput, rows = Infinity): Line[] {
  const s = d.speed
  if (!s) return []
  const empty = !s.runs.length && !s.aggregate?.stages.length && !s.top_waits.length && !s.slow_projects.length
  const entries: Entry[] = []
  if (empty) entries.push({ lines: [{ spans: [span(`No timing data in the last ${s.window_days} days.`, { dim: true })], wrap: true }] })
  for (const r of s.runs) {
    const state = r.outcome === 'succeeded' ? STATES.done : r.outcome === 'failed' ? STATES.failed : STATES.info
    entries.push({ lines: [{ spans: [
      span(`${r.outcome === 'succeeded' || r.outcome === 'failed' ? state.glyph : STATES.info.glyph} `, { color: r.outcome === 'succeeded' || r.outcome === 'failed' ? state.tone : STATES.waiting.tone }),
      span(`${r.repo} ${duration(r.total_seconds)}`),
      span(` ${short(r.run_id)}${r.stages.length ? ` · ${stagesText(r.stages, 3, false)}` : ''}`
        + `${r.deploy ? ` · deploy ${r.deploy.seconds === null ? '?' : duration(r.deploy.seconds)} ${r.deploy.status}${r.deploy.environment ? ` (${r.deploy.environment})` : ''}` : ''} ${r.url}`, { dim: true }),
    ] }] })
  }
  if (s.aggregate && s.aggregate.stages.length > 0) {
    entries.push({ lines: [{ spans: [
      span(`all ${s.aggregate.runs} run${s.aggregate.runs === 1 ? '' : 's'} p50/p90`),
      span(` · ${stagesText(s.aggregate.stages, 4, true)}${s.aggregate.url ? ` ${s.aggregate.url}` : ''}`, { dim: true }),
    ] }] })
  }
  for (const w of s.top_waits) {
    entries.push({ lines: [{ spans: [
      span('⧗ ', { color: STATES.waiting.tone }), span(`${w.stage} ${duration(w.seconds)}`),
      span(` ${w.repo} · ${w.own ? `you${w.run_id ? ` ${short(w.run_id)}` : ''}` : 'another run'} ${w.url}`, { dim: true }),
    ] }] })
  }
  for (const p of s.slow_projects) {
    entries.push({ lines: [{ spans: [
      span('◷ ', { color: STATES.working.tone }), span(p.repo),
      span(` ${p.runs} run${p.runs === 1 ? '' : 's'} · p50 ${duration(p.p50)} · p90 ${duration(p.p90)} ${p.url}`, { dim: true }),
    ] }] })
  }
  if (s.org_url) entries.push({ lines: [{ spans: [span(`org speed ${s.org_url}`, { dim: true })] }], rank: 1 })
  return [heading('SPEED', `last ${s.window_days} d`), ...within(entries, rows - 1, d.cols)]
}

/** Capacity and cost: the organisation's running and queued runs, pods, deploys, today's cost and the baseline. */
export function capacity(d: PaneInput, rows = Infinity): Line[] {
  const c = d.feed.capacity
  // the server's cost label is the footnote; an older server sends none, so the footnote is left out
  const costNote = costFootnote(c?.today_total?.cost_label ?? d.feed.runs.find(r => r.cost_label)?.cost_label)
  const wrapped = (text: string, o: { color?: typeof STATES.done.tone; dim?: boolean } = {}): Line[] => [{ spans: [span(text, o)], wrap: true }]
  const costs: Entry | null = costNote ? { lines: wrapped(`Costs: ${costNote}.`, { dim: true }), rank: 2 } : null
  const supervisor = supervisorLine(d)
  if (!c) {
    // no capacity block: the supervisor line still shows under the heading
    if (!supervisor) return costs ? costs.lines : []
    return [heading('CAPACITY & COST'), ...within([supervisor, ...(costs ? [costs] : [])], rows - 1, d.cols)]
  }
  const entries: Entry[] = []
  entries.push({ lines: wrapped(`org ${c.org_active}/${c.org_limit} running${c.queued ? ` · ${c.queued} queued` : ''}${c.pods !== null ? ` · ${c.pods} pods` : ''}`
    + `${ciQueueText(c.ci_queue) ? ` · ${ciQueueText(c.ci_queue)}` : ''}`) })
  if (supervisor) entries.push(supervisor)
  const deploys = deploySummaryText(c.deploys)
  if (deploys) entries.push({ lines: wrapped(deploys, { color: (c.deploys?.awaiting_approval ?? 0) > 0 ? STATES.waiting.tone : undefined }) })
  const today = todayCostText(c.today_total)
  if (today) entries.push({ lines: wrapped(today, { dim: true }), rank: 1 })
  if (c.today.length > 0) {
    entries.push({ lines: wrapped(`today: ${c.today.map(t => `${t.name} ${money(t.cost_usd)}`).join(' · ')}`
      + `${c.models.length ? ` · ${c.models.map(m => `${m.model} ${tokens(m.tokens)} tok`).join(' · ')}` : ''}`, { dim: true }), rank: 1 })
  }
  entries.push({ lines: wrapped(baselineText(c.per_deliverable), { dim: true }), rank: 2 })
  if (costs) entries.push(costs)
  return [heading('CAPACITY & COST'), ...within(entries, rows - 1, d.cols)]
}
