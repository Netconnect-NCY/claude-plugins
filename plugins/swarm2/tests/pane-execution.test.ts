import { expect, test } from 'claude-code/testing'
import type { Feed } from '../types'
import { animates } from '../hooks/pane/activity'
import { feedActivity, groupActivity, groupText, parseExecution } from '../hooks/pane/execution'
import { header, rollUp } from '../hooks/pane/header'
import { flat } from '../hooks/pane/line'
import { others } from '../hooks/pane/sections/more'
import { runDetail, runs } from '../hooks/pane/sections/runs'
import { account, deployment, feedOf, inputOf, iso, NOW, project, run, texts } from './support/pane-fixtures'

const NONE = { executing: 0, queued: 0, queued_dependency: 0, queued_paths: 0, waiting_quota: 0, waiting_approval: 0, no_live_worker: 0, post_processing: 0 }
const SPIN = '⠋'
const member = (name: string, active: number, execution?: object, over: object = {}) => ({ name, role: 'developer', you: false, active_runs: active, ...(execution ? { execution } : {}), ...over })
const repo = (active: number, execution?: unknown, over: object = {}) => project('acme/app', { active_runs: active, ...(execution === undefined ? {} : { execution }), ...over })
const drawn = (over: Partial<Feed>, rows = Infinity) => texts(runs(inputOf(feedOf(over)), rows))
const waitingFive = { ...NONE, former_member_runs: 0, queued: 5, queued_dependency: 5 }
const queued = (n: number, over: object = {}) => run(n, { status: 'queued', phase: 'queued', status_reason: 'waiting_for_dependency', started_at: null, ...over })

test('five runs queued on another task: 0 running, 5 queued, no spinner for the repo or the member', () => {
  const lines = drawn({ projects: [repo(5, waitingFive, { members: [member('Edi', 5, { ...NONE, queued: 5, queued_dependency: 5 })] })] })
  expect(lines[0]).toBe('MY REPOS 1 repo · 5 queued')
  expect(lines[1]).toBe('⏸ acme/app owner · 0 running · 5 queued (5 waiting for another task)')
  expect(lines[2]).toBe('    ⏸ Edi developer ×5')
  expect(lines.join('')).not.toContain(SPIN)
})

test('every state is named; the spinner needs one executing run', () => {
  const all = { ...NONE, former_member_runs: 2, executing: 1, queued: 3, queued_dependency: 1, queued_paths: 1, waiting_quota: 1, waiting_approval: 1, no_live_worker: 2, post_processing: 1 }
  const lines = drawn({ projects: [repo(9, all, { members: [member('Edi', 4, { ...NONE, executing: 1, queued: 3 }), member('Dana', 1, { ...NONE, no_live_worker: 1 })] })] })
  expect(lines[1]).toBe('⠋ acme/app owner · 1 running · 3 queued (1 waiting for another task, 1 waiting for paths) · 1 waiting for quota · 1 waiting for approval'
    + ' · 2 with no live worker · 1 finishing · 2 requested by former members')
  expect(lines[2]).toBe('    ⠋ Edi developer ×4 (1 running) · ! Dana developer')
  for (const part of ['waiting_quota', 'waiting_approval', 'no_live_worker', 'post_processing', 'queued']) {
    expect(drawn({ projects: [repo(1, { ...NONE, former_member_runs: 0, [part]: 1 })] }).join('')).not.toContain(SPIN)
  }
})

test('a malformed execution is not reported, never zero; the listed runs then count', () => {
  expect(parseExecution(waitingFive, 5)).toMatchObject({ queued: 5, executing: 0 })
  for (const bad of [undefined, null, 5, 'x', [], {}, { ...waitingFive, queued: '5' }, { ...waitingFive, queued: 4 }, { ...waitingFive, executing: -1 }, { ...waitingFive, executing: 0.5 },
    { ...waitingFive, queued_paths: 1 }, { ...NONE }]) {
    expect(parseExecution(bad, 5)).toBeNull()
    const lines = drawn({ projects: [repo(5, bad, { members: [member('Edi', 5, bad as object)] })] })
    expect(lines[1]).toBe('? acme/app owner · 5 unfinished · status not reported')
    expect(lines[2]).toBe('    ? Edi developer ×5')
  }
  // only the former-member number is wrong: that part alone is left out
  expect(drawn({ projects: [repo(5, { ...waitingFive, former_member_runs: 'x' })] })[1]).toBe('⏸ acme/app owner · 0 running · 5 queued (5 waiting for another task)')
})

test('an older server: only what the listed runs prove', () => {
  const five = [1, 2, 3, 4, 5].map(n => queued(n))
  expect(drawn({ projects: [repo(5)], runs: five })[1]).toBe('⏸ acme/app owner · 0 running · 5 queued (5 waiting for another task)')
  expect(drawn({ projects: [repo(2)], runs: [run(1), queued(2)] })[1]).toBe('⠋ acme/app owner · 1 running · 1 queued (1 waiting for another task)')
  const partly = { projects: [repo(5)], runs: [run(1)] }
  expect(drawn(partly)[1]).toBe('? acme/app owner · 5 unfinished · status not reported')
  expect(rollUp(inputOf(feedOf(partly)))).toEqual(['1 running', '4 not reported'])
  // a status this pane does not know proves nothing
  expect(groupText(groupActivity({ active_runs: 1 }, [run(1, { status: 'brand_new' })]))).toBe('1 unfinished · status not reported')
  expect(drawn({ projects: [repo(0)] })[1]).toBe('· acme/app owner · idle')
})

test('a member counts the runs they requested, not the maintainer of the project', () => {
  const lines = drawn({ projects: [repo(1, undefined, { members: [member('Alex', 0, undefined, { you: true, role: 'maintainer' }), member('Dana', 1)] })],
    runs: [run(1, { mine: false, requester: 'Dana' })] })
  expect(lines[2]).toBe('    Alex (you) maintainer · ⠋ Dana developer')
  expect(lines[3]).toContain('⠋ Dana · ')
  // the maintainer's own queued run waits while the run Dana requested works: neither borrows the other's state
  const two = drawn({ projects: [repo(2, undefined, { members: [member('Alex', 1, undefined, { you: true, role: 'maintainer' }), member('Dana', 1)] })],
    runs: [queued(1), run(2, { mine: false, requester: 'Dana' })] })
  expect(two[1]).toBe('⠋ acme/app owner · 1 running · 1 queued (1 waiting for another task)')
  expect(two[2]).toBe('    ⏸ Alex (you) maintainer · ⠋ Dana developer')
})

test('a run recorded as running spins only when the counts of its repo leave no doubt', () => {
  const mark = (execution: object, active: number) => texts(runDetail(run(1), '', inputOf(feedOf({ runs: [run(1)], projects: [repo(active, { ...NONE, former_member_runs: 0, ...execution })] }))))
  expect(mark({ executing: 1 }, 1)[0]).toMatch(/^⠋ /)
  const lost = mark({ no_live_worker: 1 }, 1)
  expect(lost[0]).toMatch(/^! /)
  expect(lost[1]).toBe('  no live worker')
  expect(mark({ post_processing: 1 }, 1)[0]).toMatch(/^⇶ /)
  expect(mark({ executing: 1, no_live_worker: 1 }, 2)[0]).toMatch(/^\? /)
})

test('waiting work is not idle: cut short, its repo stays and the idle ones go', () => {
  const idle = Array.from({ length: 6 }, (_, i) => project(`acme/idle${i}`))
  const lines = drawn({ projects: [...idle, repo(5, waitingFive)] }, 4)
  expect(lines.join('\n')).toContain('acme/app owner · 0 running · 5 queued')
  expect(lines.join('\n')).not.toContain('acme/idle')
})

test('header: running is only proven work; queued, waiting, approval and other people apart', () => {
  const feed = feedOf({
    projects: [repo(5, waitingFive), project('acme/b', { active_runs: 3, execution: { ...NONE, former_member_runs: 0, executing: 1, waiting_quota: 1, waiting_approval: 1 } })],
    others: [{ name: 'Zed', active_runs: 2, models: {} }],
  })
  expect(flat(header(inputOf(feed))[0]!)).toBe('● PROD · 1 running · 5 queued · 1 waiting for quota · 1 waiting for approval · 2 runs by others')
  // the basic feed has no projects: its runs count by their own status
  expect(rollUp(inputOf(feedOf({ source: 'status', runs: [run(1), queued(2), run(3, { status: 'awaiting_approval' }), run(4, { status: 'succeeded', phase: 'done' })] }))))
    .toEqual(['1 running', '1 queued', '1 waiting for approval'])
  expect(feedActivity(feed)).toMatchObject({ executing: 1, others: 2, unreported: 0 })
})

test('OTHERS: a count of unfinished runs, no spinner', () => {
  const lines = texts(others(inputOf(feedOf({ others: [{ name: 'Zed', active_runs: 2, models: {} }] }))))
  expect(lines[1]).toBe('Zed • 2 runs')
})

test('the pane animates for proven work only', () => {
  const at = (over: Partial<Feed>) => animates(feedOf(over), NOW)
  expect(at({ projects: [repo(5, waitingFive)], runs: [queued(1)] })).toBe(false)
  expect(at({ runs: [queued(1), run(2, { status: 'waiting_quota' }), run(3, { status: 'awaiting_approval' })] })).toBe(false)
  expect(at({ projects: [repo(5)] })).toBe(false)
  expect(at({ others: [{ name: 'Zed', active_runs: 2, models: {} }] })).toBe(false)
  expect(at({ runs: [run(1)] })).toBe(true)
  expect(at({ projects: [repo(1, { ...NONE, former_member_runs: 0, executing: 1 })] })).toBe(true)
  expect(at({ accounts: [account(1, { in_use: 1 })] })).toBe(true)
  expect(at({ deployments: [deployment(1, { status: 'deploying', phase: 'deploying', finished_at: null, started_at: iso(60) })] })).toBe(true)
})
