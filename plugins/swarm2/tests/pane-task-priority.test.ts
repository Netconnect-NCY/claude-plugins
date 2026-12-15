import { expect, test } from 'claude-code/testing'
import type { PlanTask } from '../types'
import { plans } from '../hooks/pane/sections/plans'
import { feedOf, inputOf, texts } from './support/pane-fixtures'

const planTask = (n: number, over: Partial<PlanTask> = {}): PlanTask => ({
  id: `t${n}`, title: `plan ${n}`, state: 'running', state_reason: null, auto_start_at: null, steps_done: 0, steps_total: 3, ...over,
})

test('plans: an urgent task shows ⚡ urgent after its status, before its title', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { steps_done: 1, steps_total: 4, priority: 'urgent' })] }))
  expect(texts(plans(d))).toEqual(['  running: block 2/4 · ⚡ urgent · “plan 1”'])
})

test('plans: urgent keeps the human-blocked first, then planning, then running', () => {
  const d = inputOf(feedOf({ tasks: [
    planTask(1, { priority: 'urgent' }),
    planTask(2, { state: 'plan_ready', priority: 'urgent' }),
    planTask(3, { state: 'planning' }),
  ] }))
  expect(texts(plans(d))).toEqual([
    '  plan ready: accept · ⚡ urgent · “plan 2”',
    '  planning: planner running · “plan 3”',
    '  running: block 1/3 · ⚡ urgent · “plan 1”',
  ])
})

test('plans: normal or absent priority draws no badge', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { priority: 'normal' }), planTask(2)] }))
  expect(texts(plans(d))).toEqual(['  running: block 1/3 · “plan 1”', '  running: block 1/3 · “plan 2”'])
})

test('plans: a plan without a title shows its status and the badge', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { title: null, state: 'awaiting_owner', priority: 'urgent' })] }))
  expect(texts(plans(d))).toEqual(['  waiting for owner approval · ⚡ urgent'])
})
