import { describe, expect, test } from 'claude-code/testing'
import { parseLive, type LiveCounts } from '../hooks/pane/input'
import { feedOf, inputOf } from './support/pane-fixtures'

const LIVE: LiveCounts = { today: 2, last_24h: 3, last_7d: 9, last: { pr_number: 12, title: 'Fix', at: '2026-12-14T00:00:00Z' } }

describe('pane input exposes the feed live counters', () => {
  test('live present: exposed in PaneInput', () => {
    const feed = { ...feedOf(), live: LIVE }
    expect(inputOf(feed).live).toEqual(LIVE)
  })

  test('live with no latest merge: last is null', () => {
    const feed = { ...feedOf(), live: { ...LIVE, last: null } }
    expect(inputOf(feed).live?.last).toBeNull()
  })

  test('live absent (older server): undefined, no throw', () => {
    expect(() => inputOf(feedOf())).not.toThrow()
    expect(inputOf(feedOf()).live).toBeUndefined()
  })

  test('malformed live reads as absent', () => {
    expect(parseLive({ today: -1, last_24h: 0, last_7d: 0, last: null })).toBeUndefined()
    expect(parseLive({ today: 'two', last_24h: 0, last_7d: 0, last: null })).toBeUndefined()
    expect(parseLive('nope')).toBeUndefined()
    expect(parseLive(null)).toBeUndefined()
  })

  test('a non-object last reads as no latest merge', () => {
    expect(parseLive({ today: 1, last_24h: 1, last_7d: 1, last: 7 })?.last).toBeNull()
  })
})
