import { expect, test } from 'claude-code/testing'
import { stopReminders } from '../hooks/capture'
import { CHECKPOINT_REMINDER, needsCheckpointReminder } from '../hooks/checkpoint-reminder'

test('a state-changing tool after the last checkpoint needs a reminder', () => {
  const use = (tool: string) => ({ role: 'assistant', toolUses: [{ tool }] })
  expect(needsCheckpointReminder([use('mcp__swarm2__swarm_task_submit')])).toBe(true)
  expect(needsCheckpointReminder([use('swarm_task_submit'), use('swarm_checkpoint')])).toBe(false)
  expect(needsCheckpointReminder(undefined)).toBe(false)
})

// stopReminders is what classic.Stop runs (capture.test.ts covers the wiring); fakes keep it off host timing
test('stopReminders adds the checkpoint reminder and keeps a downstream block', async () => {
  const transcript = [{ role: 'assistant', text: 'done', toolUses: [{ tool: 'mcp__swarm2__swarm_ci_run' }] }]
  const never = { promise: new Promise<undefined>(() => {}), cancel: () => {} }
  const result = await stopReminders(async () => transcript, () => never, () => {}, async () => ({ block: 'keep' } as { block: string; additionalContext?: string[] }))
  expect(result).toEqual({ block: 'keep', additionalContext: [CHECKPOINT_REMINDER] })
})

test('classic.Stop adds the checkpoint reminder and keeps a downstream block', { timeoutMs: 60_000 }, async ($, on) => {
  on('session.messages', () => ({ value: [{ role: 'assistant', text: 'done', toolUses: [{ tool: 'mcp__swarm2__swarm_ci_run' }] }] }))
  on('ui.log', () => ({ value: undefined }))
  on('clock.after', () => new Promise(() => {}))
  on('classic.Stop', () => ({ block: 'keep' }))
  expect(await $.classic.Stop({ stop_hook_active: false })).toEqual({ block: 'keep', additionalContext: [CHECKPOINT_REMINDER] })
})
