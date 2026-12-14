import { expect, test } from 'claude-code/testing'
import { CAPTURE_REMINDER, STOP_ASSISTANT_TAIL, STOP_READ_MS, stopReminders, transcriptTail } from '../hooks/capture'
import { CHECKPOINT_REMINDER } from '../hooks/checkpoint-reminder'

test('classic.Stop is advisory and preserves downstream context', { timeoutMs: 60_000 }, async ($, on) => {
  const notices: string[] = []
  on('session.messages', () => ({ value: [{ role: 'assistant', text: "I'll fix it later.", toolUses: [] }] }))
  on('ui.log', (_, e) => { notices.push(e.text); return { value: undefined } })
  // An explicit, never-firing timer: the transcript read decides, whatever the host's default clock or the machine's load.
  on('clock.after', () => new Promise(() => {}))
  on('classic.Stop', () => ({ additionalContext: ['existing context'] }))
  const answer = await $.classic.Stop({ stop_hook_active: false, last_assistant_message: "I'll fix it later." })
  await Promise.resolve()
  expect(answer).toEqual({ additionalContext: ['existing context', CAPTURE_REMINDER] })
  expect(notices).toEqual([CAPTURE_REMINDER])
})

test('classic.Stop never promotes user or tool text into a promise', { timeoutMs: 60_000 }, async ($, on) => {
  const notices: string[] = []
  on('session.messages', () => ({ value: [{ role: 'user', text: "I'll fix it later.", toolUses: [] }] }))
  on('ui.log', (_, e) => { notices.push(e.text); return { value: undefined } })
  on('clock.after', () => new Promise(() => {}))
  on('classic.Stop', () => ({}))
  expect(await $.classic.Stop({ stop_hook_active: false })).toEqual({})
  await Promise.resolve()
  expect(notices).toEqual([])
})

test('classic.Stop keeps an existing downstream approval block', { timeoutMs: 60_000 }, async ($, on) => {
  on('session.messages', () => ({ value: [] }))
  on('ui.log', () => ({ value: undefined }))
  on('clock.after', () => new Promise(() => {}))
  on('classic.Stop', () => ({ block: 'Existing approval boundary' }))
  expect(await $.classic.Stop({ stop_hook_active: true, last_assistant_message: "I'll fix it later." }))
    .toEqual({ block: 'Existing approval boundary', additionalContext: [CAPTURE_REMINDER] })
})

test('classic.Stop with a hanging transcript read returns within the bound with the downstream result', { timeoutMs: 60_000 }, async ($, on) => {
  // The bound is asserted on what the hook asks the host clock for, not on wall-clock time: a loaded CI pod made the
  // real-timer version flaky. The fake clock fires at once, standing in for the STOP_READ_MS deadline elapsing.
  let reads = 0
  const asked: number[] = []
  on('session.messages', () => { reads++; return new Promise(() => {}) })
  on('ui.log', () => ({ value: undefined }))
  on('clock.after', (_, e) => { asked.push(e.ms); return Promise.resolve({ value: undefined }) })
  on('classic.Stop', () => ({ block: 'Existing approval boundary' }))
  const answer = await $.classic.Stop({ stop_hook_active: false, last_assistant_message: "I'll fix it later." })
  expect(asked).toContain(STOP_READ_MS)
  expect(answer).toEqual({ block: 'Existing approval boundary', additionalContext: [CAPTURE_REMINDER] })
  expect(reads).toBe(1)
})

test('stopReminders reads the transcript once for both reminders', async () => {
  let reads = 0
  const transcript = [{ role: 'assistant', text: "I'll fix it later.", toolUses: [{ tool: 'mcp__swarm2__swarm_task_submit', result: {} }] }]
  const wait = () => ({ promise: new Promise<undefined>(() => {}), cancel: () => {} })
  const answer = await stopReminders(async () => { reads++; return transcript }, wait, () => {}, async () => ({ additionalContext: ['x'] }))
  expect(reads).toBe(1)
  expect(answer).toEqual({ additionalContext: ['x', CAPTURE_REMINDER, CHECKPOINT_REMINDER] })
})

test('stopReminders falls back to the last assistant message when the read fails or times out', async () => {
  const fired = () => ({ promise: Promise.resolve(undefined), cancel: () => {} })
  expect(await stopReminders(() => Promise.reject(new Error('no')), fired, () => {}, async () => ({}), "I'll fix it later."))
    .toEqual({ additionalContext: [CAPTURE_REMINDER] })
  expect(await stopReminders(() => new Promise(() => {}), fired, () => {}, async () => ({ block: 'b' })))
    .toEqual({ block: 'b' })
  expect(await stopReminders(() => { throw new Error('missing') }, () => { throw new Error('no timer') }, () => { throw new Error('ui') }, async () => ({}), "I'll fix it later."))
    .toEqual({ additionalContext: [CAPTURE_REMINDER] })
})

test('transcriptTail keeps only the last few assistant messages', () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: String(i) }))
  const tail = transcriptTail(many)
  expect(tail.filter(m => (m as { role: string }).role === 'assistant').length).toBe(STOP_ASSISTANT_TAIL)
  expect(tail.at(-1)).toEqual(many.at(-1))
})
