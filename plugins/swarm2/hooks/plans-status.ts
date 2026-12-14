// The status line's planning count: how many plans the planners are still working on.
import type { PlanTask } from '../types'

/** "K planning" for the status line, or null when no task is in planning (or the feed has no tasks). */
export function planningPart(tasks: readonly Pick<PlanTask, 'state'>[] | undefined): string | null {
  const planning = (tasks ?? []).filter(t => t.state === 'planning').length
  return planning ? `${planning} planning` : null
}
