import { expect, test } from 'claude-code/testing'
import { consumptionLine } from '../hooks/pane/text'
import { accountLines } from '../hooks/pane/sections/accounts'
import { NOW, account, feedOf, inputOf, iso } from './support/pane-fixtures'

const consumption = { usage_kind: 'consumed', last_24h: { runs: 3, input_tokens: 10, output_tokens: 5 },
  last_7d: { runs: 1, input_tokens: 10, output_tokens: 5 }, last_used_at: null }
const text = (lines: readonly { spans: { text: string }[] }[]) => lines.map(l => l.spans.map(s => s.text).join('')).join('\n')

test('consumptionLine counts attempts, with no percent and no remaining quota', () => {
  const line = consumptionLine({ provider: 'antigravity', consumption } as never, NOW)
  expect(line).toBe('Antigravity: 3 attempts (24 h) · 1 attempt (7 d)')
  expect(line).not.toMatch(/%|left|remaining|tok/)
})

test('a not_measurable account shows its attempts', () => {
  const d = inputOf(feedOf({}))
  const a = account(1, { provider: 'antigravity', measurement: 'not_measurable', windows: [], consumption })
  expect(text(accountLines(a, d))).toContain('Antigravity: 3 attempts (24 h)')
})

test('a cooling account shows its attempts together with the cooldown window', () => {
  const d = inputOf(feedOf({}))
  const a = account(2, { provider: 'antigravity', health: 'cooling', health_since: iso(60), consumption,
    windows: [{ name: '_quota', used_pct: null, resets_at: new Date(NOW + 600_000).toISOString() }] })
  const out = text(accountLines(a, d))
  expect(out).toContain('cooldown')
  expect(out).toContain('Antigravity: 3 attempts (24 h)')
  expect(out).not.toMatch(/Antigravity:.*%/)
})
