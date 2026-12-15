import { expect, test } from 'claude-code/testing'
import { flat } from '../hooks/pane/line'
import { queue } from '../hooks/pane/sections/queue'
import { feedOf, inputOf, iso, texts } from './support/pane-fixtures'

const queueEntry = (n: number) => ({
  position: n, run_id: `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, title: `task ${n}`, status: 'queued', status_reason: null, requester: 'Edi',
  mine: false, provider: null, model: null, effort: null, waiting_for_paths: null, retry_at: null, since: iso(300),
})

const repo = (name: string, n: number, more = 0) => ({ repo: name, more, entries: Array.from({ length: n }, (_, i) => queueEntry(i + 1)) })

test('a repo whose queue is cut shows the partial badge and its leftover count, total minus shown', () => {
  // 3 entries shown, 5 more beyond them
  const d = inputOf(feedOf({ queue: { repos: [repo('acme/app', 3, 5)], more_repos: 0 } }))
  const lines = queue(d)
  const head = lines[0]!
  expect(flat(head)).toBe('acme/app queue partial +5 more')
  expect(head.spans.find(s => s.text === 'partial')).toBeDefined()
  expect(texts(lines).filter(l => l.includes('partial'))).toHaveLength(1)
})

test('a queue with repos left out shows the partial badge beside the repo count', () => {
  const d = inputOf(feedOf({ queue: { repos: [repo('acme/app', 2)], more_repos: 2 } }))
  const lines = queue(d)
  expect(texts(lines).at(-1)).toBe('partial +2 more repos')
  expect(lines.at(-1)!.spans[0]!.text).toBe('partial')
})

test('a queue that is complete shows no badge and no leftover count', () => {
  const d = inputOf(feedOf({ queue: { repos: [repo('acme/app', 2), repo('acme/web', 1)], more_repos: 0 } }))
  const lines = texts(queue(d))
  expect(lines).toEqual(['acme/app queue', '  1 · queued · Edi · “task 1” · 5m', '  2 · queued · Edi · “task 2” · 5m', 'acme/web queue', '  1 · queued · Edi · “task 1” · 5m'])
  expect(lines.some(l => /partial|more/.test(l))).toBe(false)
})

test('the badge is drawn with its leftover count on the repo heading, not on the entries', () => {
  const d = inputOf(feedOf({ queue: { repos: [repo('acme/app', 1, 4), repo('acme/web', 1)], more_repos: 0 } }))
  const lines = texts(queue(d))
  expect(lines.filter(l => l.includes('partial'))).toEqual(['acme/app queue partial +4 more'])
  expect(lines.find(l => l.startsWith('acme/web'))).toBe('acme/web queue')
})
