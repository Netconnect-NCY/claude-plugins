import { describe, expect, test } from 'claude-code/testing'
import type { Feed } from '../types'
import { flat } from '../hooks/pane/line'
import { capacity } from '../hooks/pane/sections/more'
import { supervisorCheckpoint, supervisorLine } from '../hooks/pane/sections/supervisor'
import { feedOf, inputOf } from './support/pane-fixtures'

// local 07:54 on the fixtures' day, so the clock shows HH:MM
const at = new Date(2026, 11, 10, 7, 54).toISOString()
const CHECK = { at, mode: 'observe', decisions: 3, duplicates: 0, acted: 0, failed: 0, handlerErrors: 0, actions: [] }
const CAPACITY = { org_active: 2, org_limit: 4, queued: 0, pods: null, today: [], models: [], deploys: null, ci_queue: null, today_total: null, per_deliverable: null } as never

/** A feed carrying the raw supervisor checkpoint, as the server would send it (the Feed type has no such field yet). */
const withSupervisor = (raw: unknown, over: Partial<Feed> = {}): Feed => Object.assign(feedOf(over), { supervisor: raw })

/** The supervisor line of a feed, flattened to text; null when none is drawn. */
const lineOf = (feed: Feed, now = Date.parse(at) + 60_000): string | null => {
  const entry = supervisorLine(inputOf(feed, { now }))
  return entry ? flat(entry.lines[0]!) : null
}

const capacityTexts = (feed: Feed): string[] => capacity(inputOf(feed)).map(flat)

describe('supervisor checkpoint validation', () => {
  test('a valid observe checkpoint is read with its counts', () => {
    expect(supervisorCheckpoint(CHECK, Date.parse(at))).toEqual({ at, mode: 'observe', decisions: 3, acted: 0, failed: 0, handlerErrors: 0 })
  })

  test('absent, null, arrays, strings and bad modes or dates read as no checkpoint', () => {
    for (const raw of [undefined, null, [], 'observe', 42, { ...CHECK, mode: 'dry' }, { ...CHECK, mode: undefined }, { ...CHECK, at: 'soon' }, { ...CHECK, at: 7 }]) {
      expect(supervisorCheckpoint(raw, Date.parse(at))).toBeNull()
    }
  })

  test('a checkpoint stamped in the future reads as no checkpoint, beyond a minute of clock skew', () => {
    const now = Date.parse(at)
    expect(supervisorCheckpoint({ ...CHECK, at: new Date(now + 30_000).toISOString() }, now)).not.toBeNull()
    expect(supervisorCheckpoint({ ...CHECK, at: new Date(now + 3600_000).toISOString() }, now)).toBeNull()
  })

  test('non-finite, negative, fractional or unsafe counts read as zero', () => {
    expect(supervisorCheckpoint({ ...CHECK, decisions: Number.NaN, acted: -1, failed: 'two', handlerErrors: Infinity }, Date.parse(at))).toEqual({ at, mode: 'observe', decisions: 0, acted: 0, failed: 0, handlerErrors: 0 })
    expect(supervisorCheckpoint({ ...CHECK, decisions: 1.5, acted: 1e300, failed: 2 ** 60 }, Date.parse(at))).toEqual({ at, mode: 'observe', decisions: 0, acted: 0, failed: 0, handlerErrors: 0 })
  })

  test('keys the checkpoint does not know are ignored', () => {
    expect(supervisorCheckpoint({ ...CHECK, duplicates: 9, actions: 'many', handlers: { x: 1 }, extra: true }, Date.parse(at))).toEqual({ at, mode: 'observe', decisions: 3, acted: 0, failed: 0, handlerErrors: 0 })
  })
})

describe('the Supervisor line', () => {
  test('an observe checkpoint shows mode, last tick and decisions only', () => {
    expect(lineOf(withSupervisor(CHECK))).toBe('Delivery rules observe · last tick 07:54 · 3 decisions')
  })

  test('a single decision is not pluralised', () => {
    expect(lineOf(withSupervisor({ ...CHECK, decisions: 1 }))).toBe('Delivery rules observe · last tick 07:54 · 1 decision')
  })

  test('act mode shows acted and failed, and failures are in a warning tone', () => {
    const act = { ...CHECK, mode: 'act', decisions: 4, acted: 1, failed: 0 }
    expect(lineOf(withSupervisor(act))).toBe('Delivery rules act · last tick 07:54 · 4 decisions · 1 acted · 0 failed')
    const failing = supervisorLine(inputOf(withSupervisor({ ...act, failed: 2 }), { now: Date.parse(at) }))!.lines[0]!
    expect(flat(failing)).toBe('Delivery rules act · last tick 07:54 · 4 decisions · 1 acted · 2 failed')
    expect(failing.color).toBe('yellow')
  })

  test('handler errors in observe mode are shown and warn', () => {
    const entry = supervisorLine(inputOf(withSupervisor({ ...CHECK, handlerErrors: 1 }), { now: Date.parse(at) }))!.lines[0]!
    expect(flat(entry)).toBe('Delivery rules observe · last tick 07:54 · 3 decisions · 1 handler error')
    expect(entry.color).toBe('yellow')
  })

  test('a healthy checkpoint is not in a warning tone', () => {
    const entry = supervisorLine(inputOf(withSupervisor(CHECK), { now: Date.parse(at) }))!.lines[0]!
    expect(entry.color).toBeUndefined()
    expect(entry.dim).toBe(false)
  })

  test('the line wraps like its neighbours instead of being cut at the pane edge', () => {
    expect(supervisorLine(inputOf(withSupervisor(CHECK), { now: Date.parse(at) }))!.lines[0]!.wrap).toBe(true)
  })

  test('a tick three default intervals old (15 min) is still fresh; older is stale and the whole line is dim', () => {
    const fresh = supervisorLine(inputOf(withSupervisor(CHECK), { now: Date.parse(at) + 15 * 60_000 }))!.lines[0]!
    expect(fresh.dim).toBe(false)
    const stale = supervisorLine(inputOf(withSupervisor(CHECK), { now: Date.parse(at) + 15 * 60_000 + 1 }))!.lines[0]!
    expect(stale.dim).toBe(true)
  })

  test('absent, null or malformed checkpoints draw nothing', () => {
    for (const raw of [undefined, null, [], 'observe', { ...CHECK, mode: 'dry' }, { ...CHECK, at: 'soon' }]) {
      expect(lineOf(withSupervisor(raw))).toBeNull()
    }
  })
})

describe('the Supervisor line in CAPACITY & COST', () => {
  test('shown after the org running line, when a capacity block exists', () => {
    const texts = capacityTexts(withSupervisor(CHECK, { capacity: CAPACITY }))
    expect(texts[0]).toBe('CAPACITY & COST')
    expect(texts[1]).toBe('org 2/4 running')
    expect(texts[2]).toBe('Delivery rules observe · last tick 07:54 · 3 decisions')
  })

  test('shown with a heading and no capacity block', () => {
    expect(capacityTexts(withSupervisor(CHECK))).toEqual(['CAPACITY & COST', 'Delivery rules observe · last tick 07:54 · 3 decisions'])
  })

  test('a malformed checkpoint leaves capacity() exactly as without one', () => {
    const plain = capacity(inputOf(feedOf({ capacity: CAPACITY }))).map(flat)
    expect(capacity(inputOf(withSupervisor({ ...CHECK, mode: 'dry' }, { capacity: CAPACITY }))).map(flat)).toEqual(plain)
    expect(capacity(inputOf(withSupervisor(null, { capacity: CAPACITY }))).map(flat)).toEqual(plain)
  })

  test('no capacity and no checkpoint: nothing is drawn', () => {
    expect(capacity(inputOf(withSupervisor(null)))).toEqual([])
    expect(capacity(inputOf(withSupervisor('observe')))).toEqual([])
  })
})
