import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Kept, Run } from '../src/here.ts'
import { fitsSystem, OnSystem } from '../src/system.ts'

function world(o: { code?: number | null; out?: string; kept?: Kept | null; up?: boolean } = {}) {
  const source = mkdtempSync(join(tmpdir(), 'system-')), calls: { args: string[]; send: string; copied: boolean }[] = []
  for (const p of ['deploy', 'engine', 'keeper']) { mkdirSync(join(source, p)); writeFileSync(join(source, p, 'a'), p) }
  writeFileSync(join(source, 'deploy', 'from-app.sh'), '')
  const is = { up: o.up ?? false, code: o.code === undefined ? 0 : o.code }
  let kept: Kept | null = o.kept ?? null
  const run: Run = async (cmd, args, x = {}) => {
    calls.push({ args: [cmd, ...args], send: x.send ?? '', copied: existsSync(args[1] ?? '') })
    x.line?.('== engine')
    if (is.code === 0) is.up = true
    return { code: is.code, out: o.out ?? '', err: '' }
  }
  const s = new OnSystem({ run, source, kept: { get: () => kept, set: (k) => { kept = k } }, changed: () => {}, answers: async () => is.up, wait: async () => {} })
  return { s, is, calls, kept: () => kept }
}

test('it fits Debian and what is made from it, with a window that asks for the password', () => {
  const all = (...no: string[]) => (p: string) => !no.includes(p)
  assert.equal(fitsSystem('linux', 'x64', all()), true)
  assert.equal(fitsSystem('linux', 'arm64', all()), true)
  assert.equal(fitsSystem('darwin', 'arm64', all()), false)
  assert.equal(fitsSystem('linux', 'arm', all()), false)
  for (const p of ['/usr/bin/apt-get', '/run/systemd/system', '/usr/bin/pkexec']) assert.equal(fitsSystem('linux', 'x64', all(p)), false, p)
})
test('the first start installs it from a copy, tells no secret on the command line, and the next one only opens it', async () => {
  const w = world()
  assert.equal(await w.s.up(), true)
  const [c] = w.calls, k = w.kept()!
  assert.equal(c!.args[0], '/usr/bin/pkexec'); assert.deepEqual(c!.args.slice(-2), ['observatory', 'local'])
  assert.ok(c!.copied, 'the copy was there while it ran'); assert.ok(!existsSync(c!.args[3]!), 'and is gone after')
  assert.match(c!.send, /^scrypt\$\w+\$\w+\nscrypt\$\w+\$\w+\n$/)
  assert.ok(!JSON.stringify(c).includes(k.key))
  assert.deepEqual([k.way, k.shared, k.port, w.s.origin], ['system', false, 8080, 'http://127.0.0.1:8080'])
  assert.equal(await w.s.up(), true); assert.equal(w.calls.length, 1)
})
test('a newer app asks to bring it up to date with the same key, and opens the old one when that is not allowed', async () => {
  const old: Kept = { key: 'k', port: 8080, boardPort: 8443, shared: true, way: 'system', hash: 'old' }
  const no = world({ kept: old, up: true, code: 126 })
  assert.equal(await no.s.up(), true); assert.deepEqual(no.kept(), old, 'asked again at the next start')
  const yes = world({ kept: old, up: true, out: '== open to others\n' })
  assert.equal(await yes.s.up(), true); assert.equal(yes.kept()!.key, 'k'); assert.equal(yes.kept()!.shared, true); assert.notEqual(yes.kept()!.hash, 'old')
})
test('what went wrong is said in words, and nothing is kept of it', async () => {
  for (const [code, out, why, says] of [[126, '', 'denied', /password/], [127, '', 'denied', /terminal/], [3, 'x\nREFUSED: Another program uses the port 8080.\n', 'failed', /port 8080/], [1, '', 'failed', /Try again/]] as const) {
    const w = world({ code, out })
    assert.equal(await w.s.up(), false)
    assert.equal(w.s.state.trouble!.why, why); assert.match(w.s.state.trouble!.words, says); assert.equal(w.kept(), null)
  }
})
test('other computers can be let in, and a no changes nothing', async () => {
  const w = world(); await w.s.up()
  assert.equal(await w.s.share(true), true); assert.equal(w.calls.at(-1)!.args.at(-1), '0.0.0.0'); assert.equal(w.kept()!.shared, true)
  w.is.code = 126
  assert.equal(await w.s.share(false), false); assert.equal(w.kept()!.shared, true)
})
