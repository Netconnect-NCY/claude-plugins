// What the feed poll did, kept in memory for /swarm2-doctor and the pane header: the last poll attempts (a ring), counters,
// and the start-up steps. Pure apart from its module state: no host call, no timer. No token ever enters it: a request
// records only which candidate it used (its index, configured or stored), and every message is redacted and cut short.

export const RING_SIZE = 20
export const FEED_TIMEOUT_MS = 20_000
export const STARTUP_STEP_TIMEOUT_MS = 5000

export type ErrorClass = 'network' | 'dns' | 'tls' | 'timeout' | 'abort' | 'json_parse' | 'schema'
export type TokenSource = 'configured' | 'stored'

/** One feed request: HTTP status when one came back, else the error class. */
export type RequestRecord = {
  path: string
  startedAt: number
  ms: number
  status: number | null
  error: ErrorClass | null
  message: string
  candidate: { index: number; source: TokenSource } | null
}

export type AttemptRecord = { at: number; ms: number; outcome: 'ok' | 'final' | 'transient'; requests: RequestRecord[] }

export type StepState = { state: 'pending' | 'ok' | 'timeout' | 'error'; ms: number | null; errorClass?: ErrorClass }
export type StartupSteps = { guard: StepState | null; migration: StepState | null }

export type PollDiagnostics = {
  attempts: AttemptRecord[]
  totalAttempts: number
  consecutiveFailures: number
  loadedAt: number
  inFlightSince: number | null
  looping: boolean
  startup: StartupSteps
}

const MESSAGE_MAX = 80

/** A message safe to show: anything token-shaped (a bearer, an s2s_ value, each given secret) replaced, cut to 80 chars. */
export function redact(text: string, secrets: readonly string[] = []): string {
  let out = String(text)
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('[redacted]')
  out = out.replace(/bearer\s+\S+/gi, 'Bearer [redacted]').replace(/s2s_[A-Za-z0-9_-]*/g, '[redacted]')
  out = out.replace(/\s+/g, ' ').trim()
  return out.length > MESSAGE_MAX ? `${out.slice(0, MESSAGE_MAX - 1)}…` : out
}

/** The class of a thrown fetch or parse error, from its name and message (hosts differ; anything unknown is network). */
export function classifyError(err: unknown): ErrorClass {
  const name = (err as { name?: unknown } | null)?.name
  const message = String((err as { message?: unknown } | null)?.message ?? err ?? '')
  const code = String((err as { code?: unknown } | null)?.code ?? '')
  const all = `${typeof name === 'string' ? name : ''} ${code} ${message}`
  if (name === 'SyntaxError' || /JSON/i.test(message)) return 'json_parse'
  if (name === 'TimeoutError' || /ETIMEDOUT|timed? ?out/i.test(all)) return 'timeout'
  if (name === 'AbortError' || /abort/i.test(all)) return 'abort'
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|\bdns\b|resolve host/i.test(all)) return 'dns'
  if (/certificate|\bcert\b|CERT_|\btls\b|\bssl\b|handshake/i.test(all)) return 'tls'
  return 'network'
}

let attempts: AttemptRecord[] = []
let totalAttempts = 0
let consecutiveFailures = 0
let loadedAt = Date.now()
let inFlightSince: number | null = null
let startup: StartupSteps = { guard: null, migration: null }

/** For tests: start over as at module load. */
export function resetDiagnostics(now = Date.now()): void {
  attempts = []
  totalAttempts = 0
  consecutiveFailures = 0
  loadedAt = now
  inFlightSince = null
  startup = { guard: null, migration: null }
}

export function attemptStarted(now = Date.now()): void { inFlightSince = now }

export function recordAttempt(a: AttemptRecord): void {
  inFlightSince = null
  totalAttempts++
  consecutiveFailures = a.outcome === 'ok' ? 0 : consecutiveFailures + 1
  attempts = [...attempts, a].slice(-RING_SIZE)
}

export function setStep(step: keyof StartupSteps, state: StepState): void { startup = { ...startup, [step]: state } }

export function snapshot(looping: boolean): PollDiagnostics {
  return { attempts: [...attempts], totalAttempts, consecutiveFailures, loadedAt, inFlightSince, looping, startup: { ...startup } }
}

const secs = (ms: number) => `${Math.max(0, Math.round(ms / 1000))} s`

/** One request as a short phrase: "HTTP 200 in 120 ms", "timeout after 20 s", "network error (…)". */
export function requestText(r: RequestRecord): string {
  if (r.error === 'timeout') return `timeout after ${secs(FEED_TIMEOUT_MS)}`
  if (r.error) return `${r.error === 'network' ? 'network error' : r.error}${r.status ? ` (HTTP ${r.status})` : ''}${r.message ? ` (${r.message})` : ''}`
  return `HTTP ${r.status} in ${r.ms} ms`
}

function failed(r: RequestRecord): boolean { return r.error !== null || r.status === null || r.status < 200 || r.status >= 300 }

/** The latest failed request of the latest attempt, else null. */
export function lastFailure(d: PollDiagnostics): RequestRecord | null {
  const a = d.attempts[d.attempts.length - 1]
  if (!a || a.outcome === 'ok') return null
  return [...a.requests].reverse().find(failed) ?? null
}

/** The latest failed request of any attempt in the ring. */
export function lastError(d: PollDiagnostics): { at: number; r: RequestRecord } | null {
  for (let i = d.attempts.length - 1; i >= 0; i--) {
    const r = [...d.attempts[i].requests].reverse().find(failed)
    if (r) return { at: d.attempts[i].at, r }
  }
  return null
}

/** p50 and max over every request in the ring that got an answer. */
export function latency(d: PollDiagnostics): { p50: number; max: number; n: number } | null {
  const ms = d.attempts.flatMap(a => a.requests).filter(r => r.status !== null).map(r => r.ms).sort((x, y) => x - y)
  if (!ms.length) return null
  return { p50: ms[Math.floor((ms.length - 1) / 2)], max: ms[ms.length - 1], n: ms.length }
}

export function stepText(s: StepState | null): string {
  if (!s) return 'not run'
  if (s.state === 'pending') return 'running'
  const ms = s.ms !== null ? ` (${s.ms} ms)` : ''
  return s.state === 'error' ? `error ${s.errorClass ?? 'network'}${ms}` : `${s.state}${ms}`
}

/** The pane footer's connection words: what the first poll waits for, the last failure's reason, a stopped loop. */
export function headerText(d: PollDiagnostics, hasData: boolean, now = Date.now()): string {
  const notRunning = d.looping ? '' : ' · not polling: run /swarm2'
  const fail = lastFailure(d)
  const reason = fail ? ` · last try: ${fail.error === 'timeout' ? `timeout after ${secs(FEED_TIMEOUT_MS)}` : fail.error ? `${fail.error === 'network' ? 'network' : fail.error} error` : `HTTP ${fail.status}`}` : ''
  if (hasData) return `${reason}${notRunning}`
  const since = d.inFlightSince ?? d.attempts[0]?.at ?? d.loadedAt
  if (!fail) return `connecting… (${secs(now - since)}, waiting for Swarm2)${notRunning}`
  return `connecting…${reason}${notRunning}`
}

/** What most likely stops the feed, with the next step; null when it works. */
export function likelyCause(d: PollDiagnostics, ctx: { tokenSet: boolean | null; pluginVersion: string; serverVersion: string | null }): string | null {
  const ver = `plugin v${ctx.pluginVersion}, server ${ctx.serverVersion ? `v${ctx.serverVersion}` : 'version unknown'}`
  if (ctx.tokenSet === false) return 'no status token — run /swarm2-token s2s_…'
  const fail = lastFailure(d)
  if (fail?.status === 401 || fail?.status === 403) return `status token rejected (HTTP ${fail.status}) — run /swarm2-token s2s_… with a new token`
  if (!d.looping) return 'the poll loop is not running — run /swarm2 to start it'
  if (!fail) {
    const l = latency(d)
    if (l && l.p50 > 5000) return `Swarm2 is slow (p50 ${l.p50} ms) — the server is overloaded; try /swarm2-doctor check`
    if (d.inFlightSince !== null && Date.now() - d.inFlightSince > FEED_TIMEOUT_MS) return 'a poll has been in flight too long — run /swarm2'
    return null
  }
  if (fail.error === 'timeout') return `Swarm2 is slow: no answer within ${secs(FEED_TIMEOUT_MS)} — run /swarm2-doctor check; if it is ready, the server is overloaded`
  if (fail.error === 'json_parse' || fail.error === 'schema') return `the feed could not be read (${fail.error}) — a plugin/server version mismatch (${ver}); update the plugin`
  if (fail.error === 'dns' || fail.error === 'tls' || fail.error === 'network' || fail.error === 'abort') {
    return `Swarm2 unreachable (${fail.error}) — check the network or VPN and the base URL; /swarm2-doctor check reads /readyz`
  }
  if (fail.status !== null && fail.status >= 500) return `Swarm2 answered HTTP ${fail.status} — the server is failing or deploying; it retries by itself`
  return `Swarm2 answered HTTP ${fail.status} — check the base URL and profile (${ver})`
}

/** /swarm2-doctor log: one row per attempt, oldest first. */
export function formatLog(d: PollDiagnostics, now = Date.now()): string {
  if (!d.attempts.length) return 'Swarm2 poll log: no attempts this session.'
  const pad = (s: string, n: number) => (s.length >= n ? s : s + ' '.repeat(n - s.length))
  const cell = (a: AttemptRecord, path: string) => {
    const r = [...a.requests].reverse().find(x => x.path === path)
    return !r ? '-' : r.error ? r.error : `${r.status} ${r.ms}ms`
  }
  const rows = d.attempts.map(a => {
    const c = [...a.requests].reverse().find(r => r.candidate)?.candidate
    return [`-${secs(now - a.at)}`, a.outcome, cell(a, '/me/control'), cell(a, '/me/runs/status'), c ? `#${c.index + 1} ${c.source}` : '-']
  })
  const head = ['ago', 'outcome', 'control', 'status', 'token']
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length)))
  const line = (r: string[]) => r.map((v, i) => pad(v, widths[i])).join('  ').trimEnd()
  return [`Swarm2 poll log (last ${d.attempts.length} of ${d.totalAttempts})`, line(head), ...rows.map(line)].join('\n')
}
