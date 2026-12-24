import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const SLOW = { timeoutMs: 60_000 }
const PANE = {
  plugin: 'swarm2', component: 'Pane', requestId: 'swarm2',
  props: { title: 'Swarm2', isFocused: false, bodyColumns: 90, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const
const SPINNER = /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/
const NONE = { executing: 0, queued: 0, queued_dependency: 0, queued_paths: 0, waiting_quota: 0, waiting_approval: 0, no_live_worker: 0, post_processing: 0 }

const json = (body: unknown, status = 200) => ({ value: { status, ok: status === 200, headers: {}, text: status === 200 ? JSON.stringify(body) : '' } })

/** The control feed of one repo with these counts and `total` unresolved subjects. */
const control = (counts: Partial<typeof NONE>, total: number) => {
  const execution = { ...NONE, ...counts }
  const active = execution.executing + execution.queued
  return {
    accounts: [], runs: [], others: [], attention: [], deployments: [], capacity: null,
    projects: [{ repo: 'acme/app', role: 'owner', active_runs: active, execution: { ...execution, former_member_runs: 0 }, more_members: 0,
      members: [{ name: 'Alex', role: 'owner', you: true, active_runs: active, execution }] }],
    unresolved: { total, needs_evidence_check: 0, raw_attention: total, by_age: { under_24h: total, '1_to_7d': 0, '7_to_30d': 0, over_30d: 0 }, by_project: [], more_projects: 0,
      oldest_actionable: null, newest_actionable: null, as_of: new Date().toISOString(), partial: false, url: 'https://swarm2.example/me/attention?view=unresolved' },
  }
}

function engine(on: On, server: { control: unknown }, statuses: (string | undefined)[]) {
  const store = new Map<string, unknown>([['statusToken', 's2s_testtokentesttokentest']])
  on('command.register', () => ({ value: { command: 'x' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', (_, e) => { statuses.push(e.text); return { value: undefined } })
  on('ui.toast', () => ({ value: undefined }))
  on('store.get', (_, e) => ({ value: (store.get(e.key) ?? null) as never }))
  on('store.set', (_, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.delete', (_, e) => { store.delete(e.key); return { value: undefined } })
  on('http.fetch', (_, e) => {
    if (e.url.endsWith('/me/plugin/report')) return json({ ok: true })
    if (e.url.endsWith('/me/control')) return json(server.control)
    if (e.url.endsWith('/me/runs/status')) return json({ runs: [], deployments: [], messages: [] })
    return json(null, 404)
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

test('waiting work: no animation, but each poll still refreshes the pane and the status line; work that starts animates', SLOW, async ($, on) => {
  const clock = mock.clock(on, { now: Date.now() })
  const server = { control: control({ queued: 5, queued_dependency: 5 }, 121) as unknown }
  const statuses: (string | undefined)[] = []
  engine(on, server, statuses)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'swarm2', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = async () => (await ui.findAll({ type: 'Text' })).map(t => t.text).join('\n')
  const frames = async () => {
    const seen = new Set<string>()
    for (let i = 0; i < 4; i++) { await clock.advance(120); seen.add((await text()).match(SPINNER)?.[0] ?? '') }
    return [...seen]
  }
  let shown = await text()
  expect(shown).toContain('0 running · 5 queued (5 waiting for another task)')
  expect(shown).toContain('UNRESOLVED WORK 121')
  expect(await frames()).toEqual([''])
  expect(statuses.at(-1)).toContain('5 queued')
  expect(statuses.at(-1)).not.toContain('running')

  server.control = control({ queued: 4 }, 120)
  await clock.advance(5000)
  await clock.settle()
  shown = await text()
  expect(shown).toContain('0 running · 4 queued')
  expect(shown).toContain('UNRESOLVED WORK 120')
  expect(statuses.at(-1)).toContain('4 queued')

  server.control = control({ executing: 1, queued: 3 }, 120)
  await clock.advance(5000)
  await clock.settle()
  expect(await text()).toContain('1 running · 3 queued')
  expect(statuses.at(-1)).toContain('1 running · 3 queued')
  const moving = await frames()
  expect(moving.length).toBeGreaterThan(1)
  expect(moving).not.toContain('')

  // the work stops: the animation stops with it
  server.control = control({ queued: 1 }, 120)
  await clock.advance(5000)
  await clock.settle()
  expect(await frames()).toEqual([''])
  await ui.unmount()
})
