import { expect, test } from 'claude-code/testing'
import { planningPart } from '../hooks/plans-status'

const task = (state: 'planning' | 'plan_ready' | 'awaiting_owner' | 'awaiting_confirmation' | 'running') => ({ id: state, title: null, state })

test('planningPart counts the tasks in planning', () => {
  expect(planningPart([task('planning'), task('planning'), task('running')])).toBe('2 planning')
  expect(planningPart([task('planning')])).toBe('1 planning')
})

test('planningPart is null when no task is planning', () => {
  expect(planningPart([])).toBeNull()
  expect(planningPart([task('plan_ready'), task('awaiting_owner'), task('running')])).toBeNull()
})

test('planningPart is null when the feed has no tasks', () => {
  expect(planningPart(undefined)).toBeNull()
})
