// The pane's own idea of Swarm2's state. `/me/control` answers runs, accounts, others, attention, deployments and capacity in
// this shape; `/me/runs/status` adds the project messages and each run's merge reason and SHA, and on an older server without
// `/me/control` it is mapped onto the same shape (accounts, others, capacity, pool and projects then stay empty).

/** `_quota` is one persistent account cooldown: null percentage, scheduling retry in resets_at. */
export type UsageWindow = {
  name: string
  used_pct: number | null
  resets_at: string | null
  /** True when resets_at has passed: used_pct is then null (the figure no longer holds). Absent for live windows and on older servers. */
  expired?: boolean
  /** When this window was measured; absent on older servers. */
  observed_at?: string | null
}

/** Metered attempts and tokens of one window (from ai_usage); cached input is counted separately, null when none was reported. */
export type ConsumptionWindow = { runs: number; input_tokens: number; output_tokens: number; cached_input_tokens: number | null }
export type AccountConsumption = { usage_kind: 'consumed'; last_24h: ConsumptionWindow; last_7d: ConsumptionWindow; last_used_at: string | null }

export type Account = {
  id: string
  provider: string
  kind: string
  label: string | null
  /** "you", or "pool · <contributor>" */
  owner: string
  /** ok | cooling | degraded | exhausted | invalid | unknown (degraded: provider rate limit / 5xx on the current version) */
  health: string
  /** Since when the degraded/invalid state has held; null when healthy, unknown, or an older server. */
  health_since?: string | null
  /** Generic redacted reason for failure health or cooldown (kind + HTTP status); null when healthy, hidden for pool accounts a
   * member views, or an older server. Never another user's run content. */
  last_error?: string | null
  /** True when invalid and dispatch skips this account until its owner replaces the credential; absent on older servers. */
  attention?: boolean
  /** Current invalid transition timestamp; visible to the owner or pool admin only. */
  notified_at?: string | null
  windows: UsageWindow[]
  observed_at: string | null
  /** Whether a usage measurement exists for this provider/kind; absent on older servers. */
  measurement?: 'measured' | 'not_measurable'
  /** What a not_measurable account (e.g. Antigravity, a flat subscription) consumed through Swarm2: "used", never "% of limit".
   * Present only when it was metered in the viewer's organisation; absent otherwise and on older servers. */
  consumption?: AccountConsumption
  /** True when the newest measurement is older than 6 hours; absent on older servers. */
  stale?: boolean
  in_use: number
  engine_workers: number
  users: { name: string; count: number }[]
}

export type EngineWorker = { id: string; vendor: string; model: string | null; last_action: string | null; since: string | null }

/** A queued run waiting for paths held by another run (status_reason waiting_for_paths). */
/** Path-conflict rebase risk (auto mode): score 0..100, band and short reasons; an older server omits it. */
export type ConflictRisk = { score: number; band: 'low' | 'medium' | 'high'; reasons: string[] }
export type WaitingForPaths = { blocking_run_id: string; blocking_pattern: string | null; conflict_risk?: ConflictRisk }
/** One start-after dependency (swarm_task_submit after): ref run:<uuid> | task:<uuid> | plan_item:<id> | pr:<number>. */
export type WaitingForDependency = { ref: string; state: 'succeeded' | 'merged' | 'deployed'; target: 'prod' | 'dev' | null;
  status: 'waiting' | 'met' | 'unsatisfiable' | 'overridden' }

export type Run = {
  run_id: string
  repo: string
  requester: string | null
  mine: boolean
  goal: string | null
  status: string
  status_reason: string | null
  provider: string | null
  attempt: number | null
  phase: string
  /** Earliest quota retry, null when unknown/hidden or not waiting; absent on older servers. */
  quota_resume_at?: string | null
  /** Set while a queued run waits for paths held by another run; absent on older servers. */
  waiting_for_paths?: WaitingForPaths | null
  /** The rebase risk with which auto/parallel conflict mode let this run start next to another run; an older server omits it. */
  parallel_risk?: ConflictRisk
  started_at: string | null
  updated_at: string
  pr_url: string | null
  /** pending | merged | merged_in_batch | merge_blocked | checks_pending_timeout | failed | skipped, or null */
  merge_status: string | null
  /** From `/me/runs/status`; null when only the control feed answered. */
  merge_reason: string | null
  /** From `/me/runs/status`; null when only the control feed answered. */
  merge_sha: string | null
  validation_tier: string | null
  workers: EngineWorker[]
  tokens: number | null
  /** API-equivalent USD at list price; null = unknown (never 0 for unknown). */
  cost_usd: number | null
  /** True when some execution's cost is unknown, so cost_usd is a partial sum. Absent on older servers. */
  cost_partial?: boolean | null
  /** The server's cost label (API-equivalent at list price). Absent on older servers. */
  cost_label?: string | null
  /** Latest routing decision; null before the first decision, absent on older servers. */
  routing?: RunRouting | null
  /** CI the run's merge waits for (or ran); absent when none is recorded and on older servers. */
  ci?: RunCi
  /** merge-train delivery; absent unless the run joined a train, and on older servers. */
  train?: RunTrain
  /** the run's whole lifecycle: stage, detail, since, next; absent on older servers */
  lifecycle?: RunLifecycle
  /** the latest deployment containing its merge; absent without one and on older servers */
  deploy?: RunDeploy
}

/** CI of a run (src/control/ci.ts): the newest CI job recorded for its current head (the merge intent's head, else the run's), or for a
 * live merge-train member its batch's job. Every reader of the run sees it (states, times, counts and a link: never test or job names).
 * Absent when no CI job is recorded (a pending merge whose gate has not dispatched one yet) and on older servers. */
export type RunCi = {
  /** queued = waiting for capacity (verifier: free organisation pod slots under the run limit; github: a runner), running, passed (a
   * github failure with zero new failures passes the merge gate too), failed, cancelled */
  state: 'queued' | 'running' | 'passed' | 'failed' | 'cancelled'
  /** github: GitHub Actions runners; verifier: Swarm2 verifier pods (a verification-only job) */
  runner: 'github' | 'verifier'
  suite: 'quick' | 'full'
  /** when the job was dispatched (queued since) */
  queued_at: string
  /** when it started running; null while queued */
  started_at: string | null
  /** shard pods of a started verifier job; all three null otherwise */
  shards_total: number | null
  shards_done: number | null
  shards_failed: number | null
  /** GitHub's/the verifier's conclusion once completed (success | failure | cancelled | ...), else null */
  conclusion: string | null
  /** the GitHub run for a github job; else the CI job's run timings page where the viewer may view stage statistics, else the project page */
  url: string
}

/** A run's merge-train delivery (docs/TRAIN.md, swarm_run_get train): only for a run that joined a train cohort; absent otherwise and on
 * older servers. phase and batch_pr_number are of the batch's latest attempt (null before it has one). */
export type RunTrain = {
  state: 'queued_in_train' | 'in_batch' | 'delivered_in_batch' | 'evicted'
  phase: 'building' | 'verifying' | 'rerun' | 'main_check' | 'merging' | 'held' | 'done' | null
  batch_pr_number: number | null
}

/** The ordered stages of a run's whole lifecycle (src/control/schema.ts LIFECYCLE_STAGE_ORDER): the waits before it starts, the attempt,
 * delivery (pull request, CI, merge train, merge) and deploy, then the outcomes. */
export type LifecycleStage = 'queued' | 'waiting_for_paths' | 'waiting_for_dependency' | 'waiting_quota' | 'waiting_for_capacity'
  | 'awaiting_approval' | 'starting' | 'coding' | 'verifying' | 'publishing' | 'ci' | 'in_train' | 'merging' | 'merged' | 'deploy_queued'
  | 'deploy_awaiting_approval' | 'deploying' | 'deploy_verifying' | 'deployed' | 'finished' | 'failed' | 'cancelled' | 'needs_attention'

/** Where a run stands in its whole lifecycle, computed by the server: the furthest real state (a merged run whose deployment runs is
 * deploying). Facts private to the run's readers (the run it waits for, its dependencies, quota retry, status reason, approval link) only
 * for them; stored reasons only as stable codes. Absent on older servers. */
export type RunLifecycle = {
  stage: LifecycleStage
  /** one short sentence of concrete facts, at most 300 characters: "claude-sonnet-4-5, attempt 2/3, 3 workers",
   * "waiting for paths held by run 4dfe12ab", "deploy to prod via Bunnyshell: health check 2/5, last HTTP 502" */
  detail: string
  /** when this stage began (the pane shows the elapsed time); null when unknown */
  since: string | null
  /** what happens next or what blocks it: "auto-deploy to dev after merge", "awaiting owner approval: <url>"; absent when nothing to say */
  next?: string
  /** the sub-steps of a merge in flight (branch update from main, CI of the updated head, merging); absent on older servers and outside a merge */
  mergeSteps?: RunMergeSteps
}

/** The sub-steps of a merge in flight (src/control/schema.ts runMergeStepsSchema). */
export type RunMergeSteps = {
  step: 'refresh_requested' | 'ci_queued' | 'ci_running' | 'ci_passed' | 'ci_failed' | 'merged'
  /** the branch was updated from main; head: its new short sha */
  updated?: boolean
  head?: string
  /** branch updates, only when more than one */
  refreshes?: number
  runner?: 'github' | 'verifier'
  shards?: { done: number; total: number }
  pr?: number
  /** why the merge cannot go on, in plain words */
  blocker?: string
  since?: string | null
}

/** The latest deployment containing the run's merge commit (a merge-train member's merge is its batch's), or requested for the run
 * itself; live deployments first. Every reader of the run sees it. Absent without a deployment and on older servers. */
export type RunDeploy = {
  target: 'dev' | 'prod'
  status: 'queued' | 'awaiting_approval' | 'blocked' | 'deploying' | 'verifying' | 'succeeded' | 'failed' | 'cancelled' | 'outcome_unknown' | 'superseded'
  provider: 'bunnyshell' | 'github_actions' | 'external'
  /** an external deploy Swarm2 only health-observes */
  observed: boolean
  started_at: string | null
  finished_at: string | null
  /** the deployed revision, else the merged commit */
  revision: string | null
  /** a stable reason code only (health_check_failed, owner_approval_required, "contained in <sha7>"), never free text */
  reason: string | null
  /** https only */
  pipeline_url: string | null
  /** the project's deploy page, only while awaiting approval */
  approval_url: string | null
}

/** Bounded projection of a run's latest persisted routing decision. provider/model/effort are what the router REQUESTED, not
 * proof of application (see the observed worker model in `workers`). */
export type RunRouting = {
  difficulty: 1 | 2 | 3 | 4 | 5
  classification_source: 'model' | 'heuristic' | 'fallback' | null
  provider: string | null
  model: string | null
  effort: string | null
  /** Safe policy/reason text (enum words and catalog reason codes). */
  why: string
  /** Classification reasons; empty when the goal is hidden from the viewer or could not be redacted. */
  reasons: string[]
}

/** What unfinished runs are really doing. executing + queued + waiting_quota + waiting_approval + no_live_worker + post_processing =
 * active_runs; queued_dependency and queued_paths are parts of queued. Read it with hooks/pane/execution.ts: a value that is malformed
 * or does not add up counts as not reported, never as zero. */
export type MemberExecution = {
  executing: number; queued: number; queued_dependency: number; queued_paths: number; waiting_quota: number; waiting_approval: number
  no_live_worker: number; post_processing: number
}
/** former_member_runs: unfinished runs whose requester is no longer a member (in no member's counts) */
export type ProjectExecution = MemberExecution & { former_member_runs: number }

/** execution: the unfinished runs this member requested; absent on older servers and when unknown.
 * branch_scope: the branches the member may target (null = unrestricted; absent from older servers). */
export type ProjectMember = { name: string; role: string; you: boolean; active_runs: number; execution?: MemberExecution; branch_scope?: string[] | null }
export type PathConflictMode = 'wait' | 'auto' | 'parallel_rebase'

/** members is capped (the viewer, active members and owners first); more_members counts the rest. role is the viewer's
 * (viewer | developer | maintainer | owner); capabilities their effective rights there, absent from servers before roles. */
export type ProjectRow = {
  repo: string; role: string; capabilities?: string[]; active_runs: number; members: ProjectMember[]; more_members: number
  /** what the active_runs (unfinished runs) are really doing; absent on older servers and when unknown */
  execution?: ProjectExecution
  /** pending invites: a number only when the viewer owns the project; null or absent otherwise */
  pending_invites?: number | null
  /** Autopilot on (auto-merge + automatic prod deploy + controller repair_merge); absent on older servers (treat as off) */
  autopilot?: boolean
  /** Autopilot on, but one of its three settings was changed individually since; absent on older servers (treat as false) */
  autopilot_drifted?: boolean
  /** the project's plan_only switch; absent on older servers (treat as false) */
  plan_only?: boolean
  /** the project's path conflict mode; absent on older servers (treat as auto) */
  path_conflict_mode?: 'wait' | 'parallel_rebase' | 'auto'
  /** the project's effective settings for this viewer, read-only, in a fixed order; absent on older servers (hooks/settings.ts) */
  settings?: SettingEntry[]
  /** merge train summary, only when the project's merge_mode is train; absent otherwise and on older servers */
  train?: { line: string; waiting: number; held: boolean; detail?: unknown }
  /** delivery modes for the project line; absent on older servers */
  merge_mode?: 'per_pr' | 'train'
  train_batch_max?: number
  train_max_wait_minutes?: number
  ci_source?: 'github' | 'verifier' | 'auto'
}

/** One effective project setting (docs/contracts/control-feed.d.ts): value === default means the default is in effect. */
export type SettingEntry = {
  key: string; label: string; value: string | number | boolean | null; default: string | number | boolean | null
  source: 'project' | 'org' | 'user' | 'server default'; how_to_change: string
}

export type Other = { name: string; active_runs: number; models: Record<string, number> }

/** decide: only a person can unblock it; review: worth a look; ambient: informational. Absent from older servers. */
export type AttentionLevel = 'decide' | 'review' | 'ambient'

export type Attention = { kind: string; id?: string; text: string; url: string | null; level?: AttentionLevel }

export type Deployment = {
  /** Absent on older servers: treat as a Swarm-triggered deployment. */
  source?: 'swarm' | 'external'
  outcome?: 'ok' | 'failed' | 'timeout' | null
  /** Verified merged commit; health observation does not prove the deployed revision. */
  merge_sha?: string | null
  deployment_id: string
  repo: string
  target: string
  status: string
  /** queued | awaiting_approval | deploying | verifying | outcome_unknown | done | failed */
  phase: string | null
  pipeline_url: string | null
  reason: string | null
  /** The run that requested it; the status feed sends it, the control feed does not. */
  run_id?: string | null
  updated_at: string
  /** DELIVERY (optional; absent on older servers or without a value): the shipped change's PR and title, how it reached the
   * default branch, its times, what else it carried, a skip/failure reason in plain words, and (newest live row of a target only)
   * how many merges main is ahead of it */
  pr_number?: number
  title?: string
  via?: 'train' | 'direct' | 'human'
  train_members?: number
  merged_at?: string
  started_at?: string
  finished_at?: string
  carried?: { count: number; pr_numbers: number[] }
  reason_text?: string
  replaced_live_at?: string
  main_ahead?: { count: number; pr_numbers: number[] }
  /** The merge-train batch that shipped this revision with its live members (at most 10); absent for other merges and on older servers. */
  train?: { batch_id_short: string; pr_number?: number; members: { pr_number: number; title: string }[] }
}

export type Message = {
  id: number
  repo: string
  /** Verified in-organisation email, else the sender's user id; "system" for server notices. */
  from: string
  from_run_id: string | null
  body: string
  created_at: string
}

export type Capacity = {
  org_active: number
  org_limit: number
  queued: number
  pods: number | null
  today: { name: string; tokens: number; cost_usd: number }[]
  models: { model: string; tokens: number }[]
  /** Status-line total of today. Absent on older servers. cost_usd null = unknown. */
  today_total?: { tokens: number | null; cost_usd: number | null; unknown_cost_executions?: number; partial?: boolean; cost_label?: string } | null
  /** Token baseline per accepted deliverable (P50/P90). Absent unless the server sends it; the pane then points to swarm_cost_report. */
  per_deliverable?: { deliverables: number; noncached_input: { p50: number | null; p90: number | null }; output: { p50: number | null; p90: number | null }; attempts: { p50: number | null; p90: number | null }; failed_work_tokens?: number | null } | null
  /** the organisation's verification-only CI jobs: queued = waiting for free pod slots, running = shard pods started (github jobs not
   * counted); absent on older servers */
  ci_queue?: { queued: number; running: number }
  /** unsettled deploys of the projects the viewer may view: running = deploying or health-checking, awaiting_approval, queued = queued
   * or blocked; absent on older servers */
  deploys?: { running: number; awaiting_approval: number; queued: number }
}

/** One unfinished run in a repository's queue. title and status_reason are redacted like Run.goal (null when hidden);
 * provider/model/effort are null when the viewer may not see them. Never account labels, billing or costs. */
export type QueueEntry = {
  /** 1-based within the repo: active runs first (oldest first), then queued runs in path-wait start order */
  position: number
  run_id: string
  title: string | null
  /** running | verifying | waiting_quota | the awaiting-approval status as stored | queued */
  status: string
  status_reason: string | null
  requester: string | null
  /** the viewer requested it */
  mine: boolean
  provider: string | null
  model: string | null
  effort: string | null
  /** set for queued runs waiting for paths held by another run */
  waiting_for_paths: WaitingForPaths | null
  /** set for queued runs waiting for their start-after dependencies (status_reason waiting_for_dependency); older servers omit it */
  waiting_for_dependency?: WaitingForDependency[]
  /** waiting_quota: when it retries; else null */
  retry_at: string | null
  /** the run's created_at (age = now - since) */
  since: string
  /** waiting on a whole-repository ('**') claim: the project's path_conflict_mode; absent on older servers */
  blocker_conflict_mode?: PathConflictMode
}

/** entries is capped at 20; more counts the unfinished runs beyond them */
export type RepoQueue = { repo: string; entries: QueueEntry[]; more: number }

/** only repos with at least one unfinished run, capped at 10; more_repos counts the rest */
export type Queue = { repos: RepoQueue[]; more_repos: number }

/** One plan or task of the control feed (`tasks`): its planner run, the owner's approval, the answer it waits for, or its blocks. Other
 * states are not drawn by the pane. title and state_reason are redacted like the queue's; steps are the running task's blocks. */
export type PlanTask = {
  id: string
  title: string | null
  state: 'planning' | 'plan_ready' | 'awaiting_owner' | 'awaiting_confirmation' | 'running'
  state_reason?: string | null
  /** plan_ready: when the plan starts on its own (ISO time); null when it waits for the owner's accept */
  auto_start_at?: string | null
  steps_done?: number | null
  steps_total?: number | null
  /** urgent only orders admission ahead of normal work; background runs behind normal work; absent on older servers (treat as normal) */
  priority?: 'normal' | 'urgent' | 'background'
}

/** Seconds per stage; stages with count 0 are omitted. A single run's stage has count 1 and p50 = p90 = its seconds. */
export interface ControlSpeedStage { stage: string; count: number; p50: number; p90: number }
/** One of the viewer's OWN recent runs; deploy only when the viewer may view that project's deploys; url = absolute run timings page
 *  where the viewer may view the project's stage statistics, else the project page. */
export interface ControlSpeedRun {
  run_id: string
  repo: string
  outcome: string
  total_seconds: number
  stages: ControlSpeedStage[]
  deploy: { seconds: number | null; status: string; environment: string | null } | null
  url: string
}
/** Over the projects the viewer may view stage statistics for; url = organisation speed or project timings. */
export interface ControlSpeedAggregate { runs: number; stages: ControlSpeedStage[]; url: string | null }
/** run_id is null for other users' runs; url = run timings for own runs (where the viewer may view stage statistics, else the project page), project timings for others. Never the wait detail. */
export interface ControlSpeedWait { stage: string; seconds: number; repo: string; own: boolean; run_id: string | null; url: string }
export interface ControlSpeedProject { project_id: string; repo: string; runs: number; p50: number; p90: number; url: string }
/** Run speed over the window (ISO since/until). runs: the viewer's own, max 5; aggregate, top_waits and slow_projects (max 5 each)
 * cover authorized projects only; org_url only for organisation owners/admins. */
export interface ControlSpeed {
  window_days: number
  since: string
  until: string
  runs: ControlSpeedRun[]
  aggregate: ControlSpeedAggregate | null
  top_waits: ControlSpeedWait[]
  slow_projects: ControlSpeedProject[]
  org_url: string | null
}

/** Requests/limits (pod specs) and live usage (metrics.k8s.io; null when not readable) of a group of live pods; a null limit = some
 * container has none. CPU in cores, memory in bytes. */
export interface CiPodTotals {
  pods: number; cpu_cores: number | null; memory_bytes: number | null
  cpu_requests: number; cpu_limits: number | null; memory_requests: number; memory_limits: number | null
}
/** A job's shard pods: now and at the sampler's peak (live; null without metrics), the largest single pod, their limits, and the CPU its
 * ended shards reported (usage / throttled seconds, cgroup counters). pods null = this server samples no pods. */
export interface CiJobResources {
  pods: number | null; cpu_cores: number | null; memory_bytes: number | null; max_pod_memory_bytes: number | null
  peak_cpu_cores: number | null; peak_memory_bytes: number | null; peak_pod_memory_bytes: number | null
  cpu_limits: number | null; memory_limits: number | null
  reported_shards: number; cpu_seconds: number | null; throttled_seconds: number | null
}
/** One active verification-only CI job (verifier shard pods) of a project the viewer may view. head: 7 hex. wants_shards: the shard pods
 * it asks for (min(policy shards, org max)). Shard counts only once running. url: run timings (stage statistics allowed) else the
 * project page. */
export interface CiOverviewJob {
  repo: string; ref: string; pr_number: number | null; head: string; suite: 'quick' | 'full'; state: 'queued' | 'running'
  queued_at: string; started_at: string | null; wants_shards: number | null
  shards_total: number | null; shards_done: number | null; shards_failed: number | null; shards_running: number
  slowest_shard_s: number | null; url: string; resources: CiJobResources | null
}
/** Finished full-suite verifier jobs of the last 24 h: pass_rate = passed / (passed + failed); wall = started → completed; CPU-seconds the
 * shards reported, per job and per shard; throttled_pct = throttled / used CPU time. */
export interface CiOverviewStats {
  window_hours: 24; runs: number; passed: number; failed: number; cancelled: number; pass_rate: number | null
  wall_p50_s: number | null; wall_p90_s: number | null; avg_shard_s: number | null
  cpu: { known_shards: number; run_cpu_s_avg: number | null; run_cpu_s_max: number | null; shard_cpu_s_avg: number | null
    shard_cpu_s_max: number | null; throttled_pct: number | null }
}
/** Swarm2's CI machinery. scope org: an organisation owner/admin (counts and 24 h over the whole organisation; jobs only of viewable
 * projects, the rest in `hidden`); projects: the viewer's viewable projects only. Pod slots and shard pods: organisation-wide, every
 * member. resources: null when this server samples no pods; swarm2 / cluster only for platform administrators, org only for
 * organisation owners/admins. */
export interface CiOverview {
  scope: 'org' | 'projects'
  verifier: {
    pod_slots: { used: number; limit: number }
    shard_pods: { running: number; starting: number }
    max_shards: number
    /** scripts/gate-full.sh's GATE_PROCS default in a verifier pod (8); the project's own script decides */
    procs_per_shard_default: number
    /** procs_per_shard: GATE_PROCS=N in the test command, else null (the default applies) */
    policies: { repo: string; policy_shards: number; effective_shards: number; procs_per_shard: number | null }[]
    queued: number; running: number; hidden: number
    jobs: CiOverviewJob[]
    /** viewable active jobs beyond the listed ones (max 10 listed) */
    more: number
    last_24h: CiOverviewStats
  }
  /** GitHub Actions runs Swarm2 dispatched (ci_runs runner github, last 24 h): Swarm2 dispatches and reads them, it does not control
   * GitHub's runners, and it does not poll GitHub's runner queue (states as last read, checked_at). */
  github: {
    controls_runners: false
    runner_queue: 'not_polled'
    queued: number; running: number
    jobs: { repo: string; ref: string; pr_number: number | null; head: string; suite: 'quick' | 'full'; state: 'queued' | 'running'
      queued_at: string; started_at: string | null; checked_at: string | null; url: string | null }[]
    more: number
  }
  resources: {
    sampled_at: string
    /** metrics.k8s.io: ok | forbidden (RBAC) | unavailable (404 / no backend) | error */
    live_usage: 'ok' | 'forbidden' | 'unavailable' | 'error'
    swarm2: { total: CiPodTotals; api_and_services: CiPodTotals; run_pods: CiPodTotals; shard_pods: CiPodTotals } | null
    org: { run_pods: CiPodTotals; shard_pods: CiPodTotals } | null
    cluster: { status: 'ok' | 'forbidden' | 'unavailable' | 'error'; cpu_cores: number | null; memory_bytes: number | null; nodes: number | null } | null
  } | null
}

/** Who holds the queue conductor lease of one project (docs/CONTROL_FEED.md "Queue conductor"); expires_at is rounded down to the minute. */
export type QueueConductor = { project_id: string; repo: string; mode: 'advisory' | 'enforced'; label: string; holder: string; expires_at: string }

/** One end of the actionable unresolved work: ids and codes only. */
export type UnresolvedSubject = { kind: 'attention' | 'change' | 'plan'; id: string; project_id: string; repo: string; state: string; since: string }
/** All unresolved work the viewer may see, in numbers (docs/CONTROL_FEED.md "Unresolved work"). */
export type Unresolved = {
  /** unique subjects; needs_evidence_check is the part whose delivery only the full list settles */
  total: number
  needs_evidence_check: number
  /** attention items that are not closed; several may belong to one subject */
  raw_attention: number
  by_age: { under_24h: number; '1_to_7d': number; '7_to_30d': number; over_30d: number }
  by_project: { project_id: string; repo: string; total: number; raw_attention: number }[]
  more_projects: number
  oldest_actionable: UnresolvedSubject | null
  newest_actionable: UnresolvedSubject | null
  /** the numbers were read at or after this time */
  as_of: string
  partial: boolean
  /** the full list */
  url: string
}

export type Feed = {
  /** Which feed drew the runs: the control feed, the basic status feed, or none yet. */
  source: 'control' | 'status' | null
  accounts: Account[]
  runs: Run[]
  others: Other[]
  attention: Attention[]
  deployments: Deployment[]
  /** The last 24 h of project messages, newest first (from `/me/runs/status`). */
  messages: Message[]
  capacity: Capacity | null
  /** The organisation pool switch; null on a server older than the pool field, or from the status feed. */
  pool: { enabled: boolean } | null
  /** Every project of the organisation the viewer is a member of, idle ones included; null on a server older than the
   * projects field, or from the status feed (the pane then lists runs only). */
  projects: ProjectRow[] | null
  /** Unfinished runs per readable repository (control feed only); absent on older servers (treat as empty). */
  queue?: Queue
  /** Latest published plugin version known to the server; absent or null when unknown. */
  plugin_latest?: string | null
  /** Run speed (control feed only); null = no organisation / nothing authorized / telemetry unavailable; absent on older servers. */
  speed?: ControlSpeed | null
  /** CI machinery (control feed only): verifier pods, GitHub dispatches, pod resources; null without an organisation; absent on older servers. */
  ci_overview?: CiOverview | null
  /** Plans and tasks (control feed only); absent on older servers (treat as empty). */
  tasks?: PlanTask[]
  /** Unresolved work in numbers (control feed only); absent on older servers, when its read failed and when malformed. */
  unresolved?: Unresolved
  /** Projects with a queue conductor holder (control feed only); absent when nobody holds a lease, when its read failed and on older servers. */
  queue_conductors?: QueueConductor[]
  error: string | null
  checkedAt: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'swarm2': { feed: Shaped<Feed>; frame: number; localEdits: boolean; settingsOpen: string[]; ciCollapsed: boolean; legendOpen: boolean }
  }
}
