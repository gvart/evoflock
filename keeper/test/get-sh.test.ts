import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const SCRIPT = new URL('../../deploy/get.sh', import.meta.url).pathname
/** The part of the script that downloads, with a server here in place of GitHub and a minute that takes two seconds. */
const part = () => {
  const s = readFileSync(SCRIPT, 'utf8'), f = /^get\(\) \{.*?^\}$/ms.exec(s)?.[0]
  assert.ok(f, 'get() is not there')
  assert.match(f, /--proto '=https'/); assert.match(f, /--speed-time 60/)
  return f.replace("--proto '=https'", "--noproxy '*'").replace('--speed-time 60', '--speed-time 2')
}

test('a download that breaks off or goes silent is tried again, and a no is taken as a no', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'get-sh-')), whole = 'x'.repeat(5000), tries: Record<string, number> = {}
  const server = createServer((req, res) => {
    const n = tries[req.url!] = (tries[req.url!] ?? 0) + 1
    if (req.url === '/no') { res.writeHead(404).end(); return }
    if (n > 1 && req.url !== '/never') { res.end(whole); return }
    res.write(whole.slice(0, 900))
    if (req.url !== '/silent') setTimeout(() => res.destroy(), 20)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  try {
    // it need not really wait between two tries
    mkdirSync(join(dir, 'bin')); writeFileSync(join(dir, 'bin', 'sleep'), '#!/bin/sh\n', { mode: 0o755 })
    const run = (path: string) => new Promise<{ code: number; err: string }>((r) => {
      execFile('bash', ['-c', `set -euo pipefail\n${part()}\nget -o "$1" "$2"`, 'sh', join(dir, 'out'), `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`],
        { env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` }, timeout: 60_000 }, (e, _out, err) => r({ code: e ? Number(e.code ?? 1) : 0, err }))
    })
    const [cut, no, never] = [await run('/cut'), await run('/no'), await run('/never')]
    assert.equal(cut.code, 0, cut.err)
    assert.match(cut.err, /The connection broke off\. Trying again\./)
    assert.deepEqual([no.code, tries['/no']], [22, 1])
    assert.notEqual(never.code, 0)
    assert.equal(tries['/never'], 3)
    assert.equal((await run('/silent')).code, 0)
    assert.equal(readFileSync(join(dir, 'out'), 'utf8'), whole)
    assert.equal(tries['/silent'], 2)
  } finally { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) }
})
