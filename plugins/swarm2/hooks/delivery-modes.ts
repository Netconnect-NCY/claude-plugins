import type { PathConflictMode, ProjectRow, QueueEntry } from '../types'

const conflictWord = (m: PathConflictMode): string => (m === 'parallel_rebase' ? 'parallel' : m)

/** The repo row's delivery-modes suffix, e.g. 'conflicts parallel · train 5/10m · CI verifier'. Each part is omitted when its
 * field is absent, so an older server renders exactly as before (null when nothing is known). */
export function deliveryModesLabel(
  p: Pick<ProjectRow, 'path_conflict_mode' | 'merge_mode' | 'train_batch_max' | 'train_max_wait_minutes' | 'ci_source'>,
): string | null {
  const parts: string[] = []
  if (p.path_conflict_mode) parts.push(`conflicts ${conflictWord(p.path_conflict_mode)}`)
  if (p.merge_mode === 'per_pr') parts.push('per PR')
  else if (p.merge_mode === 'train') {
    const batch = p.train_batch_max != null ? `${p.train_batch_max}` : ''
    const wait = p.train_max_wait_minutes != null ? `${p.train_max_wait_minutes}m` : ''
    parts.push(batch || wait ? `train ${batch || '?'}/${wait || '?'}` : 'train')
  }
  if (p.ci_source) parts.push(`CI ${p.ci_source}`)
  return parts.length ? parts.join(' · ') : null
}

/** Appended to a queue row's 'waits for run <id> · **' text: '(auto mode: ** blocks)'; '' when the server sends no mode. */
export const blockerModeSuffix = (q: Pick<QueueEntry, 'blocker_conflict_mode'>): string =>
  q.blocker_conflict_mode ? ` (${conflictWord(q.blocker_conflict_mode)} mode: ** blocks)` : ''
