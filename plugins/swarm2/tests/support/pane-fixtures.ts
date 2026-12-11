// Feeds and pane inputs for the section and layout tests: built by hand, never sent anywhere.
import type { Account, Attention, Deployment, Feed, ProjectRow, Run } from '../../types'
import { preparePane } from '../../hooks/pane/input'
import type { PaneContext, PaneInput } from '../../hooks/pane/input'
import type { Line } from '../../hooks/pane/line'
import { flat } from '../../hooks/pane/line'

export const NOW = Date.parse('2026-12-10T12:00:00Z')
export const iso = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString()

export const EMPTY_FEED: Feed = {
  source: 'control', accounts: [], runs: [], others: [], attention: [], deployments: [], messages: [], capacity: null, pool: null,
  projects: null, speed: null, error: null, checkedAt: iso(2),
}

export const feedOf = (over: Partial<Feed> = {}): Feed => ({ ...EMPTY_FEED, ...over })

export function account(n: number, over: Record<string, unknown> = {}): Account {
  return {
    id: `c${n}`, provider: 'anthropic', kind: 'subscription_token', label: `Claude ${n}`, owner: 'you', health: 'ok',
    windows: [{ name: '5h', used_pct: 34, resets_at: null }, { name: '7d', used_pct: 61, resets_at: null }],
    observed_at: null, in_use: 0, engine_workers: 0, users: [], ...over,
  } as Account
}

export function run(n: number, over: Record<string, unknown> = {}): Run {
  const r: Record<string, unknown> = {
    run_id: `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, repo: 'acme/app', requester: null, mine: true, goal: null, status: 'running',
    status_reason: null, provider: 'claude', attempt: 1, phase: 'executing', started_at: iso(300), updated_at: iso(10), pr_url: null,
    merge_status: null, validation_tier: null, workers: [], tokens: null, cost_usd: null, ...over,
  }
  return r as Run
}

export function project(repo: string, over: Record<string, unknown> = {}): ProjectRow {
  return { repo, role: 'owner', active_runs: 0, members: [], more_members: 0, ...over } as ProjectRow
}

export const attention = (n: number, over: Partial<Attention> = {}): Attention => ({ kind: 'deploy_approval', text: `acme/app change ${n} waits for approval`, url: null, ...over })

export function deployment(n: number, over: Record<string, unknown> = {}): Deployment {
  return {
    deployment_id: `d${String(n).padStart(7, '0')}-0000-4000-8000-000000000001`, repo: 'acme/app', target: 'prod', status: 'succeeded', phase: 'done',
    pipeline_url: null, reason: null, updated_at: iso(600 + n), finished_at: iso(600 + n), started_at: iso(900 + n), pr_number: n, title: `Change ${n}`,
    ...over,
  } as Deployment
}

export function inputOf(feed: Feed, ctx: Partial<PaneContext> = {}): PaneInput {
  return preparePane(feed, {
    now: NOW, spin: '⠋', cols: 80, rows: 60, env: { name: 'PROD', host: 'swarm2-mcp.netconnect.ro' }, pluginVersion: '0.6.4', pollNote: '', local: false,
    blocker: null, opened: new Set(), ciFolded: false, legendOpen: false, ...ctx,
  })
}

export const texts = (lines: readonly Line[]): string[] => lines.map(flat)
