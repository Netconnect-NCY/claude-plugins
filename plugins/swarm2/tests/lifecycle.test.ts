import { expect, test } from 'claude-code/testing'

import { deploySummaryText, inFlight, lifecycleLine, parseDeploy, parseLifecycle, parseRelease, progressBar, releaseLines, STAGES } from '../hooks/lifecycle'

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

test('the capacity deploy summary counts Autopilot CI waits as waiting for tests, apart from real approvals', () => {
  expect(deploySummaryText({ running: 0, awaiting_approval: 0, waiting_for_tests: 2, queued: 0 })).toBe('deploys: 2 waiting for tests')
  expect(deploySummaryText({ running: 1, awaiting_approval: 1, waiting_for_tests: 2, queued: 1 }))
    .toBe('deploys: 1 running · 1 awaiting approval · 2 waiting for tests · 1 queued')
  expect(deploySummaryText({ running: 0, awaiting_approval: 0, waiting_for_tests: 0, queued: 0 })).toBeNull()
})

test('a missing or malformed deploy count reads as 0 in the capacity summary', () => {
  expect(deploySummaryText({ running: 1, awaiting_approval: 1 })).toBe('deploys: 1 running · 1 awaiting approval')
  expect(deploySummaryText({ running: 0, awaiting_approval: 0, waiting_for_tests: 'x', queued: 0 })).toBeNull()
  expect(deploySummaryText({ running: 0, awaiting_approval: 0, waiting_for_tests: -1, queued: 0 })).toBeNull()
})

const A = 'a'.repeat(40), B = 'b'.repeat(40)
const deployWith = (release: Record<string, unknown> | undefined, over: Record<string, unknown> = {}) => ({ deploy: parseDeploy({ target: 'prod',
  status: 'succeeded', provider: 'bunnyshell', observed: false, started_at: null, finished_at: null, revision: A, reason: null, pipeline_url: null,
  approval_url: null, ...over, ...(release ? { release } : {}) }) })
const release = (over: Record<string, unknown>) => ({ intended_sha: A, observed_revision: null, observation: 'unavailable', observed_via: null,
  checked_at: ago(180), health: null, health_status: null, target: 'prod', provider: 'bunnyshell', drilldown_url: null, ...over })

test('release lines: exact, contained with proof, different, health-only, unknown, failed, older records and older servers', () => {
  expect(releaseLines(deployWith(release({ observed_revision: A, observation: 'exact', observed_via: 'bunnyshell', health: 'healthy', health_status: 200,
    drilldown_url: 'https://ci.example/p/1' })), NOW)).toEqual({
    release: '⎇ prod via Bunnyshell · intended aaaaaaa · observed aaaaaaa matches intended · via Bunnyshell pipeline · checked 3m ago',
    health: '♥ health: healthy (HTTP 200)', color: 'green', url: 'https://ci.example/p/1' })
  expect(releaseLines(deployWith(release({ observed_revision: B, observation: 'contained', observed_via: 'containment' })), NOW)!.release)
    .toContain('observed bbbbbbb later revision, contains the merge (recorded proof) · via containment check')
  const different = releaseLines(deployWith(release({ observed_revision: B, observation: 'different', observed_via: 'github_actions', provider: 'github_actions' })), NOW)!
  expect(different.release).toContain('⎇ prod via GitHub Actions · intended aaaaaaa · observed bbbbbbb different revision (containment not proven) · via GitHub Actions run')
  expect(different.color).toBe('red')
  // healthy without a revision identity is no verification
  const healthOnly = releaseLines(deployWith(release({ provider: 'external', health: 'healthy', health_status: 200 })), NOW)!
  expect(healthOnly.release).toBe('⎇ prod via external pipeline · intended aaaaaaa · observed unavailable · health observation only · checked 3m ago')
  expect(healthOnly.health).toBe('♥ health: healthy (HTTP 200)')
  expect(releaseLines(deployWith(release({ observation: 'unknown' })), NOW)!.release).toContain('observed unknown (provider outcome unconfirmed)')
  expect(releaseLines(deployWith(release({ observation: 'failed', health: 'unhealthy', health_status: 502 })), NOW)).toMatchObject({
    health: '♥ health: unhealthy (HTTP 502)', color: 'red' })
  expect(releaseLines(deployWith(release({ observation: 'unrecorded', checked_at: null })), NOW)!.release).toContain('observed unavailable (older record) · never checked')
  // an older server: the legacy revision, labelled unverified; nothing while deploying
  expect(releaseLines(deployWith(undefined), NOW)!.release).toBe('⎇ prod · revision aaaaaaa (older server: not verified)')
  expect(releaseLines(deployWith(undefined, { status: 'deploying' }), NOW)).toBeNull()
  expect(releaseLines({}, NOW)).toBeNull()
})

test('parseRelease: an exact claim without an observed revision is not trusted; bad fields drop', () => {
  expect(parseRelease(release({ observation: 'exact', observed_revision: null, observed_via: 'bunnyshell' }))).toMatchObject({ observation: 'unavailable', observed_via: null })
  expect(parseRelease(release({ intended_sha: 'nope', health: 'great', health_status: 42, drilldown_url: 'javascript:x', provider: 'ftp' })))
    .toMatchObject({ intended_sha: null, health: null, health_status: null, drilldown_url: null, provider: 'bunnyshell' })
  for (const v of [undefined, null, {}, release({ observation: 'verified' }), release({ target: 'staging' })]) expect(parseRelease(v)).toBeUndefined()
})

test('an older release superseded by an external health-only observation (HTTP 200, expected SHA) reads unavailable, never verified or contained', () => {
  const r = deployWith(release({ observed_revision: null, observation: 'unavailable', observed_via: null, health: 'healthy', health_status: 200 }),
    { status: 'superseded', reason: 'superseded_by_external_observation' })
  const lines = releaseLines(r, NOW)!
  expect(lines.release).toBe('⎇ prod via Bunnyshell · intended aaaaaaa · observed unavailable · checked 3m ago')
  expect(lines.color).toBe('yellow')
  expect(`${lines.release} ${lines.health}`).not.toMatch(/contain|verified|matches|bbbbbbb/)
  // even a server wrongly claiming containment without an observed revision is not trusted
  expect(releaseLines(deployWith(release({ observation: 'contained', observed_via: 'containment', health: 'healthy', health_status: 200 }),
    { status: 'superseded' }), NOW)!.release).toContain('observed unavailable')
  const detail = 'replaced on prod by a later external deploy observed only by its health check; observed revision unavailable (association unavailable)'
  expect(line('deployed', detail, 30)?.text).toContain('association unavailable')
})

test('receipt-consistent lifecycle text: external HTTP-only and unknown read unconfirmed next to their release lines; exact reads observed', () => {
  const ext = 'external deploy of prod reported healthy; runtime revision unavailable (production unconfirmed)'
  expect(line('deployed', ext, 30).text).toContain(ext)
  const healthOnly = releaseLines(deployWith(release({ provider: 'external', health: 'healthy', health_status: 200 }), { observed: true, provider: 'external' }), NOW)!
  expect(healthOnly.release).toContain('observed unavailable')
  expect(healthOnly.color).not.toBe('green')
  const unknown = 'deploy to prod: outcome unknown (the pipeline result could not be confirmed); runtime revision unavailable, production unconfirmed'
  expect(line('needs_attention', unknown, 30).text).toContain('production unconfirmed')
  expect(releaseLines(deployWith(release({ observation: 'unknown' }), { status: 'outcome_unknown' }), NOW)!.color).toBe('red')
  expect(line('deployed', 'deployed to prod via Bunnyshell, revision aaaaaaa', 30).text).toContain('revision aaaaaaa')
  expect(releaseLines(deployWith(release({ observed_revision: A, observation: 'exact', observed_via: 'bunnyshell' })), NOW)!.color).toBe('green')
})

test('an unknown deployment followed by a later success without an observed revision reads unavailable and unconfirmed, never healthy at a sha', () => {
  const detail = 'deploy to prod: outcome unknown; a later deploy reported success, runtime revision unavailable (production unconfirmed)'
  const text = line('deployed', detail, 30).text
  expect(text).toContain('runtime revision unavailable')
  expect(text).toContain('production unconfirmed')
  expect(text).not.toMatch(/healthy at/)
  const lines = releaseLines(deployWith(release({ observation: 'unavailable', health: 'healthy', health_status: 200 }), { status: 'succeeded' }), NOW)!
  expect(lines.release).toContain('observed unavailable')
  expect(`${lines.release} ${lines.health}`).not.toMatch(/healthy at/)
  expect(lines.color).not.toBe('green')
})
