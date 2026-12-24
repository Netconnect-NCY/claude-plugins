// Everything the pane's sections read, prepared once per draw from the feed and the pane's own state.
import type { Account, CiOverview, Feed, PlanTask, Queue, QueueConductor, Run } from '../../types'
import type { TopBlocker } from '../top-blocker'
import type { ControlSpeed, Unresolved } from '../../types'
import { delivering } from '../ci'
import { clusterCpuPressure, parseCiOverview, type ClusterCpuPressure } from '../ci-overview'
import { deliverySection, type DeliverySection } from '../delivery'
import { inFlight } from '../lifecycle'
import { parseQueue } from '../queue'
import { outdatedLatest } from '../toasts'
import { parseSpeed } from './speed'
import { parseUnresolved } from './unresolved'
import { parseQueueConductors } from './sections/conductor'
import { isActive } from './text'

/** Finished runs listed besides the ones still moving. */
export const FINISHED_RUNS = 5
export const SHOWN_MESSAGES = 5
/** A feed older than this is marked stale in the header. */
export const STALE_MS = 30_000

/** compact: the body fits `rows`, cutting with named "+N more"; full: every section whole, in priority order. */
export type PaneMode = 'compact' | 'full'

export interface PaneInput {
  mode: PaneMode
  feed: Feed
  now: number
  /** the current spinner frame */
  spin: string
  /** columns and rows of the pane's body */
  cols: number
  rows: number
  env: { name: string; host: string }
  pluginVersion: string
  /** the newer published plugin version, when there is one */
  newest: string | null
  /** the poll's own remark for the footer ("reconnecting…"), already formatted */
  pollNote: string
  local: boolean
  blocker: TopBlocker | null
  /** repos whose settings are expanded */
  opened: ReadonlySet<string>
  ciFolded: boolean
  legendOpen: boolean
  stale: boolean
  // derived from the feed
  own: Account[]
  pool: Account[]
  mine: Run[]
  finished: Run[]
  queue: Queue
  /** the plans and tasks of the feed; empty on older servers */
  tasks: PlanTask[]
  speed: ControlSpeed | null
  ciOv: CiOverview | null
  /** The cluster's node CPU pressure (platform administrators; null without it, or from an older server). */
  ciPressure: ClusterCpuPressure | null
  delivery: DeliverySection | null
  /** the control feed's merged-PR counters; absent on an older server */
  live?: LiveCounts
  /** the unresolved work in numbers; absent when the server did not report it */
  unresolved?: Unresolved
  /** the queue conductor holders; absent on an older server and when none is held */
  queueConductors?: QueueConductor[]
}

export const isPool = (a: Account): boolean => a.owner.startsWith('pool')

/** The control feed's merged-PR counters: viewer timezone for "today", and the latest merge (null when none). */
export interface LiveCounts {
  today: number
  last_24h: number
  last_7d: number
  last: { pr_number: number; title: string; at: string } | null
}

const counter = (v: unknown): number | null => typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null

/** Validates the untrusted, optional `live` of the control feed: an older server omits it, and a malformed value reads as absent. */
export function parseLive(value: unknown): LiveCounts | undefined {
  if (!value || typeof value !== 'object') return undefined
  const v = value as Record<string, unknown>
  const today = counter(v.today), last24h = counter(v.last_24h), last7d = counter(v.last_7d)
  if (today === null || last24h === null || last7d === null) return undefined
  const last = v.last as LiveCounts['last'] | undefined
  return { today, last_24h: last24h, last_7d: last7d, last: last && typeof last === 'object' ? last : null }
}

export type PaneContext = Pick<PaneInput, 'now' | 'spin' | 'cols' | 'rows' | 'env' | 'pluginVersion' | 'pollNote' | 'local' | 'blocker' | 'opened' | 'ciFolded' | 'legendOpen'> & { mode?: PaneMode }

/** Finished runs whose delivery still moves or waits for someone come first and are all listed; then the others, newest first
 * as the feed sends them, up to five rows in all. */
export function finishedRuns(runs: readonly Run[]): Run[] {
  const done = runs.filter(r => !isActive(r))
  const moving = (r: Run) => (r.lifecycle ? inFlight(r) : delivering(r))
  const flying = done.filter(moving)
  return [...flying, ...done.filter(r => !moving(r))].slice(0, Math.max(FINISHED_RUNS, flying.length))
}

export function preparePane(f: Feed, c: PaneContext): PaneInput {
  const checked = f.checkedAt !== null ? Date.parse(f.checkedAt) : NaN
  return {
    ...c,
    mode: c.mode ?? 'compact',
    feed: f,
    newest: outdatedLatest(c.pluginVersion, f.plugin_latest),
    stale: Number.isFinite(checked) && c.now - checked > STALE_MS,
    own: f.accounts.filter(a => !isPool(a)),
    pool: f.accounts.filter(isPool),
    mine: f.runs.filter(isActive),
    finished: finishedRuns(f.runs),
    // parsed again: a value stored by an earlier build is not trusted either
    queue: parseQueue(f.queue),
    tasks: f.tasks ?? [],
    speed: parseSpeed(f.speed),
    ciOv: f.source === 'control' ? parseCiOverview(f.ci_overview) : null,
    ciPressure: f.source === 'control' ? clusterCpuPressure(f.ci_overview) : null,
    delivery: f.deployments.length > 0 ? deliverySection(f.deployments, c.now) : null,
    // not in the Feed type yet: read off the raw feed, validated here
    live: parseLive((f as Feed & { live?: unknown }).live),
    unresolved: parseUnresolved(f.unresolved),
    queueConductors: parseQueueConductors(f.queue_conductors),
  }
}
