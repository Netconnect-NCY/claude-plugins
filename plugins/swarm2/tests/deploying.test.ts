import { expect, test } from 'claude-code/testing'

import type { Deployment } from '../types'
import { deployingLine, deployingNow, finishedNow, phaseWord, statusLineText } from '../hooks/deploying'

const NOW = Date.parse('2026-12-12T12:00:00.000Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const MIN = 60_000

const dep = (over: Partial<Deployment> & { typical_ms?: number | null } = {}) => ({
  deployment_id: 'd1', repo: 'Netconnect-NCY/swarm2-mcp', target: 'prod', status: 'deploying', phase: 'deploying', pipeline_url: null,
  reason: null, updated_at: ago(0), pr_number: 849, started_at: ago(3 * MIN), ...over,
})

test('each active phase has a short human word', () => {
  expect(['queued', 'awaiting_approval', 'building', 'deploying', 'verifying'].map(phaseWord))
    .toEqual(['queued', 'awaiting approval', 'building', 'rolling out', 'verifying'])
  expect(phaseWord('weird_state')).toBe('weird state')
  const words = ['queued', 'building', 'deploying', 'verifying'].map(phase =>
    deployingNow([dep({ phase, status: phase === 'queued' ? 'queued' : 'deploying' })], NOW)[0]!.word)
  expect(words).toEqual(['queued', 'building', 'rolling out', 'verifying'])
})

test('a finished deploy is not active; a succeeded or failed one is a finished line', () => {
  expect(deployingNow([dep({ status: 'succeeded', phase: 'done', finished_at: ago(MIN) })], NOW)).toEqual([])
  expect(finishedNow([dep({ status: 'succeeded', phase: 'done', finished_at: ago(MIN) })], NOW))
    .toEqual([{ ok: true, text: 'swarm2-mcp #849 → prod ok 1m ago' }])
})

test('finished failed: a failed deploy reads failed, a cancelled one too', () => {
  expect(finishedNow([dep({ status: 'failed', phase: 'failed', finished_at: ago(2 * MIN) })], NOW))
    .toEqual([{ ok: false, text: 'swarm2-mcp #849 → prod failed 2m ago' }])
  expect(finishedNow([dep({ status: 'cancelled', phase: null, finished_at: ago(MIN) })], NOW)).toEqual([{ ok: false, text: 'swarm2-mcp #849 → prod failed 1m ago' }])
})

test('a finished line expires exactly ten minutes after it finished', () => {
  const at = (age: number) => finishedNow([dep({ status: 'succeeded', phase: 'done', finished_at: ago(age) })], NOW)
  expect(at(10 * MIN - 1)).toHaveLength(1)
  expect(at(10 * MIN)).toEqual([])
  expect(at(10 * MIN + 1)).toEqual([])
})

test('status text: the short repo name, elapsed time, and a count for the others', () => {
  expect(statusLineText([dep()], NOW)).toBe('deploying swarm2-mcp 3m')
  expect(statusLineText([dep(), dep({ deployment_id: 'd2', repo: 'acme/api', started_at: ago(40_000) })], NOW)).toBe('deploying swarm2-mcp 3m +1')
  expect(statusLineText([dep({ status: 'succeeded', phase: 'done', finished_at: ago(MIN) })], NOW)).toBeNull()
  expect(statusLineText([], NOW)).toBeNull()
  expect(statusLineText([dep({ status: 'awaiting_approval', phase: 'awaiting_approval' })], NOW)).toBeNull()
  expect(statusLineText([dep({ status: 'succeeded', phase: 'done', finished_at: ago(MIN) }), dep({ deployment_id: 'd2', repo: 'acme/api', phase: 'verifying', status: 'verifying', started_at: ago(5 * MIN) })], NOW))
    .toBe('deploying api 5m')
})

test('the active line shows the phase, elapsed time and typical duration when the feed sends one', () => {
  const [view] = deployingNow([dep({ typical_ms: 5 * MIN })], NOW)
  expect(deployingLine(view!)).toBe('swarm2-mcp #849 → prod rolling out 3m · typical 5m')
})

test('a missing typical duration or PR number shows without them', () => {
  const [view] = deployingNow([dep({ typical_ms: null, pr_number: undefined })], NOW)
  expect(view!.typical).toBeNull()
  expect(view!.pr_number).toBeNull()
  expect(deployingLine(view!)).toBe('swarm2-mcp → prod rolling out 3m')
  const [zero] = deployingNow([dep({ typical_ms: 0 })], NOW)
  expect(zero!.typical).toBeNull()
  const [untimed] = deployingNow([dep({ started_at: undefined, merged_at: undefined, updated_at: 'not a time' })], NOW)
  expect(untimed!.elapsed).toBe('')
  expect(deployingLine(untimed!)).toBe('swarm2-mcp #849 → prod rolling out')
})

test('the pane shows waiting for tests; only a real approval shows awaiting approval', () => {
  const [real] = deployingNow([dep({ status: 'awaiting_approval', phase: 'awaiting_approval' })], NOW)
  expect(real!.word).toBe('awaiting approval')
  const [ci] = deployingNow([dep({ status: 'awaiting_approval', phase: 'waiting_for_tests', reason: 'autopilot_awaiting_ci' })], NOW)
  expect(ci?.word).toBe('waiting for tests')
  expect(deployingLine(ci!)).toContain('waiting for tests')
})

test('a single-PR deploy without a train reads exactly as before', () => {
  const [view] = deployingNow([dep({ typical_ms: 5 * MIN })], NOW)
  expect(view!.train).toBeNull()
  expect(deployingLine(view!)).toBe('swarm2-mcp #849 → prod rolling out 3m · typical 5m')
})

test('a train deploy names its batch and members after the line', () => {
  const train = { batch_id_short: 'a1b2c3d4', members: [{ pr_number: 101, title: 'Fix login' }, { pr_number: 102, title: 'Add export' }] }
  const [view] = deployingNow([dep({ train, train_members: 2 })], NOW)
  expect(view!.train).toBe('train a1b2c3d4 · 2 PRs: #101 Fix login, #102 Add export')
  expect(deployingLine(view!)).toBe('swarm2-mcp #849 → prod rolling out 3m · train a1b2c3d4 · 2 PRs: #101 Fix login, #102 Add export')
})

test('a train with many PRs names three and counts the rest; long titles are cut', () => {
  const members = [
    { pr_number: 201, title: 'A title that runs well past the thirty character limit' },
    { pr_number: 202, title: '' },
    { pr_number: 203, title: 'Third' },
    { pr_number: 204, title: 'Fourth' },
    { pr_number: 205, title: 'Fifth' },
  ]
  const [view] = deployingNow([dep({ train: { batch_id_short: 'e5f6a7b8', members }, train_members: 7 })], NOW)
  expect(view!.train).toBe('train e5f6a7b8 · 7 PRs: #201 A title that runs well past t…, #202, #203 Third, +2 more')
  expect(deployingLine(view!)).toContain(' · train e5f6a7b8 · 7 PRs: ')
  const [one] = deployingNow([dep({ train: { batch_id_short: 'c9d0e1f2', members: [{ pr_number: 301, title: 'Solo' }] }, train_members: 1 })], NOW)
  expect(one!.train).toBe('train c9d0e1f2 · 1 PR: #301 Solo')
})
