import { describe, expect, test } from 'claude-code/testing'
import { settingsFooterLine } from '../hooks/pane/footer'
import { project } from './support/pane-fixtures'

const text = (over: Record<string, unknown>) => settingsFooterLine(project('acme/app', over)).spans.map(s => s.text).join('')

describe('settings footer delivery modes', () => {
  test('absent fields: nothing appended', () => expect(text({})).toMatch(/plan_only off$/))
  test('train batch/wait and CI source appended', () => {
    expect(text({ merge_mode: 'train', train_batch_max: 5, train_max_wait_minutes: 10, ci_source: 'verifier', path_conflict_mode: 'wait' }))
      .toMatch(/plan_only off · train 5\/10m · CI verifier$/)
  })
  test('conflict and merge mode are not repeated', () => {
    const t = text({ merge_mode: 'per_pr', path_conflict_mode: 'parallel_rebase' })
    expect(t).toMatch(/plan_only off$/)
    expect(t).not.toContain('conflicts')
  })
  test('CI source alone', () => expect(text({ ci_source: 'github' })).toMatch(/plan_only off · CI github$/))
})
