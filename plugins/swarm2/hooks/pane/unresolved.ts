// Reads the control feed's optional `unresolved` summary. An older server omits it; a malformed value means "not reported" as a whole,
// never a zero or a half-true number.
import type { Unresolved, UnresolvedSubject } from '../../types'
import { isCount } from './execution'

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/
const CODE = /^[a-z][a-z0-9_]{0,39}$/
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= 300 && !CONTROL.test(v)
const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))

/** null: none; undefined: malformed. */
function subject(v: unknown): UnresolvedSubject | null | undefined {
  if (v === null) return null
  if (!isObj(v) || (v.kind !== 'attention' && v.kind !== 'change' && v.kind !== 'plan')) return undefined
  if (!isText(v.id) || !isText(v.project_id) || !isText(v.repo) || typeof v.state !== 'string' || !CODE.test(v.state) || !isTime(v.since)) return undefined
  return { kind: v.kind, id: v.id, project_id: v.project_id, repo: v.repo, state: v.state, since: v.since }
}

export function parseUnresolved(v: unknown): Unresolved | undefined {
  if (!isObj(v) || !isObj(v.by_age) || !Array.isArray(v.by_project)) return undefined
  const { total, needs_evidence_check, raw_attention, more_projects, as_of, partial, url } = v
  if (!isCount(total) || !isCount(needs_evidence_check) || !isCount(raw_attention) || !isCount(more_projects)) return undefined
  const { under_24h, '1_to_7d': week, '7_to_30d': month, over_30d } = v.by_age
  if (!isCount(under_24h) || !isCount(week) || !isCount(month) || !isCount(over_30d)) return undefined
  if (!isTime(as_of) || typeof partial !== 'boolean' || typeof url !== 'string' || url.length > 2048 || !/^https?:\/\/[^\s]+$/.test(url) || CONTROL.test(url)) return undefined
  const oldest = subject(v.oldest_actionable), newest = subject(v.newest_actionable)
  if (oldest === undefined || newest === undefined) return undefined
  const by_project: Unresolved['by_project'] = []
  for (const p of v.by_project as unknown[]) {
    if (!isObj(p) || !isText(p.project_id) || !isText(p.repo) || !isCount(p.total) || !isCount(p.raw_attention)) return undefined
    by_project.push({ project_id: p.project_id, repo: p.repo, total: p.total, raw_attention: p.raw_attention })
  }
  return { total, needs_evidence_check, raw_attention, by_age: { under_24h, '1_to_7d': week, '7_to_30d': month, over_30d }, by_project,
    more_projects, oldest_actionable: oldest, newest_actionable: newest, as_of, partial, url }
}
