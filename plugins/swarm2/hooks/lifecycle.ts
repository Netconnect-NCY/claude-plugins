import { elapsed } from './ci'
import { STATES, type Tone } from './pane/legend'
import type { LifecycleStage, Run, RunDeploy, RunLifecycle, RunMergeSteps } from '../types'

// A run's whole lifecycle in the pane (the control feed's Run.lifecycle / Run.deploy, docs/contracts/control-feed.d.ts): one primary line
//   ⚙ coding ▰▰▱▱▱▱▱▱ · claude-sonnet-4-5, attempt 2/3, 3 workers · 4m12s
//   ⇡ deploying ▰▰▰▰▰▰▰▱ · deploy to prod via Bunnyshell, pipeline running · 2m00s
// and, when the server says what comes next or what blocks it, a second one
//     ↳ awaiting owner approval: https://…/deploy
// Parsed again here: a value stored by an earlier build, or sent by another server version, is not trusted.

export const STAGES: readonly LifecycleStage[] = ['queued', 'waiting_for_paths', 'waiting_for_dependency', 'waiting_quota', 'waiting_for_capacity',
  'awaiting_approval', 'starting', 'coding', 'verifying', 'publishing', 'ci', 'in_train', 'merging', 'merged', 'deploy_queued',
  'deploy_awaiting_approval', 'deploying', 'deploy_verifying', 'deployed', 'finished', 'failed', 'cancelled', 'needs_attention']
const DEPLOY_STATUSES: readonly RunDeploy['status'][] = ['queued', 'awaiting_approval', 'blocked', 'deploying', 'verifying', 'succeeded', 'failed',
  'cancelled', 'outcome_unknown', 'superseded']

type Color = Tone | undefined
// The colours come from the pane's one table (pane/legend.ts STATES).
const WAIT = STATES.waiting.tone, WORK = STATES.working.tone, SHIP = STATES.shipping.tone, DONE = STATES.done.tone
/** icon, label and colour of a stage: waits yellow, work magenta, delivery cyan, done green, failures red, cancelled plain. */
const LOOK: Record<LifecycleStage, { icon: string; label: string; color: Color }> = {
  queued: { icon: '⧗', label: 'queued', color: WAIT },
  waiting_for_paths: { icon: '⧗', label: 'waiting for paths', color: WAIT },
  waiting_for_dependency: { icon: '⧗', label: 'waiting for dependencies', color: WAIT },
  waiting_quota: { icon: '⏸', label: 'waiting for quota', color: WAIT },
  waiting_for_capacity: { icon: '⧗', label: 'waiting for capacity', color: WAIT },
  awaiting_approval: { icon: '⏸', label: 'awaiting approval', color: STATES.needsYou.tone },
  starting: { icon: '◌', label: 'starting', color: WORK },
  coding: { icon: '⚙', label: 'coding', color: WORK },
  verifying: { icon: '◎', label: 'verifying', color: WORK },
  publishing: { icon: '⇪', label: 'publishing', color: SHIP },
  ci: { icon: '⛭', label: 'CI', color: SHIP },
  in_train: { icon: '⇶', label: 'in merge train', color: SHIP },
  merging: { icon: '⤵', label: 'merging', color: SHIP },
  merged: { icon: '✓', label: 'merged', color: DONE },
  deploy_queued: { icon: '⧗', label: 'deploy queued', color: WAIT },
  deploy_awaiting_approval: { icon: '⏸', label: 'deploy awaiting approval', color: WAIT },
  deploying: { icon: '⇡', label: 'deploying', color: WORK },
  deploy_verifying: { icon: '♥', label: 'health check', color: WORK },
  deployed: { icon: '✔', label: 'deployed', color: DONE },
  finished: { icon: '✓', label: 'finished', color: DONE },
  failed: { icon: '✗', label: 'failed', color: STATES.failed.tone },
  cancelled: { icon: '⊘', label: 'cancelled', color: STATES.idle.tone },
  needs_attention: { icon: '!', label: 'needs attention', color: STATES.needsYou.tone },
}
/** Stages of a finished run whose delivery is still moving (or waits for someone): listed first among the finished runs. */
const IN_FLIGHT = new Set<LifecycleStage>(['publishing', 'ci', 'in_train', 'merging', 'deploy_queued', 'deploy_awaiting_approval', 'deploying',
  'deploy_verifying', 'needs_attention'])
/** The milestone each stage reaches, of eight: started, coded, verified, PR, CI/train/merge, merged, deploying, deployed. */
const MILESTONE: Partial<Record<LifecycleStage, number>> = { starting: 1, coding: 2, verifying: 3, publishing: 4, ci: 5, in_train: 5, merging: 5,
  merged: 6, deploy_queued: 7, deploy_awaiting_approval: 7, deploying: 7, deploy_verifying: 7, deployed: 8, finished: 8 }

const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const time = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)
const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) || null : null
const link = (v: unknown): string | null => {
  const s = text(v, 2048)
  return s && /^https?:\/\/\S+$/.test(s) ? s : null
}

/** A well-formed Run.lifecycle, else undefined (an older server omits it). */
export function parseLifecycle(value: unknown): RunLifecycle | undefined {
  const v = record(value)
  const stage = STAGES.find(s => s === v?.stage)
  const detail = text(v?.detail, 300)
  if (!v || !stage || !detail) return undefined
  const next = text(v.next, 300)
  const mergeSteps = parseMergeSteps(v.mergeSteps)
  return { stage, detail, since: time(v.since), ...(next ? { next } : {}), ...(mergeSteps ? { mergeSteps } : {}) }
}

const MERGE_STEPS: readonly RunMergeSteps['step'][] = ['refresh_requested', 'ci_queued', 'ci_running', 'ci_passed', 'ci_failed', 'merged']
const posInt = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined)

/** A well-formed Run.lifecycle.mergeSteps, else undefined (an older server omits it). */
export function parseMergeSteps(value: unknown): RunMergeSteps | undefined {
  const v = record(value)
  const step = MERGE_STEPS.find(s => s === v?.step)
  if (!v || !step) return undefined
  const shards = record(v.shards)
  const done = shards && typeof shards.done === 'number' && Number.isInteger(shards.done) && shards.done >= 0 ? shards.done : null
  const total = shards && typeof shards.total === 'number' && Number.isInteger(shards.total) && shards.total >= 0 ? shards.total : null
  const head = typeof v.head === 'string' && /^[0-9a-f]{7}$/.test(v.head) ? v.head : undefined
  const refreshes = posInt(v.refreshes)
  const pr = posInt(v.pr)
  const blocker = text(v.blocker, 120)
  return {
    step, ...(v.updated === true ? { updated: true } : {}), ...(head ? { head } : {}), ...(refreshes && refreshes > 1 ? { refreshes } : {}),
    ...(v.runner === 'github' || v.runner === 'verifier' ? { runner: v.runner } : {}),
    ...(done !== null && total !== null && done <= total ? { shards: { done, total } } : {}), ...(pr ? { pr } : {}), ...(blocker ? { blocker } : {}),
    since: time(v.since),
  }
}

/** The merge sub-steps as one phrase, e.g. "updated from main (abc1234) · CI queued: waiting for pod slots":
 *   waiting: main moved, updating branch from main
 *   CI on updated branch 6/16 shards · CI passed · merging pull request #872 · merged abc1234 · deploying */
export function formatMergeSteps(m: RunMergeSteps): string {
  const times = m.refreshes ? ` ${m.refreshes}x` : ''
  const updated = m.updated ? `updated from main${times}${m.head ? ` (${m.head})` : ''}` : null
  const onBranch = m.updated ? 'CI on updated branch' : 'CI'
  const where = m.runner === 'verifier' ? 'waiting for pod slots' : m.runner === 'github' ? 'waiting for a GitHub runner' : 'waiting for a runner'
  switch (m.step) {
    case 'refresh_requested': return `waiting: main moved, updating branch from main${times}`
    case 'ci_queued': return [updated, `CI queued: ${where}`].filter(Boolean).join(' · ')
    case 'ci_running': {
      const shards = m.shards ? ` ${m.shards.done}/${m.shards.total} shards` : m.runner === 'github' ? ' running' : ''
      return [m.updated ? null : updated, `${onBranch}${shards}`].filter(Boolean).join(' · ')
    }
    case 'ci_passed': return [updated, `CI passed · merging pull request${m.pr ? ` #${m.pr}` : ''}`].filter(Boolean).join(' · ')
    case 'ci_failed': return `blocked: ${m.blocker ?? 'CI did not pass'}`
    case 'merged': return `merged${m.head ? ` ${m.head}` : ''} · deploying`
  }
}

/** Run.deploy.release (docs/contracts/control-feed.d.ts RunRelease): the release observation; older servers omit it. */
export type RunRelease = {
  intended_sha: string | null; observed_revision: string | null
  observation: 'exact' | 'contained' | 'different' | 'unavailable' | 'unknown' | 'failed' | 'unrecorded'
  observed_via: 'bunnyshell' | 'github_actions' | 'live_state' | 'containment' | null
  checked_at: string | null; health: 'healthy' | 'unhealthy' | null; health_status: number | null
  target: 'dev' | 'prod'; provider: 'bunnyshell' | 'github_actions' | 'external'; drilldown_url: string | null
}
const OBSERVATIONS: readonly RunRelease['observation'][] = ['exact', 'contained', 'different', 'unavailable', 'unknown', 'failed', 'unrecorded']
const VIAS: readonly NonNullable<RunRelease['observed_via']>[] = ['bunnyshell', 'github_actions', 'live_state', 'containment']
const sha = (v: unknown): string | null => (typeof v === 'string' && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(v) ? v : null)

/** A well-formed release observation, else undefined. An observed revision without a revision identity is never invented, and an
 * "exact" or "contained" claim without an observed revision is not trusted (read as unavailable). */
export function parseRelease(value: unknown): RunRelease | undefined {
  const v = record(value)
  const parsed = OBSERVATIONS.find(o => o === v?.observation)
  if (!v || !parsed || (v.target !== 'dev' && v.target !== 'prod')) return undefined
  const observed = sha(v.observed_revision)
  const observation = !observed && (parsed === 'exact' || parsed === 'contained' || parsed === 'different') ? 'unavailable' : parsed
  const status = typeof v.health_status === 'number' && Number.isInteger(v.health_status) && v.health_status >= 100 && v.health_status <= 599 ? v.health_status : null
  return {
    intended_sha: sha(v.intended_sha), observed_revision: observed, observation,
    observed_via: observed ? (VIAS.find(x => x === v.observed_via) ?? null) : null, checked_at: time(v.checked_at),
    health: v.health === 'healthy' || v.health === 'unhealthy' ? v.health : null, health_status: status, target: v.target,
    provider: v.provider === 'github_actions' || v.provider === 'external' ? v.provider : 'bunnyshell', drilldown_url: link(v.drilldown_url),
  }
}

const OBSERVATION_TEXT: Record<RunRelease['observation'], string> = {
  exact: 'matches intended', contained: 'later revision, contains the merge (recorded proof)', different: 'different revision (containment not proven)',
  unavailable: 'unavailable', unknown: 'unknown (provider outcome unconfirmed)', failed: 'unavailable (deploy failed)', unrecorded: 'unavailable (older record)',
}
const VIA_TEXT: Record<NonNullable<RunRelease['observed_via']>, string> = {
  bunnyshell: 'Bunnyshell pipeline', github_actions: 'GitHub Actions run', live_state: 'live state check', containment: 'containment check',
}
const PROVIDER_TEXT: Record<RunRelease['provider'], string> = { bunnyshell: 'Bunnyshell', github_actions: 'GitHub Actions', external: 'external pipeline' }

export type ReleaseLines = { release: string; health: string; color: Color; url: string | null }

/** The pane's release lines for a run's deployment, or null without a release observation. An older server (no release) gets the
 * legacy revision only, labelled unverified, never as observed:
 *   ⎇ prod via Bunnyshell · intended 1a2b3c4 · observed 1a2b3c4 matches intended · via Bunnyshell pipeline · checked 3m ago
 *     ♥ health: healthy (HTTP 200) */
export function releaseLines(r: { deploy?: RunDeploy }, now = Date.now()): ReleaseLines | null {
  const d = r.deploy
  if (!d) return null
  const rel = parseRelease((d as RunDeploy & { release?: unknown }).release)
  if (!rel) return d.revision && d.status === 'succeeded'
    ? { release: `⎇ ${d.target} · revision ${d.revision.slice(0, 7)} (older server: not verified)`, health: '', color: undefined, url: d.pipeline_url } : null
  const observed = rel.observed_revision ? `observed ${rel.observed_revision.slice(0, 7)} ${OBSERVATION_TEXT[rel.observation]}` : `observed ${OBSERVATION_TEXT[rel.observation]}`
  const via = rel.observed_via ? `via ${VIA_TEXT[rel.observed_via]}` : rel.provider === 'external' ? 'health observation only' : null
  const checked = rel.checked_at ? `checked ${elapsed(now - Date.parse(rel.checked_at))} ago` : 'never checked'
  const color: Color = rel.observation === 'exact' || rel.observation === 'contained' ? DONE : rel.observation === 'different' || rel.observation === 'failed' || rel.observation === 'unknown' ? STATES.failed.tone : WAIT
  return {
    release: [`⎇ ${rel.target} via ${PROVIDER_TEXT[rel.provider]}`, `intended ${rel.intended_sha ? rel.intended_sha.slice(0, 7) : 'unknown'}`, observed, via, checked].filter(Boolean).join(' · '),
    health: `♥ health: ${rel.health ? `${rel.health}${rel.health_status !== null ? ` (HTTP ${rel.health_status})` : ''}` : 'no record'}`,
    color, url: rel.drilldown_url,
  }
}

/** A well-formed Run.deploy, else undefined. */
export function parseDeploy(value: unknown): (RunDeploy & { release?: RunRelease }) | undefined {
  const v = record(value)
  const status = DEPLOY_STATUSES.find(s => s === v?.status)
  if (!v || !status || (v.target !== 'dev' && v.target !== 'prod')) return undefined
  const revision = typeof v.revision === 'string' && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(v.revision) ? v.revision : null
  const release = parseRelease(v.release)
  return {
    target: v.target, status,
    provider: v.provider === 'github_actions' || v.provider === 'external' ? v.provider : 'bunnyshell',
    observed: v.observed === true, started_at: time(v.started_at), finished_at: time(v.finished_at), revision,
    reason: text(v.reason, 80), pipeline_url: link(v.pipeline_url), approval_url: link(v.approval_url),
    ...(release ? { release } : {}),
  }
}

/** "▰▰▰▱▱▱▱▱": how far along the whole path the stage is; '' for the waits before a start and for failures. */
export function progressBar(stage: LifecycleStage): string {
  const n = MILESTONE[stage]
  return n === undefined ? '' : '▰'.repeat(n) + '▱'.repeat(8 - n)
}

export type LifecycleLine = { text: string; color: Color; next: string | null }

/** The run's lifecycle lines, or null without a (well-formed) lifecycle: the pane then draws what an older server sent. */
export function lifecycleLine(r: Pick<Run, 'lifecycle'>, now = Date.now()): LifecycleLine | null {
  const l = parseLifecycle(r.lifecycle)
  if (!l) return null
  const look = LOOK[l.stage]
  const m = l.mergeSteps
  // The merge sub-steps replace the opaque stage detail: "⤵ merging · CI on updated branch 6/16 shards · 2m10s"
  if (m) {
    const at = m.since ?? l.since
    const head = LOOK.merging // whatever the stage (ci, in_train, merged…), a merge sub-step is a merge step
    return { text: [`${head.icon} ${head.label}`, formatMergeSteps(m), at ? elapsed(now - Date.parse(at)) : null].filter(Boolean).join(' · '),
      color: m.step === 'ci_failed' ? STATES.failed.tone : head.color, next: l.next ?? null }
  }
  const bar = progressBar(l.stage)
  const since = l.since ? elapsed(now - Date.parse(l.since)) : null
  return { text: [`${look.icon} ${look.label}${bar ? ` ${bar}` : ''}`, l.detail, since].filter(Boolean).join(' · '), color: look.color, next: l.next ?? null }
}

/** A finished run whose delivery still moves or waits for someone (PR, CI, train, merge, deploy, or needs attention): the pane lists
 * it first among the finished runs, so a merged run never drops out of sight before its deploy settles. */
export function inFlight(r: Pick<Run, 'lifecycle'>): boolean {
  const l = parseLifecycle(r.lifecycle)
  return l !== undefined && IN_FLIGHT.has(l.stage)
}

/** "deploys: 1 running · 2 awaiting approval · 1 waiting for tests · 1 queued" for CAPACITY; null when none (or an older server).
 * A missing or malformed count is 0; waiting_for_tests (Autopilot waiting for CI) is not an approval. */
export function deploySummaryText(value: unknown): string | null {
  const v = record(value)
  const n = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0)
  const parts = [n(v?.running) ? `${n(v?.running)} running` : '', n(v?.awaiting_approval) ? `${n(v?.awaiting_approval)} awaiting approval` : '',
    n(v?.waiting_for_tests) ? `${n(v?.waiting_for_tests)} waiting for tests` : '', n(v?.queued) ? `${n(v?.queued)} queued` : ''].filter(Boolean)
  return parts.length ? `deploys: ${parts.join(' · ')}` : null
}
