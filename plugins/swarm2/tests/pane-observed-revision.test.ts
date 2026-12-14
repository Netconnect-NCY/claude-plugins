import { expect, test } from 'claude-code/testing'
import { flat } from '../hooks/pane/line'
import { releaseBlock } from '../hooks/pane/sections/runs'
import { parseDeploy } from '../hooks/lifecycle'
import { NOW, run } from './support/pane-fixtures'

const A = 'a'.repeat(40), B = 'b'.repeat(40)
const release = (over: Record<string, unknown>) => ({ intended_sha: A, observed_revision: null, observation: 'unavailable', observed_via: null,
  checked_at: new Date(NOW - 180_000).toISOString(), health: null, health_status: null, target: 'prod', provider: 'external', drilldown_url: null, ...over })
/** The delivery lines of a merged run whose prod deploy carries this release observation. */
const lines = (rel: Record<string, unknown>, over: Record<string, unknown> = {}) => {
  const deploy = parseDeploy({ target: 'prod', status: 'succeeded', provider: 'external', observed: true, started_at: null, finished_at: null,
    revision: A, reason: null, pipeline_url: null, approval_url: null, release: rel, ...over })
  return releaseBlock(run(1, { status: 'succeeded', deploy }), NOW).map(flat)
}

test('an exact observation shows "observed <sha7> · exact" and "health: ok"', () => {
  const [release1, health] = lines(release({ observed_revision: A, observation: 'exact', observed_via: 'live_state', health: 'healthy', health_status: 200 }))
  expect(release1).toContain('observed aaaaaaa · exact')
  expect(release1).not.toContain('unavailable')
  expect(health).toContain('health: ok')
})

test('an earlier merge a later deploy observed a containing revision of shows "observed <sha7> · contained"', () => {
  const [release1, health] = lines(release({ observed_revision: B, observation: 'contained', observed_via: 'containment', health: 'healthy', health_status: 200 }),
    { status: 'superseded' })
  expect(release1).toContain('intended aaaaaaa · observed bbbbbbb · contained')
  expect(release1).not.toContain('unavailable')
  expect(health).toContain('health: ok')
})

test('unavailable only when no SHA was reported: no "no record" for a recorded healthy check, no claim without a revision', () => {
  const [release1, health] = lines(release({ health: 'healthy', health_status: 200 }))
  expect(release1).toContain('observed unavailable')
  expect(release1).not.toMatch(/exact|contained/)
  expect(health).toContain('health: ok')
  // a server wrongly claiming exact/contained without a revision is not trusted
  expect(lines(release({ observation: 'contained', observed_via: 'containment' }))[0]).toContain('observed unavailable')
  // no health record at all still reads so
  expect(lines(release({}))[1]).toContain('health: no record')
})
