import { describe, expect, test } from 'claude-code/testing'
import type { LiveCounts } from '../hooks/pane/input'
import { flat } from '../hooks/pane/line'
import { ship } from '../hooks/pane/sections/ship'
import { deployment, feedOf, inputOf } from './support/pane-fixtures'

// local 22:12 on a day before NOW, so the clock shows HH:MM
const at = new Date(2026, 11, 13, 22, 12).toISOString()
const LIVE: LiveCounts = { today: 9, last_24h: 12, last_7d: 40, last: { pr_number: 1385, title: 'Ship it', at } }

/** The DELIVERY heading of a pane `cols` wide, with the feed's live counters when given. */
function headingOf(cols: number, live?: LiveCounts): string {
  const feed = { ...feedOf({ deployments: [deployment(1)] }), ...(live ? { live } : {}) }
  return flat(ship(inputOf(feed, { cols }))[0]!)
}

describe('DELIVERY heading with the live merge count', () => {
  test('wide: the full heading, last merge included', () => {
    expect(headingOf(80, LIVE)).toBe('DELIVERY · live today 9 (24h 12) · last: #1385 22:12')
  })

  test('fits exactly: the full heading at its own width', () => {
    expect(headingOf(52, LIVE)).toBe('DELIVERY · live today 9 (24h 12) · last: #1385 22:12')
  })

  test('medium: one column short drops " · last: …" first', () => {
    expect(headingOf(51, LIVE)).toBe('DELIVERY · live today 9 (24h 12)')
    expect(headingOf(32, LIVE)).toBe('DELIVERY · live today 9 (24h 12)')
  })

  test('narrow: then " (24h …)" is dropped', () => {
    expect(headingOf(31, LIVE)).toBe('DELIVERY · live today 9')
    expect(headingOf(23, LIVE)).toBe('DELIVERY · live today 9')
  })

  test('no latest merge: the heading has no last part at any width that fits', () => {
    const none = { ...LIVE, last: null }
    expect(headingOf(80, none)).toBe('DELIVERY · live today 9 (24h 12)')
    expect(headingOf(31, none)).toBe('DELIVERY · live today 9')
  })

  test('rows are unchanged by the heading', () => {
    const feed = { ...feedOf({ deployments: [deployment(1), deployment(2)] }) }
    const plain = ship(inputOf(feed, { cols: 80 })).map(flat)
    const live = ship(inputOf({ ...feed, live: LIVE }, { cols: 80 })).map(flat)
    expect(live.slice(1)).toEqual(plain.slice(1))
  })

  test('absent live: the heading is the delivery summary, as before', () => {
    const d = inputOf(feedOf({ deployments: [deployment(1)] }), { cols: 80 })
    expect(headingOf(80)).toBe(d.delivery!.summary)
    expect(headingOf(23)).toBe(d.delivery!.summary)
  })
})
