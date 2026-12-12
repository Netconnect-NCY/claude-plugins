export type PaneMode = 'full' | 'compact'

// The pane opens in full mode until someone picks compact; the choice is remembered.
export const DEFAULT_PANE_MODE: PaneMode = 'full'

export type PaneCommand = { kind: 'open' } | { kind: 'set'; mode: PaneMode } | { kind: 'usage' }

/** Parses the argument of /swarm2: nothing opens the pane, "full" or "compact" also sets the mode. */
export function parsePaneCommand(args: string): PaneCommand {
  const a = args.trim().toLowerCase()
  if (a === '') return { kind: 'open' }
  if (a === 'full' || a === 'compact') return { kind: 'set', mode: a }
  return { kind: 'usage' }
}

export function asPaneMode(v: unknown): PaneMode {
  return v === 'full' || v === 'compact' ? v : DEFAULT_PANE_MODE
}
