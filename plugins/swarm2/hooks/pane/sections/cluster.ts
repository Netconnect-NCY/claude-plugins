// The cluster line: the feed's cluster snapshot (src/status/feed.ts, feedClusterSection) as one line of nodes, pods and CPU requested,
// flagged while a node is full on pods and its CPU is idle. The snapshot is read-only; an older server sends none, so no line is drawn.
import type { Feed } from '../../../types'
import { line, span, type Line } from '../line'
import type { PaneInput } from '../input'
import { STATES } from '../legend'

/** One node: its pods against the pod limit, its CPU requested against allocatable (millicores), and the server's flag for a node full on pods while its CPU is idle. */
export interface ClusterNode { name: string; allocatableCpuMillis: number; requestedCpuMillis: number; pods: number; maxPods: number; podsFullCpuIdle: boolean }
/** The feed's `cluster` nodes: the snapshot, or the reason it is unavailable (RBAC, unreachable). */
export type ClusterNodes = { availability: 'available'; value: ClusterNode[] } | { availability: 'unavailable'; reason: string }

const count = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isNode = (n: unknown): n is ClusterNode => {
  const v = n as ClusterNode | null
  return !!v && typeof v === 'object' && typeof v.name === 'string' && count(v.allocatableCpuMillis) && count(v.requestedCpuMillis)
    && count(v.pods) && count(v.maxPods) && typeof v.podsFullCpuIdle === 'boolean'
}

/** Validates the untrusted, optional `cluster` of the feed: a malformed value reads as absent, and nodes that do not parse are left out. */
export function parseCluster(value: unknown): ClusterNodes | null {
  if (!value || typeof value !== 'object') return null
  const nodes = (value as { capacity?: { nodes?: { availability?: unknown; value?: unknown; reason?: unknown } } }).capacity?.nodes
  if (nodes?.availability === 'unavailable' && typeof nodes.reason === 'string') return { availability: 'unavailable', reason: nodes.reason }
  if (nodes?.availability === 'available' && Array.isArray(nodes.value)) return { availability: 'available', value: nodes.value.filter(isNode) }
  return null
}

/** One line: the nodes, pods in use against the pod limit, CPU requested as a share of allocatable, and the flag for nodes full on pods while CPU is idle; or why the snapshot is unavailable. */
export function cluster(d: PaneInput, rows = Infinity): Line[] {
  const c = parseCluster((d.feed as Feed & { cluster?: unknown }).cluster)
  if (!c || rows <= 0) return []
  if (c.availability === 'unavailable') return [line(span('Cluster'), span(` · unavailable: ${c.reason}`, { dim: true }))]
  const nodes = c.value
  const sum = (pick: (n: ClusterNode) => number) => nodes.reduce((total, n) => total + pick(n), 0)
  const pods = sum(n => n.pods)
  const maxPods = sum(n => n.maxPods)
  const allocatable = sum(n => n.allocatableCpuMillis)
  const requested = sum(n => n.requestedCpuMillis)
  const full = nodes.filter(n => n.podsFullCpuIdle).length
  const cpu = allocatable > 0 ? ` · CPU ${Math.round((requested / allocatable) * 100)}% requested` : ''
  return [line(span('Cluster'), span(` · ${nodes.length} node${nodes.length === 1 ? '' : 's'} · pods ${pods}/${maxPods}${cpu}`),
    ...(full > 0 ? [span(` · pods full, CPU idle${full > 1 ? ` on ${full} nodes` : ''}`, { color: STATES.waiting.tone })] : []))]
}
