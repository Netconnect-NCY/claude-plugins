import { expect, test } from 'claude-code/testing'

import { planFacts, planFactsText } from '../hooks/queue'

test('planFacts keeps the well-formed facts of a feed task', () => {
  expect(planFacts({ queue_position: 2, project_share: 3, lane: 'urgent', pr_published: true, conflicting: false })).toEqual({
    queue_position: 2, project_share: 3, lane: 'urgent', pr_published: true, conflicting: false,
  })
})

test('planFacts is empty for an older server and drops malformed values alone', () => {
  expect(planFacts(undefined)).toEqual({})
  expect(planFacts({ state: 'planning' })).toEqual({})
  expect(planFacts({ queue_position: 0, project_share: -1, lane: 'fast', pr_published: 'yes', conflicting: 1 })).toEqual({})
  expect(planFacts({ queue_position: 1.5, lane: 'normal' })).toEqual({ lane: 'normal' })
})

test('planFactsText names the queue place, share, lane, PR and conflict', () => {
  expect(planFactsText({ queue_position: 2, project_share: 3, lane: 'urgent', pr_published: true, conflicting: true }))
    .toBe('#2 in queue · share 3 · ⚡ urgent · PR published · conflicts')
  expect(planFactsText({ lane: 'normal', pr_published: false, conflicting: false })).toBeNull()
  expect(planFactsText({})).toBeNull()
})

test('planFactsText shows a running plan without a queue place', () => {
  expect(planFactsText(planFacts({ queue_position: null, project_share: 2, lane: 'normal' }))).toBe('share 2')
})
