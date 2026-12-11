import { expect, test } from 'claude-code/testing'
import { endsWithUrl, fitLine, formatDuration, hhmm, moreText, truncateEnd, truncateMiddle } from '../hooks/pane/format'
import { elapsed } from '../hooks/ci'
import { span as spanOf } from '../hooks/pane/line'
import { fitSpans, flat, within } from '../hooks/pane/line'
import { durationLeft } from '../hooks/window-status'
import { span } from '../hooks/delivery'

test('formatDuration: seconds, minutes, hours and days; precise keeps seconds under ten minutes; invalid is empty', () => {
  expect([0, 5_000, 59_400, 60_000, 90_000, 42 * 60_000, 3_600_000, 3_900_000, 125 * 60_000, 23.5 * 3_600_000].map(ms => formatDuration(ms)))
    .toEqual(['0s', '5s', '59s', '1m', '2m', '42m', '1h00', '1h05', '2h05', '23h30'])
  expect([24 * 3_600_000, 51 * 3_600_000].map(ms => formatDuration(ms))).toEqual(['1d00', '2d03'])
  expect([100_000, 120_000, 599_000, 900_000].map(ms => formatDuration(ms, true))).toEqual(['1m40s', '2m', '9m59s', '15m'])
  expect(formatDuration(-1)).toBe('')
  expect(formatDuration(Number.NaN)).toBe('')
  // 59 min 40 s rounds up into the hour rather than reading 60m
  expect(formatDuration(3_580_000)).toBe('1h00')
})

test('the older duration helpers are the one formatter', () => {
  for (const ms of [0, 5_000, 61_000, 100_000, 900_000, 3_900_000, 7_500_000]) {
    expect(elapsed(ms)).toBe(formatDuration(ms, true))
    expect(span(ms)).toBe(formatDuration(ms))
    expect(durationLeft(ms)).toBe(formatDuration(ms))
  }
  expect(durationLeft(-5)).toBe('')
})

test('hhmm is local HH:MM, ? when there is no time', () => {
  const at = new Date(2026, 11, 10, 7, 5).getTime()
  expect(hhmm(at)).toBe('07:05')
  expect(hhmm(null)).toBe('?')
  expect(hhmm(Number.NaN)).toBe('?')
})

test('truncateEnd and truncateMiddle keep the text within max, with an ellipsis where they cut', () => {
  expect(truncateEnd('short', 10)).toBe('short')
  expect(truncateEnd('a long title here', 8)).toBe('a long …')
  expect(truncateEnd('abc', 1)).toBe('…')
  expect(truncateEnd('abc', 0)).toBe('')
  expect(truncateMiddle('acme/very-long-service-name', 14)).toBe('acme/ve…e-name')
  expect(truncateMiddle('abcdef', 6)).toBe('abcdef')
  expect(truncateMiddle('abcdef', 2)).toBe('a…')
  for (const max of [1, 2, 3, 5, 9, 14]) {
    expect(truncateEnd('x'.repeat(40), max).length).toBeLessThanOrEqual(max)
    expect(truncateMiddle('x'.repeat(40), max).length).toBeLessThanOrEqual(max)
  }
  expect(moreText(3)).toBe('+3 more')
})

const URL = 'https://swarm2.example/me/projects/p/timings?run=12345678'

test('fitLine: a line that fits is untouched; a link at the end that does not fit is dropped whole, never cut', () => {
  const text = `acme/app 25m 12345678 · executing 15m ${URL}`
  expect(fitLine(text, 200)).toBe(text)
  for (const cols of [20, 38, 45, 60, text.length - 1]) {
    const fitted = fitLine(text, cols)
    expect(fitted.length).toBeLessThanOrEqual(cols)
    expect(endsWithUrl(fitted.replace(/…$/, ''))).toBe(false)
    expect(fitted).not.toMatch(/https?:/)
  }
  // what is left of the line when the link goes fits, so nothing more is cut; a shorter pane cuts the end of the text
  expect(fitLine(text, 45)).toBe('acme/app 25m 12345678 · executing 15m')
  expect(fitLine(text, 20).endsWith('…')).toBe(true)
})

test('fitLine: a line that is only a link is cut in the middle, a plain line at its end', () => {
  const only = `    ${URL}`
  const fitted = fitLine(only, 30)
  expect(fitted.length).toBeLessThanOrEqual(30)
  expect(fitted).toMatch(/^ {4}https:\/\/.*…/)
  expect(fitted.endsWith('78')).toBe(true)
  expect(fitLine('a plain line with no link at all', 10)).toBe('a plain l…')
})

test('fitSpans keeps the styling of what survives, leaves wrapped and fitting lines alone, never ends on a link', () => {
  const line = { spans: [spanOf('✓ acme/app '), spanOf(`12345678 merged ${URL}`, { dim: true })] }
  const cut = fitSpans(line, 30)
  expect(flat(cut).length).toBeLessThanOrEqual(30)
  expect(flat(cut)).not.toMatch(/https?:/)
  expect(cut.spans[0]).toEqual(line.spans[0])
  expect(cut.spans[1]!.dim).toBe(true)
  expect(fitSpans(line, 400)).toBe(line)
  const wrapped = { ...line, wrap: true }
  expect(fitSpans(wrapped, 30)).toBe(wrapped)
  const plain = { spans: [spanOf('x'.repeat(100))] }
  expect(fitSpans(plain, 20)).toBe(plain)
})

test('within: all entries when they fit, else whole entries and "+N more" within the rows', () => {
  const entry = (n: number) => [{ spans: [spanOf(`entry ${n}`)] }, { spans: [spanOf(`  detail ${n}`)] }]
  const all = [1, 2, 3, 4].map(entry)
  expect(within(all, 8, 80).map(flat)).toEqual(all.flat().map(flat))
  const cut = within(all, 5, 80).map(flat)
  expect(cut).toEqual(['entry 1', '  detail 1', 'entry 2', '  detail 2', '+2 more'])
  expect(within(all, 5, 80).length).toBeLessThanOrEqual(5)
  // the feed's own count of left-out entries is added
  expect(within(all, 9, 80, 3).map(flat).at(-1)).toBe('+3 more')
  expect(within(all, 5, 80, 3).map(flat).at(-1)).toBe('+5 more')
  // rank: the entries of the highest rank go first
  const ranked = [{ lines: entry(1), rank: 2 }, { lines: entry(2) }, { lines: entry(3), rank: 1 }]
  expect(within(ranked, 5, 80).map(flat)).toEqual(['entry 2', '  detail 2', 'entry 3', '  detail 3', '+1 more'])
  // not even the first entry fits: its first lines, every entry counted as more
  expect(within(all, 2, 80).map(flat)).toEqual(['entry 1', '+4 more'])
})
