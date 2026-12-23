// TEAM: the other members of the viewer's owned projects, one line each. The feed's optional `team` is untrusted: an older server and
// a viewer who is not an owner send none, and a malformed or future-dated person is dropped alone.
import { moreText } from '../format'
import { STATES } from '../legend'
import { heading, span, within, type Line } from '../line'
import type { PaneInput } from '../input'

export interface TeamMember { name: string; running: number; waiting: number; projects: string[]; more: number; last: number | null }

const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
/** Clock skew allowed before a time counts as future-dated. */
const SKEW_MS = 60_000

/** The valid people of the feed's `team`, in the server's order; [] for a missing or malformed field. */
export function teamMembers(feed: unknown, now: number): { people: TeamMember[]; more: number } {
  const team = (feed as { team?: unknown } | null)?.team as { people?: unknown; more_people?: unknown } | undefined
  if (!team || typeof team !== 'object' || !Array.isArray(team.people)) return { people: [], more: 0 }
  const people: TeamMember[] = []
  for (const raw of team.people as unknown[]) {
    const p = raw as Record<string, unknown> | null
    if (!p || typeof p !== 'object') continue
    const projects = p.projects
    if (typeof p.name !== 'string' || p.name.trim() === '' || !count(p.running) || !count(p.waiting)) continue
    if (!Array.isArray(projects) || !projects.every(x => typeof x === 'string')) continue
    if (p.more_projects !== undefined && !count(p.more_projects)) continue
    let last: number | null = null
    if (p.last_active_at !== null && p.last_active_at !== undefined) {
      last = typeof p.last_active_at === 'string' ? Date.parse(p.last_active_at) : NaN
      if (!Number.isFinite(last) || last > now + SKEW_MS) continue
    }
    people.push({ name: p.name, running: p.running, waiting: p.waiting, projects: projects as string[], more: (p.more_projects as number | undefined) ?? 0, last })
  }
  return { people, more: count(team.more_people) ? team.more_people : 0 }
}

/** The names shown in TEAM, lower-cased, so OTHERS can leave them out. */
export const teamNames = (feed: unknown, now: number): Set<string> => new Set(teamMembers(feed, now).people.map(p => p.name.trim().toLowerCase()))

/** "active 5 min ago", "active 3 h ago", "active 12 days ago" or "no activity recorded". */
export function activeText(last: number | null, now: number): string {
  if (last === null) return 'no activity recorded'
  const min = Math.max(0, Math.floor((now - last) / 60_000))
  if (min < 60) return `active ${min} min ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `active ${h} h ago`
  const days = Math.floor(h / 24)
  return `active ${days} day${days === 1 ? '' : 's'} ago`
}

export function team(d: PaneInput, rows = Infinity): Line[] {
  const { people, more } = teamMembers(d.feed, d.now)
  if (people.length === 0) return []
  const working = people.filter(p => p.running > 0).length
  const entries = people.map((p): Line[] => {
    const state: Line['spans'] = []
    if (p.running > 0) state.push(span(d.spin, { color: STATES.working.tone }), span(` ${p.running} running`))
    if (p.waiting > 0) {
      if (state.length > 0) state.push(span(', '))
      state.push(span(STATES.waiting.glyph, { color: STATES.waiting.tone }), span(` ${p.waiting} waiting`))
    }
    if (state.length === 0) state.push(span(`${STATES.idle.glyph} idle`, { dim: true }))
    const repos = p.projects.join(', ') + (p.more > 0 ? `${p.projects.length ? ' ' : ''}${moreText(p.more)}` : '')
    return [{ spans: [span(`${p.name}  `), ...state, ...(repos ? [span(` · ${repos}`, { dim: true })] : []), span(` · ${activeText(p.last, d.now)}`, { dim: true })] }]
  })
  return [heading('TEAM', ` ${working} working of ${people.length + more}`), ...within(entries, rows - 1, d.cols, more)]
}
