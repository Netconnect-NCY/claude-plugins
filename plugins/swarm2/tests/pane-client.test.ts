import { expect, test } from 'claude-code/testing'
import { clientText } from '../hooks/pane/line'

test('a declared client shows its name and label, not its version', () => {
  expect(clientText({ label: 'declared', name: 'claude-code', version: '2.1.0' })).toBe('claude-code (declared)')
})

test('a verified client is labelled verified', () => {
  expect(clientText({ label: 'verified', name: 'Acme Chat Connector' })).toBe('Acme Chat Connector (verified)')
})

test('an unknown label leaves only the name', () => {
  expect(clientText({ label: 'other', name: 'codex' })).toBe('codex')
})

test('a missing or unusable client renders nothing', () => {
  expect(clientText(undefined)).toBeNull()
  expect(clientText(null)).toBeNull()
  expect(clientText('claude-code')).toBeNull()
  expect(clientText(['claude-code'])).toBeNull()
  expect(clientText({ label: 'declared' })).toBeNull()
  expect(clientText({ label: 'declared', name: '   ' })).toBeNull()
  expect(clientText({ label: 'declared', name: 42 })).toBeNull()
})

test('a client whose fields throw on read renders nothing and does not throw', () => {
  const hostile = { get name(): string { throw new Error('boom') } }
  expect(clientText(hostile)).toBeNull()
})

test('a credential-shaped name is dropped whole', () => {
  expect(clientText({ label: 'declared', name: 'sk-' + 'FAKE'.repeat(6) })).toBeNull()
  expect(clientText({ label: 'declared', name: 'ghp_abcdefghijklmnopqrstuvwxyz' })).toBeNull()
  expect(clientText({ label: 'declared', name: 'token=hunter2' })).toBeNull()
  expect(clientText({ label: 'declared', name: 'Bearer abcdefghijkl' })).toBeNull()
  expect(clientText({ label: 'declared', name: 'abcdefghijklmnopqrstuvwxyz0123456789' })).toBeNull()
})

test('a credential prefix split by a control character is dropped whole', () => {
  const key = ['sk', 'x'.repeat(16)].join('-')
  expect(clientText({ label: 'declared', name: key.replace('-', '\u0007-') })).toBeNull()
  const ghToken = ['ghp_', 'x'.repeat(16)].join('')
  expect(clientText({ label: 'declared', name: ghToken.replace('gh', 'g\u0001h') })).toBeNull()
})

test('a key=value name with an underscore before the keyword is dropped whole', () => {
  expect(clientText({ label: 'declared', name: 'client_secret=x' })).toBeNull()
  expect(clientText({ label: 'declared', name: 'access_token=y' })).toBeNull()
})

test('an IPv4 address touching word characters is dropped whole', () => {
  expect(clientText({ label: 'declared', name: '10.0.0.5abc' })).toBeNull()
  expect(clientText({ label: 'declared', name: 'ip10.0.0.5' })).toBeNull()
})

test('a URL with userinfo is dropped whole', () => {
  expect(clientText({ label: 'declared', name: 'postgres://user:pw@db.internal' })).toBeNull()
})

test('an IP-bearing name is dropped whole', () => {
  expect(clientText({ label: 'declared', name: 'client at 10.0.0.5' })).toBeNull()
  expect(clientText({ label: 'declared', name: 'relay 2001:db8::1' })).toBeNull()
})

test('control characters become spaces and the name is cut to 32 characters', () => {
  expect(clientText({ label: 'declared', name: 'claude\u0007code' })).toBe('claude code (declared)')
  const long = clientText({ label: 'declared', name: 'ab '.repeat(40) })!
  expect(long).toBe(`${'ab '.repeat(40).slice(0, 32).trimEnd()} (declared)`)
})

test('a name cut in the middle of a surrogate pair stays valid text', () => {
  const cut = clientText({ label: 'declared', name: `${'x'.repeat(31)}😀😀` })!
  expect([...cut.replace(' (declared)', '')]).toHaveLength(32)
})
