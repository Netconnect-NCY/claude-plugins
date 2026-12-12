import { expect, test } from 'claude-code/testing'
import { footer } from '../hooks/pane/footer'
import { flat } from '../hooks/pane/line'
import { feedOf, inputOf } from './support/pane-fixtures'

const statusLine = (latest: string | null) => {
  const lines = footer(inputOf(feedOf({ plugin_latest: latest })))
  return lines.find(l => flat(l).includes('plugin v'))!
}

test('the footer shows the plugin version and the newer release when one is known', () => {
  const line = statusLine('0.7.0')
  expect(flat(line)).toContain('plugin v0.6.4')
  expect(flat(line)).toContain('(latest v0.7.0)')
  expect(line.spans.find(s => s.text.includes('latest'))?.color).toBe('yellow')
})

test('the footer shows only the plugin version when no newer release is known', () => {
  expect(flat(statusLine(null))).not.toContain('latest')
  const line = statusLine('0.6.4')
  expect(flat(line)).toContain('plugin v0.6.4')
  expect(flat(line)).not.toContain('latest')
})
