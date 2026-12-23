import { describe, expect, test } from 'claude-code/testing'
import { feedOf, inputOf, run, texts } from './support/pane-fixtures'
import { agentAsks, needsYou } from '../hooks/pane/sections/needs-you'
import { runDetail } from '../hooks/pane/sections/runs'

const ATTEMPT = '11111111-2222-4333-8444-555555555555'
const ask = (index: number, text: string, over: Record<string, unknown> = {}) => ({ index, text, attempt_id: ATTEMPT, ...over })
const withAsks = (asks: unknown, n = 1) => run(n, { agent_asks: asks })
const pane = (runs: ReturnType<typeof run>[]) => inputOf(feedOf({ runs }))

describe('agent asks in the pane', () => {
  test('NEEDS YOU lists each open question with its repo, run and index, and says who answers', () => {
    const lines = texts(needsYou(pane([withAsks([ask(0, 'Keep the old flag?'), ask(1, 'Rename the table?')])])))
    expect(lines).toContain('AGENT ASKS')
    expect(lines).toContain('? acme/app 00000001 asks #0: Keep the old flag?')
    expect(lines).toContain('? acme/app 00000001 asks #1: Rename the table?')
    expect(lines.join('\n')).toContain('answer with swarm_run_reply')
  })

  test('the run row points at NEEDS YOU with the number of open questions', () => {
    const d = pane([withAsks([ask(0, 'One?'), ask(1, 'Two?')])])
    expect(texts(runDetail(d.mine[0]!, '  ', d)).join('\n')).toContain('? 2 open agent questions · see NEEDS YOU')
  })

  test('an older server sends no asks: nothing is drawn', () => {
    const d = pane([run(1)])
    expect(texts(needsYou(d))).toEqual([])
    expect(texts(runDetail(d.mine[0]!, '  ', d)).join('\n')).not.toContain('agent question')
  })

  test('answered, malformed and unbound asks are left out', () => {
    const r = withAsks([ask(0, 'done', { answered: true }), ask(-1, 'negative'), ask(1.5, 'fraction'), { index: 2, text: 'no attempt' },
      ask(3, 'bad attempt', { attempt_id: 'not-a-uuid' }), ask(4, 12), null, 'x', ask(5, 'valid?')])
    expect(agentAsks(r)).toEqual([{ index: 5, text: 'valid?', attempt_id: ATTEMPT }])
    expect(agentAsks(withAsks('nope'))).toEqual([])
  })

  test('the question text is data: one line, no control characters, cut short', () => {
    const [a] = agentAsks(withAsks([ask(0, `first\n\u001b[31mred\u0007 ${'x'.repeat(300)}`)]))
    expect(a!.text).not.toMatch(/[\n\u001b\u0007]/)
    expect(a!.text.length).toBeLessThanOrEqual(120)
    expect(a!.text.endsWith('…')).toBe(true)
  })

  test('at most three questions per run and five lines overall, with the rest counted', () => {
    const many = [1, 2, 3].map(n => withAsks([0, 1, 2, 3, 4].map(i => ask(i, `q${n}-${i}`)), n))
    const lines = texts(needsYou(pane(many)))
    expect(lines.filter(l => l.startsWith('? acme/app'))).toHaveLength(5)
    expect(lines).toContain('  +4 more open questions')
  })
})
