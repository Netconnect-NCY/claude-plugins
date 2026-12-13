import { describe, expect, test } from 'claude-code/testing'
import { innerRunDetail as detail } from './support/inner-run.ts'

// The host cannot import src/security/redact.ts from here; a minimal stand-in with the same interface.
const fakeRedactor = () => {
  const values: string[] = []
  return { registerCredential: (_k: string, v: string) => { values.push(v) }, redact: (t: string) => values.reduce((acc, v) => acc.split(v).join('[redacted]'), t) }
}
const innerRunDetail = (code: number | null, stderr: string, env: Record<string, string | undefined>) => detail(fakeRedactor, code, stderr, env)

describe('shim inner-run detail', () => {
  test('includes the exit code and the stderr tail', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n')
    const out = innerRunDetail(3, `${lines}\nboom: engine crashed\n`, {})
    expect(out).toContain('exited with code 3')
    expect(out).toContain('boom: engine crashed')
    expect(out).toContain('line 39')
    expect(out).not.toContain('line 5\n')
  })

  test('redacts secret-looking environment values', () => {
    const value = ['fake', 'value', 'abcdefgh'].join('-')
    const out = innerRunDetail(1, `auth failed with ${value}`, { SOME_TOKEN: value })
    expect(out).not.toContain(value)
    expect(out).toContain('[redacted]')
  })

  test('reports a missing code and empty stderr', () => {
    expect(innerRunDetail(null, '', {})).toContain('code unknown')
    expect(innerRunDetail(null, '', {})).toContain('(empty)')
  })
})
