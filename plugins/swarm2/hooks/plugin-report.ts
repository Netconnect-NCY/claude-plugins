// The plugin report: tells Swarm2 which plugin version runs and whether the local-edit guard is on, so the server's
// plan_only client gate can accept Swarm2 tool calls from this user. POST {base}/me/plugin/report with the status token,
// body { client, plugin_version, guard, session, skill_version }
// (session and skill_version optional; skill_version is read from the bundled skill, see loadedSkillVersion). Best-effort: never awaited by a hook, never throws, short timeout,
// at most once per REPORT_INTERVAL_MS per session, and at once when the guard state changes.
//
// The report is self-declared: anyone can send it. It is a guard rail for honest clients, not a security boundary.
import type { EngineInterface } from 'claude-code'

import { connectionNamespace, postToSwarm2 } from './connection'
import { deadline } from './deadline'
import type { Deadline } from './deadline'

export const PLUGIN_REPORT_PATH = '/me/plugin/report'
/** A successful report is repeated this often while the session works (the server's "recent" window defaults to 15 min). */
export const REPORT_INTERVAL_MS = 5 * 60_000
/** A failed or unsent report (no token, server down, HTTP error) is tried again after this long. */
export const REPORT_RETRY_MS = 30_000
/** How long one report may take before it counts as failed. */
export const REPORT_TIMEOUT_MS = 4000
/** A plain x.y.z version: the shape of PLUGIN_VERSION, and the only shape a skill version is sent in. */
const PLAIN_VERSION = /^\d+\.\d+\.\d+$/
/** The working-with-swarm2 skill that ships in this plugin, under $.plugin.root. */
const SKILL_PATH = 'skills/working-with-swarm2/SKILL.md'

export type GuardState = 'on' | 'off'
export type PluginReport = { client: 'claude-code'; plugin_version: string; guard: GuardState; session?: string; skill_version?: string }

/** What was last sent for a session: when, which guard state, whether it was accepted, and whether one is in flight. */
export type ReportMemory = { at: number; guard: GuardState; ok: boolean; inflight: boolean }

/** The report body; the session id is dropped unless it matches the protocol's [\w-]{1,100}, and the skill version is
 * left out unless it is a plain x.y.z. */
export function reportBody(version: string, guard: GuardState, session: string | null, skillVersion: string | null = null): PluginReport {
  return {
    client: 'claude-code', plugin_version: version, guard,
    ...(session && /^[\w-]{1,100}$/.test(session) ? { session } : {}),
    ...(skillVersion && PLAIN_VERSION.test(skillVersion) ? { skill_version: skillVersion } : {}),
  }
}

/** The version a SKILL.md declares in its frontmatter (a `version:` key between the leading `---` lines), or null when it
 * declares none or the value is not a plain x.y.z. Never throws. */
export function parseSkillVersion(markdown: string): string | null {
  try {
    if (typeof markdown !== 'string') return null
    const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1] ?? ''
    const raw = /^version:[ \t]*(.+?)\s*$/m.exec(frontmatter)?.[1]?.replace(/^(["'])(.*)\1$/, '$2')
    return raw && PLAIN_VERSION.test(raw) ? raw : null
  } catch { return null }
}

/** Whether a report is due: nothing sent yet, the guard state changed, or the interval (retry window after a failure)
 * has passed. Never while one is in flight. */
export function reportDue(prev: ReportMemory | undefined, guard: GuardState, now: number): boolean {
  if (!prev) return true
  if (prev.inflight) return false
  if (prev.guard !== guard) return true
  return now - prev.at >= (prev.ok ? REPORT_INTERVAL_MS : REPORT_RETRY_MS)
}

let version = ''
let skillOverride: string | null = null
let skillRead: Promise<SkillRead> | undefined
let clock: () => number = () => Date.now()
const memory = new Map<string, ReportMemory>()
const pending = new Set<Promise<void>>()

/** register.tsx sets the plugin version (PLUGIN_VERSION); null or an empty string turns reporting off. The server URL and
 * the token come from connection.ts. */
export function setPluginVersion(v: string | null): void {
  version = v ?? ''
}

type SkillRead = { found: boolean; version: string | null }

/** Reads the skill file once; a missing or unreadable file means the skill is not bundled here. Never rejects. */
async function readSkill($: EngineInterface, file: string): Promise<SkillRead> {
  try { return { found: true, version: parseSkillVersion(await $.fs.read(file)) } } catch { return { found: false, version: null } }
}

/** The version of the loaded working-with-swarm2 skill: the `version` its frontmatter declares, else the plugin version
 * (the skill ships inside the plugin and is released with it). Null when the skill file cannot be read. The file is read
 * lazily, once, through the engine's fs (the hooks module may not import node built-ins). Never throws. */
export async function loadedSkillVersion($: EngineInterface, pluginVersion: string): Promise<string | null> {
  try {
    skillRead ??= readSkill($, skillOverride ?? `${$.plugin.root}/${SKILL_PATH}`)
    const read = await skillRead
    return read.found ? read.version ?? pluginVersion : null
  } catch { return null }
}

/** For tests: forget what was sent and the cached skill version, restore the clock (or set one), and read the skill from
 * `file` instead of the bundled one. */
export function resetPluginReports(now?: () => number, file?: string): void {
  memory.clear()
  skillOverride = file ?? null
  skillRead = undefined
  clock = now ?? (() => Date.now())
}

/** For tests: the keys report memory is kept under. */
export function reportMemoryKeys(): string[] {
  return [...memory.keys()]
}

/** For tests: wait until every report started so far has settled. */
export async function flushPluginReports(): Promise<void> {
  while (pending.size) await Promise.all([...pending])
}

async function sessionKey($: EngineInterface): Promise<string | null> {
  try { return await $.session.id() } catch { return null }
}

async function send($: EngineInterface, guard: GuardState): Promise<void> {
  if (!PLAIN_VERSION.test(version)) return
  const session = await sessionKey($)
  // namespaced by service origin + profile (never the token): another service's report never throttles this one
  const key = `${connectionNamespace()}|${session ?? ''}`
  const now = clock()
  if (!reportDue(memory.get(key), guard, now)) return
  const entry: ReportMemory = { at: now, guard, ok: false, inflight: true }
  memory.set(key, entry)
  // the timer is built inside the try: a host clock that throws still clears inflight, so a later report retries
  let timeout: Deadline<boolean> | undefined
  try {
    timeout = deadline($, REPORT_TIMEOUT_MS, false)
    entry.ok = await Promise.race([postToSwarm2($, PLUGIN_REPORT_PATH, reportBody(version, guard, session, await loadedSkillVersion($, version))), timeout.promise])
  } catch { entry.ok = false } finally {
    timeout?.cancel()
    entry.inflight = false
    entry.at = clock()
  }
}

/** Reports the guard state when a report is due. Never throws and never needs awaiting (the returned promise is only for
 * callers that want to wait, e.g. tests). `guardOn` is false while /swarm2-local or SWARM2_LOCAL_EDITS is in effect. */
export function reportPluginState($: EngineInterface, guardOn: boolean): Promise<void> {
  const p = send($, guardOn ? 'on' : 'off').catch(() => { /* best-effort */ })
  pending.add(p)
  void p.finally(() => pending.delete(p))
  return p
}

/** /swarm2-doctor: when the server last accepted a report for this service (any session), or null when none was. */
export function lastReportAck(): number | null {
  const prefix = `${connectionNamespace()}|`
  let at: number | null = null
  for (const [key, m] of memory) if (key.startsWith(prefix) && m.ok && !m.inflight && (at === null || m.at > at)) at = m.at
  return at
}
