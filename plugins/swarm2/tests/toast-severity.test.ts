import { describe, expect, test } from 'claude-code/testing'

import type { Run } from '../types'
import {
  attentionRepo, DEFAULT_TOAST_MS, runKey, runToastStatus, severityOf, shortName, styleToast, toastDurations,
} from '../hooks/toasts'
import { showToast } from '../hooks/register'

const run: Run = {
  run_id: '12345678-1234-1234-1234-123456789abc', repo: 'acme/app', requester: null, mine: true, goal: null, status: 'running',
  status_reason: null, provider: 'codex', attempt: 1, phase: 'merging', started_at: null, updated_at: '2026-11-01T00:00:00Z',
  pr_url: null, merge_status: null, merge_reason: null, merge_sha: null, validation_tier: null, workers: [], tokens: null, cost_usd: null,
}

describe('severityOf', () => {
  test('classifies every toast kind', () => {
    expect(severityOf('run', 'merged')).toBe('ok')
    expect(severityOf('run', 'succeeded')).toBe('ok')
    expect(severityOf('run', 'pr_opened')).toBe('info')
    expect(severityOf('run', 'quota_resumed')).toBe('info')
    expect(severityOf('run', 'cancelled')).toBe('info')
    for (const s of ['merge_blocked', 'checks_pending_timeout', 'skipped']) expect(severityOf('run', s)).toBe('warn')
    for (const s of ['failed', 'merge_failed', 'interrupted', 'blocked']) expect(severityOf('run', s)).toBe('problem')
    expect(severityOf('deploy', 'done')).toBe('ok')
    expect(severityOf('deploy', 'awaiting_approval')).toBe('warn')
    expect(severityOf('deploy', 'failed')).toBe('problem')
    expect(severityOf('observation', 'succeeded')).toBe('ok')
    expect(severityOf('observation', 'failed')).toBe('problem')
    expect(severityOf('observation', 'cancelled')).toBe('warn')
    expect(severityOf('account', 'invalid')).toBe('problem')
    for (const s of ['degraded', 'exhausted', 'high']) expect(severityOf('account', s)).toBe('warn')
    expect(severityOf('attention', 'account_invalid')).toBe('problem')
    expect(severityOf('attention', 'notice')).toBe('info')
    expect(severityOf('attention', 'plugin_outdated')).toBe('info')
    expect(severityOf('attention', 'run_approval')).toBe('warn')
    expect(severityOf('message', null)).toBe('info')
    expect(severityOf('migration', 'migration_required')).toBe('warn')
  })

  test('runToastStatus names what toastFor announces', () => {
    const pending = { ...run, status: 'succeeded', merge_status: 'pending' }
    expect(runToastStatus(undefined, run)).toBeNull()
    expect(runToastStatus(runKey(pending), { ...pending, merge_status: 'merged' })).toBe('merged')
    expect(runToastStatus(runKey(pending), { ...pending, merge_status: 'failed' })).toBe('merge_failed')
    expect(runToastStatus(runKey(run), { ...run, pr_url: 'https://github.com/acme/app/pull/1' })).toBe('pr_opened')
    expect(runToastStatus(runKey(run), { ...run, status: 'failed' })).toBe('failed')
  })
})

describe('toast style', () => {
  test('symbol and short name lead, the old Swarm2 prefix goes', () => {
    expect(styleToast('ok', 'Swarm2 12345678 merged (acme/app)', 'acme/app'))
      .toEqual({ text: '🟢 app 12345678 merged (acme/app)', timeoutMs: 10_000 })
    expect(styleToast('info', 'Swarm2: 4 new project messages (a/b, c/d)', null).text).toBe('🔵 Swarm2 4 new project messages (a/b, c/d)')
    expect(styleToast('warn', 'Swarm2 needs you: x', 'o/r').text.startsWith('🟡 r ')).toBe(true)
    expect(styleToast('problem', 'Swarm2 deploy o/r → prod failed', 'o/r')).toEqual({ text: '🔴 r deploy o/r → prod failed', timeoutMs: 30_000 })
    expect(shortName('Netconnect-NCY/swarm2-mcp')).toBe('swarm2-mcp')
    expect(attentionRepo('acme/app: approve run')).toBe('acme/app')
    expect(attentionRepo('no repo here')).toBeNull()
  })

  test('durations default and come from the plugin settings', () => {
    expect(DEFAULT_TOAST_MS).toEqual({ ok: 10_000, info: 8_000, warn: 20_000, problem: 30_000 })
    expect(toastDurations(null)).toEqual(DEFAULT_TOAST_MS)
    expect(toastDurations([{ key: 'toast_ok_ms', value: 5000 }, { key: 'toast_warn_ms', value: '25000' }, { key: 'toast_problem_ms', value: -1 }]))
      .toEqual({ ok: 5000, info: 8_000, warn: 25_000, problem: 30_000 })
  })

  test('showToast passes the timeout to the host toast', () => {
    const calls: [string, unknown][] = []
    const $ = { ui: { toast: (text: string, opts?: unknown) => { calls.push([text, opts]) } } }
    showToast($ as never, 'problem', 'Swarm2 deploy acme/app → prod failed (failed)', 'acme/app')
    showToast($ as never, 'info', 'Swarm2 12345678 opened a PR: u', 'acme/app')
    expect(calls).toEqual([
      ['🔴 app deploy acme/app → prod failed (failed)', { timeoutMs: 30_000 }],
      ['🔵 app 12345678 opened a PR: u', { timeoutMs: 8_000 }],
    ])
  })
})
