import { describe, expect, test } from 'claude-code/testing'
import { blockerModeSuffix, deliveryModesLabel } from '../hooks/delivery-modes'

describe('deliveryModesLabel', () => {
  test('older server: no fields, no suffix', () => expect(deliveryModesLabel({})).toBeNull())
  test('all conflict modes', () => {
    expect(deliveryModesLabel({ path_conflict_mode: 'wait' })).toBe('conflicts wait')
    expect(deliveryModesLabel({ path_conflict_mode: 'auto' })).toBe('conflicts auto')
    expect(deliveryModesLabel({ path_conflict_mode: 'parallel_rebase' })).toBe('conflicts parallel')
  })
  test('merge modes', () => {
    expect(deliveryModesLabel({ merge_mode: 'per_pr' })).toBe('per PR')
    expect(deliveryModesLabel({ merge_mode: 'train', train_batch_max: 5, train_max_wait_minutes: 10 })).toBe('train 5/10m')
    expect(deliveryModesLabel({ merge_mode: 'train' })).toBe('train')
    expect(deliveryModesLabel({ merge_mode: 'train', train_batch_max: 3 })).toBe('train 3/?')
  })
  test('CI sources', () => {
    for (const c of ['github', 'verifier', 'auto'] as const) expect(deliveryModesLabel({ ci_source: c })).toBe(`CI ${c}`)
  })
  test('full line', () => {
    expect(deliveryModesLabel({ path_conflict_mode: 'parallel_rebase', merge_mode: 'train', train_batch_max: 5,
      train_max_wait_minutes: 10, ci_source: 'verifier' })).toBe('conflicts parallel · train 5/10m · CI verifier')
  })
})

describe('blockerModeSuffix', () => {
  test('absent on older servers', () => expect(blockerModeSuffix({})).toBe(''))
  test('modes', () => {
    expect(blockerModeSuffix({ blocker_conflict_mode: 'auto' })).toBe(' (auto mode: ** blocks)')
    expect(blockerModeSuffix({ blocker_conflict_mode: 'wait' })).toBe(' (wait mode: ** blocks)')
    expect(blockerModeSuffix({ blocker_conflict_mode: 'parallel_rebase' })).toBe(' (parallel mode: ** blocks)')
  })
})
