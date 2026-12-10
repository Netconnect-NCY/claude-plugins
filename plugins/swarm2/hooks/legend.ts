/** What the pane's colours and symbols mean: one table shared by the pane (accountColor, usage windows) and its folded legend. */

/** Usage window share (percent used) at which the window text and the account dot turn yellow. */
export const USAGE_WARN_PCT = 80
/** Usage window share (percent used) at which the window text turns red. */
export const USAGE_CRITICAL_PCT = 90

export interface LegendEntry {
  readonly topic: string
  readonly meaning: string
}

export const LEGEND: readonly LegendEntry[] = [
  { topic: 'account ●', meaning: `green healthy · yellow cooling/degraded/usage ≥${USAGE_WARN_PCT}% · red exhausted/invalid (re-link) · plain unknown` },
  { topic: 'usage', meaning: `blue time to reset · yellow ≥${USAGE_WARN_PCT}% · red ≥${USAGE_CRITICAL_PCT}% · green ✓ just reset` },
  { topic: 'work', meaning: 'magenta spinner or ⚙×N running · ⏸ waiting for AI quota' },
  { topic: 'runs/CI/delivery', meaning: 'green succeeded · red failed/blocked · yellow queued/waiting · magenta running' },
  { topic: 'cyan', meaning: "headings, or 'started next to another run'" },
  { topic: 'env badge', meaning: 'PROD default · DEV green · others yellow' },
]

export const LEGEND_FOLDED = '? legend'
const MAX_LINES = 8

/** The legend as text lines: the one folded line, or the header plus one line per entry (never more than 8). */
export function legendLines(expanded: boolean): string[] {
  if (!expanded) return [LEGEND_FOLDED]
  return ['? legend (press to fold)', ...LEGEND.map(e => `  ${e.topic}: ${e.meaning}`)].slice(0, MAX_LINES)
}
