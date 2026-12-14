import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ConfigRow, On } from 'claude-code'

// The two token-migration start-up cases, split from startup.test.tsx: a hung or throwing migration never delays the pane or the poll.

// The engine gives a test 5 s; a pane mount under a loaded CI runner (many test processes at once) can exceed it.
const SLOW = { timeoutMs: 60_000 }

const PANE = {
  plugin: 'swarm2', component: 'Pane', requestId: 'swarm2',
  props: { title: 'Swarm2', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const
// built at run time: no token-shaped literal in the source
const TOKEN = 's2s_' + 'startup'.repeat(4)
const PROD = 'https://swarm2-mcp.netconnect.ro'
const STATUS = { runs: [], deployments: [], messages: [] }
const CONTROL = { accounts: [], runs: [], others: [], attention: [], deployments: [], capacity: null }

const never = () => new Promise<never>(() => {})
const boom = () => { throw new Error('secure storage exploded') }

type Opts = {
  /** how the secure-storage read the migration makes behaves */
  configList?: 'hang' | 'throw'
  /** how the guard init's process run behaves */
  guard?: 'hang' | 'throw'
  /** the feed's answer: a status, 'hang' (never answers) or 'bad-json' */
  feed?: number | 'hang' | 'bad-json'
}

function engine(on: On, opts: Opts = {}) {
  const calls: string[] = []
  const toasts: string[] = []
  const logs: string[] = []
  const statuses: unknown[] = []
  // a plain token of this origin and profile: the migration has work to do and reads secure storage
  const store = new Map<string, unknown>([['statusToken', TOKEN], ['statusTokenScope', { origin: PROD, profile: 'default' }]])
  const row: ConfigRow = { key: 'swarm2.statusToken', label: 'Swarm2 status token', kind: 'text', value: '', provider: { plugin: 'swarm2', tier: 'user' }, isLocked: false }
  on('config.list', () => (opts.configList === 'hang' ? never() : opts.configList === 'throw' ? boom() : { value: [row] }))
  on('config.set', (_, e) => { row.value = e.value; return { value: e.value } })
  on('process.run', () => (opts.guard === 'hang' ? never() : opts.guard === 'throw' ? boom() : { value: { exitCode: 0, stdout: '/home/x\n', stderr: '' } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', (_, e) => { statuses.push(e); return { value: undefined } })
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  on('ui.log', (_, e) => { logs.push(JSON.stringify(e)); return { value: undefined } })
  on('store.get', (_, e) => ({ value: (store.get(e.key) ?? null) as never }))
  on('store.set', (_, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.delete', (_, e) => { store.delete(e.key); return { value: undefined } })
  on('http.fetch', (_, e) => {
    if (e.url.endsWith('/me/plugin/report')) return { value: { status: 202, ok: true, headers: {}, text: '{}' } }
    calls.push(e.url)
    const feed = opts.feed ?? 200
    if (feed === 'hang') return never()
    if (feed === 'bad-json') return { value: { status: 200, ok: true, headers: {}, text: '<html>' } }
    if (feed !== 200) return { value: { status: feed, ok: false, headers: {}, text: '' } }
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(e.url.endsWith('/me/control') ? CONTROL : STATUS) } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  return { calls, toasts, logs, statuses, store, row }
}

const command = ($: Engine, name: string, args = '') =>
  $.command.run({ command: name, args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })

const start = ($: Engine) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

/** Ends the session so no timer of this test outlives it. */
const end = ($: Engine) => $.session.end({ reason: 'other', sessionId: 'sess-1', resume: { id: 'sess-1' } })

for (const [name, opts] of [
  ['a hung token migration', { configList: 'hang' }],
  ['a throwing token migration', { configList: 'throw' }],
] as [string, Opts][]) {
  test(`${name}: the pane opens and polling starts within one tick; start-up ends within the bound`, SLOW, async ($, on) => {
    const clock = mock.clock(on, { now: Date.now() })
    const h = engine(on, opts)
    const started = start($)
    await clock.settle()
    // the first poll ran with the token there is (the plain copy) before any start-up step finished
    expect(h.calls.some(u => u.endsWith('/me/runs/status'))).toBe(true)
    await clock.advance(5000)
    await started
    const before = h.calls.length
    await clock.advance(5000)
    expect(h.calls.length).toBeGreaterThan(before)
    const doctor = (await command($, 'swarm2-doctor')).text ?? ''
    expect(doctor).toContain('Poll loop: running (timer active)')
    const guard = opts.guard === 'hang' ? 'guard init timeout' : 'guard init ok' // initGuard catches a throwing process run itself
    expect(doctor).toContain(guard)
    const migration = opts.configList === 'hang' ? 'token migration timeout' : 'token migration ok'
    expect(doctor).toContain(migration)
    expect(doctor).not.toContain(TOKEN)
    expect([...h.toasts, ...h.logs].join('\n')).not.toContain(TOKEN)
    // the guard's default holds: local edits blocked
    expect(doctor).toContain('guard on (local edits blocked)')
    await end($)
  })
}

