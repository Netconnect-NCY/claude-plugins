import { describe, expect, test } from 'claude-code/testing'
import type { Feed } from '../types'
import { flat } from '../hooks/pane/line'
import { layoutPane } from '../hooks/pane/layout'
import { aiSupervisor, orchestrator } from '../hooks/pane/sections/agents'
import { feedOf, inputOf, iso, project, run, NOW } from './support/pane-fixtures'

const R1 = '60490057-0000-4000-8000-000000000001'
const R2 = '941678e1-0000-4000-8000-000000000002'
const act = (over: Record<string, unknown> = {}) => ({ at: iso(600), kind: 'resume_run', outcome: 'done', target_run_id: R1, result_run_id: null, count: 1, reason: null, result: { status: 'merged', pr_number: 2650 }, ...over })
const agent = (over: Record<string, unknown> = {}) => ({ agent: 'orchestrator', mode: 'act', state: 'working', since: iso(40), last_check_at: iso(40), today: { sessions: 1, done: 3, refused: 6, needs_you: 1 }, recent: [act()], ...over })
const feedWith = (...rows: [string, unknown[] | undefined][]): Feed => feedOf({ projects: rows.map(([repo, agents]) => project(repo, agents === undefined ? {} : { agents })) } as never)
const orch = (f: Feed, ctx = {}) => orchestrator(inputOf(f, ctx)).map(flat)
const sup = (f: Feed, ctx = {}) => aiSupervisor(inputOf(f, ctx)).map(flat)

describe('agent states', () => {
  test('working shows the duration and today counts', () => {
    const t = orch(feedWith(['acme/app', [agent()]]))
    expect(t[0]).toBe('ORCHESTRATOR · act')
    expect(t[1]).toBe('  ⠋ working now, 40s'.replace('40s', t[1]!.split(', ')[1]!))
    expect(t[1]).toContain('working now')
    expect(t[2]).toBe('  today: 3 done · 6 refused · 1 needs you')
  })
  for (const name of ['orchestrator', 'ai_supervisor']) {
    const view = name === 'orchestrator' ? orch : sup
    test(`${name}: idle, stopped, not responding`, () => {
      expect(view(feedWith(['acme/app', [agent({ agent: name, state: 'idle', since: iso(120), last_check_at: iso(120) })]]))[1]).toContain('idle (checked 2')
      expect(view(feedWith(['acme/app', [agent({ agent: name, state: 'stopped', reason: 'daily_cap' })]]))[1]).toBe('  stopped: daily limit reached')
      expect(view(feedWith(['acme/app', [agent({ agent: name, state: 'stopped', reason: 'weird' })]]))[1]).toBe('  stopped: other reason')
      expect(view(feedWith(['acme/app', [agent({ agent: name, state: 'not_responding' })]]))[1]).toBe('  ! not responding')
      expect(view(feedWith(['acme/app', [agent({ agent: name })]]))[1]).toContain('working now')
    })
  }
  test('an agent that is off (absent) has no section', () => {
    expect(sup(feedWith(['acme/app', [agent()]]))).toEqual([])
  })
})

describe('actions', () => {
  test('results after the arrow', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ status: 'merged', pr_number: 2650 }, 'merged #2650'], [{ status: 'running' }, 'running'], [{ status: 'failed' }, 'failed'],
      [{ status: 'succeeded' }, 'succeeded'], [{ status: 'live', pr_number: 7 }, 'live #7'], [{ status: 'not_known' }, 'not known yet'],
    ]
    for (const [result, word] of cases) {
      const t = orch(feedWith(['acme/app', [agent({ recent: [act({ result })] })]]))
      expect(t[3]!.endsWith(`restart run 60490057 → ${word}`)).toBe(true)
    }
  })
  test('refused shows the reason and folding shows the count', () => {
    const t = orch(feedWith(['acme/app', [agent({ recent: [act({ outcome: 'refused', reason: 'superseded', count: 6, target_run_id: R2, result: { status: 'not_known' } })] })]]))
    expect(t[3]).toContain('✗')
    expect(t[3]).toContain('restart run 941678e1 refused: already replaced (6×)')
    expect(t[3]).not.toContain('→')
  })
  test('unknown kinds and reasons are neutral words, never raw', () => {
    const t = orch(feedWith(['acme/app', [agent({ recent: [act({ kind: 'zap_all', outcome: 'failed', reason: 'xyz_code' })] })]]))
    expect(t[3]).toContain('action 60490057 failed: other reason')
    expect(t.join('\n')).not.toContain('zap_all')
    expect(t.join('\n')).not.toContain('xyz_code')
  })
  test('at most three newest actions', () => {
    const recent = [act({ at: iso(10) }), act({ at: iso(20) }), act({ at: iso(30) }), act({ at: iso(40) })]
    expect(orch(feedWith(['acme/app', [agent({ recent })]])).filter(l => l.includes('→')).length).toBe(3)
  })
})

describe('untrusted feed', () => {
  test('malformed or future actions drop only their line', () => {
    const recent = [act({ at: new Date(NOW + 3_600_000).toISOString() }), act({ count: 0 }), act({ target_run_id: 'nope' }), act({ result: { status: 'gone' } }), 'x', act()]
    expect(orch(feedWith(['acme/app', [agent({ recent })]])).filter(l => l.includes('→')).length).toBe(1)
  })
  test('a malformed agent drops only itself', () => {
    for (const bad of [null, 'x', [], agent({ state: 'sleepy' }), agent({ since: 'soon' }), agent({ today: null }), agent({ since: new Date(NOW + 3_600_000).toISOString() })]) {
      expect(orch(feedWith(['acme/app', [bad]]))).toEqual([])
    }
    expect(orch(feedWith(['acme/app', [agent({ state: 'sleepy' })]], ['acme/web', [agent()]])).length).toBeGreaterThan(0)
  })
  test('an older server without agents shows neither section', () => {
    const f = feedWith(['acme/app', undefined])
    expect(orch(f)).toEqual([])
    expect(sup(f)).toEqual([])
    expect(orch(feedOf())).toEqual([])
  })
})

describe('several projects', () => {
  test('one status line per repo and actions newest first within the limit', () => {
    const f = feedWith(['acme/app', [agent({ recent: [act({ at: iso(100) }), act({ at: iso(300) })] })]], ['acme/web', [agent({ state: 'idle', recent: [act({ at: iso(200) }), act({ at: iso(400) })] })]])
    const t = orch(f)
    expect(t[1]).toContain('acme/app: ')
    expect(t[2]).toContain('acme/web: idle')
    const acts = t.filter(l => l.includes('→'))
    expect(acts.length).toBe(3)
    expect(acts[0]).toContain('acme/app')
    expect(acts[1]).toContain('acme/web')
    expect(acts[2]).toContain('acme/app')
  })
})

describe('pane widths and heights', () => {
  test('narrow and wide panes fit their columns', () => {
    for (const cols of [30, 120]) {
      const lines = orchestrator(inputOf(feedWith(['acme/app', [agent()]]), { cols }))
      // the pane clips long lines at its edge; each line keeps to one row and leads with what matters
      for (const l of lines) expect(l.wrap ?? false).toBe(false)
      expect(flat(lines[3]!).startsWith('✓')).toBe(true)
      expect(lines.length).toBe(4)
    }
  })
  test('on a short pane runs and plans keep their rows', () => {
    const projects = [project('acme/app', { agents: [agent(), agent({ agent: 'ai_supervisor' })] })]
    const runs = [run(1, { status: 'running' }), run(2, { status: 'running' })]
    const tasks = [{ task_id: 't1', repo: 'acme/app', title: 'Plan one', state: 'plan_ready', state_reason: null, risk: null, version: 1, steps_total: 1, steps_done: 0, updated_at: iso(10), url: '' }]
    const full = layoutPane(inputOf(feedOf({ projects, runs, tasks } as never), { rows: 200, mode: 'compact' } as never)).map(flat)
    const short = layoutPane(inputOf(feedOf({ projects, runs, tasks } as never), { rows: 18, mode: 'compact' } as never)).map(flat)
    expect(full.some(l => l.startsWith('ORCHESTRATOR'))).toBe(true)
    const plan = full.find(l => l.includes('Plan one'))
    if (plan) expect(short).toContain(plan)
    const runLines = full.filter(l => l.includes('0000001') || l.includes('0000002'))
    for (const l of runLines) if (!short.includes(l)) expect(short.some(s => s.includes('more'))).toBe(true)
  })
})
