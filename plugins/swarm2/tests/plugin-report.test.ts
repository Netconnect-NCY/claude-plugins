import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import { configureConnection, resetConnection } from '../hooks/connection'
import {
  flushPluginReports, loadedSkillVersion, parseSkillVersion, PLUGIN_REPORT_PATH, REPORT_INTERVAL_MS, REPORT_RETRY_MS, REPORT_TIMEOUT_MS, reportBody, reportDue,
  reportPluginState, resetPluginReports, setPluginVersion,
} from '../hooks/plugin-report'

// ---- pure ----

test('the report body follows the protocol; a session id outside [\\w-]{1,100} is left out', () => {
  expect(reportBody('0.5.1', 'on', 'sess-1')).toEqual({ client: 'claude-code', plugin_version: '0.5.1', guard: 'on', session: 'sess-1' })
  expect(reportBody('0.5.1', 'off', null)).toEqual({ client: 'claude-code', plugin_version: '0.5.1', guard: 'off' })
  for (const bad of ['', 'a b', 'x'.repeat(101), 'ünïcode', 'a/b']) expect('session' in reportBody('0.5.1', 'on', bad)).toBe(false)
  expect(reportBody('0.5.1', 'on', 'x'.repeat(100)).session?.length).toBe(100)
  expect(PLUGIN_REPORT_PATH).toBe('/me/plugin/report')
})

test('the body carries the loaded skill version only when it is a plain x.y.z; otherwise the key is left out', () => {
  expect(reportBody('0.5.1', 'on', null, '1.2.0')).toEqual({ client: 'claude-code', plugin_version: '0.5.1', guard: 'on', skill_version: '1.2.0' })
  expect(reportBody('0.5.1', 'on', 'sess-1', '1.2.0')).toEqual({ client: 'claude-code', plugin_version: '0.5.1', guard: 'on', session: 'sess-1', skill_version: '1.2.0' })
  for (const bad of [null, '', '1.2', 'v1.2.0', '1.2.0-beta', '1.2.0\n', 'x'.repeat(40)]) expect('skill_version' in reportBody('0.5.1', 'on', null, bad)).toBe(false)
  expect('skill_version' in reportBody('0.5.1', 'on', null)).toBe(false)
})

test('the skill version is read from the frontmatter version key; no frontmatter, no key or a bad value gives null and never throws', () => {
  expect(parseSkillVersion('---\nname: working-with-swarm2\nversion: 1.2.0\n---\n\n# Working with Swarm2\n')).toBe('1.2.0')
  expect(parseSkillVersion('---\nname: working-with-swarm2\nversion: "2.0.1"\n---\n')).toBe('2.0.1')
  expect(parseSkillVersion('---\nname: working-with-swarm2\ndescription: no version here\n---\n')).toBeNull()
  expect(parseSkillVersion('# Working with Swarm2\n\nversion: 9.9.9\n')).toBeNull()
  expect(parseSkillVersion('---\nversion: latest\n---\n')).toBeNull()
  expect(parseSkillVersion('')).toBeNull()
  const hostiles: unknown[] = [null, undefined, 42, {}, ['version: 1.0.0']]
  for (const hostile of hostiles) expect(() => parseSkillVersion(hostile as string)).not.toThrow()
  expect(parseSkillVersion(hostiles[2] as string)).toBeNull()
})

test('a report is due first, on a guard change, after the interval, sooner after a failure, never while one is in flight', () => {
  const t = 1_000_000
  expect(reportDue(undefined, 'on', t)).toBe(true)
  const sent = { at: t, guard: 'on' as const, ok: true, inflight: false }
  expect(reportDue(sent, 'on', t + 1000)).toBe(false)
  expect(reportDue(sent, 'off', t + 1000)).toBe(true)
  expect(reportDue(sent, 'on', t + REPORT_INTERVAL_MS - 1)).toBe(false)
  expect(reportDue(sent, 'on', t + REPORT_INTERVAL_MS)).toBe(true)
  const failed = { ...sent, ok: false }
  expect(reportDue(failed, 'on', t + REPORT_RETRY_MS - 1)).toBe(false)
  expect(reportDue(failed, 'on', t + REPORT_RETRY_MS)).toBe(true)
  expect(reportDue({ ...sent, inflight: true }, 'off', t + REPORT_INTERVAL_MS)).toBe(false)
  expect(REPORT_INTERVAL_MS).toBe(5 * 60_000)
})

// ---- against a fake fetch (the module as this test file imports it, with a hand-made $) ----

type Fake = { posts: { url: string; auth?: string; body: unknown }[]; status: number; mode?: 'throw' | 'hang'; token?: string | null; clockThrows?: boolean; files?: Record<string, string> }

const PLUGIN_ROOT = '/plugin'

// the report timeout is a $.clock.after on the host; here it runs on the test environment's own timer
const timers = globalThis as unknown as { setTimeout: (f: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void }

function fake(f: Fake): EngineInterface {
  const $ = {
    plugin: { root: PLUGIN_ROOT },
    fs: {
      read: async (path: string) => {
        const text = f.files?.[path]
        if (text === undefined) throw new Error(`ENOENT: ${path}`)
        return text
      },
    },
    clock: {
      after: (ms: number, fn: () => void) => {
        if (f.clockThrows) throw new Error('no timer')
        const id = timers.setTimeout(fn, ms)
        return { cancel: () => timers.clearTimeout(id) }
      },
    },
    session: { id: async () => 'sess-9' },
    store: { get: async (key: string) => (key === 'statusToken' ? (f.token === undefined ? 's2s_reporttoken' : f.token) : null) },
    http: {
      fetch: async (url: string, init?: { headers?: Record<string, string>; body?: string }) => {
        f.posts.push({ url, auth: init?.headers?.authorization, body: JSON.parse(init?.body ?? 'null') })
        if (f.mode === 'throw') throw new Error('network down')
        if (f.mode === 'hang') return new Promise(() => {})
        return { status: f.status, ok: f.status >= 200 && f.status < 300, headers: {}, text: '' }
      },
    },
  }
  return $ as unknown as EngineInterface
}

const NO_SKILL = `${PLUGIN_ROOT}/no-such-skill/SKILL.md`
const DECLARED = '/skill/declared/SKILL.md'
const UNDECLARED = '/skill/undeclared/SKILL.md'
const DECLARED_TEXT = '---\nname: working-with-swarm2\nversion: 1.2.0\n---\n'
const UNDECLARED_TEXT = '---\nname: working-with-swarm2\n---\n'

// the skill file defaults to a missing one, so reports carry no skill_version unless a test points at a skill
function setup(now: () => number, options: { baseUrl?: string; statusToken?: string } = { baseUrl: 'https://swarm2.example/' }, skill: string = NO_SKILL) {
  resetConnection()
  configureConnection(options)
  setPluginVersion('0.5.1')
  resetPluginReports(now, skill)
}

test('one POST with the token and body; repeated calls inside the window send nothing; a guard change sends at once', async () => {
  const f: Fake = { posts: [], status: 202 }
  const $ = fake(f)
  let t = 5_000_000
  setup(() => t)
  await reportPluginState($, true)
  await reportPluginState($, true)
  t += 60_000
  await reportPluginState($, true)
  expect(f.posts).toEqual([{ url: 'https://swarm2.example/me/plugin/report', auth: 'Bearer s2s_reporttoken', body: { client: 'claude-code', plugin_version: '0.5.1', guard: 'on', session: 'sess-9' } }])
  await reportPluginState($, false)
  expect(f.posts.map(p => (p.body as { guard: string }).guard)).toEqual(['on', 'off'])
  t += REPORT_INTERVAL_MS
  await reportPluginState($, false)
  expect(f.posts.length).toBe(3)
})

test('a failed report (HTTP error, network error) is retried after the short retry window, never sooner', async () => {
  const f: Fake = { posts: [], status: 500 }
  const $ = fake(f)
  let t = 5_000_000
  setup(() => t)
  await reportPluginState($, true)
  t += REPORT_RETRY_MS - 1
  await reportPluginState($, true)
  expect(f.posts.length).toBe(1)
  t += 1
  f.mode = 'throw'
  await reportPluginState($, true) // rejects inside: swallowed
  expect(f.posts.length).toBe(2)
  t += REPORT_RETRY_MS
  f.mode = undefined
  f.status = 202
  await reportPluginState($, true)
  t += REPORT_RETRY_MS
  await reportPluginState($, true) // accepted: now the long interval applies
  expect(f.posts.length).toBe(3)
})

test('no token, no configuration or no version: nothing is sent', async () => {
  const f: Fake = { posts: [], status: 202, token: null }
  const $ = fake(f)
  const t = 5_000_000
  setup(() => t, {})
  await reportPluginState($, true)
  expect(f.posts).toEqual([])
  resetConnection() // not configured by register.tsx
  f.token = 's2s_reporttoken'
  resetPluginReports(() => t)
  await reportPluginState($, true)
  expect(f.posts).toEqual([])
  configureConnection({})
  setPluginVersion(null)
  await reportPluginState($, true)
  expect(f.posts).toEqual([])
})

test('a hung server never holds the caller past the report timeout, and the call is not repeated meanwhile', { timeoutMs: REPORT_TIMEOUT_MS + 3000 }, async () => {
  const f: Fake = { posts: [], status: 202, mode: 'hang' }
  const $ = fake(f)
  setup(() => Date.now())
  const t0 = Date.now()
  const first = reportPluginState($, true)
  await reportPluginState($, false) // in flight: skipped, resolves at once
  expect(Date.now() - t0).toBeLessThan(500)
  await first
  await flushPluginReports()
  const took = Date.now() - t0
  expect(took).toBeGreaterThanOrEqual(REPORT_TIMEOUT_MS - 50)
  expect(took).toBeLessThan(REPORT_TIMEOUT_MS + 1500)
  expect(f.posts.length).toBe(1)
})

test('a host clock that cannot start the report timeout never leaves the report in flight: a later report retries', async () => {
  const f: Fake = { posts: [], status: 202, clockThrows: true }
  const $ = fake(f)
  let t = 5_000_000
  setup(() => t)
  await reportPluginState($, true) // the timer throws: swallowed, counted as a failed report
  expect(f.posts).toEqual([])
  t += REPORT_RETRY_MS - 1
  f.clockThrows = false
  await reportPluginState($, true) // a failure, not in flight: only the retry window holds it back
  expect(f.posts).toEqual([])
  t += 1
  await reportPluginState($, true)
  expect(f.posts.length).toBe(1)
  await reportPluginState($, false) // a guard change after the retry is sent at once
  expect(f.posts.map(p => (p.body as { guard: string }).guard)).toEqual(['on', 'off'])
})

test('parseSkillVersion tolerates a BOM and keeps a value on the same line as the key', () => {
  expect(parseSkillVersion('\uFEFF---\nversion: 1.2.0\n---\n')).toBe('1.2.0')
  expect(parseSkillVersion('---\r\nversion: 1.2.0\r\n---\r\n')).toBe('1.2.0')
  expect(parseSkillVersion('---\nversion:\n1.2.0\n---\n')).toBeNull()
})

test('the loaded skill version is the one its frontmatter declares, else the plugin version, else unknown; the file is read once', async () => {
  const files = { [DECLARED]: DECLARED_TEXT, [UNDECLARED]: '---\nname: working-with-swarm2\ndescription: no version here\n---\n' }
  const $ = fake({ posts: [], status: 202, files })
  try {
    resetPluginReports(undefined, DECLARED)
    expect(await loadedSkillVersion($, '0.5.1')).toBe('1.2.0')
    files[DECLARED] = '---\nversion: 9.9.9\n---\n'
    expect(await loadedSkillVersion($, '0.5.1')).toBe('1.2.0') // cached
    resetPluginReports(undefined, UNDECLARED)
    expect(await loadedSkillVersion($, '0.5.1')).toBe('0.5.1')
    resetPluginReports(undefined, NO_SKILL)
    expect(await loadedSkillVersion($, '0.5.1')).toBeNull()
  } finally {
    resetPluginReports()
  }
})

test('the report sends the loaded skill version (declared, else the plugin version) and leaves the key out when the skill is not found', async () => {
  const files = { [DECLARED]: DECLARED_TEXT, [UNDECLARED]: UNDECLARED_TEXT }
  try {
    const sent = async (skill: string) => {
      const f: Fake = { posts: [], status: 202, files }
      setup(() => 5_000_000, undefined, skill)
      await reportPluginState(fake(f), true)
      return f.posts.map(p => p.body)
    }
    const base = { client: 'claude-code', plugin_version: '0.5.1', guard: 'on', session: 'sess-9' }
    expect(await sent(DECLARED)).toEqual([{ ...base, skill_version: '1.2.0' }])
    expect(await sent(UNDECLARED)).toEqual([{ ...base, skill_version: '0.5.1' }])
    expect(await sent(NO_SKILL)).toEqual([base])
  } finally {
    resetPluginReports()
  }
})
