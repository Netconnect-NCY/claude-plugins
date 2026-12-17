import { expect, test } from 'claude-code/testing'
import type { Feed, PlanTask } from '../types'
import { layoutPane } from '../hooks/pane/layout'
import { cluster } from '../hooks/pane/sections/cluster'
import { COLLAPSE_PLANS, plans } from '../hooks/pane/sections/plans'
import { feedOf, inputOf, texts } from './support/pane-fixtures'

const planTask = (n: number, over: Partial<PlanTask> = {}): PlanTask => ({
  id: `t${n}`, title: `plan ${n}`, state: 'running', state_reason: null, auto_start_at: null, steps_done: 0, steps_total: 3, ...over,
})

const node = (name: string, over: Record<string, unknown> = {}) => ({
  name, schedulable: true, allocatableCpuMillis: 4000, requestedCpuMillis: 1000, pods: 100, maxPods: 110, swarm2Pods: 2, podsFullCpuIdle: false, ...over,
})

const clusterFeed = (nodes: unknown) => ({ capacity: { nodes }, pods_full: false, flags: [] })
const withCluster = (cluster: unknown): Feed => ({ ...feedOf(), cluster } as Feed)

test('plans: up to six plans are drawn whole, with no hint', () => {
  const d = inputOf(feedOf({ tasks: Array.from({ length: COLLAPSE_PLANS }, (_, i) => planTask(i + 1)) }))
  const lines = texts(plans(d))
  expect(lines).toHaveLength(COLLAPSE_PLANS)
  expect(lines.some(l => l.includes('see swarm_plans_list'))).toBe(false)
})

test('plans: more than six collapse to one count line, with no list', () => {
  const d = inputOf(feedOf({ tasks: Array.from({ length: 12 }, (_, i) => planTask(i + 1)) }))
  expect(texts(plans(d))).toEqual(['12 plans · 0 planning · 0 waiting for you'])
})

test('plans: a short row budget cuts the list and counts every plan left out', () => {
  const d = inputOf(feedOf({ tasks: Array.from({ length: COLLAPSE_PLANS }, (_, i) => planTask(i + 1)) }))
  const lines = texts(plans(d, 4))
  expect(lines).toHaveLength(4)
  expect(lines.at(-1)).toMatch(/\+3 more/)
})

test('cluster: no line without a cluster block in the feed', () => {
  expect(cluster(inputOf(feedOf()))).toEqual([])
  expect(cluster(inputOf(withCluster(null)))).toEqual([])
  expect(cluster(inputOf(withCluster({ capacity: { nodes: { availability: 'available', value: 'nope' } } })))).toEqual([])
})

test('cluster: nodes, pods and CPU requested from the feed snapshot', () => {
  const nodes = [node('n1'), node('n2', { requestedCpuMillis: 1000, pods: 20 })]
  const lines = texts(cluster(inputOf(withCluster(clusterFeed({ availability: 'available', value: nodes })))))
  expect(lines).toEqual(['Cluster · 2 nodes · pods 120/220 · CPU 25% requested'])
})

test('cluster: a node full on pods while its CPU is idle is flagged', () => {
  const nodes = [node('n1'), node('n2', { pods: 110, requestedCpuMillis: 500, podsFullCpuIdle: true })]
  const [line] = texts(cluster(inputOf(withCluster(clusterFeed({ availability: 'available', value: nodes })))))
  expect(line).toBe('Cluster · 2 nodes · pods 210/220 · CPU 19% requested · pods full, CPU idle')
})

test('cluster: the flag counts the nodes when more than one is full', () => {
  const full = node('n2', { pods: 110, requestedCpuMillis: 500, podsFullCpuIdle: true })
  const [line] = texts(cluster(inputOf(withCluster(clusterFeed({ availability: 'available', value: [full, { ...full, name: 'n3' }] })))))
  expect(line).toContain('pods full, CPU idle on 2 nodes')
})

test('cluster: unavailable capacity says why, with no numbers', () => {
  const lines = texts(cluster(inputOf(withCluster(clusterFeed({ availability: 'unavailable', reason: 'forbidden' })))))
  expect(lines).toEqual(['Cluster · unavailable: forbidden'])
})

test('layout: the cluster line sits in the pane only when the feed carries it', () => {
  const nodes = [node('n1')]
  const with_ = texts(layoutPane(inputOf(withCluster(clusterFeed({ availability: 'available', value: nodes })), { rows: 40, mode: 'full' })))
  expect(with_.some(l => l.startsWith('Cluster · 1 node'))).toBe(true)
  const without = texts(layoutPane(inputOf(feedOf(), { rows: 40, mode: 'full' })))
  expect(without.some(l => l.startsWith('Cluster'))).toBe(false)
})
