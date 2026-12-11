import type { Account, ConflictRisk, Run, UsageWindow, WaitingForPaths } from '../../types'
import { TERMINAL } from '../toasts'
import { USAGE_WARN_PCT, stateOf } from './legend'
import type { Tone } from './legend'
import { formatDuration } from './format'

// Small text helpers shared by the pane's sections (and re-exported by register.tsx where tests import them).

const PHASES = ['queued', 'preparing', 'executing', 'verifying', 'pushing', 'publishing', 'merging', 'done']

export function short(id: string): string {
  return id.slice(0, 8)
}

export function phaseBar(phase: string, failed: boolean): string {
  if (failed) return '[ failed ]'
  if (phase === 'waiting_quota') return '[ paused ]'
  const i = Math.max(0, PHASES.indexOf(phase))
  const done = Math.round(((i + 1) / PHASES.length) * 8)
  return '[' + '#'.repeat(done) + '-'.repeat(8 - done) + ']'
}

export function pctBar(pct: number, cells = 5): string {
  const full = Math.max(0, Math.min(cells, Math.round((pct / 100) * cells)))
  return '▓'.repeat(full) + '░'.repeat(cells - full)
}

export function two(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function clock(iso: string | null): string {
  if (!iso) return '?'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '?'
  const days = (d.getTime() - Date.now()) / 86_400_000
  if (days > 1) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] ?? '?'
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  return formatDuration(Math.max(0, now - new Date(iso).getTime()))
}

export function money(n: number): string {
  return `$${n.toFixed(2)}`
}

export function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

export const PROVIDER_NAMES: Record<string, string> = { antigravity: 'Antigravity', deepseek: 'DeepSeek', xai: 'xAI', qwen: 'Qwen', anthropic: 'Claude', openai: 'Codex', glm: 'GLM', kimi: 'Kimi', gemini: 'Gemini' }
export const nonNegative = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null

/** The "used" line of an account without a usage measurement (e.g. Antigravity), from the server's `consumption` field:
 * metered runs and tokens (input + output) of the last 24 h, then 7 d, then the last use. Never a percentage of a limit.
 * Null when the server sent no well-formed consumption (an older server, or a measured account). */
export function consumptionLine(a: Pick<Account, 'provider' | 'consumption'>, now = Date.now()): string | null {
  const c = a.consumption as Record<string, unknown> | undefined
  if (!c || typeof c !== 'object' || c.usage_kind !== 'consumed') return null
  const win = (v: unknown) => {
    const w = v as Record<string, unknown> | null | undefined
    const runs = nonNegative(w?.runs), input = nonNegative(w?.input_tokens), output = nonNegative(w?.output_tokens)
    return runs === null || input === null || output === null ? null : { runs, tok: input + output }
  }
  const day = win(c.last_24h), week = win(c.last_7d)
  if (!day || !week) return null
  const name = PROVIDER_NAMES[a.provider] ?? a.provider
  const runs = (n: number) => `${n} run${n === 1 ? '' : 's'}`
  const last = typeof c.last_used_at === 'string' && Number.isFinite(Date.parse(c.last_used_at))
    ? ` · last ${ago(new Date(Math.min(Date.parse(c.last_used_at), now)).toISOString(), now)} ago` : ''
  return `${name}: ${runs(day.runs)} · ${tokens(day.tok)} tok (24 h) · ${runs(week.runs)} · ${tokens(week.tok)} tok (7 d)${last}`
}

export function windowLabel(w: UsageWindow): string {
  if (w.name === '_quota') return 'quota cooldown'
  if (w.name === 'primary') return 'primary window'
  if (w.name === 'secondary') return 'secondary window'
  return w.name.replace(/^five_hour$|^5h$/, '5h').replace(/^seven_day$|^7d$/, '7d')
}

export function accountColor(a: Account): Tone | undefined {
  if (a.health === 'exhausted' || a.health === 'invalid') return stateOf('failed').tone
  if (a.health === 'cooling' || a.health === 'degraded' || a.windows.some(w => (w.used_pct ?? 0) >= USAGE_WARN_PCT)) return stateOf('waiting').tone
  if (a.health === 'ok') return stateOf('succeeded').tone
  return undefined
}

/** "waiting for paths held by run X": the id and pattern come only when the server showed them; an older server sends the bare reason. */
export function waitingLine(w: WaitingForPaths | null | undefined): string {
  if (!w) return 'Waiting for paths held by another run; it starts automatically, do not resubmit'
  return `Waiting for paths${w.blocking_pattern ? ` ${w.blocking_pattern}` : ''} held by run ${short(w.blocking_run_id)}${riskText(w.conflict_risk, 'waits')}; it starts automatically, do not resubmit`
}

/** " · waits: risk 86/100 high — <first reason>" (or "parallel"): why auto mode waited or started next to another run. */
export function riskText(risk: ConflictRisk | null | undefined, decision: 'waits' | 'parallel'): string {
  if (!risk || typeof risk.score !== 'number') return ''
  const why = Array.isArray(risk.reasons) && typeof risk.reasons[0] === 'string' ? ` — ${risk.reasons[0].replace(/\s*\(run [0-9a-f-]{8}[0-9a-f-]*,?/i, ' (').slice(0, 90)}` : ''
  return ` · ${decision}: risk ${risk.score}/100 ${risk.band}${why}`
}

export function isActive(r: Run): boolean {
  return !TERMINAL.has(r.status) && r.phase !== 'done'
}

export function outcome(r: Run): string {
  if (r.merge_status === 'merged') return `merged${r.merge_sha ? ` ${short(r.merge_sha)}` : ''}`
  if (r.merge_status && r.merge_status !== 'pending') return `${r.status} · merge ${r.merge_status}`
  return r.status
}
