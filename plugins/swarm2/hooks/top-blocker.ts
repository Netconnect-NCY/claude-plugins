// The single highest-priority actionable blocker (the control feed's durable_attention.top_blocker, docs/CONTROL_FEED.md), shown
// at the top of the pane: reason, age, responsible role and the one next action the server authorized for this viewer.
// Parsed again here: an older server sends nothing, and anything malformed reads as no blocker.

export type TopBlocker = {
  id: string; kind: string; repo: string; reason: string | null; since: string; age_seconds: number
  responsible_role: string; action: { label: string; url: string }
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max

export function parseTopBlocker(durable: unknown): TopBlocker | null {
  const b = (durable as { top_blocker?: unknown } | null | undefined)?.top_blocker as Record<string, unknown> | null | undefined
  if (!b || typeof b !== 'object') return null
  const action = b.action as Record<string, unknown> | null | undefined
  if (!str(b.id, 64) || !str(b.kind, 20) || !str(b.repo, 200) || !str(b.since, 40) || Number.isNaN(Date.parse(b.since))) return null
  if (!action || !str(action.label, 40) || !str(action.url, 2048) || !/^https?:\/\//.test(action.url)) return null
  const age = typeof b.age_seconds === 'number' && Number.isFinite(b.age_seconds) && b.age_seconds >= 0 ? Math.floor(b.age_seconds) : 0
  return {
    id: b.id, kind: b.kind, repo: b.repo, reason: str(b.reason, 300) ? b.reason : null, since: b.since, age_seconds: age,
    responsible_role: str(b.responsible_role, 40) ? b.responsible_role : 'unknown', action: { label: action.label, url: action.url },
  }
}

/** Age from `since` at `now` (the server's age_seconds was taken when the feed was built). */
export function blockerAge(b: TopBlocker, now: number): string {
  const s = Math.max(0, Math.floor((now - Date.parse(b.since)) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`
}

/** The two pane lines: what blocks and where, then who acts and the authorized next action. */
export function topBlockerLines(b: TopBlocker, now: number): [string, string] {
  return [
    `${b.repo} · ${b.kind.replace(/_/g, ' ')} · ${blockerAge(b, now)} — ${b.reason ?? 'reason withheld'}`,
    `responsible: ${b.responsible_role} · ${b.action.label}: ${b.action.url}`,
  ]
}
