import { describe, expect, test } from 'claude-code/testing'
import { deployment, feedOf, inputOf, texts } from './support/pane-fixtures'
import { HOTFIX_LINES, ship } from '../hooks/pane/sections/ship'

/** The DELIVERY lines of a pane 80 columns wide, for a feed of these deployments. */
const linesOf = (deployments: object[]): string[] => texts(ship(inputOf(feedOf({ deployments: deployments as never[] }), { cols: 80 })))

describe('DELIVERY hotfix lines', () => {
  test('a hotfix row shows its stage and its time to production under the heading', () => {
    const lines = linesOf([deployment(1), deployment(2, { hotfix: { stage: 'deployed', time_to_prod_s: 480 } })])
    expect(lines).toContain(' ⚡ URGENT  HOTFIX #2 · stage deployed · to prod 8m')
    expect(lines.indexOf(' ⚡ URGENT  HOTFIX #2 · stage deployed · to prod 8m')).toBeLessThan(lines.indexOf(lines.find(l => l.includes('#1 Change 1'))!))
  })

  test('a stage without a time: the stage alone', () => {
    expect(linesOf([deployment(3, { hotfix: { stage: 'approved' } })])).toContain(' ⚡ URGENT  HOTFIX #3 · stage approved')
  })

  test('a time without a stage: the time alone', () => {
    expect(linesOf([deployment(4, { hotfix: { time_to_prod_s: 45 } })])).toContain(' ⚡ URGENT  HOTFIX #4 · to prod 45s')
  })

  test('the stage underscores read as spaces', () => {
    expect(linesOf([deployment(5, { hotfix: { stage: 'rolled_back' } })])).toContain(' ⚡ URGENT  HOTFIX #5 · stage rolled back')
  })

  test('malformed hotfix fields are left out, never shown', () => {
    const lines = linesOf([deployment(6, { hotfix: { stage: 'Drop table;', time_to_prod_s: 'soon' } }),
      deployment(7, { hotfix: { time_to_prod_s: -5 } }), deployment(8, { hotfix: 'deployed' })])
    expect(lines).toContain(' ⚡ URGENT  HOTFIX #6')
    expect(lines).toContain(' ⚡ URGENT  HOTFIX #7')
    expect(lines.filter(l => l.startsWith(' ⚡ URGENT  HOTFIX #8'))).toEqual([])
    expect(lines.join('\n')).not.toContain('Drop table')
    expect(lines.join('\n')).not.toContain('soon')
    expect(lines.join('\n')).not.toContain('-5')
  })

  test(`at most ${HOTFIX_LINES} hotfix lines, newest first as the feed sends them`, () => {
    const many = [1, 2, 3, 4].map(n => deployment(10 + n, { hotfix: { stage: 'done' } }))
    const hot = linesOf(many).filter(l => l.startsWith(' ⚡ URGENT  HOTFIX'))
    expect(hot).toEqual([' ⚡ URGENT  HOTFIX #11 · stage done', ' ⚡ URGENT  HOTFIX #12 · stage done', ' ⚡ URGENT  HOTFIX #13 · stage done'])
  })

  test('the hotfix lines come after the heading and the header, before the change rows', () => {
    const feed = feedOf({ deployments: [deployment(1), deployment(2, { hotfix: { stage: 'watching' } })] })
    const d = inputOf(feed, { cols: 80 })
    const lines = texts(ship(d))
    expect(lines.slice(0, 3)).toEqual([d.delivery!.summary, 'acme/app', ' ⚡ URGENT  HOTFIX #2 · stage watching'])
    expect(lines[3]!.startsWith('✓')).toBe(true)
  })
})

describe('DELIVERY without hotfixes (regression)', () => {
  test('a feed with no hotfix field renders exactly the heading and the rows, as before', () => {
    const deployments = [deployment(1), deployment(2)]
    const d = inputOf(feedOf({ deployments }), { cols: 80 })
    const lines = texts(ship(d))
    expect(lines.some(l => l.includes('HOTFIX'))).toBe(false)
    expect(lines.slice(0, 2)).toEqual([d.delivery!.summary, 'acme/app'])
    expect(lines).toHaveLength(2 + deployments.length)
  })

  test('a null or non-object hotfix field is the same as none', () => {
    const plain = linesOf([deployment(1)])
    expect(linesOf([deployment(1, { hotfix: null })])).toEqual(plain)
    expect(linesOf([deployment(1, { hotfix: 7 })])).toEqual(plain)
  })
})
