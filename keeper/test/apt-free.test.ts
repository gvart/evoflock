import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

const SCRIPT = new URL('../../deploy/apt-free.sh', import.meta.url).pathname
/** Runs it, and gives what it said and how long it took. */
const wait = (lock: string, env: Record<string, string> = {}) => {
  const began = Date.now(), p = spawn('bash', [SCRIPT], { env: { ...process.env, APT_LOCKS: lock, APT_PAUSE: '0.1', ...env } })
  let out = ''
  p.stdout.on('data', (b: Buffer) => { out += b.toString() }); p.stderr.on('data', (b: Buffer) => { out += b.toString() })
  return { said: () => out, end: new Promise<{ code: number | null; out: string; ms: number }>((r) => p.on('close', (code) => r({ code, out, ms: Date.now() - began }))) }
}

// it reads /proc/locks, which only Linux has
test('an installation waits for the updates that the system makes by itself', { skip: process.platform !== 'linux' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apt-free-')), lock = join(dir, 'lock')
  try {
    writeFileSync(join(dir, 'free'), '')
    assert.deepEqual(await wait(join(dir, 'free')).end.then(({ code, out }) => ({ code, out })), { code: 0, out: '' })
    assert.equal((await wait(join(dir, 'never-there')).end).code, 0)
    // SQLite locks a file in the same way as apt
    const db = new DatabaseSync(lock)
    db.exec('create table t (a); begin exclusive')
    const w = wait(`${join(dir, 'free')} ${lock}`)
    const early = await Promise.race([w.end, new Promise<null>((r) => setTimeout(() => r(null), 900))])
    assert.equal(early, null, 'it did not wait')
    assert.match(w.said(), /^Another program installs something on this computer: .+\. This goes on when it is done\.\n$/)
    db.exec('commit')
    assert.equal((await w.end).code, 0)
    // it does not wait for ever
    db.exec('begin exclusive')
    const r = await wait(lock, { APT_WAIT: '2' }).end
    assert.equal(r.code, 0)
    assert.ok(r.ms >= 900 && r.ms < 10_000, String(r.ms))
    db.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
