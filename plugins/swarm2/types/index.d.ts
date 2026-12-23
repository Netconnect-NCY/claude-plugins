// Build/test entry: the public contract (plugin.d.ts, the file .claude-plugin/plugin.json names), self-contained:
// no external type references or ambient globals, which the host refuses in a contract. Tests reach host timers through globalThis.
export * from './plugin'

/** Optional badge fields of a run or queue entry (docs/CONTROL_FEED.md "Badges"): an older server omits them, and the pane ignores a
 * malformed value. max_attempts is only sent on runs. */
export interface TaskBadges {
  priority?: 'urgent'
  restarted?: true
  max_attempts?: number
}

/** The optional train-detail field naming the PR of an urgent merge hold that keeps the train waiting; the server does not send it yet. */
export interface TrainUrgentHold {
  urgent_hold_pr?: number
}
