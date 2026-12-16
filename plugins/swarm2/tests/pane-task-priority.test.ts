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

test('plans: a background task shows a background marker after its status, before its title', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { steps_done: 0, steps_total: 3, priority: 'background' })] }))
  expect(texts(plans(d))).toEqual(['  running: block 1/3 · background · “plan 1”'])
})

test('plans: a task with a waiting reason shows that reason after its status', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { state_reason: 'waiting for paths held by run 4dfe12ab' })] }))
  expect(texts(plans(d))).toEqual(['  running: block 1/3 · waiting for paths held by run 4dfe12ab · “plan 1”'])
})

test('plans: a background task with a waiting reason shows both, the marker first', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { state: 'awaiting_owner', title: null, priority: 'background', state_reason: 'held for a deploy window' })] }))
  expect(texts(plans(d))).toEqual(['  waiting for owner approval · background · held for a deploy window'])
})

test('plans: a normal task without a waiting reason shows neither a marker nor a reason', () => {
  const d = inputOf(feedOf({ tasks: [planTask(1, { priority: 'normal', state_reason: null })] }))
  const shown = texts(plans(d)).join('\n')
  expect(shown).not.toMatch(/background/)
  expect(shown).toBe('  running: block 1/3 · “plan 1”')
})
