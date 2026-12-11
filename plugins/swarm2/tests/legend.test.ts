import { expect, test } from 'claude-code/testing'
import { LEGEND, USAGE_CRITICAL_PCT, USAGE_WARN_PCT, legendLines } from '../hooks/pane/legend'

test('legend thresholds: yellow at 80, red at 90', () => {
  expect(USAGE_WARN_PCT).toBe(80)
  expect(USAGE_CRITICAL_PCT).toBe(90)
})

test('legend folds to one line and expands to at most 8 lines', () => {
  expect(legendLines(false)).toEqual(['▸ legend'])
  const open = legendLines(true)
  expect(open.length).toBeLessThanOrEqual(8)
  expect(open.length).toBe(LEGEND.length + 1)
  expect(open.join('\n')).toMatch(/PROD default · DEV green · others yellow/)
  expect(open.join('\n')).toMatch(/red ≥90%/)
})
