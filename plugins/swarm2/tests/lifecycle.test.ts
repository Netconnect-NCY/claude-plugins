import { expect, test } from 'claude-code/testing'

import { deploySummaryText, inFlight, lifecycleLine, parseDeploy, parseLifecycle, progressBar, STAGES } from '../hooks/lifecycle'

const NOW = Date.parse('2026-11-29T12:00:00.000Z')
const ago = (s: number) => new Date(NOW - s * 1000).toISOString()
const life = (stage: string, detail: string, since: string | null, next?: string) => ({ lifecycle: { stage, detail, since, ...(next ? { next } : {}) } as never })
const line = (stage: string, detail: string, sinceS: number | null = 60, next?: string) =>
  lifecycleLine(life(stage, detail, sinceS === null ? null : ago(sinceS), next), NOW)

test('one primary line per stage: icon, label, progress, detail and elapsed; next on its own', () => {
  expect(line('waiting_for_paths', 'waiting for paths held by run 4dfe12ab (src/billing/**)', 200, 'starts when run 4dfe12ab releases its paths'))
    .toEqual({ text: '⧗ waiting for paths · waiting for paths held by run 4dfe12ab (src/billing/**) · 3m20s', color: 'yellow',
      next: 'starts when run 4dfe12ab releases its paths' })
  expect(line('starting', 'attempt 1/3: scheduling the worker pod', 15)?.text).toBe('◌ starting ▰▱▱▱▱▱▱▱ · attempt 1/3: scheduling the worker pod · 15s')
  expect(line('coding', 'claude-sonnet-4-5, attempt 2/3, 3 workers', 252)).toEqual({ text: '⚙ coding ▰▰▱▱▱▱▱▱ · claude-sonnet-4-5, attempt 2/3, 3 workers · 4m12s',
    color: 'magenta', next: null })
  expect(line('verifying', 'full suite on 8 shards: 5/7 shard pods done (attempt 1/3)', 100)?.text)
    .toBe('◎ verifying ▰▰▰▱▱▱▱▱ · full suite on 8 shards: 5/7 shard pods done (attempt 1/3) · 1m40s')
  expect(line('ci', 'CI full suite 5/8 shards running on verifier pods', 100, 'merges automatically when it passes'))
    .toEqual({ text: '⛭ CI ▰▰▰▰▰▱▱▱ · CI full suite 5/8 shards running on verifier pods · 1m40s', color: 'cyan', next: 'merges automatically when it passes' })
  expect(line('in_train', 'in batch #77: running the full suite on the batch (1/3 shards)', 30)?.text)
    .toBe('⇶ in merge train ▰▰▰▰▰▱▱▱ · in batch #77: running the full suite on the batch (1/3 shards) · 30s')
  expect(line('merged', 'merged 1a2b3c4', 3600, 'auto-deploy to dev after merge')?.text).toBe('✓ merged ▰▰▰▰▰▰▱▱ · merged 1a2b3c4 · 1h00')
  expect(line('deploy_awaiting_approval', 'deploy to prod via Bunnyshell waits for a project owner\'s approval', 600,
    'awaiting owner approval: https://swarm2.example/me/projects/p/deploy')).toEqual({
    text: '⏸ deploy awaiting approval ▰▰▰▰▰▰▰▱ · deploy to prod via Bunnyshell waits for a project owner\'s approval · 10m', color: 'yellow',
    next: 'awaiting owner approval: https://swarm2.example/me/projects/p/deploy' })
  expect(line('deploying', 'deploy to prod via Bunnyshell, pipeline running', 120)?.text)
    .toBe('⇡ deploying ▰▰▰▰▰▰▰▱ · deploy to prod via Bunnyshell, pipeline running · 2m')
  expect(line('deploy_verifying', 'deploy to prod via Bunnyshell: health check 2/5, last HTTP 502', 75)?.text)
    .toBe('♥ health check ▰▰▰▰▰▰▰▱ · deploy to prod via Bunnyshell: health check 2/5, last HTTP 502 · 1m15s')
  expect(line('deployed', 'deployed to prod via Bunnyshell, revision 1a2b3c4', 30)).toEqual({
    text: '✔ deployed ▰▰▰▰▰▰▰▰ · deployed to prod via Bunnyshell, revision 1a2b3c4 · 30s', color: 'green', next: null })
  expect(line('failed', 'deploy to prod failed: health_check_failed (merged 1a2b3c4)', 5)?.color).toBe('red')
  expect(line('needs_attention', 'merge blocked: merge_mismatch', null)?.text).toBe('! needs attention · merge blocked: merge_mismatch')
  expect(line('cancelled', 'cancelled', 5)?.color).toBeUndefined()
})

test('every stage has a look; progress grows along the path and is empty for waits and failures', () => {
  for (const stage of STAGES) expect(line(stage, 'x')).not.toBeNull()
  expect(progressBar('queued')).toBe('')
  expect(progressBar('needs_attention')).toBe('')
  expect(progressBar('merging').length).toBe(8)
  expect(progressBar('deploying').split('▰').length).toBeGreaterThan(progressBar('merging').split('▰').length)
})

test('in flight: a finished run whose PR, CI, train, merge or deploy still moves, or that needs attention; not merged, deployed or failed', () => {
  for (const stage of ['publishing', 'ci', 'in_train', 'merging', 'deploy_queued', 'deploy_awaiting_approval', 'deploying', 'deploy_verifying', 'needs_attention']) {
    expect(inFlight(life(stage, 'x', null))).toBe(true)
  }
  for (const stage of ['merged', 'deployed', 'finished', 'failed', 'cancelled']) expect(inFlight(life(stage, 'x', null))).toBe(false)
  expect(inFlight({ lifecycle: undefined })).toBe(false)
})

test('malformed or older-server values are dropped, never thrown; text is one line and bounded', () => {
  for (const value of [undefined, null, 1, 'x', [], {}, { stage: 'compiling', detail: 'x' }, { stage: 'coding' }, { stage: 'coding', detail: '' }]) {
    expect(parseLifecycle(value)).toBeUndefined()
    expect(lifecycleLine({ lifecycle: value as never })).toBeNull()
  }
  expect(parseLifecycle({ stage: 'coding', detail: `a\nb${'x'.repeat(400)}`, since: 'yesterday', next: '' }))
    .toEqual({ stage: 'coding', detail: `a b${'x'.repeat(297)}`, since: null })
  for (const value of [undefined, null, {}, { target: 'staging', status: 'deploying' }, { target: 'prod', status: 'warp' }]) expect(parseDeploy(value)).toBeUndefined()
  expect(parseDeploy({ target: 'prod', status: 'deploying', provider: 'ftp', revision: 'nope', pipeline_url: 'javascript:alert(1)', approval_url: null }))
    .toEqual({ target: 'prod', status: 'deploying', provider: 'bunnyshell', observed: false, started_at: null, finished_at: null, revision: null, reason: null,
      pipeline_url: null, approval_url: null })
})

test('the capacity deploy summary: running, awaiting approval and queued; nothing when none or an older server', () => {
  expect(deploySummaryText({ running: 1, awaiting_approval: 2, queued: 1 })).toBe('deploys: 1 running · 2 awaiting approval · 1 queued')
  expect(deploySummaryText({ running: 0, awaiting_approval: 1, queued: 0 })).toBe('deploys: 1 awaiting approval')
  expect(deploySummaryText({ running: 0, awaiting_approval: 0, queued: 0 })).toBeNull()
  expect(deploySummaryText(undefined)).toBeNull()
  expect(deploySummaryText({ running: -3, awaiting_approval: 'x' })).toBeNull()
})
