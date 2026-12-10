import { atom, read, update } from 'claude-code'
import { stopReminders } from './capture'
import type { EngineInterface, Register } from 'claude-code'

import { parseLocalCommand, PLAN_ONLY_REFUSED_MESSAGE, PLAN_ONLY_UNKNOWN_REFUSED_MESSAGE } from './guard'
import {
  configureConnection, connectionContext, connectionNamespace, connectionScope, fetchWithToken, getSessionToken, setConfiguredToken,
  setSessionOverride, setSessionToken, tokenCandidates,
} from './connection'
import { isTransient, PollLifecycle } from './poll-lifecycle'
import type { Attempt } from './poll-lifecycle'
import { STORED_SCOPE_KEY, STORED_TOKEN_KEY, retryWithNextCandidate } from './token-selection'
import { MIGRATION_REQUIRED_MESSAGE, migratePlainToken, saveTokenSecurely } from './token-storage'
import { guardToolCall, initGuard, isEnvOverride, isLocalOn, rememberProjects, reportGuard, setLocal } from './guard-hook'
import { lastReportAck, setPluginVersion } from './plugin-report'
import { buildDoctorReport, formatDoctorReport, gatherDoctor } from './doctor'
import { deadline } from './deadline'
import {
  FEED_TIMEOUT_MS, STARTUP_STEP_TIMEOUT_MS, attemptStarted, classifyError, formatLog, headerText, recordAttempt, redact, setStep,
  snapshot,
} from './diagnostics'
import type { ErrorClass, RequestRecord, StartupSteps, TokenSource } from './diagnostics'
import { accountUsersLabel } from './account-users'
import { cooldownProgress, durationLeft, nextFixedReset } from './window-status'
import { baselineText, costFootnote, runCostText, todayCostText } from './cost'
import { dependencyLine, parseQueue, queueRouting, queueStatus, queueTitle } from './queue'
import { parseTopBlocker, topBlockerLines, type TopBlocker } from './top-blocker'
import { autopilotRowLabel, autopilotStatusPart } from './autopilot'
import { parseRouting, routingLine } from './routing'
import { ciLine, ciQueueText, delivering, parseCi, parseTrain } from './ci'
import { ciGithubJobText, ciGithubText, ciHeaderText, ciJobResourcesText, ciJobText, ciResourcesText, ciStatsText, parseCiOverview } from './ci-overview'
import { deliverySection, moving } from './delivery'
import { trainLines } from './train-lines'
import { USAGE_CRITICAL_PCT, USAGE_WARN_PCT, legendLines } from './legend'
import { deploySummaryText, inFlight, lifecycleLine, parseDeploy, parseLifecycle, releaseLines } from './lifecycle'
import { isDefaultSetting, parseSettings, settingLine, settingsStatusParts } from './settings'
import type {
  Account, Attention, ConflictRisk, ControlSpeed, ControlSpeedProject, ControlSpeedRun, ControlSpeedStage, ControlSpeedWait, Deployment, Feed,
  Message, ProjectRow, QueueEntry, Run, UsageWindow, WaitingForPaths,
} from '../types'
import {
  accountKey, accountToastFor, attentionToasts, visibleAttention, outdatedLatest, deploymentKey, deploymentPhase, deploymentToastFor, messageToasts, oneLine, runKey,
  TERMINAL, toastFor, attentionRepo, attentionToastText, DEFAULT_TOAST_MS, runToastStatus, severityOf, styleToast, toastDurations,
  type Severity,
} from './toasts'

/** Keep equal to .claude-plugin/plugin.json `version` (a test checks it); shown in the pane's footer. */
export const PLUGIN_VERSION = '0.6.346'

/** PROD for the production host; custom servers show their configured host. */
export function environmentLabel(base: string): { name: string; host: string } {
  let host = base
  try { host = new URL(base).host } catch { /* shown as configured */ }
  if (host === 'swarm2-mcp.netconnect.ro') return { name: 'PROD', host }
  return { name: host, host }
}
const PANE = 'swarm2'
const TITLE = 'Swarm2'
const POLL_MS = 5000
const SPIN_MS = 120
const STALE_MS = 30_000
// an older server has no /me/control yet: try it again this often
const CONTROL_RETRY_MS = 5 * 60_000
// After a transient control-feed failure, the last full feed is shown (marked "reconnecting…") for this long.
const CONTROL_GRACE_MS = 2 * 60_000
let lastControl: Feed | null = null
let lastControlAt = 0
const PHASES = ['queued', 'preparing', 'executing', 'verifying', 'pushing', 'publishing', 'merging', 'done']
const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const SHOWN_MESSAGES = 5

const EMPTY: Feed = {
  source: null, accounts: [], runs: [], others: [], attention: [], deployments: [], messages: [], capacity: null, pool: null,
  projects: null, speed: null, error: null, checkedAt: null,
}
// 'feed-1' was the runs/deployments/messages feed of the earlier pane and 'feed-2' the control feed before pool and projects:
// a value stored under either is read as EMPTY.
const feed = atom({ plugin: 'swarm2', key: 'feed' } as const, EMPTY, { shape: 'feed-3' })
// The top actionable blocker from the control feed, kept beside the feed atom (the Feed contract and atom keys predate it): set
// before each feed update, which redraws the pane. A grace-period feed keeps the last control feed's blocker; the status feed has none.
let topBlocker: TopBlocker | null = null
let lastTopBlocker: TopBlocker | null = null
const frame = atom({ plugin: 'swarm2', key: 'frame' } as const, 0)
// the session's /swarm2-local override (written by guard-hook.ts through $.state under the same key)
const localEdits = atom({ plugin: 'swarm2', key: 'localEdits' } as const, false)
// the repos whose Settings section is expanded (each starts collapsed)
const settingsOpen = atom({ plugin: 'swarm2', key: 'settingsOpen' } as const, [] as string[])
// whether the CI section is folded to its summary lines (it starts open)
const ciCollapsed = atom({ plugin: 'swarm2', key: 'ciCollapsed' } as const, false)
// Whether the colour legend at the bottom of the pane is expanded (folded by default).
const legendOpen = atom({ plugin: 'swarm2', key: 'legendOpen' } as const, false)

// The module's own memory of what it has shown; it starts over on reload, which only costs a missed toast.
const seenRuns = new Map<string, string>()
const seenDeployments = new Map<string, string>()
const seenAccounts = new Map<string, string>()
// null until the first successful load, which records what exists without toasting it.
let seenMessages: Set<number> | null = null
let seenAttention: Set<string> | null = null
// The legacy status fallback has no account attention; only a successful control load seeds this history.
let seenAccountAttention: Set<string> | null = null
let loaded = false
let lastMessages: Message[] = []
let spinner: { cancel: () => void } | null = null
let controlMissingAt = 0
// timers, generation and the successful-data time of the feed poll; replaced at each session start, disposed at its end
let life: PollLifecycle | null = null
// set once session.start registered the slash commands (/swarm2-doctor reports it)
let commandsRegistered = false
// false while session start's guard init runs (it reports the guard itself); the poll's plugin report waits for it
let guardSettled = true

function lifecycle($: EngineInterface): PollLifecycle {
  // the host's timers, each spelled $.clock.<call>(...) at its call site (the validator refuses $.clock passed as a value)
  const timers = { after: (ms: number, fn: () => void) => $.clock.after(ms, fn), every: (ms: number, fn: () => void) => $.clock.every(ms, fn) }
  life ??= new PollLifecycle({ now: () => Date.now(), timers, clearPrivate: forgetIdentity })
  return life
}

/** What belonged to the previous origin, account or credential: never shown, toasted or reused under another. */
function forgetIdentity(): void {
  seenRuns.clear()
  seenDeployments.clear()
  seenAccounts.clear()
  seenMessages = null
  seenAttention = null
  seenAccountAttention = null
  loaded = false
  lastMessages = []
  lastControl = null
  lastControlAt = 0
  controlMissingAt = 0
}

/** Ends every timer of the poll and drops any answer still under way (session end, or a new session replacing it). */
export function disposePoll(): void {
  life?.dispose()
  life = null
  spinner = null
}

function short(id: string): string {
  return id.slice(0, 8)
}

function phaseBar(phase: string, failed: boolean): string {
  if (failed) return '[ failed ]'
  if (phase === 'waiting_quota') return '[ paused ]'
  const i = Math.max(0, PHASES.indexOf(phase))
  const done = Math.round(((i + 1) / PHASES.length) * 8)
  return '[' + '#'.repeat(done) + '-'.repeat(8 - done) + ']'
}

function pctBar(pct: number, cells = 5): string {
  const full = Math.max(0, Math.min(cells, Math.round((pct / 100) * cells)))
  return '▓'.repeat(full) + '░'.repeat(cells - full)
}

function two(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function clock(iso: string | null): string {
  if (!iso) return '?'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '?'
  const days = (d.getTime() - Date.now()) / 86_400_000
  if (days > 1) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] ?? '?'
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

function ago(iso: string | null): string {
  if (!iso) return ''
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.round(s / 60)}m`
  return `${Math.floor(s / 3600)}h${two(Math.round((s % 3600) / 60))}`
}

function money(n: number): string {
  return `$${n.toFixed(2)}`
}

function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

const PROVIDER_NAMES: Record<string, string> = { antigravity: 'Antigravity', deepseek: 'DeepSeek', xai: 'xAI', qwen: 'Qwen', anthropic: 'Claude', openai: 'Codex', glm: 'GLM', kimi: 'Kimi', gemini: 'Gemini' }
const nonNegative = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null

/** The "used" line of an account without a usage measurement (e.g. Antigravity), from the server's `consumption` field:
 * metered runs and tokens (input + output) of the last 24 h, then 7 d, then the last use. Never a percentage of a limit.
 * Null when the server sent no well-formed consumption (an older server, or a measured account). */
export function consumptionLine(a: Pick<Account, 'provider' | 'consumption'>, now = Date.now()): string | null {
  const c = a.consumption as unknown as Record<string, unknown> | undefined
  if (!c || typeof c !== 'object' || c.usage_kind !== 'consumed') return null
  const win = (v: unknown) => {
    const w = v as Record<string, unknown> | null | undefined
    const runs = nonNegative(w?.runs), input = nonNegative(w?.input_tokens), output = nonNegative(w?.output_tokens)
    return runs === null || input === null || output === null ? null : { runs, tok: input + output }
  }
  const day = win(c.last_24h), week = win(c.last_7d)
  if (!day || !week) return null
  const name = PROVIDER_NAMES[a.provider] ?? a.provider
  const runs = (n: number) => `${n} run${n === 1 ? '' : 's'}`
  const last = typeof c.last_used_at === 'string' && Number.isFinite(Date.parse(c.last_used_at))
    ? ` · last ${ago(new Date(Math.min(Date.parse(c.last_used_at), now)).toISOString())} ago` : ''
  return `${name}: ${runs(day.runs)} · ${tokens(day.tok)} tok (24 h) · ${runs(week.runs)} · ${tokens(week.tok)} tok (7 d)${last}`
}

function windowLabel(w: UsageWindow): string {
  if (w.name === '_quota') return 'quota cooldown'
  if (w.name === 'primary') return 'primary window'
  if (w.name === 'secondary') return 'secondary window'
  return w.name.replace(/^five_hour$|^5h$/, '5h').replace(/^seven_day$|^7d$/, '7d')
}

function accountColor(a: Account): string | undefined {
  if (a.health === 'exhausted' || a.health === 'invalid') return 'red'
  if (a.health === 'cooling' || a.health === 'degraded' || a.windows.some(w => (w.used_pct ?? 0) >= USAGE_WARN_PCT)) return 'yellow'
  if (a.health === 'ok') return 'green'
  return undefined
}

/** "waiting for paths held by run X": the id and pattern come only when the server showed them; an older server sends the bare reason. */
export function waitingLine(w: WaitingForPaths | null | undefined): string {
  if (!w) return 'Waiting for paths held by another run; it starts automatically, do not resubmit'
  return `Waiting for paths${w.blocking_pattern ? ` ${w.blocking_pattern}` : ''} held by run ${short(w.blocking_run_id)}${riskText(w.conflict_risk, 'waits')}; it starts automatically, do not resubmit`
}

/** " · waits: risk 86/100 high — <first reason>" (or "parallel"): why auto mode waited or started next to another run. */
export function riskText(risk: ConflictRisk | null | undefined, decision: 'waits' | 'parallel'): string {
  if (!risk || typeof risk.score !== 'number') return ''
  const why = Array.isArray(risk.reasons) && typeof risk.reasons[0] === 'string' ? ` — ${risk.reasons[0].replace(/\s*\(run [0-9a-f-]{8}[0-9a-f-]*,?/i, ' (').slice(0, 90)}` : ''
  return ` · ${decision}: risk ${risk.score}/100 ${risk.band}${why}`
}

const SPEED_MAX = 5
const speedText = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) || null : null)
const seconds = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const speedRecord = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
/** Only absolute http(s) links are drawn; anything else is dropped. */
const link = (v: unknown): string | null => {
  const s = speedText(v, 500)
  return s && /^https?:\/\/\S+$/.test(s) ? s : null
}
const list = <T,>(v: unknown, one: (x: unknown) => T | null, max = SPEED_MAX): T[] =>
  Array.isArray(v) ? v.flatMap(x => { const y = one(x); return y ? [y] : [] }).slice(0, max) : []

function speedStage(value: unknown): ControlSpeedStage | null {
  const v = speedRecord(value)
  const stage = speedText(v?.stage, 60)
  const count = seconds(v?.count)
  const p50 = seconds(v?.p50)
  const p90 = seconds(v?.p90)
  return stage && count && p50 !== null && p90 !== null ? { stage, count, p50, p90 } : null
}

function speedRun(value: unknown): ControlSpeedRun | null {
  const v = speedRecord(value)
  const run_id = speedText(v?.run_id, 64)
  const repo = speedText(v?.repo, 200)
  const total = seconds(v?.total_seconds)
  const url = link(v?.url)
  if (!v || !run_id || !repo || total === null || !url) return null
  const d = speedRecord(v.deploy)
  const status = speedText(d?.status, 40)
  return {
    run_id, repo, outcome: speedText(v.outcome, 40) ?? 'unknown', total_seconds: total, stages: list(v.stages, speedStage, 20),
    deploy: d && status ? { seconds: seconds(d.seconds), status, environment: speedText(d.environment, 60) } : null, url,
  }
}

function speedWait(value: unknown): ControlSpeedWait | null {
  const v = speedRecord(value)
  const stage = speedText(v?.stage, 60)
  const secs = seconds(v?.seconds)
  const repo = speedText(v?.repo, 200)
  const url = link(v?.url)
  if (!v || !stage || secs === null || !repo || !url) return null
  const own = v.own === true
  // another user's wait never carries a run id, whatever the server sent
  return { stage, seconds: secs, repo, own, run_id: own ? speedText(v.run_id, 64) : null, url }
}

function speedProject(value: unknown): ControlSpeedProject | null {
  const v = speedRecord(value)
  const project_id = speedText(v?.project_id, 64)
  const repo = speedText(v?.repo, 200)
  const runs = seconds(v?.runs)
  const p50 = seconds(v?.p50)
  const p90 = seconds(v?.p90)
  const url = link(v?.url)
  return project_id && repo && runs !== null && p50 !== null && p90 !== null && url ? { project_id, repo, runs, p50, p90, url } : null
}

/** Validates the untrusted, optional `speed` of the control feed. An older server omits it and anything malformed reads as null
 * (nothing drawn); a malformed run, wait or project is dropped alone. Bounded like the server's own caps. */
export function parseSpeed(value: unknown): ControlSpeed | null {
  const v = speedRecord(value)
  const days = seconds(v?.window_days)
  if (!v || !days) return null
  const a = speedRecord(v.aggregate)
  const aggregateRuns = seconds(a?.runs)
  return {
    window_days: days, since: speedText(v.since, 40) ?? '', until: speedText(v.until, 40) ?? '',
    runs: list(v.runs, speedRun),
    aggregate: a && aggregateRuns !== null ? { runs: aggregateRuns, stages: list(a.stages, speedStage, 20), url: link(a.url) } : null,
    top_waits: list(v.top_waits, speedWait),
    slow_projects: list(v.slow_projects, speedProject),
    org_url: link(v.org_url),
  }
}

/** "45s", "12m", "1h05": a stage or run duration. */
export function duration(s: number): string {
  if (s < 60) return `${Math.round(s)}s`
  if (s < 3600) return `${Math.round(s / 60)}m`
  return `${Math.floor(s / 3600)}h${two(Math.round((s % 3600) / 60))}`
}

/** The slowest stages first (by p50), at most `n`: "executing 12m · verifying 3m", or p50/p90 for an aggregate. */
export function stagesText(stages: ControlSpeedStage[], n: number, spread: boolean): string {
  return [...stages].sort((x, y) => y.p50 - x.p50).slice(0, n)
    .map(s => spread ? `${s.stage} ${duration(s.p50)}/${duration(s.p90)}` : `${s.stage} ${duration(s.p50)}`).join(' · ')
}

function isActive(r: Run): boolean {
  return !TERMINAL.has(r.status) && r.phase !== 'done'
}

function outcome(r: Run): string {
  if (r.merge_status === 'merged') return `merged${r.merge_sha ? ` ${short(r.merge_sha)}` : ''}`
  if (r.merge_status && r.merge_status !== 'pending') return `${r.status} · merge ${r.merge_status}`
  return r.status
}

// /me/runs/status, as every server version answers it
type StatusRun = {
  run_id: string; repo: string; status: string; status_reason: string | null; provider: string | null; attempt: number | null
  phase: string; updated_at: string; pr_url: string | null; merge_status?: string | null; merge_reason?: string | null
  merge_sha?: string | null; validation_tier?: string | null; quota_resume_at?: string | null
  waiting_for_paths?: WaitingForPaths | null
}
type StatusBody = { runs?: StatusRun[]; deployments?: Deployment[]; messages?: Message[] }

/** The basic feed mapped onto the pane's shape, for a server without /me/control. It carries no capabilities, so it raises no
 * approval items: a deployment awaiting approval is listed under DELIVERY only. */
function fromStatus(body: StatusBody): Pick<Feed, 'runs' | 'deployments' | 'attention'> {
  const runs: Run[] = (body.runs ?? []).map(r => ({
    run_id: r.run_id, repo: r.repo, requester: null, mine: true, goal: null, status: r.status, status_reason: r.status_reason,
    provider: r.provider, attempt: r.attempt, phase: r.phase, started_at: null, updated_at: r.updated_at, pr_url: r.pr_url,
    merge_status: r.merge_status ?? null, merge_reason: r.merge_reason ?? null, merge_sha: r.merge_sha ?? null,
    quota_resume_at: r.quota_resume_at ?? null, validation_tier: r.validation_tier ?? null,
    waiting_for_paths: r.waiting_for_paths ?? null, workers: [], tokens: null, cost_usd: null,
  }))
  const deployments = Array.isArray(body.deployments) ? body.deployments : []
  const attention: Attention[] = [
    ...runs.filter(r => r.status === 'waiting_quota')
      .map(r => ({ kind: 'run_quota', text: `${r.repo} ${short(r.run_id)}: waiting for quota; ${r.quota_resume_at ? `earliest retry ${r.quota_resume_at}` : 'automatic retry pending'}`, url: null })),
    ...runs.filter(r => r.status === 'blocked')
      .map(r => ({ kind: 'run_blocked', text: `${r.repo} ${short(r.run_id)}: ${r.status_reason ?? 'blocked'}`, url: null })),
  ]
  return { runs, deployments, attention }
}

/** The control feed's runs carry no merge reason or SHA: take them from the status feed's run of the same id. */
function withMergeDetail(runs: Run[], status: StatusBody | null): Run[] {
  const byId = new Map((status?.runs ?? []).map(r => [r.run_id, r]))
  return runs.map(r => {
    const s = byId.get(r.run_id)
    return { ...r, merge_reason: s?.merge_reason ?? r.merge_reason ?? null, merge_sha: s?.merge_sha ?? r.merge_sha ?? null, routing: parseRouting(r.routing),
      ci: parseCi(r.ci), train: parseTrain(r.train), lifecycle: parseLifecycle(r.lifecycle), deploy: parseDeploy(r.deploy) }
  })
}

type Answer = { status: number; body: unknown } | { status: 0; body: null; unreachable: true; error: ErrorClass }

/** Which candidate a request used, for the diagnostics: its index and whether it is the configured one. Never the token. */
type Used = { index: number; source: TokenSource }

const TIMED_OUT = Symbol('timed out')

/** A feed GET, bounded by FEED_TIMEOUT_MS so one hung request never holds the shared poll; each is recorded in `log`. A
 * failure is status 0 with its class (network, dns, tls, timeout, abort, json_parse, schema): transient, retried. */
async function fetchJson($: EngineInterface, url: string, token: string, log: RequestRecord[], used: Used): Promise<Answer> {
  const startedAt = Date.now()
  const path = url.slice(url.indexOf('/me/'))
  const record = (status: number | null, error: ErrorClass | null, message = '') => {
    log.push({ path, startedAt, ms: Date.now() - startedAt, status, error, message: redact(message, [token]), candidate: used })
  }
  let timeout: { promise: Promise<typeof TIMED_OUT>; cancel: () => void } | undefined
  try { timeout = deadline($, FEED_TIMEOUT_MS, TIMED_OUT) } catch { /* a host without a timer: the request is unbounded */ }
  let status: number | null = null
  try {
    const res = await Promise.race([fetchWithToken($, url, token), ...(timeout ? [timeout.promise] : [])])
    if (res === TIMED_OUT) {
      record(null, 'timeout')
      return { status: 0, body: null, unreachable: true, error: 'timeout' }
    }
    status = res.status
    if (!res.ok) { record(res.status, null); return { status: res.status, body: null } }
    let body: unknown
    try { body = JSON.parse(res.text) } catch (err) {
      record(res.status, 'json_parse', String((err as { message?: unknown } | null)?.message ?? ''))
      return { status: 0, body: null, unreachable: true, error: 'json_parse' }
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      record(res.status, 'schema', `body is ${body === null ? 'null' : Array.isArray(body) ? 'an array' : typeof body}`)
      return { status: 0, body: null, unreachable: true, error: 'schema' }
    }
    record(res.status, null)
    return { status: res.status, body }
  } catch (err) {
    const error = classifyError(err)
    record(status, error, String((err as { message?: unknown } | null)?.message ?? err ?? ''))
    return { status: 0, body: null, unreachable: true, error }
  } finally {
    timeout?.cancel()
  }
}

// Toast durations per severity, from the plugin settings (toast_ok_ms, toast_warn_ms, toast_problem_ms); read at session start.
let toastMs: Record<Severity, number> = { ...DEFAULT_TOAST_MS }

/** Every toast goes through here: the severity's symbol and project short name lead the text, the severity sets the duration. */
export function showToast($: EngineInterface, severity: Severity, text: string, repo?: string | null): void {
  const styled = styleToast(severity, text, repo, toastMs)
  $.ui.toast(styled.text, { timeoutMs: styled.timeoutMs })
}

function toastChanges($: EngineInterface, f: Feed, messagesKnown: boolean): void {
  for (const r of f.runs) {
    const prev = seenRuns.get(r.run_id)
    const toast = toastFor(prev, r)
    if (toast) showToast($, severityOf('run', runToastStatus(prev, r)), toast, r.repo)
    seenRuns.set(r.run_id, runKey(r))
  }
  for (const d of f.deployments) {
    const toast = deploymentToastFor(loaded ? (seenDeployments.get(d.deployment_id) ?? null) : undefined, d)
    if (toast) {
      const severity = d.source === 'external'
        ? severityOf('observation', d.status === 'cancelled' ? 'cancelled' : d.outcome ?? d.status)
        : severityOf('deploy', deploymentPhase(d))
      showToast($, severity, toast, d.repo)
    }
    seenDeployments.set(d.deployment_id, deploymentKey(d))
  }
  if (messagesKnown) {
    const result = messageToasts(seenMessages, f.messages)
    const repos = new Set(f.messages.map(m => m.repo))
    for (const toast of result.toasts) showToast($, severityOf('message', null), toast, repos.size === 1 ? [...repos][0] : null)
    seenMessages = result.seen
  }
  for (const a of f.accounts) {
    const toast = accountToastFor(seenAccounts.get(a.id), a)
    if (toast) showToast($, severityOf('account', accountKey(a)), toast)
    seenAccounts.set(a.id, accountKey(a))
  }
  const attentionToast = (toast: string) => {
    const item = f.attention.find(a => attentionToastText(a) === toast)
    showToast($, severityOf('attention', item?.kind), toast, item ? attentionRepo(item.text) : null)
  }
  const attention = attentionToasts(seenAttention, f.attention.filter(a => a.kind !== 'account_invalid'))
  for (const toast of attention.toasts) attentionToast(toast)
  seenAttention = attention.seen
  if (f.source === 'control') {
    const accounts = attentionToasts(seenAccountAttention, f.attention.filter(a => a.kind === 'account_invalid'))
    for (const toast of accounts.toasts) attentionToast(toast)
    seenAccountAttention = accounts.seen
  }
  loaded = true
}

function statusLine(f: Feed, env = '', local = false): string | undefined {
  const waiting = f.runs.filter(r => r.status === 'waiting_quota').length
  const active = f.runs.filter(r => isActive(r) && r.status !== 'waiting_quota').length + f.others.reduce((n, o) => n + o.active_runs, 0)
  const deploying = f.deployments.filter(moving).length
  const tight = f.accounts
    .flatMap(a => a.windows.map(w => ({ a, w })))
    .filter(x => x.w.used_pct !== null)
    .sort((x, y) => (y.w.used_pct ?? 0) - (x.w.used_pct ?? 0))[0]
  const parts: string[] = []
  if (active) parts.push(`${active} running`)
  if (waiting) parts.push(`${waiting} waiting for quota`)
  if (deploying) parts.push(`${deploying} deploying`)
  if (f.attention.length) parts.push(`${f.attention.length} need you`)
  if (tight && active) parts.push(`${tight.a.provider} ${windowLabel(tight.w)} ${Math.round(tight.w.used_pct ?? 0)}%`)
  if (local) parts.push('local edits ON')
  const autopilot = autopilotStatusPart(f.projects)
  if (autopilot) parts.push(autopilot)
  parts.push(...settingsStatusParts(f.projects))
  return parts.length ? `swarm2${env ? ` ${env}` : ''} · ${parts.join(' · ')}` : undefined
}

function anyActive(f: Feed): boolean {
  return f.runs.some(r => isActive(r) && r.status !== 'waiting_quota') || f.others.some(o => o.active_runs > 0) || f.accounts.some(a => a.in_use > 0)
    || f.deployments.some(moving)
}

function setSpinner($: EngineInterface, on: boolean): void {
  if (on && !spinner) {
    // a tick after the module unloaded is refused by the host (2.1.332): that frame is dropped, never an unhandled rejection
    spinner = $.clock.every(SPIN_MS, () => update($, frame, n => (n + 1) % FRAMES.length).catch(() => {})) ?? null
    lifecycle($).track(spinner)
  }
  if (!on && spinner) {
    spinner.cancel()
    lifecycle($).untrack(spinner)
    spinner = null
  }
}

async function fail($: EngineInterface, error: string): Promise<void> {
  // a failed attempt keeps checkedAt: it is the time data last arrived, so the pane turns stale while failures go on
  await update($, feed, f => ({ ...f, error }))
}

/** Records the identity of this attempt; a new one (origin, profile or credential) drops the shown feed. The key stays in
 * memory only. Resolves the generation the attempt's answers must still match. */
async function enter($: EngineInterface, l: PollLifecycle, token: string): Promise<number> {
  const before = l.generation
  const generation = l.identify(`${connectionNamespace()}\u0000${token}`)
  if (generation !== before) await update($, feed, () => EMPTY)
  return generation
}

/** One feed poll, shared by every caller while it runs and retried with a bounded backoff when Swarm2 is unreachable. */
function poll($: EngineInterface, configured: string, base: string): Promise<void> {
  return lifecycle($).request(() => recordedPoll($, configured, base))
}

/** Starts the poll interval unless it runs: session start, and /swarm2 when it stopped. `token` is read at each tick. */
function startLoop($: EngineInterface, token: () => string, base: string): boolean {
  const l = lifecycle($)
  if (l.looping) return false
  l.every(POLL_MS, () => void poll($, token(), base))
  return true
}

/** One attempt, recorded in the diagnostics ring (diagnostics.ts) whatever it ends with. */
async function recordedPoll($: EngineInterface, configured: string, base: string): Promise<Attempt> {
  const requests: RequestRecord[] = []
  const at = Date.now()
  attemptStarted(at)
  let outcome: Attempt = 'transient'
  try {
    outcome = await pollOnce($, configured, base, requests)
    return outcome
  } finally {
    recordAttempt({ at, ms: Date.now() - at, outcome, requests })
  }
}

/** A start-up step bounded by STARTUP_STEP_TIMEOUT_MS: a hang or a throw is recorded and never holds or aborts the caller. */
async function startupStep<T>($: EngineInterface, step: keyof StartupSteps, run: () => Promise<T>): Promise<T | undefined> {
  const start = Date.now()
  setStep(step, { state: 'pending', ms: null })
  let timeout: { promise: Promise<typeof TIMED_OUT>; cancel: () => void } | undefined
  try {
    timeout = deadline($, STARTUP_STEP_TIMEOUT_MS, TIMED_OUT)
    const r = await Promise.race([run(), timeout.promise])
    if (r === TIMED_OUT) {
      setStep(step, { state: 'timeout', ms: Date.now() - start })
      return undefined
    }
    setStep(step, { state: 'ok', ms: Date.now() - start })
    return r
  } catch (err) {
    setStep(step, { state: 'error', ms: Date.now() - start, errorClass: classifyError(err) })
    return undefined
  } finally {
    timeout?.cancel()
  }
}

async function pollOnce($: EngineInterface, configured: string, base: string, log: RequestRecord[]): Promise<Attempt> {
  // the lifecycle this attempt belongs to: after a dispose its answers are dropped, never applied to a newer one
  const l = lifecycle($)
  // /config does not show secret fields, so the token is normally saved with /swarm2-token (the mod's local store)
  const candidates = await tokenCandidates($, configured)
  let token = candidates[0] ?? ''
  const usedOf = (t: string, list: string[]): Used => ({ index: Math.max(0, list.indexOf(t)), source: t === configured.trim() ? 'configured' : 'stored' })
  if (!token) {
    await update($, feed, f => ({ ...f, error: `No status token: run /swarm2-token s2s_… (create one at ${base}/me/status-tokens)` }))
    $.ui.status(await isLocalOn($) ? statusLine(EMPTY, environmentLabel(base).name, true) : undefined)
    setSpinner($, false)
    return 'final'
  }
  let generation = await enter($, l, token)
  // the plugin report (version, guard on/off) for the server's plan_only client gate: throttled, in the background
  // not before the guard's start-up step settled: its own report then carries the SWARM2_LOCAL_EDITS state
  if (guardSettled) void reportGuard($)
  const askControl = Date.now() - controlMissingAt > CONTROL_RETRY_MS
  // The status feed is always read: it alone carries the project messages and each run's merge reason and SHA.
  let used = usedOf(token, candidates)
  let [control, status] = await Promise.all([
    askControl ? fetchJson($, `${base}/me/control`, token, log, used) : Promise.resolve(null),
    fetchJson($, `${base}/me/runs/status`, token, log, used),
  ])
  if (retryWithNextCandidate(status.status)) {
    // 401 only (a 403 is final): try every other candidate once (configured option, stored value — re-read, it may have been rotated).
    const tried = new Set([token])
    const again = await tokenCandidates($, configured)
    for (const candidate of again) {
      if (tried.has(candidate)) continue
      tried.add(candidate)
      token = candidate
      used = usedOf(token, again)
      ;[control, status] = await Promise.all([
        askControl ? fetchJson($, `${base}/me/control`, token, log, used) : Promise.resolve(null),
        fetchJson($, `${base}/me/runs/status`, token, log, used),
      ])
      if (status.status !== 401) break
    }
    if (status.status !== 401) generation = await enter($, l, token)
    if (!l.isCurrent(generation)) return 'final'
    if (status.status === 401) {
      await fail($, `status token rejected — create a new one at ${base}/me/status-tokens and run /swarm2-token s2s_…, or /swarm2-token clear to use the configured setting`)
      $.ui.status(undefined)
      setSpinner($, false)
      return 'final'
    }
  }
  // an answer to an older connection (identity changed, or the session ended meanwhile) is dropped
  if (!l.isCurrent(generation)) return 'final'
  // before the control feed shipped the route is absent: 404, or 403 because a status token reaches only the feed paths
  if (control && (control.status === 404 || control.status === 403)) controlMissingAt = Date.now()
  const statusBody = status.status === 200 && status.body ? (status.body as StatusBody) : null
  const fresh = statusBody !== null || (control?.status === 200 && control.body != null)
  if (fresh) l.markSuccess(generation)
  const success = l.lastSuccessfulDataAt
  const checkedAt = success === null ? null : new Date(success).toISOString()
  let next: Feed
  let nextTop: TopBlocker | null = null
  if (control && control.status === 200 && control.body) {
    nextTop = parseTopBlocker((control.body as { durable_attention?: unknown }).durable_attention)
    const body = control.body as Partial<Feed>
    // the guard's list of Swarm2 repos: every project the viewer is a member of
    if (Array.isArray(body.projects)) {
      try { await rememberProjects($, body.projects.map(p => ({ repo: p?.repo, role: p?.role, plan_only: (p as { plan_only?: unknown } | null)?.plan_only === true }))) } catch { /* the store refused: the old list stands */ }
    }
    next = {
      ...EMPTY, ...body, source: 'control', runs: withMergeDetail(body.runs ?? [], statusBody),
      // The server compares the newest report of ANY of this user's sessions; this pane knows its own version, so an
      // up-to-date pane never shows the outdated item (another, older session or a lagging replica made it flap).
      attention: visibleAttention(body.attention ?? [], body.projects)
        .filter(a => a.kind !== 'plugin_outdated' || outdatedLatest(PLUGIN_VERSION, body.plugin_latest) !== null), queue: parseQueue(body.queue),
      // absent on older servers, null when telemetry is unavailable; anything malformed reads as null too
      speed: parseSpeed(body.speed),
      // absent on older servers; anything malformed reads as null (no CI section)
      ci_overview: parseCiOverview(body.ci_overview),
      messages: statusBody ? (Array.isArray(statusBody.messages) ? statusBody.messages : []) : lastMessages,
      error: null, checkedAt,
    }
  } else if (statusBody && control && control.status !== 404 && control.status !== 403
    && lastControl && Date.now() - lastControlAt < CONTROL_GRACE_MS) {
    // A transient control-feed failure (a deploy rolling the api pods, a slow answer, a network blip): keep the last full
    // control feed for a short grace period instead of dropping to the basic status feed, which hides accounts, queue and
    // projects. Runs and messages still come from the fresh status feed.
    next = {
      ...lastControl, runs: withMergeDetail(lastControl.runs, statusBody),
      messages: Array.isArray(statusBody.messages) ? statusBody.messages : lastControl.messages,
      error: `reconnecting… (control feed ${control.status ? `HTTP ${control.status}` : 'unreachable'}; showing data from ${Math.round((Date.now() - lastControlAt) / 1000)} s ago)`,
      checkedAt,
    }
    nextTop = lastTopBlocker
  } else if (statusBody) {
    const controlFailed = control && control.status !== 404 && control.status !== 403
    next = {
      ...EMPTY, ...fromStatus(statusBody), messages: Array.isArray(statusBody.messages) ? statusBody.messages : [], source: 'status',
      error: controlFailed ? `Swarm2 control feed ${control?.status ? `answered HTTP ${control?.status}` : 'unreachable'}` : null,
      checkedAt,
    }
  } else if (lastControl && Date.now() - lastControlAt < CONTROL_GRACE_MS) {
    // Both feeds failed for a moment (typically the api pods rolling during a deploy): keep the last full feed, marked.
    const failed = control && control.status !== 404 && control.status !== 403 ? control : status
    next = { ...lastControl, error: `reconnecting… (Swarm2 ${failed.status ? `HTTP ${failed.status}` : 'unreachable'}; showing data from ${Math.round((Date.now() - lastControlAt) / 1000)} s ago)`, checkedAt: lastControl.checkedAt }
    nextTop = lastTopBlocker
  } else {
    const failed = control && control.status !== 404 && control.status !== 403 ? control : status
    await fail($, failed.status ? `Swarm2 answered HTTP ${failed.status}` : `Swarm2 unreachable${'error' in failed ? ` (${failed.error})` : ''}`)
    return isTransient(failed.status) ? 'transient' : 'final'
  }
  lastMessages = next.messages
  if (next.source === 'control' && next.error === null) { lastControl = next; lastControlAt = Date.now(); lastTopBlocker = nextTop }
  toastChanges($, next, statusBody !== null)
  topBlocker = nextTop
  await update($, feed, () => next)
  $.ui.status(statusLine(next, environmentLabel(base).name, await isLocalOn($)))
  setSpinner($, anyActive(next))
  return fresh ? 'ok' : 'transient'
}

export const register: Register = (on, options) => {
  // the base URL and configured token, shared with the guard's override report and the plugin report (connection.ts)
  const connection = configureConnection(options)
  const { base } = connection
  let { token } = connection // the configured token; updated when the migration activates a verified secure copy
  setPluginVersion(PLUGIN_VERSION)

  on('classic.Stop', ($, e, next) => stopReminders(
    () => $.session.messages(), ms => deadline($, ms, undefined), text => $.ui.log(text), () => next(e), e.last_assistant_message,
  ))

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'swarm2', description: 'Show the Swarm2 control pane' })
    await $.command.register({ name: 'swarm2-token', description: 'Save the read-only Swarm2 status token (s2s_…), or "clear"' })
    await $.command.register({ name: 'swarm2-local', description: 'Allow (on) or block (off, the default) local edits to Swarm2 repos in this session' })
    await $.command.register({ name: 'swarm2-doctor', description: 'Report the Swarm2 plugin\'s host, connection and state; "check" also asks the server\'s readiness' })
    commandsRegistered = true
    // The pane and the poll start first, with the best token there is now: a guard init or a migration that hangs on secure
    // storage or throws once kept the loop from ever starting. Both run after, in parallel, each bounded and caught.
    guardSettled = false
    void $.ui.open({ id: PANE, title: TITLE })
    void Promise.resolve().then(() => $.config.list()).then(rows => { toastMs = toastDurations(rows) }, () => {})
    disposePoll() // a session that starts again (/clear, resume) never keeps the previous one's timers
    void poll($, token, base)
    startLoop($, () => token, base)
    await Promise.all([
      startupStep($, 'guard', () => initGuard($)).finally(() => { guardSettled = true }),
      // a plain-text token from an older version moves to secure storage; until it can, the person is asked to re-enter it
      // (only a token of this origin and profile, and never over a configured token that outranks it). A token it
      // activates later is used from the next tick: its new identity drops the answers of the old one (enter()).
      startupStep($, 'migration', () => migratePlainToken($, { ...connectionContext(), configured: token }, migrated => {
        token = migrated
        setConfiguredToken(migrated)
      }).then(migration => {
        if (migration === 'migration_required') showToast($, severityOf('migration', migration), MIGRATION_REQUIRED_MESSAGE)
        return migration
      })),
    ])
    return next(e)
  })

  // the host's lifecycle end for this plugin: no timer, retry or answer outlives the session
  on('session.end', ($, e, next) => {
    disposePoll()
    return next(e)
  })

  on('command.run', { command: 'swarm2-token' }, async ($, e) => {
    const value = e.args.trim()
    if (value === 'clear') {
      // removes what /swarm2-token saved, never the configured setting: that one is used again
      await $.store.delete(STORED_TOKEN_KEY)
      await $.store.delete(STORED_SCOPE_KEY)
      // the save in this session replaced the sensitive option; it gets the configured value back
      const restored = !getSessionToken() || await saveTokenSecurely($, token) === 'saved'
      setSessionToken('')
      setSessionOverride(false)
      await poll($, token, base)
      if (!restored) return { text: 'Swarm2 status token removed for this session, but secure storage still holds it: change it in /config (Swarm2 status token).' }
      return { text: `Swarm2 status token removed.${token ? ' The status token configured in /config is used.' : ''}` }
    }
    if (!/^s2s_[A-Za-z0-9_-]{16,}$/.test(value)) {
      return { text: `Usage: /swarm2-token s2s_… (create a read-only token at ${base}/me/status-tokens), or /swarm2-token clear` }
    }
    // stored only in the sensitive option (secure storage), never in the plain store; unverified means re-enter it masked
    if (await saveTokenSecurely($, value) !== 'saved') return { text: MIGRATION_REQUIRED_MESSAGE }
    setSessionToken(value)
    await poll($, token, base)
    return { text: 'Swarm2 status token saved; the Swarm2 pane now updates every 5 s.' }
  })

  // Plan locally → swarm_plan_propose; implement only via Swarm2 runs (swarm_task_submit); review and steer.
  // Fail open: a guard that throws or overruns lets the call run (next is replay-safe here).
  on('tool.call', ($, e, next) => guardToolCall($, e.tool, e as unknown as Record<string, unknown>, () => next(e)))
    .catch(($, e, next) => next(e))

  on('command.run', { command: 'swarm2-local' }, async ($, e) => {
    const cmd = parseLocalCommand(e.args)
    if (cmd.kind === 'usage') return { text: 'Usage: /swarm2-local on | off (no argument shows the current setting)' }
    if (cmd.kind === 'show') {
      const allowed = await isLocalOn($)
      return { text: allowed
        ? `Local edits to Swarm2 repos are ON in this session${isEnvOverride() ? ' (SWARM2_LOCAL_EDITS)' : ''}. /swarm2-local off blocks them again.`
        : 'Local edits to Swarm2 repos are OFF (the default): plan locally → swarm_plan_propose; implement only via Swarm2 runs (swarm_task_submit). /swarm2-local on allows them for this session.' }
    }
    const result = await setLocal($, cmd.value)
    if (result === 'refused') return { text: PLAN_ONLY_REFUSED_MESSAGE }
    if (result === 'refused_unknown') return { text: PLAN_ONLY_UNKNOWN_REFUSED_MESSAGE }
    $.ui.status(statusLine(await read($, feed), environmentLabel(base).name, await isLocalOn($)))
    if (cmd.value === 'off' && isEnvOverride()) return { text: 'Local edits stay ON: SWARM2_LOCAL_EDITS is set for this session.' }
    return { text: cmd.value === 'on'
      ? 'Local edits to Swarm2 repos are ON for this session (recorded). /swarm2-local off blocks them again.'
      : 'Local edits to Swarm2 repos are OFF: submit a job (swarm_task_submit) or send a plan (swarm_plan_propose) instead.' }
  })

  on('command.run', { command: 'swarm2-doctor' }, async ($, e) => {
    const arg = e.args.trim()
    if (arg && arg !== 'check' && arg !== 'log') return { text: 'Usage: /swarm2-doctor [check | log]' }
    if (arg === 'log') return { text: formatLog(snapshot(life?.looping ?? false)) }
    // the token is reduced to set / not set here; it never enters the report
    const tokenSet = await tokenCandidates($, token).then(c => c.length > 0, () => null)
    const facts = await gatherDoctor($, {
      base, pluginVersion: PLUGIN_VERSION, paneId: PANE, commandsRegistered, tokenSet,
      guard: await isLocalOn($).then(local => ({ on: !local, envOverride: isEnvOverride() }), () => null),
      lastFeedSuccessAt: life ? life.lastSuccessfulDataAt : undefined,
      lastReportAckAt: lastReportAck(),
      poll: snapshot(life?.looping ?? false),
      check: arg === 'check',
    })
    return { text: formatDoctorReport(buildDoctorReport(facts)) }
  })

  on('command.run', { command: 'swarm2' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    const restarted = startLoop($, () => token, base)
    await poll($, token, base)
    return { text: restarted ? 'Swarm2 pane opened; automatic polling restarted.' : 'Swarm2 pane opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const f = await read($, feed)
    const blocker = topBlocker
    const open = await read($, settingsOpen)
    const opened = new Set(Array.isArray(open) ? open : [])
    const ciFolded = (await read($, ciCollapsed)) === true
    const legendExpanded = (await read($, legendOpen)) === true
    const local = (await read($, localEdits)) || isEnvOverride()
    const spin = FRAMES[(await read($, frame)) % FRAMES.length]
    const cols = e.props.bodyColumns
    const stale = f.checkedAt !== null && Date.now() - new Date(f.checkedAt).getTime() > STALE_MS
    const newest = outdatedLatest(PLUGIN_VERSION, f.plugin_latest)
    const mine = f.runs.filter(isActive)
    // Finished runs whose delivery still moves or waits for someone (PR, CI, merge train, merge, deploy, needs attention; from an older
    // server: a CI or merge-train line) first: that line is what the person waits for and must not be cut off, so every one of them is
    // listed, however many. Then the others, newest first, as the feed sends them, up to five rows in all.
    const done = f.runs.filter(r => !isActive(r))
    const moving = (r: Run) => (r.lifecycle ? inFlight(r) : delivering(r))
    const flying = done.filter(moving)
    const finished = [...flying, ...done.filter(r => !moving(r))].slice(0, Math.max(5, flying.length))
    const messages = (f.messages ?? []).slice(0, SHOWN_MESSAGES)
    // the server's cost label is the footnote; an older server sends none, so the footnote is left out
    const costNote = costFootnote(f.capacity?.today_total?.cost_label ?? f.runs.find(r => r.cost_label)?.cost_label)
    // parsed again: a value stored by an earlier build is not trusted either
    const queue = parseQueue(f.queue)
    const speed = parseSpeed(f.speed)
    const ciOv = f.source === 'control' ? parseCiOverview(f.ci_overview) : null
    const speedEmpty = !speed || (!speed.runs.length && !speed.aggregate?.stages.length && !speed.top_waits.length && !speed.slow_projects.length)

    const delivery = f.deployments.length > 0 ? deliverySection(f.deployments, Date.now()) : null
    const heading = (title: string, extra?: string) => (
      <Text weight="bold" color="cyan">
        {title}
        {extra ? <Text dimColor> {extra}</Text> : null}
      </Text>
    )

    // The feed marks pool entries with owner "pool · <contributor>"; everything else is the viewer's own.
    const isPool = (a: Account) => a.owner.startsWith('pool')
    const own = f.accounts.filter(a => !isPool(a))
    const pool = f.accounts.filter(isPool)
    const projects = f.projects
    const listed = new Set((projects ?? []).map(p => p.repo))

    const accountRow = (a: Account) => (
      <Box flexDirection="column">
        <Text wrap="truncate-end" dimColor={a.stale === true}>
          <Text color={accountColor(a)}>● </Text>
          <Text weight="semibold">{a.label ?? a.provider}</Text>
          {isPool(a) && <Text dimColor> ({a.owner.replace(/^pool · /, '')})</Text>}
          {a.stale === true && <Text dimColor> stale</Text>}
          {a.in_use > 0 && (
            <Text color="magenta"> {spin} ⚙×{a.engine_workers || a.in_use}{accountUsersLabel(a.users) ? ` · ${accountUsersLabel(a.users)}` : ''}</Text>
          )}
        </Text>
        <Text wrap="truncate-end" dimColor={a.stale === true}>
          {'  '}
          {a.windows.length === 0 && (() => {
            // A not_measurable account shows what it used (runs and tokens), never a percentage of a limit.
            const used = a.measurement === 'not_measurable' ? consumptionLine(a) : null
            return used ? <Text dimColor>{used}</Text>
              : <Text dimColor>{a.measurement === 'not_measurable' ? 'usage not measured for this provider' : 'no usage figure yet'}</Text>
          })()}
          {a.windows.map(w => w.expired === true ? (
            // The window has reset since it was measured: its quota is full again. A fixed (daily/weekly) window shows
            // its next reset; a 5 h window starts again on the next use.
            <Text color="green">{windowLabel(w)} ✓ reset{(() => { const next = nextFixedReset(w.name, w.resets_at, Date.now()); return next ? ` · next ↻${clock(next)}` : '' })()}{'  '}</Text>
          ) : w.name === '_quota' ? (
            // Cooldown: a blue bar that fills as it runs out, the time left and when it ends.
            <Text color="blue">{(() => {
              const c = cooldownProgress(a.health_since, w.resets_at, Date.now())
              return c ? `cooldown ${c.bar ? `${c.bar} ` : ''}${c.left} left ↻${clock(w.resets_at)}` : `cooldown ↻${clock(w.resets_at)}`
            })()}{'  '}</Text>
          ) : (
            <Text color={(w.used_pct ?? 0) >= USAGE_CRITICAL_PCT ? 'red' : (w.used_pct ?? 0) >= USAGE_WARN_PCT ? 'yellow' : undefined}>
              {windowLabel(w)} {w.name === '_quota' ? '' : w.used_pct === null ? '?' : `${pctBar(w.used_pct)} ${Math.round(w.used_pct)}%`}
              {w.resets_at ? ` ↻${clock(w.resets_at)}${(w.used_pct ?? 0) >= USAGE_CRITICAL_PCT ? ` (in ${durationLeft(Date.parse(w.resets_at) - Date.now()) || 'now'})` : ''}` : ''}{'  '}
            </Text>
          ))}
          {a.health !== 'ok' && a.health !== 'unknown' && <Text color="red">{a.health} </Text>}
          {a.observed_at && <Text dimColor>seen {ago(a.observed_at)} ago</Text>}
        </Text>
        {(a.health === 'invalid' || a.health === 'degraded' || a.health === 'exhausted' || a.health === 'cooling') && (a.last_error || a.health_since) && (
          <Text wrap="truncate-end" color={a.health === 'invalid' ? 'red' : 'yellow'}>
            {'  ↯ '}{a.last_error ?? a.health}{a.health_since ? ` since ${ago(a.health_since)}` : ''}
            {a.attention ? ' — replace the credential to repair' : ''}
          </Text>
        )}
      </Box>
    )

    /** The run's lifecycle: stage icon, label, progress, detail and elapsed time; then what comes next or blocks it, when the server
     * says. Null without a lifecycle (an older server): the CI/train line stands in. */
    const lifecycleBlock = (r: Run, indent: string, skipNext = false) => {
      const l = lifecycleLine(r)
      if (!l) return null
      return (
        <Box flexDirection="column">
          <Text color={l.color} wrap="truncate-end">{indent}{l.text}</Text>
          {l.next && !skipNext && <Text dimColor wrap="truncate-end">{indent}  ↳ {l.next}</Text>}
        </Box>
      )
    }

    /** A merged run's release observation: intended vs observed revision and its source, then the health result apart. */
    const releaseBlock = (r: Run) => {
      const l = releaseLines(r)
      if (!l) return null
      return (
        <Box flexDirection="column">
          <Text color={l.color} wrap="truncate-end">{'  '}{l.release}</Text>
          {l.health && <Text dimColor wrap="truncate-end">{'    '}{l.health}{l.url ? ` · ${l.url}` : ''}</Text>}
          {!l.health && l.url && <Text dimColor wrap="truncate-end">{'    '}{l.url}</Text>}
        </Box>
      )
    }

    /** One active run under its repo: who started it, the phase bar, then its lifecycle and workers. */
    const runDetail = (r: Run, indent: string) => (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          {indent}<Text color="magenta">{r.status === 'waiting_quota' ? '⏸' : spin}</Text> {r.mine ? 'you' : (r.requester ?? 'someone')} · {phaseBar(r.phase, false)} {r.phase === 'waiting_quota' ? 'waiting for quota' : r.status === 'queued' && r.status_reason === 'waiting_for_paths' ? 'waiting for paths' : r.phase}
          <Text dimColor>
            {' '}{short(r.run_id)}
            {r.started_at ? ` · ${ago(r.started_at)}` : ''}
            {r.provider ? ` · ${r.provider}` : ''}
            {r.attempt && r.attempt > 1 ? ` #${r.attempt}` : ''}
            {r.validation_tier ? ` · tests ${r.validation_tier}` : ''}
            {runCostText(r) ? ` · ${runCostText(r)}` : ''}
          </Text>
        </Text>
        {lifecycleBlock(r, `${indent}  `, r.status === 'queued' && r.status_reason === 'waiting_for_paths')}
        {r.status === 'waiting_quota' && !r.lifecycle && <Text color="yellow" wrap="truncate-end">{indent}  {r.quota_resume_at ? `Earliest automatic retry ${r.quota_resume_at}` : 'Automatic retry pending'}</Text>}
        {r.routing && <Text dimColor wrap="truncate-end">{indent}  ⇢ {routingLine(r.routing)}</Text>}
        {r.goal && <Text dimColor wrap="truncate-end">{indent}  “{r.goal}”</Text>}
        {r.workers.map(w => (
          <Text dimColor wrap="truncate-end">
            {indent}  {w.model ?? w.vendor} ▸ {w.last_action ?? 'starting'}
          </Text>
        ))}
        {r.status === 'queued' && r.status_reason === 'waiting_for_paths' && (
          <Text color="yellow" wrap="truncate-end">{indent}  {waitingLine(r.waiting_for_paths)}</Text>
        )}
        {r.status !== 'queued' && r.parallel_risk && (
          <Text color="cyan" wrap="truncate-end">{indent}  ↔ started next to another run{riskText(r.parallel_risk, 'parallel')}</Text>
        )}
        {r.status_reason && !(r.status === 'queued' && r.status_reason === 'waiting_for_paths') && <Text color="yellow" wrap="truncate-end">{indent}  {r.status_reason}</Text>}
        {r.pr_url && <Text dimColor wrap="truncate-end">{indent}  {r.pr_url}</Text>}
        {(() => { const ci = r.lifecycle ? null : ciLine(r); return ci && <Text color={ci.color} wrap="truncate-end">{indent}  ⛭ {ci.text}</Text> })()}
      </Box>
    )

    /** A run on a repo the project list does not name (or every run, from an older server): the repo heads it. */
    const runBlock = (r: Run) => (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          <Text color="magenta">{spin} </Text>
          <Text weight="semibold">{r.repo}</Text>
        </Text>
        {runDetail(r, '  ')}
      </Box>
    )

    /** The project's effective settings: one pressable line, collapsed; expanded, one line per setting (how to change it dim, cut
     * at the pane's edge). An older server sends none: nothing is drawn. */
    const settingsBlock = (p: ProjectRow) => {
      const settings = parseSettings(p.settings)
      if (!settings.length) return null
      const expanded = opened.has(p.repo)
      const toggle = () => void update($, settingsOpen, list => {
        const rest = (Array.isArray(list) ? list : []).filter(r => r !== p.repo)
        return expanded ? rest : [...rest, p.repo]
      })
      return (
        <Box flexDirection="column">
          <Box flexDirection="row">
            <Text>{'    '}</Text>
            <Button key={`settings:${p.repo}`} plain dimColor onPress={toggle}>
              {expanded ? '▾' : '▸'} Settings <Text dimColor>({settings.length})</Text>
            </Button>
          </Box>
          {expanded && settings.map(s => (
            <Text wrap="truncate-end">
              {'      '}{settingLine(s)}
              {isDefaultSetting(s) && <Text dimColor> (default)</Text>}
              {s.how_to_change && <Text dimColor> · {s.how_to_change}</Text>}
            </Text>
          ))}
        </Box>
      )
    }

    const repoBlock = (p: ProjectRow) => (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          <Text color={p.active_runs > 0 ? 'magenta' : undefined} dimColor={p.active_runs === 0}>{p.active_runs > 0 ? spin : '·'} </Text>
          <Text weight="semibold">{p.repo}</Text>
          <Text dimColor> {p.role} · {p.active_runs > 0 ? `${p.active_runs} running` : 'idle'}</Text>
          {autopilotRowLabel(p) && <Text color="yellow"> · {autopilotRowLabel(p)}</Text>}
          {p.train?.line && !trainLines(p.train.detail) && <Text color={p.train.held ? 'red' : 'cyan'}> · {p.train.line}</Text>}
        </Text>
        {/* The merge train's own lines (docs/TRAIN.md "Pane"): wrapped, never cut off; an older server's one-line summary stays above. */}
        {(trainLines(p.train?.detail) ?? []).map(l => (
          <Text wrap="wrap" color={l.color} dimColor={l.dim}>{'    '}{l.text}</Text>
        ))}
        {(p.members.length > 0 || p.more_members > 0 || (p.pending_invites ?? 0) > 0) && (
          <Text wrap="truncate-end">
            {'    '}
            {p.members.map((m, i) => (
              <Text>
                {i > 0 ? <Text dimColor> · </Text> : null}
                {m.active_runs > 0 && <Text color="magenta">{spin} </Text>}
                <Text color={m.active_runs > 0 ? 'magenta' : undefined}>{m.name}</Text>
                {m.you && <Text weight="bold"> (you)</Text>}
                <Text dimColor> {m.role}{m.branch_scope && m.branch_scope.length > 0 ? ` (${m.branch_scope.join(',')})` : ''}{m.active_runs > 1 ? ` ×${m.active_runs}` : ''}</Text>
              </Text>
            ))}
            {p.more_members > 0 && <Text dimColor>{p.members.length > 0 ? ' · ' : ''}+{p.more_members} more</Text>}
            {(p.pending_invites ?? 0) > 0 && <Text dimColor> · {p.pending_invites} invite{p.pending_invites === 1 ? '' : 's'} pending</Text>}
          </Text>
        )}
        {mine.filter(r => r.repo === p.repo).map(r => runDetail(r, '    '))}
        {settingsBlock(p)}
      </Box>
    )

    /** One queue line: position, status, who, title, requested routing, age; then what it waits for, dim. */
    const queueRow = (q: QueueEntry) => {
      const s = queueStatus(q)
      const routing = queueRouting(q)
      const title = queueTitle(q.title)
      const waits = q.waiting_for_paths
        ? `waits for run ${short(q.waiting_for_paths.blocking_run_id)}${q.waiting_for_paths.blocking_pattern ? ` · ${q.waiting_for_paths.blocking_pattern}` : ''}${riskText(q.waiting_for_paths.conflict_risk, 'waits')}`
        : q.status === 'waiting_quota' ? (q.retry_at ? `retries ${clock(q.retry_at)}` : 'automatic retry pending')
        : q.status_reason === 'waiting_for_dependency' ? (dependencyLine(q.waiting_for_dependency) ?? 'waiting for its dependencies')
        : q.status_reason && q.status_reason !== 'waiting_for_paths' ? q.status_reason : null
      return (
        <Box flexDirection="column">
          <Text wrap="truncate-end">
            {'  '}<Text dimColor>{q.position}</Text> <Text color={q.status === 'queued' ? 'yellow' : 'magenta'}>{s.glyph} {s.word}</Text>
            {' · '}{q.mine ? <Text weight="bold">you</Text> : (q.requester ?? 'someone')}
            {title ? ` · “${title}”` : ''}
            <Text dimColor>{routing ? ` · ${routing}` : ''} · {ago(q.since)}</Text>
          </Text>
          {waits && <Text dimColor wrap="truncate-end">{'     '}{waits}</Text>}
        </Box>
      )
    }

    const waitingCount = mine.filter(r => r.status === 'waiting_quota').length
    const executingCount = mine.length - waitingCount
    const runCounts = [executingCount ? `${executingCount} running` : '', waitingCount ? `${waitingCount} waiting for quota` : ''].filter(Boolean).join(' · ')
    const reposExtra = projects
      ? `${projects.length} repo${projects.length === 1 ? '' : 's'}${runCounts ? ` · ${runCounts}` : ''}`
      : (runCounts || 'idle')

    const env = environmentLabel(base)
    return (
      <Box flexDirection="column" width={cols}>
        <Text wrap="truncate-end">
          <Text weight="bold" color={env.name === 'PROD' ? undefined : env.name === 'DEV' ? 'green' : 'yellow'}>● {env.name}</Text>
          <Text dimColor> {env.host} · plugin v{PLUGIN_VERSION}</Text>
        </Text>
        {local && <Text color="red" weight="bold" wrap="wrap">⚠ local edits ON — writes to Swarm2 repos are allowed in this session (/swarm2-local off)</Text>}
        {f.error && <Text color="yellow" wrap="wrap">{f.error}</Text>}
        {blocker && heading('TOP BLOCKER')}
        {blocker && topBlockerLines(blocker, Date.now()).map((line, i) => (
          <Text color={i === 0 ? 'red' : undefined} dimColor={i === 1} wrap="wrap">{i === 0 ? '! ' : '  '}{line}</Text>
        ))}

        {heading('MY ACCOUNTS')}
        {own.length === 0 && (
          <Text dimColor wrap="wrap">{f.source === 'status' ? 'Usage data needs a Swarm2 server with the control feed.' : 'No accounts of yours.'}</Text>
        )}
        {own.map(accountRow)}

        {f.source === 'control' && <Text> </Text>}
        {f.source === 'control' && (
          <Text weight="bold" color="cyan">
            ORG POOL
            {f.pool && <Text color={f.pool.enabled ? 'green' : 'red'}> — {f.pool.enabled ? 'ON' : 'OFF'}</Text>}
            {pool.length > 0 && <Text dimColor> {pool.length} account{pool.length === 1 ? '' : 's'}</Text>}
          </Text>
        )}
        {f.source === 'control' && pool.length === 0 && (
          <Text dimColor wrap="wrap">
            {f.pool ? 'No accounts in the pool yet.' : 'No pool accounts: the organisation pool is off or empty.'}
          </Text>
        )}
        {f.source === 'control' && pool.map(accountRow)}

        {f.attention.length > 0 && <Text> </Text>}
        {f.attention.length > 0 && heading('NEEDS YOU')}
        {f.attention.map(n => (
          <Text color={n.kind === 'notice' || n.kind === 'plugin_outdated' ? 'yellow' : n.kind.endsWith('blocked') ? 'red' : 'yellow'} wrap="wrap">
            ! {n.text}{n.url ? ` ${n.url}` : ''}
          </Text>
        ))}

        <Text> </Text>
        {heading('MY REPOS', reposExtra)}
        {!projects && mine.length === 0 && finished.length === 0 && <Text dimColor>Nothing on your repos in the last 24 h.</Text>}
        {projects && projects.length === 0 && <Text dimColor>You are not a member of any project yet.</Text>}
        {(projects ?? []).map(repoBlock)}
        {mine.filter(r => !listed.has(r.repo)).map(runBlock)}
        {finished.map(r => {
          const ci = r.lifecycle ? null : ciLine(r)
          return (
            <Box flexDirection="column">
              <Text wrap="truncate-end">
                <Text color={r.status === 'succeeded' ? 'green' : r.status === 'failed' ? 'red' : 'yellow'}>
                  {r.status === 'succeeded' ? '✓' : r.status === 'failed' ? '✗' : '•'}{' '}
                </Text>
                {r.repo}
                <Text dimColor>
                  {' '}{short(r.run_id)} {outcome(r)}
                  {r.pr_url ? ` ${r.pr_url}` : ''}
                </Text>
              </Text>
              {ci && <Text color={ci.color} wrap="truncate-end">{'  '}⛭ {ci.text}</Text>}
              {lifecycleBlock(r, '  ')}
              {releaseBlock(r)}
            </Box>
          )
        })}

        {queue.repos.map(r => (
          <Box flexDirection="column">
            <Text> </Text>
            <Text weight="bold" color="cyan" wrap="truncate-end">
              {r.repo} queue
              {r.more > 0 ? <Text dimColor> +{r.more} more</Text> : null}
            </Text>
            {r.entries.map(queueRow)}
          </Box>
        ))}
        {queue.more_repos > 0 && <Text dimColor wrap="truncate-end">+{queue.more_repos} more repo{queue.more_repos === 1 ? '' : 's'}</Text>}

        {f.others.length > 0 && <Text> </Text>}
        {f.others.length > 0 && heading('OTHERS')}
        {f.others.map(o => (
          <Text wrap="truncate-end">
            {o.name} <Text color="magenta">{o.active_runs ? spin : '·'}</Text> {o.active_runs} run{o.active_runs === 1 ? '' : 's'}
            <Text dimColor>
              {Object.entries(o.models).map(([m, n]) => ` · ${m}×${n}`).join('')}
            </Text>
          </Text>
        ))}

        {delivery && <Text> </Text>}
        {delivery && heading(delivery.summary)}
        {delivery?.header && <Text dimColor wrap="truncate-end">{delivery.header}</Text>}
        {delivery?.rows.map(d => (
          <Text wrap="truncate-end" dimColor={d.dim}>
            <Text color={d.color}>{d.mark ?? spin}{' '}</Text>
            {d.dim ? d.text : <Text dimColor={d.color !== 'red'}>{d.text}</Text>}
          </Text>
        ))}
        {delivery && delivery.more > 0 && <Text dimColor wrap="truncate-end">+{delivery.more} more</Text>}

        {ciOv && <Text> </Text>}
        {ciOv && (
          <Box flexDirection="row">
            <Button key="ci:toggle" plain onPress={() => void update($, ciCollapsed, v => v !== true)}>
              <Text weight="bold" color="cyan">{ciFolded ? '▸' : '▾'} CI</Text>
            </Button>
            <Text wrap="truncate-end" dimColor> · {ciHeaderText(ciOv)}</Text>
          </Box>
        )}
        {ciOv && !ciFolded && ciOv.verifier.jobs.map(j => (
          <Box flexDirection="column">
            <Text wrap="truncate-end" color={j.state === 'queued' ? 'yellow' : (j.shards_failed ?? 0) > 0 ? 'red' : 'magenta'}>
              {'  '}{j.state === 'running' ? spin : '▸'} {ciJobText(j, ciOv)}
            </Text>
            {ciJobResourcesText(j.resources) && <Text dimColor wrap="truncate-end">{'      '}{ciJobResourcesText(j.resources)}</Text>}
          </Box>
        ))}
        {ciOv && !ciFolded && (ciOv.verifier.more > 0 || ciOv.verifier.hidden > 0) && (
          <Text dimColor wrap="truncate-end">
            {'  '}{[ciOv.verifier.more ? `+${ciOv.verifier.more} more` : '', ciOv.verifier.hidden ? `${ciOv.verifier.hidden} in projects you cannot view` : ''].filter(Boolean).join(' · ')}
          </Text>
        )}
        {ciOv && !ciFolded && ciOv.verifier.jobs.length === 0 && ciOv.verifier.queued + ciOv.verifier.running === 0 && (
          <Text dimColor wrap="truncate-end">{'  '}no verifier CI jobs running or queued</Text>
        )}
        {ciOv && !ciFolded && <Text dimColor wrap="truncate-end">{'  '}{ciStatsText(ciOv.verifier.last_24h)}</Text>}
        {ciOv && (
          <Text wrap="truncate-end" color={ciOv.github.queued > 0 ? 'yellow' : undefined} dimColor={ciOv.github.queued + ciOv.github.running === 0}>
            {ciGithubText(ciOv)}
          </Text>
        )}
        {ciOv && !ciFolded && ciOv.github.jobs.map(j => (
          <Text dimColor wrap="truncate-end">{'  '}▸ {ciGithubJobText(j)}{j.url ? ` ${j.url}` : ''}</Text>
        ))}
        {ciOv && !ciFolded && ciOv.github.more > 0 && <Text dimColor wrap="truncate-end">{'  '}+{ciOv.github.more} more</Text>}
        {ciOv && ciResourcesText(ciOv) && <Text dimColor wrap="truncate-end">{ciResourcesText(ciOv)}</Text>}

        {speed && <Text> </Text>}
        {speed && heading('SPEED', `last ${speed.window_days} d`)}
        {speed && speedEmpty && <Text dimColor wrap="wrap">No timing data in the last {speed.window_days} days.</Text>}
        {speed && speed.runs.map(r => (
          <Box flexDirection="column">
            <Text wrap="truncate-end">
              <Text color={r.outcome === 'succeeded' ? 'green' : r.outcome === 'failed' ? 'red' : 'yellow'}>
                {r.outcome === 'succeeded' ? '✓' : r.outcome === 'failed' ? '✗' : '•'}{' '}
              </Text>
              {r.repo} {duration(r.total_seconds)}
              <Text dimColor>
                {' '}{short(r.run_id)}
                {r.stages.length ? ` · ${stagesText(r.stages, 3, false)}` : ''}
                {r.deploy ? ` · deploy ${r.deploy.seconds === null ? '?' : duration(r.deploy.seconds)} ${r.deploy.status}${r.deploy.environment ? ` (${r.deploy.environment})` : ''}` : ''}
                {` ${r.url}`}
              </Text>
            </Text>
          </Box>
        ))}
        {speed?.aggregate && speed.aggregate.stages.length > 0 && (
          <Text wrap="truncate-end">
            all {speed.aggregate.runs} run{speed.aggregate.runs === 1 ? '' : 's'} p50/p90
            <Text dimColor>
              {' · '}{stagesText(speed.aggregate.stages, 4, true)}
              {speed.aggregate.url ? ` ${speed.aggregate.url}` : ''}
            </Text>
          </Text>
        )}
        {speed && speed.top_waits.map(w => (
          <Text wrap="truncate-end">
            <Text color="yellow">⧗ </Text>
            {w.stage} {duration(w.seconds)}
            <Text dimColor>
              {' '}{w.repo} · {w.own ? `you${w.run_id ? ` ${short(w.run_id)}` : ''}` : 'another run'} {w.url}
            </Text>
          </Text>
        ))}
        {speed && speed.slow_projects.map(p => (
          <Text wrap="truncate-end">
            <Text color="magenta">◷ </Text>
            {p.repo}
            <Text dimColor>
              {' '}{p.runs} run{p.runs === 1 ? '' : 's'} · p50 {duration(p.p50)} · p90 {duration(p.p90)} {p.url}
            </Text>
          </Text>
        ))}
        {speed?.org_url && <Text dimColor wrap="truncate-end">org speed {speed.org_url}</Text>}

        {messages.length > 0 && <Text> </Text>}
        {messages.length > 0 && heading('MESSAGES', f.messages.length > SHOWN_MESSAGES ? `${f.messages.length} in 24 h` : undefined)}
        {messages.map(m => (
          <Text wrap="truncate-end">
            <Text dimColor>{clock(m.created_at)} </Text>
            {m.from}
            <Text dimColor> {m.repo}</Text> {oneLine(m.body, 200)}
          </Text>
        ))}

        {f.capacity && <Text> </Text>}
        {f.capacity && heading('CAPACITY & COST')}
        {f.capacity && (
          <Text wrap="wrap">
            org {f.capacity.org_active}/{f.capacity.org_limit} running
            {f.capacity.queued ? ` · ${f.capacity.queued} queued` : ''}
            {f.capacity.pods !== null ? ` · ${f.capacity.pods} pods` : ''}
            {ciQueueText(f.capacity.ci_queue) ? ` · ${ciQueueText(f.capacity.ci_queue)}` : ''}
          </Text>
        )}
        {f.capacity && deploySummaryText(f.capacity.deploys) && (
          <Text wrap="wrap" color={(f.capacity.deploys?.awaiting_approval ?? 0) > 0 ? 'yellow' : undefined}>{deploySummaryText(f.capacity.deploys)}</Text>
        )}
        {f.capacity && todayCostText(f.capacity.today_total) && (
          <Text dimColor wrap="wrap">{todayCostText(f.capacity.today_total)}</Text>
        )}
        {f.capacity && f.capacity.today.length > 0 && (
          <Text dimColor wrap="wrap">
            today: {f.capacity.today.map(t => `${t.name} ${money(t.cost_usd)}`).join(' · ')}
            {f.capacity.models.length ? ` · ${f.capacity.models.map(m => `${m.model} ${tokens(m.tokens)} tok`).join(' · ')}` : ''}
          </Text>
        )}
        {f.capacity && <Text dimColor wrap="wrap">{baselineText(f.capacity.per_deliverable)}</Text>}

        {costNote && <Text dimColor wrap="wrap">Costs: {costNote}.</Text>}
        <Text> </Text>
        <Text dimColor color={stale ? 'yellow' : undefined}>
          {f.checkedAt ? `${stale ? 'stale · ' : ''}updated ${clock(f.checkedAt)}` : ''}
          {headerText(snapshot(life?.looping ?? false), f.checkedAt !== null)}
          {f.source === 'status' ? ' · basic feed' : ''}
          {` · plugin v${PLUGIN_VERSION}`}
          {newest ? <Text color="yellow">{` (latest v${newest})`}</Text> : ''}
        </Text>
        <Button key="legend:toggle" plain dimColor onPress={() => void update($, legendOpen, v => v !== true)}>
          <Text dimColor>{legendLines(false)[0]}</Text>
        </Button>
        {legendExpanded && legendLines(true).slice(1).map(l => <Text dimColor wrap="truncate-end">{l}</Text>)}
      </Box>
    )
  })
}
