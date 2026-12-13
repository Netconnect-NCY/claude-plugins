// @ts-nocheck — Bun-only: the plugin tsconfig declares no Bun types.
// Preloaded by the root bunfig.toml so plain `bun test plugins/swarm2/tests` runs these files.
//
// 'claude-code/testing' only exists inside `claude plugin test`. Here it is a virtual module:
//   - `describe` and `expect` are Bun's own;
//   - a test whose body takes no arguments (pure helpers) runs natively under Bun;
//   - a test whose body takes the engine (`$`, `on`) needs the engine's own host, so the first such test runs
//     `claude plugin test plugins/swarm2` once and each engine test asserts the result that run reported for it,
//     keyed by file and full name. A test the run did not report fails; with no `claude` on PATH they are skipped.
// Inside `claude plugin test` (SWARM2_PLUGIN_TEST_CHILD set) nothing is installed and the real module resolves.
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { plugin } from 'bun'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { innerRunDetail } from './inner-run.ts'
import { describe as bunDescribe, expect, test as bunTest } from 'bun:test'

const CHILD = 'SWARM2_PLUGIN_TEST_CHILD'
const PLUGIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const ENGINE_TIMEOUT_MS = 280_000
// The existing createRedactor lives in the repo's src/, outside the published package, so it is resolved at run time
// (the shim is only preloaded by the repo's bunfig.toml). Without it the stderr tail is withheld rather than shown unredacted.
const REDACT_TS = resolve(PLUGIN_DIR, '../../src/security/redact.ts')
const withheld = () => ({ registerCredential() {}, redact: () => '[stderr withheld: src/security/redact.ts not found]' })
const redactorFactory = existsSync(REDACT_TS) ? createRequire(import.meta.url)(REDACT_TS).createRedactor : withheld

type Verdict = { ok: boolean; section: string }
let run: Promise<{ verdicts: Map<string, Verdict>; tail: string; detail: string }> | undefined

/** One `claude plugin test` over the whole plugin; its `(pass)`/`(fail)` lines grouped under each `tests/<file>:` header. */
const engineRun = () => run ??= (async () => {
  const proc = Bun.spawn(['claude', 'plugin', 'test', PLUGIN_DIR], { cwd: PLUGIN_DIR, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, [CHILD]: '1', NO_COLOR: '1' } })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  const text = `${out}\n${err}`
  const verdicts = new Map<string, Verdict>()
  const sections = new Map<string, string[]>()
  let file = ''
  for (const line of text.split('\n')) {
    const head = /^(?:.*\/)?([^/\s]+\.test\.tsx?):$/.exec(line)
    if (head) { file = head[1]!; sections.set(file, []); continue }
    sections.get(file)?.push(line)
    const row = /^\((pass|fail)\) (.+?)(?: \[[\d.]+m?s\])?$/.exec(line)
    if (row && file) verdicts.set(`${file}\0${row[2]}`, { ok: row[1] === 'pass', section: '' })
  }
  for (const [key, v] of verdicts) v.section = (sections.get(key.split('\0')[0]!) ?? []).join('\n')
  return { verdicts, tail: text.trim().split('\n').slice(-25).join('\n'), detail: innerRunDetail(redactorFactory, code, err) }
})()

const callerFile = () => {
  for (const line of new Error().stack!.split('\n').slice(1)) {
    const m = /([^/\s()]+\.test\.tsx?)\b/.exec(line)
    if (m) return m[1]!
  }
  return ''
}

const names: string[] = []
const describe = (name: string, fn: () => void) => bunDescribe(name, () => { names.push(name); try { fn() } finally { names.pop() } })

let warned = false
const test = (name: string, ...rest: unknown[]) => {
  // test(name, fn) or test(name, options, fn): a pure test takes timeoutMs as Bun's own; an engine test's options configure its host
  const fn = rest.pop() as (...args: unknown[]) => unknown
  const opts = rest[0] as { timeoutMs?: number } | undefined
  if (fn.length === 0) return bunTest(name, fn as () => unknown, opts?.timeoutMs)
  const key = `${basename(callerFile())}\0${[...names, name].join(' > ')}`
  if (!Bun.which('claude')) {
    if (!warned) { warned = true; console.warn('swarm2 plugin tests: `claude` is not on PATH; engine tests are skipped (run `claude plugin test plugins/swarm2`).') }
    return bunTest.skip(name, () => {})
  }
  return bunTest(name, async () => {
    const { verdicts, tail, detail } = await engineRun()
    const v = verdicts.get(key)
    if (!v) throw new Error(`\`claude plugin test\` did not report "${key.replace('\0', ' › ')}":\n${tail}\n${detail}`)
    if (!v.ok) throw new Error(`failed under \`claude plugin test\`:\n${v.section}\n${detail}`)
  }, ENGINE_TIMEOUT_MS) // the engine's timeoutMs bounds its own run, not this wait on the shared `claude plugin test` run
}

// The engine fixtures (`mock`) only exist in the engine; a test that reads them is an engine test and never runs here.
const mock = new Proxy({}, { get: (_t, k) => () => { throw new Error(`mock.${String(k)} needs the engine: run it under \`claude plugin test\``) } })

// 'claude-code' itself: hooks/register.tsx declares its atoms at load; reading or writing one needs the engine.
const needsEngine = (what: string) => () => { throw new Error(`${what} needs the engine: run it under \`claude plugin test\``) }
const host = { atom: (key: unknown, init: unknown, opts?: unknown) => ({ key, init, opts }), read: needsEngine('read'), update: needsEngine('update') }

if (!process.env[CHILD]) {
  plugin({
    name: 'claude-code-shim',
    setup: build => {
      build.module('claude-code/testing', () => ({ exports: { test, describe, expect, mock }, loader: 'object' }))
      build.module('claude-code', () => ({ exports: host, loader: 'object' }))
    },
  })
}
