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
import { endSessionSync, resumeSessionSync, startSessionSync } from './session-sync'
import { buildDoctorReport, formatDoctorReport, gatherDoctor } from './doctor'
import { deadline } from './deadline'
import {
  FEED_TIMEOUT_MS, STARTUP_STEP_TIMEOUT_MS, attemptStarted, classifyError, formatLog, headerText, recordAttempt, redact, setStep,
  snapshot,
} from './diagnostics'
import type { ErrorClass, RequestRecord, StartupSteps, TokenSource } from './diagnostics'
import { parseTopBlocker, type TopBlocker } from './top-blocker'
import { autopilotStatusPart } from './autopilot'
import { parseRouting } from './routing'
import { parseCi, parseTrain } from './ci'
import { parseCiOverview } from './ci-overview'
import { parseQueue } from './queue'
import { parseSpeed } from './pane/speed'
import { planningPart } from './plans-status'
import { parseDeploy, parseLifecycle } from './lifecycle'
import { statusLineText } from './deploying'
import { settingsStatusParts } from './settings'
import { paint, paintBg } from './pane/legend'
import { preparePane } from './pane/input'
import { animates } from './pane/activity'
import { activityParts, feedActivity } from './pane/execution'
import { parseUnresolved } from './pane/unresolved'
import { parseQueueConductors } from './pane/sections/conductor'
import { DEFAULT_PANE_MODE, parsePaneCommand, type PaneMode } from './pane/mode'
import { layoutPane } from './pane/layout'
import type { Line, Span, Toggle } from './pane/line'
import { short, windowLabel } from './pane/text'
import type { Attention, Deployment, Feed, Message, Run, WaitingForPaths } from '../types'
import {
  accountKey, accountToastFor, attentionToasts, visibleAttention, outdatedLatest, deploymentKey, deploymentPhase, deploymentToastFor, deployStartToastFor, messageToasts, runKey,
  TERMINAL, toastFor, attentionRepo, attentionToastText, DEFAULT_TOAST_MS, runToastStatus, severityOf, styleToast, toastDurations,
  type Severity,
} from './toasts'

/** Keep equal to .claude-plugin/plugin.json `version` (a test checks it); shown in the pane's footer. */
export const PLUGIN_VERSION = '0.6.406'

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
// an older server has no /me/control yet: try it again this often
const CONTROL_RETRY_MS = 5 * 60_000
// After a transient control-feed failure, the last full feed is shown (marked "reconnecting…") for this long.
const CONTROL_GRACE_MS = 2 * 60_000
let lastControl: Feed | null = null
let lastControlAt = 0
const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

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
// Full or compact pane, remembered in settingsOpen (a declared key) as a marker: present = compact, absent = full (the default).
const COMPACT_MARK = ':pane-compact'
const modeOf = (list: unknown): PaneMode => (Array.isArray(list) && list.includes(COMPACT_MARK) ? 'compact' : DEFAULT_PANE_MODE)
const withMode = (list: unknown, mode: PaneMode): string[] => {
  const rest = (Array.isArray(list) ? list : []).filter(r => r !== COMPACT_MARK)
  return mode === 'compact' ? [...rest, COMPACT_MARK] : rest
}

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

// the pane's helpers live in pane/; tests and other modules still import these from here
export { consumptionLine, riskText, waitingLine } from './pane/text'
export { duration, parseSpeed, stagesText } from './pane/speed'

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
    const prev = loaded ? (seenDeployments.get(d.deployment_id) ?? null) : undefined
    const toast = deploymentToastFor(prev, d)
    if (toast) {
      const severity = d.source === 'external'
        ? severityOf('observation', d.status === 'cancelled' ? 'cancelled' : d.outcome ?? d.status)
        : severityOf('deploy', deploymentPhase(d))
      showToast($, severity, toast, d.repo)
    }
    const started = deployStartToastFor(prev, d)
    if (started) showToast($, severityOf('deploy', deploymentPhase(d)), started, d.repo)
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
  const activity = feedActivity(f)
  const deploying = statusLineText(f.deployments, Date.now())
  const tight = f.accounts
    .flatMap(a => a.windows.map(w => ({ a, w })))
    .filter(x => x.w.used_pct !== null)
    .sort((x, y) => (y.w.used_pct ?? 0) - (x.w.used_pct ?? 0))[0]
  const parts: string[] = []
  parts.push(...activityParts(activity))
  const planning = planningPart(f.tasks)
  if (planning) parts.push(planning)
  if (deploying) parts.push(deploying)
  if (f.attention.length) parts.push(`${f.attention.length} need you`)
  if (tight && activity.executing > 0) parts.push(`${tight.a.provider} ${windowLabel(tight.w)} ${Math.round(tight.w.used_pct ?? 0)}%`)
  if (local) parts.push('local edits ON')
  const autopilot = autopilotStatusPart(f.projects)
  if (autopilot) parts.push(autopilot)
  parts.push(...settingsStatusParts(f.projects))
  return parts.length ? `swarm2${env ? ` ${env}` : ''} · ${parts.join(' · ')}` : undefined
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
      // absent on older servers and when its read failed; anything malformed reads as absent (no section)
      unresolved: parseUnresolved(body.unresolved),
      // absent on older servers, when nobody holds a lease and when its read failed; anything malformed reads as absent
      queue_conductors: parseQueueConductors(body.queue_conductors),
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
  setSpinner($, animates(next, Date.now()))
  return fresh ? 'ok' : 'transient'
}

export const register: Register = (on, options) => {
  // the base URL and configured token, shared with the guard's override report and the plugin report (connection.ts)
  const connection = configureConnection(options)
  const { base } = connection
  let { token } = connection // the configured token; updated when the migration activates a verified secure copy
  setPluginVersion(PLUGIN_VERSION)

  on('classic.Stop', ($, e, next) => {
    endSessionSync($) // the turn is over: its collaboration lease is released (session-sync.ts)
    return stopReminders(
      () => $.session.messages(), ms => deadline($, ms, undefined), text => $.ui.log(text), () => next(e), e.last_assistant_message,
    )
  })

  // a turn that starts attaches the collaboration session again, after the previous turn's Stop released it (session-sync.ts)
  on('turn.start', ($, e, next) => {
    resumeSessionSync($)
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    startSessionSync($) // best-effort and never awaited: the session attaches in the background (session-sync.ts)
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
    endSessionSync($)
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

  on('command.run', { command: 'swarm2' }, async ($, e) => {
    const cmd = parsePaneCommand(e.args ?? '')
    if (cmd.kind === 'usage') return { text: 'Usage: /swarm2 [full | compact] (no argument opens the pane in the remembered mode)' }
    if (cmd.kind === 'set') await update($, settingsOpen, list => withMode(list, cmd.mode))
    await $.ui.open({ id: PANE, title: TITLE })
    const restarted = startLoop($, () => token, base)
    await poll($, token, base)
    const note = cmd.kind === 'set' ? ` (${cmd.mode} mode)` : ''
    return { text: restarted ? `Swarm2 pane opened${note}; automatic polling restarted.` : `Swarm2 pane opened${note}.` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const f = await read($, feed)
    const open = await read($, settingsOpen)
    const opened = new Set(Array.isArray(open) ? open : [])
    const ciFolded = (await read($, ciCollapsed)) === true
    const legendExpanded = (await read($, legendOpen)) === true
    const mode = modeOf(open)
    const local = (await read($, localEdits)) || isEnvOverride()
    const spin = FRAMES[(await read($, frame)) % FRAMES.length] ?? ''
    const d = preparePane(f, {
      now: Date.now(), spin, cols: e.props.bodyColumns, rows: e.props.scroll.bodyRows, env: environmentLabel(base), pluginVersion: PLUGIN_VERSION,
      pollNote: headerText(snapshot(life?.looping ?? false), f.checkedAt !== null), local, blocker: topBlocker, opened, ciFolded, legendOpen: legendExpanded, mode,
    })

    const press = (t: Toggle): (() => void) => {
      if (t.kind === 'ci') return () => void update($, ciCollapsed, v => v !== true)
      if (t.kind === 'legend') return () => void update($, legendOpen, v => v !== true)
      if (t.kind === 'mode') return () => void update($, settingsOpen, list => withMode(list, modeOf(list) === 'full' ? 'compact' : 'full'))
      return () => void update($, settingsOpen, list => {
        const rest = (Array.isArray(list) ? list : []).filter(r => r !== t.repo)
        return opened.has(t.repo) ? rest : [...rest, t.repo]
      })
    }
    const keyOf = (t: Toggle) => (t.kind === 'ci' ? 'ci:toggle' : t.kind === 'legend' ? 'legend:toggle' : t.kind === 'mode' ? 'mode:toggle' : `settings:${t.repo}`)
    // an unstyled span is plain text in its line, a styled one a Text of its own
    const draw = (s: Span) => (s.color || s.backgroundColor || s.dim || s.bold || s.semibold
      ? <Text color={paint(s.color)} backgroundColor={paintBg(s.backgroundColor)} dimColor={s.dim} weight={s.bold ? 'bold' : s.semibold ? 'semibold' : undefined}>{s.text}</Text>
      : s.text)
    const drawLine = (l: Line) => {
      if (l.button) {
        const before = l.spans.slice(0, l.button.at), after = l.spans.slice(l.button.at)
        return (
          <Box flexDirection="row">
            {before.length > 0 && <Text wrap="truncate-end">{before.map(draw)}</Text>}
            <Button key={keyOf(l.button.toggle)} plain dimColor={l.button.dim === true} onPress={press(l.button.toggle)}>{l.button.label.map(draw)}</Button>
            {after.length > 0 && <Text wrap="truncate-end">{after.map(draw)}</Text>}
          </Box>
        )
      }
      const wrap = l.wrap ? 'wrap' : 'truncate-end'
      const only = l.spans.length === 1 ? l.spans[0] : undefined
      if (only) {
        return <Text wrap={wrap} color={paint(only.color ?? l.color)} backgroundColor={paintBg(only.backgroundColor)} dimColor={l.dim === true || only.dim === true}
          weight={only.bold || l.bold ? 'bold' : only.semibold ? 'semibold' : undefined}>{only.text}</Text>
      }
      return <Text wrap={wrap} color={paint(l.color)} dimColor={l.dim === true} weight={l.bold ? 'bold' : undefined}>{l.spans.map(draw)}</Text>
    }

    return (
      <Box flexDirection="column" width={d.cols}>
        {layoutPane(d).map(drawLine)}
      </Box>
    )
  })
}
