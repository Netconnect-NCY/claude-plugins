// The detail a failed or silent inner `claude plugin test` run adds to the shim's thrown errors: exit code and a redacted stderr tail.
// The redactor is passed in: bun-shim.ts supplies the existing createRedactor (src/security/redact.ts), resolved at run time because it is outside the published package.
export type RedactorFactory = () => { registerCredential(key: string, raw: string): void; redact(text: string): string }

const SECRET_NAME = /key|token|secret|password|auth|credential/i
const TAIL_LINES = 25

/** Redacts the values of secret-looking environment variables from the inner run's stderr. */
export function innerRunDetail(createRedactor: RedactorFactory, code: number | null, stderr: string, env: Record<string, string | undefined> = process.env): string {
  const redactor = createRedactor()
  for (const [k, v] of Object.entries(env)) if (v && SECRET_NAME.test(k)) redactor.registerCredential(k, v)
  const tail = redactor.redact(stderr.trim().split('\n').slice(-TAIL_LINES).join('\n'))
  return `inner \`claude plugin test\` exited with code ${code ?? 'unknown'}; stderr tail:\n${tail || '(empty)'}`
}
