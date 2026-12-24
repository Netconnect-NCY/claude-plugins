// The layout. In full mode every section is drawn whole, most important first, the footer last. The compact (budgeted) layout: the pane's body is `rows` rows tall. The header, the pinned DEPLOYING NOW lines,
// NEEDS YOU and the pinned footer take what they need (NEEDS YOU is never cut); the sections share the rest by priority, each cut with "+N more" when it gets less than it wants.
import { footer } from './footer'
import { header } from './header'
import type { PaneInput } from './input'
import { blank, fitSpans, rowsOf, type Line } from './line'
import { moreText } from './format'
import { aiSupervisor, orchestrator } from './sections/agents'
import { accounts } from './sections/accounts'
import { ci } from './sections/ci'
import { cluster } from './sections/cluster'
import { conductor } from './sections/conductor'
import { deployingPinned } from './sections/deploying'
import { needsYou } from './sections/needs-you'
import { capacity, messages, others, speed } from './sections/more'
import { plans } from './sections/plans'
import { queue } from './sections/queue'
import { runs } from './sections/runs'
import { ship } from './sections/ship'
import { team } from './sections/team'
import { unresolved, unresolvedHeaderText } from './sections/unresolved'

export type Section = (d: PaneInput, rows: number) => Line[]

/** The sections under NEEDS YOU in the order they are drawn; `priority` is who is served first when rows are short (0 first). */
export const SECTIONS: readonly { id: string; priority: number; build: Section }[] = [
  { id: 'accounts', priority: 1, build: accounts },
  { id: 'runs', priority: 0, build: runs },
  { id: 'unresolved', priority: 2, build: unresolved },
  { id: 'team', priority: 2, build: team },
  { id: 'plans', priority: 2, build: plans },
  { id: 'orchestrator', priority: 3, build: orchestrator },
  { id: 'ai-supervisor', priority: 3, build: aiSupervisor },
  { id: 'queue', priority: 2, build: queue },
  { id: 'others', priority: 5, build: others },
  { id: 'ship', priority: 3, build: ship },
  // advisory and small: served after runs, accounts, unresolved, team, plans, queue and ship
  { id: 'conductor', priority: 4, build: conductor },
  { id: 'ci', priority: 4, build: ci },
  { id: 'cluster', priority: 4, build: cluster },
  { id: 'speed', priority: 6, build: speed },
  { id: 'messages', priority: 7, build: messages },
  { id: 'capacity', priority: 8, build: capacity },
]

/** The most rows a section is cut down to before it is left out altogether: its heading, an entry and "+N more". */
export const MIN_SECTION_ROWS = 3
/** From this many rows on, a blank row separates the sections. */
export const GAP_FROM_ROWS = 40

const cost = (lines: readonly Line[], cols: number) => lines.reduce((n, l) => n + rowsOf(l, cols), 0)

/** The pane's lines for the body: header, the pinned deploys, NEEDS YOU, the sections within the remaining budget, the footer. */
export function layoutPane(d: PaneInput): Line[] {
  const gap = d.rows >= GAP_FROM_ROWS ? 1 : 0
  const head = header(d)
  const pinned = deployingPinned(d)
  const needs = needsYou(d)
  const foot = footer(d)
  if (d.mode === 'full') {
    const body: Line[] = [...head, ...pinned, ...needs]
    for (const s of [...SECTIONS].sort((a, b) => a.priority - b.priority)) {
      const lines = s.build(d, Infinity)
      if (lines.length === 0) continue
      if (gap) body.push(blank())
      body.push(...lines)
    }
    body.push({ spans: [], button: { toggle: { kind: 'mode' }, at: 0, dim: true, label: [{ text: '▴ fit to pane', dim: true }] } })
    body.push(...foot)
    return body.map(l => fitSpans(l, d.cols))
  }
  const natural = SECTIONS.map(s => s.build(d, Infinity))
  const wanted = natural.map(lines => cost(lines, d.cols))
  const fixed = cost(head, d.cols) + cost(pinned, d.cols) + cost(needs, d.cols) + cost(foot, d.cols)
  const total = fixed + wanted.reduce((n, w) => n + w, 0) + gap * natural.filter(l => l.length > 0).length
  const grants = wanted.slice()
  const omittedIds: string[] = []
  if (total > d.rows) {
    let left = d.rows - fixed
    grants.fill(0)
    const order = SECTIONS.map((s, i) => ({ i, priority: s.priority })).sort((a, b) => a.priority - b.priority).map(x => x.i)
    // first every section its minimum, most important first; then what is left, in the same order
    for (const i of order) {
      const want = Math.min(wanted[i]!, MIN_SECTION_ROWS)
      if (want === 0) continue
      if (left >= want + gap) { grants[i] = want; left -= want + gap } else omittedIds.push(SECTIONS[i]!.id)
    }
    if (omittedIds.length > 0) left -= 1
    for (const i of order) {
      if (grants[i]! === 0) continue
      const add = Math.max(0, Math.min(wanted[i]! - grants[i]!, left))
      grants[i] = grants[i]! + add
      left -= add
    }
  }
  // the number of unresolved subjects is never lost: without room for its section the header says it (still one row)
  const shownHead = omittedIds.includes('unresolved') ? header(d, unresolvedHeaderText(d)) : head
  const body: Line[] = [...shownHead, ...pinned, ...needs]
  SECTIONS.forEach((s, i) => {
    if (grants[i]! === 0 && wanted[i]! > 0) return
    const lines = grants[i]! === wanted[i]! ? natural[i]! : s.build(d, grants[i]!)
    if (lines.length === 0) return
    if (gap) body.push(blank())
    body.push(...lines)
  })
  const omitted = omittedIds.length
  if (omitted > 0) {
    const spans = [{ text: `${moreText(omitted)} section${omitted === 1 ? '' : 's'}: ${omittedIds.join(', ')}  `, dim: true }]
    body.push({ spans, button: { toggle: { kind: 'mode' }, at: spans.length, dim: true, label: [{ text: '▾ show all', dim: true }] } })
  }
  body.push(...foot)
  return body.map(l => fitSpans(l, d.cols))
}
