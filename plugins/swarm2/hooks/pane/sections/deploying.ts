// DEPLOYING NOW: the deploys still moving and those that finished in the last ten minutes, pinned at the top of the pane. Pinned
// means the budget never cuts it: at most a few lines, the rest closed by "+N more".
import { deployingLine, deployingNow, finishedNow } from '../../deploying'
import { heading, moreLine, span, type Line } from '../line'
import type { PaneInput } from '../input'

/** Moving deploys and finished ones the pinned block shows; any more are counted in "+N more". */
export const PINNED_ACTIVE = 2
export const PINNED_FINISHED = 2

/** The pinned lines: a heading over the moving deploys (else over the recent finished ones), then the lines; nothing when there are none. */
export function deployingPinned(d: PaneInput): Line[] {
  const active = deployingNow(d.feed.deployments, d.now)
  const finished = finishedNow(d.feed.deployments, d.now)
  if (active.length === 0 && finished.length === 0) return []
  const shownActive = active.slice(0, PINNED_ACTIVE)
  const shownFinished = finished.slice(0, PINNED_FINISHED)
  const hidden = active.length - shownActive.length + finished.length - shownFinished.length
  return [
    heading(active.length > 0 ? 'DEPLOYING NOW' : 'RECENTLY DEPLOYED'),
    ...shownActive.map(v => ({ spans: [span(deployingLine(v), { color: 'yellow' as const })] })),
    ...shownFinished.map(f => ({ spans: [span(f.text, { color: f.ok ? 'green' as const : 'red' as const })] })),
    ...(hidden > 0 ? [moreLine(hidden)] : []),
  ]
}
