// Whether the pane animates: only while something it draws with the spinner is proven to be working. Queued, waiting and unreported
// runs do not animate; the poll loop refreshes the pane without the animation.
import type { Feed } from '../../types'
import { parseCiOverview } from '../ci-overview'
import { moving } from '../delivery'
import { feedActivity } from './execution'
import { agentView } from './sections/agents'
import { teamMembers } from './sections/team'

export function animates(f: Feed, now: number): boolean {
  return feedActivity(f).executing > 0 || f.accounts.some(a => a.in_use > 0) || f.deployments.some(moving)
    || (parseCiOverview(f.ci_overview)?.verifier.jobs ?? []).some(j => j.state === 'running')
    || teamMembers(f, now).people.some(p => p.running > 0)
    || (f.projects ?? []).some(p => {
      const agents = (p as { agents?: unknown } | null)?.agents
      return Array.isArray(agents) && agents.some(a => agentView(a, now)?.state === 'working')
    })
}
