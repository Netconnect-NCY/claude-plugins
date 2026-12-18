// The collaboration session of this Claude Code session (the swarm2 MCP tools swarm_session_attach, swarm_session_heartbeat and
// swarm_session_detach, src/mcp/tools/collab-sessions.ts). A session start opens one; a turn start attaches to it again (or to a
// new one after a refusal); a heartbeat renews its lease while a turn is active; the turn's Stop and the session's end detach it;
// a plan or run known to this session is attached to it. Best-effort, like plugin-report.ts: a hook never awaits it, it never
// throws, every call is bounded by SESSION_CALL_TIMEOUT_MS, and a call that fails only lets the lease run out on the server.
import type { EngineInterface } from 'claude-code'

import { deadline } from './deadline'
import type { Deadline } from './deadline'
import type { Timer } from './poll-lifecycle'

export const SESSION_SERVER = 'swarm2'
export const SESSION_TITLE = 'Claude Code session'
/** The lease lifetime asked for on every attach and renewal. */
export const SESSION_TTL_MS = 60_000
/** A lease is renewed this often while a turn is active, well inside SESSION_TTL_MS. */
export const HEARTBEAT_MS = 20_000
/** How long one call may take before it counts as failed. */
export const SESSION_CALL_TIMEOUT_MS = 4000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The plan revision or run this session works on, when known. */
export type SessionTarget = { planId?: string; runId?: string }
type SessionData = { session?: { id?: unknown }; lease?: { id?: unknown } }

let active = false
// bumped by every stop: an attach that answers after a stop is not kept, its lease is released at once
let generation = 0
let sessionId: string | undefined
let leaseId: string | undefined
let target: SessionTarget = {}
let heartbeat: Timer | undefined
const pending = new Set<Promise<void>>()

/** The data of one tool call: its structured content, else the JSON of its first text block; null when the call failed. Never throws. */
export function parseSessionResult(result: unknown): SessionData | null {
  try {
    const r = result as { content?: unknown; structuredContent?: unknown; isError?: unknown } | null
    if (!r || typeof r !== 'object' || r.isError === true) return null
    const text = Array.isArray(r.content) ? (r.content[0] as { text?: unknown } | null)?.text : undefined
    const data = r.structuredContent ?? (typeof text === 'string' ? JSON.parse(text) : undefined)
    return data && typeof data === 'object' && !Array.isArray(data) ? data as SessionData : null
  } catch { return null }
}

const uuidOf = (value: unknown): string | undefined => {
  const id = (value as { id?: unknown } | null | undefined)?.id
  return typeof id === 'string' && UUID.test(id) ? id : undefined
}
const validTarget = (id: unknown): string | undefined => typeof id === 'string' && UUID.test(id) ? id : undefined

/** One tool call, bounded by its own deadline. Null when it failed, timed out or could not be made. Never throws. */
async function call($: EngineInterface, tool: string, args: Record<string, unknown>): Promise<SessionData | null> {
  let timeout: Deadline<null> | undefined
  try {
    timeout = deadline($, SESSION_CALL_TIMEOUT_MS, null)
    return await Promise.race([$.mcp.call(SESSION_SERVER, tool, args).then(parseSessionResult), timeout.promise])
  } catch { return null } finally { timeout?.cancel() }
}

/** Runs one job without anyone awaiting it; a job that throws or rejects is dropped. Flushed by flushSessionSync (tests). */
function run(job: () => Promise<void>): void {
  let p: Promise<void>
  try { p = job().catch(() => { /* best-effort */ }) } catch { return }
  pending.add(p)
  void p.finally(() => pending.delete(p))
}

/** Attaches (or opens, with no session yet) and keeps the lease if it answers in time. A refused or timed-out attach forgets the
 * session and the target, so the next try opens a fresh session without them. */
async function attach($: EngineInterface, gen: number): Promise<void> {
  const { planId, runId } = target
  const data = await call($, 'swarm_session_attach', {
    ...(sessionId ? { session_id: sessionId } : { title: SESSION_TITLE }),
    ...(planId ? { plan_id: planId } : {}),
    ...(runId ? { run_id: runId } : {}),
    ttl_ms: SESSION_TTL_MS,
  })
  const session = uuidOf(data?.session)
  const lease = uuidOf(data?.lease)
  if (!session || !lease) {
    if (gen === generation) { sessionId = undefined; target = {} }
    return
  }
  if (gen !== generation) {
    await call($, 'swarm_session_detach', { lease_id: lease })
    return
  }
  sessionId = session
  leaseId = lease
}

/** A heartbeat renews the lease; a lease that is refused (expired, taken) is dropped and the next tick attaches again. With no
 * lease at all, the tick attaches. */
async function tick($: EngineInterface): Promise<void> {
  const gen = generation
  const lease = leaseId
  if (!lease) return attach($, gen)
  const data = await call($, 'swarm_session_heartbeat', { lease_id: lease, ttl_ms: SESSION_TTL_MS })
  if (gen === generation && !uuidOf(data?.lease)) leaseId = undefined
}

/** Starts the heartbeat and attaches, while a turn is active. */
function begin($: EngineInterface): void {
  active = true
  heartbeat ??= $.clock.every(HEARTBEAT_MS, () => run(() => tick($))) ?? undefined
  const gen = generation
  run(() => attach($, gen))
}

/** Stops the heartbeat, forgets the lease in hand and releases it on the server. A later answer for an attach in flight is released too. */
function end($: EngineInterface): void {
  active = false
  generation += 1
  heartbeat?.cancel()
  heartbeat = undefined
  const lease = leaseId
  leaseId = undefined
  if (lease) run(async () => { await call($, 'swarm_session_detach', { lease_id: lease }) })
}

/** session.start: a new session, after the previous one (if any) is detached. Never throws; never needs awaiting. */
export function startSessionSync($: EngineInterface): void {
  run(async () => {
    end($)
    sessionId = undefined
    begin($)
  })
}

/** turn.start: attaches again when no turn is active (the lease was released at the last Stop). Never throws. */
export function resumeSessionSync($: EngineInterface): void {
  run(async () => {
    if (!active) begin($)
  })
}

/** classic.Stop and session.end: detaches the lease and stops renewing it. Never throws. */
export function endSessionSync($: EngineInterface): void {
  run(async () => end($))
}

/** The plan or run this session works on. Stored for the next attach; while a turn is active, the session is attached to it at
 * once. An id that is not a uuid is left out. Never throws. */
export function setSessionTarget($: EngineInterface, next: SessionTarget): void {
  run(async () => {
    const planId = validTarget(next.planId)
    const runId = validTarget(next.runId)
    if (planId === target.planId && runId === target.runId) return
    target = { ...(planId ? { planId } : {}), ...(runId ? { runId } : {}) }
    if (active) await attach($, generation)
  })
}

/** For tests: wait until every call started so far has settled. */
export async function flushSessionSync(): Promise<void> {
  while (pending.size) await Promise.all([...pending])
}

/** For tests: forget the session, the lease, the target and the heartbeat. */
export function resetSessionSync(): void {
  heartbeat?.cancel()
  heartbeat = undefined
  active = false
  generation += 1
  sessionId = undefined
  leaseId = undefined
  target = {}
}
