// MY ACCOUNTS and ORG POOL: one entry per account (dot and label, usage windows, why it is not healthy), or one line each when
// the budget is short.
import type { Account } from '../../../types'
import { accountUsersLabel } from '../../account-users'
import { cooldownProgress, durationLeft, nextFixedReset } from '../../window-status'
import { STATES, USAGE_CRITICAL_PCT, USAGE_WARN_PCT } from '../legend'
import { heading, span, within, type Entry, type Line, type Span } from '../line'
import type { PaneInput } from '../input'
import { isPool } from '../input'
import { accountColor, ago, clock, consumptionLine, pctBar, windowLabel } from '../text'

function windowSpan(a: Account, w: Account['windows'][number], now: number): Span {
  if (w.expired === true) {
    // The window has reset since it was measured: its quota is full again. A fixed (daily/weekly) window shows its next reset;
    // a 5 h window starts again on the next use.
    const next = nextFixedReset(w.name, w.resets_at, now)
    return span(`${windowLabel(w)} ✓ reset${next ? ` · next ↻${clock(next)}` : ''}  `, { color: STATES.done.tone })
  }
  if (w.name === '_quota') {
    // Cooldown: a blue bar that fills as it runs out, the time left and when it ends.
    const c = cooldownProgress(a.health_since, w.resets_at, now)
    return span(`${c ? `cooldown ${c.bar ? `${c.bar} ` : ''}${c.left} left ↻${clock(w.resets_at)}` : `cooldown ↻${clock(w.resets_at)}`}  `, { color: 'blue' })
  }
  const pct = w.used_pct ?? 0
  const text = `${windowLabel(w)} ${w.used_pct === null ? '?' : `${pctBar(w.used_pct)} ${Math.round(w.used_pct)}%`}`
    + `${w.resets_at ? ` ↻${clock(w.resets_at)}${pct >= USAGE_CRITICAL_PCT ? ` (in ${durationLeft(Date.parse(w.resets_at) - now) || 'now'})` : ''}` : ''}  `
  return span(text, { color: pct >= USAGE_CRITICAL_PCT ? STATES.failed.tone : pct >= USAGE_WARN_PCT ? STATES.waiting.tone : undefined })
}

function headLine(a: Account, d: PaneInput): Span[] {
  const users = accountUsersLabel(a.users)
  return [
    span('● ', { color: accountColor(a) }),
    span(a.label ?? a.provider, { semibold: true }),
    ...(isPool(a) ? [span(` (${a.owner.replace(/^pool · /, '')})`, { dim: true })] : []),
    ...(a.stale === true ? [span(' stale', { dim: true })] : []),
    ...(a.in_use > 0 ? [span(` ${d.spin} ⚙×${a.engine_workers || a.in_use}${users ? ` · ${users}` : ''}`, { color: STATES.working.tone })] : []),
  ]
}

/** An account in full: label and workers, its usage windows, and why it is not healthy. */
export function accountLines(a: Account, d: PaneInput): Line[] {
  const windows: Span[] = [span('  ')]
  if (a.windows.length === 0) {
    // A not_measurable account shows what it used (runs and tokens), never a percentage of a limit.
    const used = a.measurement === 'not_measurable' ? consumptionLine(a, d.now) : null
    windows.push(span(used ?? (a.measurement === 'not_measurable' ? 'usage not measured for this provider' : 'no usage figure yet'), { dim: true }))
  }
  for (const w of a.windows) windows.push(windowSpan(a, w, d.now))
  // A cooling account shows its attempts next to the cooldown window.
  const tried = a.health === 'cooling' && a.windows.length > 0 ? consumptionLine(a, d.now) : null
  if (tried) windows.push(span(`${tried}  `, { dim: true }))
  if (a.health !== 'ok' && a.health !== 'unknown') windows.push(span(`${a.health} `, { color: STATES.failed.tone }))
  if (a.observed_at) windows.push(span(`seen ${ago(a.observed_at, d.now)} ago`, { dim: true }))
  const out: Line[] = [{ spans: headLine(a, d), dim: a.stale === true }, { spans: windows, dim: a.stale === true }]
  if ((a.health === 'invalid' || a.health === 'degraded' || a.health === 'exhausted' || a.health === 'cooling') && (a.last_error || a.health_since)) {
    out.push({ spans: [span(`  ↯ ${a.last_error ?? a.health}${a.health_since ? ` since ${ago(a.health_since, d.now)}` : ''}${a.attention ? ' — replace the credential to repair' : ''}`,
      { color: a.health === 'invalid' ? STATES.failed.tone : STATES.waiting.tone })] })
  }
  return out
}

/** An account on one line: label, workers and each window's share used (the worst problem is the colour of the dot). */
export function accountCompact(a: Account, d: PaneInput): Line {
  const windows = a.windows.filter(w => w.name !== '_quota' && w.expired !== true && w.used_pct !== null)
    .map(w => `${windowLabel(w)} ${Math.round(w.used_pct ?? 0)}%`).join(' · ')
  const state = a.health !== 'ok' && a.health !== 'unknown' ? a.health : ''
  return { spans: [...headLine(a, d), ...(windows ? [span(` · ${windows}`, { dim: true })] : []), ...(state ? [span(` · ${state}`, { color: STATES.failed.tone })] : [])],
    dim: a.stale === true }
}

function block(head: Line, accounts: Account[], empty: string, d: PaneInput, rows: number): Line[] {
  if (accounts.length === 0) return [head, { spans: [span(empty, { dim: true })], wrap: true }]
  const full = accounts.map((a): Entry => ({ lines: accountLines(a, d) }))
  const room = rows - 1
  const fits = full.reduce((n, e) => n + e.lines.length, 0) <= room
  const entries = fits ? full : accounts.map((a): Entry => ({ lines: [accountCompact(a, d)] }))
  return [head, ...within(entries, room, d.cols)]
}

/** MY ACCOUNTS then, from the control feed, ORG POOL; each in full when it fits, else one line per account, else cut with "+N more". */
export function accounts(d: PaneInput, rows = Infinity): Line[] {
  const f = d.feed
  const poolHead: Line = { bold: true, color: 'cyan', spans: [span('ORG POOL'),
    ...(f.pool ? [span(` — ${f.pool.enabled ? 'ON' : 'OFF'}`, { color: f.pool.enabled ? STATES.done.tone : STATES.failed.tone })] : []),
    ...(d.pool.length > 0 ? [span(` ${d.pool.length} account${d.pool.length === 1 ? '' : 's'}`, { dim: true })] : [])] }
  const ownEmpty = f.source === 'status' ? 'Usage data needs a Swarm2 server with the control feed.' : 'No accounts of yours.'
  const poolEmpty = f.pool ? 'No accounts in the pool yet.' : 'No pool accounts: the organisation pool is off or empty.'
  // the pool gets a third of a short budget, the viewer's own accounts the rest; an empty pool is only worth its two lines when
  // the budget is not short, and never ends a cut section
  const poolRows = f.source !== 'control' ? 0 : !Number.isFinite(rows) ? Infinity
    : d.pool.length === 0 ? (rows >= 8 ? 2 : 0) : Math.min(Math.max(3, Math.floor(rows / 3)), Math.max(0, rows - 2))
  const own = block(heading('MY ACCOUNTS'), d.own, ownEmpty, d, Number.isFinite(rows) ? Math.max(2, rows - poolRows) : Infinity)
  return f.source === 'control' && poolRows > 0 ? [...own, ...block(poolHead, d.pool, poolEmpty, d, poolRows)] : own
}
