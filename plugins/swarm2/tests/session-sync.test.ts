import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import {
  endSessionSync, flushSessionSync, HEARTBEAT_MS, parseSessionResult, resetSessionSync, resumeSessionSync, SESSION_CALL_TIMEOUT_MS,
  SESSION_TITLE, SESSION_TTL_MS, setSessionTarget, startSessionSync,
} from '../hooks/session-sync'

const SESSION = '11111111-1111-4111-8111-111111111111'
const LEASE = '22222222-2222-4222-8222-222222222222'
const PLAN = '44444444-4444-4444-8444-444444444444'
const RUN = '55555555-5555-4555-8555-555555555555'

// ---- pure ----

test('a result is read from its structured content, else from the JSON text; an error or anything else is null and never throws', () => {
  const data = { session: { id: SESSION }, lease: { id: LEASE } }
  expect(parseSessionResult({ content: [], structuredContent: data })).toEqual(data)
  expect(parseSessionResult({ content: [{ type: 'text', text: JSON.stringify(data) }] })).toEqual(data)
  expect(parseSessionResult({ content: [{ type: 'text', text: '{"error":"conflict"}' }], isError: true })).toBeNull()
  expect(parseSessionResult({ content: [{ type: 'text', text: 'not json' }] })).toBeNull()
  const hostiles: unknown[] = [null, undefined, 42, 'x', [], { content: 'no' }, { content: [null] }, { content: [{ text: '[1]' }] }]
  for (const hostile of hostiles) expect(() => parseSessionResult(hostile)).not.toThrow()
  for (const hostile of hostiles) expect(parseSessionResult(hostile)).toBeNull()
})

test('the lease is renewed well inside its ttl', () => {
  expect(HEARTBEAT_MS).toBeLessThan(SESSION_TTL_MS)
  expect(SESSION_CALL_TIMEOUT_MS).toBeLessThan(HEARTBEAT_MS)
})

// ---- against a fake MCP client and a hand-driven clock (the module as this test file imports it, with a hand-made $) ----

type Call = { tool: string; args: Record<string, unknown> }
type Timer = { ms: number; every: boolean; cancelled: boolean; fn: () => void }
type Fake = { calls: Call[]; timers: Timer[]; reply: (call: Call) => unknown; mcp?: boolean; throwMcp?: boolean; clockThrows?: boolean }

const ok = (data: Record<string, unknown>) => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data })
const failed = { content: [{ type: 'text', text: '{"error":"conflict"}' }], isError: true }

// the server's answers: an attach opens or renews the lease, a heartbeat renews it, a detach releases it
const defaultReply = ({ tool }: Call) => {
  if (tool === 'swarm_session_attach') return ok({ session: { id: SESSION }, lease: { id: LEASE } })
  if (tool === 'swarm_session_heartbeat') return ok({ lease: { id: LEASE } })
  return ok({ released: true })
}

function fake(options: Partial<Fake> = {}): { $: EngineInterface; f: Fake } {
  const f: Fake = { calls: [], timers: [], reply: defaultReply, mcp: true, ...options }
  const mcp = { call: (_server: string, tool: string, args: Record<string, unknown> = {}) => {
    if (f.throwMcp) throw new Error('no mcp')
    const call = { tool, args }
    f.calls.push(call)
    return Promise.resolve(f.reply(call))
  } }
  const timer = (ms: number, every: boolean, fn: () => void) => {
    if (f.clockThrows) throw new Error('no timer')
    const t: Timer = { ms, every, cancelled: false, fn }
    f.timers.push(t)
    return { cancel: () => { t.cancelled = true } }
  }
  const $ = {
    ...(f.mcp ? { mcp } : {}),
    clock: { after: (ms: number, fn: () => void) => timer(ms, false, fn), every: (ms: number, fn: () => void) => timer(ms, true, fn) },
  }
  return { $: $ as EngineInterface, f }
}

const heartbeats = (f: Fake) => f.timers.filter(t => t.every && !t.cancelled)

// the host runs each heartbeat tick on its own clock; the test fires the live ones
function tick(f: Fake): void {
  for (const t of heartbeats(f)) t.fn()
}

function setup() {
  resetSessionSync()
}

test('session start attaches a new session under its title with the lease ttl, and a heartbeat then renews the lease', async () => {
  setup()
  const { $, f } = fake()
  startSessionSync($)
  await flushSessionSync()
  expect(f.calls).toEqual([{ tool: 'swarm_session_attach', args: { title: SESSION_TITLE, ttl_ms: SESSION_TTL_MS } }])
  expect(heartbeats(f).map(t => t.ms)).toEqual([HEARTBEAT_MS])
  tick(f)
  await flushSessionSync()
  expect(f.calls[1]).toEqual({ tool: 'swarm_session_heartbeat', args: { lease_id: LEASE, ttl_ms: SESSION_TTL_MS } })
})

test('a plan or run known before the start is sent with the attach; an id that is not a uuid is left out', async () => {
  setup()
  const { $, f } = fake()
  setSessionTarget($, { planId: PLAN, runId: RUN })
  startSessionSync($)
  await flushSessionSync()
  expect(f.calls).toEqual([{ tool: 'swarm_session_attach', args: { title: SESSION_TITLE, plan_id: PLAN, run_id: RUN, ttl_ms: SESSION_TTL_MS } }])

  setup()
  const next = fake()
  setSessionTarget(next.$, { planId: 'not-a-uuid', runId: RUN })
  startSessionSync(next.$)
  await flushSessionSync()
  expect(next.f.calls[0]!.args).toEqual({ title: SESSION_TITLE, run_id: RUN, ttl_ms: SESSION_TTL_MS })
})

test('a plan or run learned while the session is active attaches the session to it at once, on the same session', async () => {
  setup()
  const { $, f } = fake()
  startSessionSync($)
  await flushSessionSync()
  setSessionTarget($, { runId: RUN })
  await flushSessionSync()
  expect(f.calls[1]).toEqual({ tool: 'swarm_session_attach', args: { session_id: SESSION, run_id: RUN, ttl_ms: SESSION_TTL_MS } })
})

test('a plan or run given while no session is active sends nothing', async () => {
  setup()
  const { $, f } = fake()
  setSessionTarget($, { runId: RUN })
  await flushSessionSync()
  expect(f.calls).toEqual([])
})

test('stop detaches the lease once and cancels the heartbeat; a second stop sends nothing', async () => {
  setup()
  const { $, f } = fake()
  startSessionSync($)
  await flushSessionSync()
  endSessionSync($)
  await flushSessionSync()
  expect(f.calls.slice(1)).toEqual([{ tool: 'swarm_session_detach', args: { lease_id: LEASE } }])
  expect(heartbeats(f)).toEqual([])
  endSessionSync($)
  await flushSessionSync()
  expect(f.calls.length).toBe(2)
})

test('a turn that starts after a stop attaches again to the same session; a turn while active sends nothing more', async () => {
  setup()
  const { $, f } = fake()
  startSessionSync($)
  await flushSessionSync()
  endSessionSync($)
  await flushSessionSync()
  resumeSessionSync($)
  await flushSessionSync()
  expect(f.calls[2]).toEqual({ tool: 'swarm_session_attach', args: { session_id: SESSION, ttl_ms: SESSION_TTL_MS } })
  resumeSessionSync($)
  await flushSessionSync()
  expect(f.calls.length).toBe(3)
})

test('a heartbeat the server refuses drops the lease, and the next tick attaches again to the same session', async () => {
  setup()
  const { $, f } = fake({ reply: c => c.tool === 'swarm_session_heartbeat' ? failed : defaultReply(c) })
  startSessionSync($)
  await flushSessionSync()
  tick(f)
  await flushSessionSync()
  expect(f.calls[1]!.tool).toBe('swarm_session_heartbeat')
  tick(f)
  await flushSessionSync()
  expect(f.calls[2]).toEqual({ tool: 'swarm_session_attach', args: { session_id: SESSION, ttl_ms: SESSION_TTL_MS } })
})

test('a refused attach forgets the session and the plan or run, so the next try opens a new session without them', async () => {
  setup()
  let refuse = true
  const { $, f } = fake({ reply: c => refuse ? failed : defaultReply(c) })
  setSessionTarget($, { runId: RUN })
  startSessionSync($)
  await flushSessionSync()
  refuse = false
  tick(f)
  await flushSessionSync()
  expect(f.calls[1]).toEqual({ tool: 'swarm_session_attach', args: { title: SESSION_TITLE, ttl_ms: SESSION_TTL_MS } })
})

test('a lease that arrives after the stop is released at once, and no heartbeat is left running', async () => {
  setup()
  let answer!: (v: unknown) => void
  const { $, f } = fake({ reply: c => c.tool === 'swarm_session_attach' ? new Promise(r => { answer = r }) : defaultReply(c) })
  startSessionSync($)
  endSessionSync($)
  answer(ok({ session: { id: SESSION }, lease: { id: LEASE } }))
  await flushSessionSync()
  expect(f.calls.map(c => c.tool)).toEqual(['swarm_session_attach', 'swarm_session_detach'])
  expect(f.calls[1]!.args).toEqual({ lease_id: LEASE })
  expect(heartbeats(f)).toEqual([])
})

test('a call that never answers is bounded by its deadline; the next tick tries again', async () => {
  setup()
  const { $, f } = fake({ reply: () => new Promise(() => {}) })
  startSessionSync($)
  const bound = f.timers.find(t => !t.every && t.ms === SESSION_CALL_TIMEOUT_MS && !t.cancelled)
  expect(bound).toBeDefined()
  bound!.fn()
  await flushSessionSync()
  f.reply = defaultReply
  tick(f)
  await flushSessionSync()
  expect(f.calls[1]).toEqual({ tool: 'swarm_session_attach', args: { title: SESSION_TITLE, ttl_ms: SESSION_TTL_MS } })
})

test('nothing throws or rejects when the host has no MCP client, a call throws, a timer throws, or $ is missing', async () => {
  const hosts: (EngineInterface | undefined)[] = [
    fake({ mcp: false }).$, fake({ throwMcp: true }).$, fake({ clockThrows: true }).$, undefined,
  ]
  for (const $ of hosts) {
    setup()
    const host = $ as EngineInterface
    expect(() => startSessionSync(host)).not.toThrow()
    expect(() => setSessionTarget(host, { runId: RUN })).not.toThrow()
    expect(() => resumeSessionSync(host)).not.toThrow()
    expect(() => endSessionSync(host)).not.toThrow()
    await flushSessionSync()
  }
})
