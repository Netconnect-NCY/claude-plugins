import type { Account, Attention, Deployment, Message, ProjectRow, Run } from '../types'

// The toast rules of the README, as pure functions over what the module remembers between polls.

export const TERMINAL = new Set(['succeeded', 'failed', 'cancelled', 'interrupted', 'blocked'])

/** The capability an approval item asks of the viewer; the server already filters on it, the pane re-checks. */
export const ATTENTION_CAPABILITY: Readonly<Record<string, string>> = {
  run_approval: 'run.approve_scope', deploy_approval: 'deploy.prod.approve',
}

/**
 * Approval items ("waiting for your approval") only where the viewer's project row grants the matching capability. Items
 * name their repo first (`acme/app: …`); a row without capabilities (a server before roles) or no matching row keeps the
 * server's decision.
 */
export function visibleAttention(attention: Attention[], projects: ProjectRow[] | null | undefined): Attention[] {
  return attention.filter(a => {
    const needed = ATTENTION_CAPABILITY[a.kind]
    if (!needed) return true
    const project = projects?.find(p => a.text.startsWith(`${p.repo}:`))
    return project?.capabilities ? project.capabilities.includes(needed) : true
  })
}

type Snapshot = Pick<Run, 'status' | 'pr_url' | 'merge_status'>

// Structured fields keep PR URLs and status names from colliding with delimiters or substring checks.
export function runKey(run: Run): string {
  return JSON.stringify({ status: run.status, pr_url: run.pr_url, merge_status: run.merge_status ?? null } satisfies Snapshot)
}

/**
 * prevKey: the run's key at the previous poll, undefined for a run not seen before (never toasts, so the first poll does
 * not replay history). The `merging` phase alone never announces success: only the recorded merge outcome does.
 */
export function toastFor(prevKey: string | undefined, run: Run): string | null {
  if (prevKey === undefined || prevKey === runKey(run)) return null
  const prev = JSON.parse(prevKey) as Snapshot
  const prefix = `Swarm2 ${run.run_id.slice(0, 8)}`
  if (run.merge_status === 'merged' && prev.merge_status !== 'merged') {
    return `${prefix} merged (${run.repo})${run.merge_sha ? ` · ${run.merge_sha.slice(0, 8)}` : ''}`
  }
  if (prev.merge_status === 'pending' && run.merge_status && run.merge_status !== 'pending' && run.merge_status !== 'merged') {
    return `${prefix} merge ${run.merge_status}${run.merge_reason ? `: ${run.merge_reason}` : ''}`
  }
  if (run.pr_url && prev.pr_url !== run.pr_url) return `${prefix} opened a PR: ${run.pr_url}`
  if (prev.status === 'waiting_quota' && (run.status === 'queued' || run.status === 'running')) {
    return `${prefix} quota wait ended; resuming (${run.repo})`
  }
  if (TERMINAL.has(run.status) && prev.status !== run.status) {
    return `${prefix} ${run.status}${run.status_reason ? `: ${run.status_reason}` : ''}`
  }
  return null
}

/** Deployment phases worth a toast when a deployment reaches them. */
export const DEPLOYMENT_TOAST_PHASES = new Set(['done', 'failed', 'awaiting_approval'])

/** An Autopilot deploy waiting for CI: awaiting_approval, but not for a person (the feed counts it as waiting_for_tests). */
export const isCiWait = (deployment: Pick<Deployment, 'status' | 'reason'>): boolean =>
  deployment.status === 'awaiting_approval' && (deployment.reason ?? '').startsWith('autopilot_awaiting_ci')

/** The phase the server sends, or the one its status maps to (as the server's deploymentPhase does). A CI wait is never an approval. */
export function deploymentPhase(deployment: Deployment): string {
  if (isCiWait(deployment)) return 'waiting_for_tests'
  if (deployment.phase) return deployment.phase
  if (deployment.status === 'succeeded') return 'done'
  if (deployment.status === 'failed' || deployment.status === 'cancelled') return 'failed'
  return deployment.status
}

/** Describe health after a merge without claiming which revision is deployed. */
export function observationLabel(deployment: Deployment): string {
  const terminal = ['succeeded', 'failed', 'cancelled'].includes(deployment.status)
  const result = deployment.status === 'cancelled' ? 'cancelled' : deployment.outcome ?? deployment.status
  const sha = deployment.merge_sha && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(deployment.merge_sha)
    ? ` · merged ${deployment.merge_sha.slice(0, 8)}` : ''
  return `${terminal ? `observed · ${result}` : 'observing'}${sha}`
}

type DeploymentSnapshot = { phase: string; status: string; source?: string; outcome?: Deployment['outcome'] }

export function deploymentKey(deployment: Deployment): string {
  return JSON.stringify({ phase: deploymentPhase(deployment), status: deployment.status,
    ...(deployment.source === 'external' ? { source: deployment.source, outcome: deployment.outcome ?? null } : {}),
  } satisfies DeploymentSnapshot)
}

/**
 * prevKey: undefined while loading the first feed (never toasts), null for a deployment first seen after that (a new
 * prod deployment starts in awaiting_approval, so it must be able to toast), else the deployment's previous key.
 */
export function deploymentToastFor(prevKey: string | null | undefined, deployment: Deployment): string | null {
  if (prevKey === undefined || prevKey === deploymentKey(deployment)) return null
  const prev = prevKey === null ? null : (JSON.parse(prevKey) as DeploymentSnapshot)
  const phase = deploymentPhase(deployment)
  if (deployment.source === 'external') {
    if (!['succeeded', 'failed', 'cancelled'].includes(deployment.status)
      || (prev?.source === 'external' && prev.status === deployment.status && prev.outcome === (deployment.outcome ?? null))) return null
    return `Swarm2 observation ${deployment.repo} → ${deployment.target} ${observationLabel(deployment)}${deployment.reason ? `: ${oneLine(deployment.reason, 160)}` : ''}`
  }
  if (!DEPLOYMENT_TOAST_PHASES.has(phase) || prev?.phase === phase) return null
  const what = phase === 'done' ? 'deployed' : phase === 'failed' ? `failed (${deployment.status})` : 'awaiting approval'
  return `Swarm2 deploy ${deployment.repo} → ${deployment.target} ${what}${deployment.reason ? `: ${oneLine(deployment.reason, 160)}` : ''}`
}

/**
 * The start of a deploy: a deployment seen before in another phase that now reaches rolling out, once. prevKey as for
 * deploymentToastFor; a deployment first seen already rolling out (null, or undefined while loading) never toasts, since its
 * start was not seen. Observed deploys never start here.
 */
export function deployStartToastFor(prevKey: string | null | undefined, deployment: Deployment): string | null {
  if (!prevKey || deployment.source === 'external' || deploymentPhase(deployment) !== 'deploying') return null
  return (JSON.parse(prevKey) as DeploymentSnapshot).phase === 'deploying' ? null : `Swarm2 deploy ${deployment.repo} → ${deployment.target} started`
}

export const MAX_MESSAGE_TOASTS = 3
const MAX_SEEN_MESSAGES = 1000

export function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = [...flat]
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join('')}…`
}

export function messageToast(message: Message): string {
  return `Swarm2 message ${message.repo} · ${message.from}: ${oneLine(message.body, 160)}`
}

/**
 * seen: ids already shown, or null before the first successful load (which only records ids). Each message id toasts at most
 * once; more than MAX_MESSAGE_TOASTS new messages in one poll collapse into one summary toast.
 */
export function messageToasts(seen: ReadonlySet<number> | null, messages: Message[]): { toasts: string[]; seen: Set<number> } {
  const next = new Set(seen ?? [])
  const fresh = messages.filter(m => !next.has(m.id)).sort((a, b) => a.id - b.id)
  for (const m of fresh) next.add(m.id)
  // Sets keep insertion order: drop the oldest ids so a long session does not grow without bound.
  for (const id of next) {
    if (next.size <= MAX_SEEN_MESSAGES) break
    next.delete(id)
  }
  if (seen === null || !fresh.length) return { toasts: [], seen: next }
  if (fresh.length > MAX_MESSAGE_TOASTS) {
    const repos = [...new Set(fresh.map(m => m.repo))].join(', ')
    return { toasts: [`Swarm2: ${fresh.length} new project messages (${repos})`], seen: next }
  }
  return { toasts: fresh.map(messageToast), seen: next }
}

/** An account's alarm level: exhausted, invalid or degraded by health, `high` past 90% of any window, else ok. */
export function accountKey(account: Account): string {
  if (account.health === 'exhausted' || account.health === 'invalid' || account.health === 'degraded') return account.health
  const worst = Math.max(0, ...account.windows.map(w => w.used_pct ?? 0))
  return worst >= 90 ? 'high' : 'ok'
}

/** prevKey undefined (first seen) never toasts; a change into a non-ok level does. Invalid names the repair, not the failure. */
export function accountToastFor(prevKey: string | undefined, account: Account): string | null {
  const key = accountKey(account)
  if (prevKey === undefined || prevKey === key || key === 'ok') return null
  // Modern feeds send an owner-gated account_invalid attention item; that is the sole invalid toast.
  // Older feeds have no attention flag: only personal accounts may use this fallback.
  if (key === 'invalid') return account.attention === undefined && account.owner === 'you'
    ? `Swarm2: ${account.provider} (${account.owner}) is invalid` : null

  return key === 'high'
    ? `Swarm2: ${account.provider} (${account.owner}) is past 90% of its limit`
    : `Swarm2: ${account.provider} (${account.owner}) is ${key}`
}

// Blocked runs already toast through their terminal status and deploy approvals through the deployment's phase.
const ATTENTION_TOASTED_ELSEWHERE = new Set(['deploy_approval', 'run_blocked', 'blocked'])

export function attentionKey(item: Attention): string {
  return JSON.stringify([item.kind, item.id ?? item.text])
}

/** An attention item's toast text. */
export function attentionToastText(n: Attention): string {
  const level = n.level ? `[${n.level}] ` : ''
  return n.kind === 'notice' ? `Swarm2: ${level}${n.text}` : `Swarm2 needs you: ${level}${n.text}`
}

/** seen null before the first load (records only); each new item of a kind no other rule covers toasts once. */
export function attentionToasts(seen: ReadonlySet<string> | null, items: Attention[]): { toasts: string[]; seen: Set<string> } {
  // Remember identified invalid transitions across temporary disappearance (bounded account list or role changes).
  const retained = [...(seen ?? [])].filter(key => key.startsWith('["account_invalid",') || key.startsWith('["notice",') || key.startsWith('["plugin_outdated",'))
  const next = new Set([...retained, ...items.map(attentionKey)])
  for (const key of next) {
    if (next.size <= 1000) break
    next.delete(key)
  }
  if (seen === null) return { toasts: [], seen: next }
  const emitted = new Set(seen)
  const toasts = items.filter(n => {
    const key = attentionKey(n)
    if (emitted.has(key) || ATTENTION_TOASTED_ELSEWHERE.has(n.kind)) return false
    emitted.add(key)
    return true
  }).map(attentionToastText)
  return { toasts, seen: next }
}

function semver(v: unknown): [number, number, number] | null {
  const m = typeof v === 'string' ? /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim()) : null
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** The latest published version when `own` is semver-lower than it; null when equal, newer or either one is malformed. */
export function outdatedLatest(own: unknown, latest: unknown): string | null {
  const a = semver(own), b = semver(latest)
  if (!a || !b) return null
  for (let i = 0; i < 3; i++) if (a[i]! !== b[i]!) return a[i]! < b[i]! ? String(latest).trim().replace(/^v/, '') : null
  return null
}

// Severity: the host toast has no colour, so a coloured symbol leads the text and the severity sets how long it stays.

export type Severity = 'ok' | 'info' | 'warn' | 'problem'
export type ToastKind = 'run' | 'deploy' | 'observation' | 'message' | 'account' | 'attention' | 'migration'

export const SEVERITY_SYMBOL: Readonly<Record<Severity, string>> = { ok: '🟢', info: '🔵', warn: '🟡', problem: '🔴' }
export const DEFAULT_TOAST_MS: Readonly<Record<Severity, number>> = { ok: 10_000, info: 8_000, warn: 20_000, problem: 30_000 }
/** Plugin settings that override a severity's duration; info has none. */
export const TOAST_MS_SETTINGS = { ok: 'toast_ok_ms', warn: 'toast_warn_ms', problem: 'toast_problem_ms' } as const

/**
 * status: for runs what the toast announces (runToastStatus), for deployments the phase or, observed, the outcome, for
 * accounts the alarm level, for attention items the item kind.
 */
export function severityOf(kind: ToastKind, status: string | null | undefined): Severity {
  const s = status ?? ''
  switch (kind) {
    case 'run':
      if (s === 'merged' || s === 'succeeded') return 'ok'
      if (['merge_blocked', 'checks_pending_timeout', 'skipped', 'waiting_approval', 'waiting_quota'].includes(s)) return 'warn'
      if (['failed', 'merge_failed', 'interrupted', 'blocked'].includes(s)) return 'problem'
      return 'info'
    case 'deploy':
      return s === 'done' ? 'ok' : s === 'failed' ? 'problem' : s === 'awaiting_approval' ? 'warn' : 'info'
    case 'observation':
      return s === 'succeeded' || s === 'success' || s === 'ok' ? 'ok' : s === 'failed' || s === 'unhealthy' ? 'problem' : 'warn'
    case 'account':
      return s === 'invalid' ? 'problem' : 'warn'
    case 'attention':
      if (s === 'account_invalid') return 'problem'
      if (s === 'notice' || s === 'plugin_outdated') return 'info'
      return 'warn'
    case 'migration':
      return 'warn'
    case 'message':
      return 'info'
  }
}

/** An attention item's toast severity: by its level when the server sends one (decide 🔴, review 🟡, ambient 🔵), else by kind. */
export function attentionSeverity(n: Pick<Attention, 'kind' | 'level'> | null | undefined): Severity {
  if (n?.level === 'decide') return 'problem'
  if (n?.level === 'review') return 'warn'
  if (n?.level === 'ambient') return 'info'
  return severityOf('attention', n?.kind)
}

/** What a run toast (toastFor) announces, for severityOf('run', …); null when toastFor would return null. */
export function runToastStatus(prevKey: string | undefined, run: Run): string | null {
  if (prevKey === undefined || prevKey === runKey(run)) return null
  const prev = JSON.parse(prevKey) as Snapshot
  if (run.merge_status === 'merged' && prev.merge_status !== 'merged') return 'merged'
  if (prev.merge_status === 'pending' && run.merge_status && run.merge_status !== 'pending' && run.merge_status !== 'merged') {
    return run.merge_status === 'failed' ? 'merge_failed' : run.merge_status
  }
  if (run.pr_url && prev.pr_url !== run.pr_url) return 'pr_opened'
  if (prev.status === 'waiting_quota' && (run.status === 'queued' || run.status === 'running')) return 'quota_resumed'
  if (TERMINAL.has(run.status) && prev.status !== run.status) return run.status
  return null
}

/** Durations from the plugin's config rows ($.config.list()); a missing or non-positive value keeps the default. */
export function toastDurations(rows: ReadonlyArray<{ key: string; value?: unknown }> | null | undefined): Record<Severity, number> {
  const out = { ...DEFAULT_TOAST_MS }
  for (const [severity, key] of Object.entries(TOAST_MS_SETTINGS) as [Severity, string][]) {
    const raw = rows?.find(r => r.key === key)?.value
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN
    if (Number.isFinite(n) && n > 0) out[severity] = Math.min(Math.round(n), 600_000)
  }
  return out
}

/** The short project name: the part of `owner/repo` after the slash. */
export function shortName(repo: string | null | undefined): string {
  return repo ? repo.slice(repo.lastIndexOf('/') + 1) : ''
}

/**
 * The text and duration a toast is shown with: the symbol, then the project's short name, then the text without its old
 * leading "Swarm2" (and ":"), which the symbol replaces.
 */
export function styleToast(severity: Severity, text: string, repo: string | null | undefined,
  durations: Readonly<Record<Severity, number>> = DEFAULT_TOAST_MS): { text: string; timeoutMs: number } {
  const body = text.replace(/^Swarm2:?\s*/, '')
  const name = shortName(repo) || 'Swarm2'
  return { text: `${SEVERITY_SYMBOL[severity]} ${name} ${body}`, timeoutMs: durations[severity] }
}

/** The repo an attention item names first (`acme/app: …`), if any. */
export function attentionRepo(text: string): string | null {
  return /^([\w.-]+\/[\w.-]+):/.exec(text)?.[1] ?? null
}
