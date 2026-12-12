import { expect, test } from 'claude-code/testing'
import { DEFAULT_PANE_MODE, asPaneMode, parsePaneCommand } from '../hooks/pane/mode'

test('the pane defaults to full mode', () => {
  expect(DEFAULT_PANE_MODE).toBe('full')
  expect(asPaneMode(undefined)).toBe('full')
  expect(asPaneMode('compact')).toBe('compact')
  expect(asPaneMode('bogus')).toBe('full')
})

test('/swarm2 argument parsing', () => {
  expect(parsePaneCommand('')).toEqual({ kind: 'open' })
  expect(parsePaneCommand('  ')).toEqual({ kind: 'open' })
  expect(parsePaneCommand('full')).toEqual({ kind: 'set', mode: 'full' })
  expect(parsePaneCommand(' Compact ')).toEqual({ kind: 'set', mode: 'compact' })
  expect(parsePaneCommand('wide')).toEqual({ kind: 'usage' })
})
