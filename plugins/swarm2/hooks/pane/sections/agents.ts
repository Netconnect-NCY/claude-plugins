// ORCHESTRATOR and AI SUPERVISOR: what each agent is doing now and what became of its newest actions, read off the untrusted
// projects[].agents feed field (docs/CONTROL_FEED.md "Agent activity"). Every field is validated; a bad entry drops only its line.
import type { PaneInput } from '../input'
import { STATES } from '../legend'
import { fitSpans, heading, span, within, type Entry, type Line } from '../line'
import { formatDuration } from '../format'
import { clock, short } from '../text'

export type AgentName = 'orchestrator' | 'ai_supervisor'
export const AGENT_TITLES: Record<AgentName, string> = { orchestrator: 'ORCHESTRATOR', ai_supervisor: 'AI SUPERVISOR' }
/** At most this many newest actions are listed per section. */
export const AGENT_ACTIONS_SHOWN = 3
const FUTURE_SKEW_MS = 60_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const STOP_TEXT: Record<string, string> = {
  budget: 'over budget', daily_cap: 'daily limit reached', breaker_open: 'paused after repeated failures', parked_loop: 'parked: repeating itself',
  autopilot_off: 'autopilot is off',
}
export const KIND_TEXT: Record<string, string> = {
  resume_run: 'restart run', steer_run: 'steer run', replan: 'replan', split_task: 'split task', merge_tasks: 'merge tasks', small_change: 'small change',
  ask_question: 'ask a question', defer_idea: 'defer idea', request_ci_merge: 'request CI merge', approve_owner_hold: 'approve hold',
  escalate_owner: 'ask the owner', widen_run_paths: 'widen run paths', release_train_hold: 'release train hold', park_attention: 'park attention item',
  close_attention: 'close attention item', submit_followup: 'submit follow-up',
}
export const REASON_TEXT: Record<string, string> = {
  budget: 'over budget', superseded: 'already replaced', not_resumable: 'cannot be restarted', recently_tried: 'tried recently', validation: 'invalid request',
  guardrail: 'blocked by a guardrail', in_flight: 'already in progress', off: 'agent off', not_allowed: 'not allowed', invalid: 'invalid request',
  checks_failed: 'checks failed', effect_failed: 'could not be carried out', effect_refused: 'refused by the server', steer_failed: 'steering failed',
  plan_refused: 'plan refused', unresolved_effect: 'outcome unclear', breaker_open: 'paused after repeated failures', not_approved: 'not approved',
}
const NEUTRAL_KIND = 'action'
const NEUTRAL_REASON = 'other reason'
const STATES_OK = ['working', 'idle', 'stopped', 'not_responding'] as const
const OUTCOMES = ['done', 'refused', 'failed', 'advised'] as const
const RESULTS = ['not_known', 'running', 'failed', 'succeeded', 'merged', 'live'] as const

export interface AgentAction {
  at: number; kind: string; outcome: typeof OUTCOMES[number]; target: string | null; result: string | null; count: number
  reason: string | null; status: typeof RESULTS[number]; pr: number | null
}
export interface AgentView {
  agent: AgentName; mode: 'advise' | 'act' | null; state: typeof STATES_OK[number]; since: number | null; lastCheck: number | null
  reason: string | null; today: { done: number; refused: number; needsYou: number }; recent: AgentAction[]
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const cnt = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null)
const time = (v: unknown, now: number): number | null | undefined => {
  if (v === null) return null
  if (typeof v !== 'string') return undefined
  const t = Date.parse(v)
  return Number.isNaN(t) || t > now + FUTURE_SKEW_MS ? undefined : t
}
const pick = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find(x => x === v)
const runOf = (v: unknown): string | null | undefined => (v === null ? null : typeof v === 'string' && UUID.test(v) ? v : undefined)

/** One validated action, or null when any field is malformed (or it is stamped in the future). */
export function agentAction(raw: unknown, now: number): AgentAction | null {
  if (!isObj(raw)) return null
  const at = time(raw.at, now)
  const outcome = pick(OUTCOMES, raw.outcome)
  const target = runOf(raw.target_run_id)
  const result = runOf(raw.result_run_id)
  const count = cnt(raw.count)
  if (at == null || !outcome || target === undefined || result === undefined || !count || typeof raw.kind !== 'string') return null
  if (raw.reason !== null && typeof raw.reason !== 'string') return null
  if (!isObj(raw.result)) return null
  const status = pick(RESULTS, raw.result.status)
  if (!status) return null
  const pr = raw.result.pr_number === undefined ? null : cnt(raw.result.pr_number)
  if (raw.result.pr_number !== undefined && !pr) return null
  return { at, kind: raw.kind, outcome, target, result, count, reason: raw.reason, status, pr }
}

/** One validated agent entry, or null when its own fields are malformed; malformed actions are dropped one by one. */
export function agentView(raw: unknown, now: number): AgentView | null {
  if (!isObj(raw)) return null
  const agent = raw.agent === 'orchestrator' || raw.agent === 'ai_supervisor' ? raw.agent : null
  const state = pick(STATES_OK, raw.state)
  const since = time(raw.since, now)
  const lastCheck = time(raw.last_check_at, now)
  if (!agent || !state || since === undefined || lastCheck === undefined || !isObj(raw.today)) return null
  const mode = raw.mode === 'advise' || raw.mode === 'act' ? raw.mode : null
  const t = raw.today
  const recent = Array.isArray(raw.recent) ? raw.recent.map(a => agentAction(a, now)).filter(a => a !== null).slice(0, AGENT_ACTIONS_SHOWN) : []
  return {
    agent, mode, state, since, lastCheck, reason: typeof raw.reason === 'string' ? raw.reason : null,
    today: { done: cnt(t.done) ?? 0, refused: cnt(t.refused) ?? 0, needsYou: cnt(t.needs_you) ?? 0 }, recent,
  }
}

/** The state in plain words with its tone. */
function stateSpans(a: AgentView, d: PaneInput) {
  if (a.state === 'working') return [span(`${d.spin} working now${a.since !== null ? `, ${formatDuration(Math.max(0, d.now - a.since))}` : ''}`, { color: STATES.working.tone })]
  if (a.state === 'idle') {
    const at = a.lastCheck ?? a.since
    return [span(`idle${at !== null ? ` (checked ${formatDuration(Math.max(0, d.now - at))} ago)` : ''}`, { dim: true })]
  }
  if (a.state === 'stopped') return [span(`stopped: ${(a.reason && STOP_TEXT[a.reason]) || 'other reason'}`, { color: STATES.waiting.tone })]
  return [span(`${STATES.attention.glyph} not responding`, { color: STATES.waiting.tone, bold: true })]
}

/** What became of an action; never claims a delivered result the feed does not state. */
export function resultText(x: AgentAction): string {
  switch (x.status) {
    case 'running': return 'running'
    case 'failed': return 'failed'
    case 'succeeded': return 'succeeded'
    case 'merged': return x.pr ? `merged #${x.pr}` : 'merged'
    case 'live': return x.pr ? `live #${x.pr}` : 'live'
    default: return 'not known yet'
  }
}

export function actionLine(x: AgentAction, repo: string | null): Line {
  const kind = KIND_TEXT[x.kind] ?? NEUTRAL_KIND
  const what = `${kind}${x.target ? ` ${short(x.target)}` : ''}`
  const prefix = `  ${clock(new Date(x.at).toISOString())}${repo ? ` ${repo}` : ''} `
  const fold = x.count > 1 ? ` (${x.count}×)` : ''
  const reason = x.reason ? REASON_TEXT[x.reason] ?? NEUTRAL_REASON : NEUTRAL_REASON
  if (x.outcome === 'done') {
    const tone = x.status === 'failed' ? STATES.failed.tone : x.status === 'succeeded' || x.status === 'merged' || x.status === 'live' ? STATES.done.tone : undefined
    return { spans: [span(STATES.done.glyph, { color: STATES.done.tone }), span(`${prefix}${what} → `), span(resultText(x), { color: tone }), span(fold, { dim: true })] }
  }
  if (x.outcome === 'advised') return { spans: [span(STATES.info.glyph), span(`${prefix}suggested: ${what}${fold}`, { dim: true })] }
  return { spans: [span(STATES.failed.glyph, { color: STATES.failed.tone }), span(`${prefix}${what} ${x.outcome}: ${reason}${fold}`)] }
}

/** The section of one agent across all projects: one status line per project, then the newest actions of all of them. */
function agentSection(name: AgentName, d: PaneInput, rows: number): Line[] {
  const found: { repo: string; a: AgentView }[] = []
  for (const p of d.feed.projects ?? []) {
    if (!isObj(p) || typeof p.repo !== 'string') continue
    const list = (p as { agents?: unknown }).agents
    if (!Array.isArray(list)) continue
    for (const raw of list) {
      const a = agentView(raw, d.now)
      if (a && a.agent === name) found.push({ repo: p.repo, a })
    }
  }
  if (found.length === 0 || rows <= 0) return []
  const many = found.length > 1
  const modes = [...new Set(found.map(f => f.a.mode).filter(m => m !== null))]
  const entries: Entry[] = []
  for (const { repo, a } of found) {
    entries.push({ lines: [{ spans: [span(many ? `  ${repo}: ` : '  '), ...stateSpans(a, d)] }] })
    if (!many) {
      const t = a.today
      entries.push({ lines: [{ spans: [span(`  today: ${t.done} done · ${t.refused} refused · ${t.needsYou} need${t.needsYou === 1 ? 's' : ''} you`, { dim: true })] }], rank: 1 })
    }
  }
  const actions = found.flatMap(f => f.a.recent.map(x => ({ x, repo: f.repo }))).sort((p, q) => q.x.at - p.x.at).slice(0, AGENT_ACTIONS_SHOWN)
  for (const { x, repo } of actions) entries.push({ lines: [actionLine(x, many ? repo : null)], rank: 2 })
  return [heading(AGENT_TITLES[name], modes.length === 1 ? `· ${modes[0]}` : undefined), ...within(entries, rows - 1, d.cols)].map(l => fitSpans(l, d.cols))
}

export const orchestrator = (d: PaneInput, rows = Infinity): Line[] => agentSection('orchestrator', d, rows)
export const aiSupervisor = (d: PaneInput, rows = Infinity): Line[] => agentSection('ai_supervisor', d, rows)
