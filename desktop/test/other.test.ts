import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ssh2 from 'ssh2'
import { addressHere, HouseFile, Homes, type OtherState } from '../src/homes.ts'
import { nameOf, thereFrom, unfitThere } from '../src/other.ts'

const PI = 'system=Linux\nkind=aarch64\nuid=1000\napt=yes\nsystemd=yes\nsudo=yes\nmemory=8000000\ndisk=50000000\n'

test('an address is read as people write it', () => {
  assert.deepEqual(thereFrom('pi@pi.local', ''), { host: 'pi.local', port: 22, user: 'pi' })
  assert.deepEqual(thereFrom('ssh me@10.0.0.2:2222', 'pi'), { host: '10.0.0.2', port: 2222, user: 'pi' })
  assert.equal(nameOf(thereFrom('10.0.0.2:2222', 'pi')), '10.0.0.2:2222')
  for (const [a, u] of [['', 'pi'], ['pi.local', ''], ['a b', 'pi'], ['pi.local', '-oProxyCommand=x'], ['pi.local:99999', 'pi']] as const) assert.throws(() => thereFrom(a, u), `${a} ${u}`)
})

test('a computer on which Evoflock can’t live is told apart before anything is copied', () => {
  assert.equal(unfitThere(PI), null)
  for (const [from, to, says] of [['Linux', 'Darwin', /macOS/], ['aarch64', 'armv7l', /32-bit/], ['apt=yes', 'x=y', /Debian/], ['sudo=yes', 'x=y', /sudo/], ['memory=8000000', 'memory=500000', /memory/], ['disk=50000000', 'disk=100', /disk/]] as const) assert.match(unfitThere(PI.replace(from, to))!, says)
})

test('the address others can use is not the one for this computer alone', () => {
  const all = { lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], en0: [{ family: 'IPv4', internal: false, address: '192.168.1.7' }] } as unknown as Parameters<typeof addressHere>[1]
  assert.equal(addressHere('::ffff:10.0.0.4', all), '10.0.0.4')
  assert.equal(addressHere('fe80::1', all), '192.168.1.7')
  assert.equal(addressHere('127.0.0.1', all), '192.168.1.7')
  assert.equal(addressHere(undefined, {}), null)
})

/** An SSH server that pretends to be a Raspberry Pi. */
async function pi(password: string, o: { look?: string; refuses?: string; hangs?: boolean; there?: string } = {}) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'pkcs1', format: 'pem' } })
  const got = { commands: [] as string[], secrets: '', tar: 0 }
  const s = new ssh2.Server({ hostKeys: [privateKey] }, (c) => {
    c.on('error', () => {})
    c.on('authentication', (a) => (a.method === 'password' && a.password === password ? a.accept() : a.reject(['password'])))
    c.on('ready', () => c.on('session', (ok) => ok().on('exec', (accept, _r, { command }) => {
      const ch = accept(), end = (code: number, out = '') => { ch.write(out); ch.exit(code); ch.end() }
      got.commands.push(command)
      if (command.includes('uname')) return end(0, o.look ?? PI)
      if (command.startsWith('d=$(mktemp')) return end(0, '/tmp/evoflock-abcdefgh\n')
      if (command.startsWith('rm -rf')) return end(0)
      if (command.startsWith('tar')) { ch.on('data', (b: Buffer) => { got.tar += b.length }); ch.on('end', () => end(0)); return }
      let sent = '', asked = false
      ch.on('data', (b: Buffer) => {
        sent += b
        if (command.endsWith('-k true')) { if (sent.includes('\n')) end(sent === `${password}\n` ? 0 : 1); return }
        if (o.there && !command.endsWith(' take')) return end(3, `THERE: ${o.there}\nREFUSED: Evoflock was put there in another way.\n`)
        if (o.refuses) return end(3, `REFUSED: ${o.refuses}\n`)
        if (!command.includes('host-agent')) { if (sent.split('\n').length === 4) { got.secrets = sent; ch.write('\n== packages\nGet:1 x\n'); end(0) } return }
        if (!asked) { asked = true; ch.write('== packages\n'); setTimeout(() => ch.write('\n== co'), 5); setTimeout(() => ch.write('de\n'), 10) } else { got.secrets = sent; end(0) }
      })
    })))
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  servers.push(s)
  return { got, address: `127.0.0.1:${(s.address() as AddressInfo).port}` }
}
const servers: { close(): void }[] = []
after(() => servers.forEach((s) => s.close()))

function homes(o: { trusts?: boolean; file?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'homes-')), source = join(dir, 'src'), file = o.file ?? join(dir, 'houses.json')
  for (const p of ['deploy', 'engine', 'keeper']) { mkdirSync(join(source, p), { recursive: true }); writeFileSync(join(source, p, 'a'), 'a') }
  let asked = 0, codes = 0
  delete process.env.SSH_AUTH_SOCK
  const h: Homes = new Homes({
    file, home: dir, source, timeZone: 'UTC', origin: () => 'http://evoflock.local:8080', answers: async () => true, code: async () => { codes++; return 'ABCD-EFGH-JK' },
    changed: () => { if (h.other.ask) { asked++; const y = o.trusts !== false; setTimeout(() => h.trust(y), 0) } },
  })
  return { h, file, asked: () => asked, codes: () => codes }
}

test('a house is put on another computer: the person says yes to its key once, and the app keeps the way in', async () => {
  const p = await pi('pa ss$1'), w = homes()
  const origin = await w.h.build({ address: p.address, user: 'pi', password: 'pa ss$1' })
  assert.equal(origin, 'http://127.0.0.1:8080')
  assert.equal(w.asked(), 1)
  assert.ok(p.got.tar > 100)
  const [pass, hash, keyHash] = p.got.secrets.split('\n')
  assert.equal(pass, 'pa ss$1')
  assert.match(hash!, /^scrypt\$/); assert.match(keyHash!, /^scrypt\$/)
  assert.ok(w.h.keyOf(origin), 'the key')
  assert.ok(!p.got.commands.join('\n').includes('pa ss$1') && !p.got.commands.join('\n').includes(w.h.keyOf(origin)!), 'nothing secret on a command line')
  assert.match(p.got.commands.at(-1)!, /^rm -rf \/tmp\/evoflock-/)
  assert.ok(!JSON.stringify(new HouseFile(w.file).now).includes('pa ss'), 'the password is not kept')
  await w.h.build({ address: p.address, user: 'pi', password: 'pa ss$1' })
  assert.equal(w.asked(), 1, 'known by now')
})

test('a house that was put there in another way: nothing is changed until the person says so, and then the app keeps it up to date', async () => {
  const p = await pi('pw', { there: '9000 yes' }), w = homes(), j = { address: p.address, user: 'pi', password: 'pw' }
  await assert.rejects(w.h.build(j), /already runs there/)
  assert.deepEqual([w.h.other.already, w.h.other.error, w.h.other.working], [{ origin: 'http://127.0.0.1:9000', can: true }, '', false])
  const origin = await w.h.build({ ...j, take: true })
  assert.ok(w.h.keyOf(origin), 'the app has a key of its own now')
  assert.equal((w.h.other as OtherState).already, null)
  const old = await pi('pw', { there: '8080 no' })
  await assert.rejects(w.h.build({ ...j, address: old.address }), /already runs there/)
  assert.deepEqual(w.h.other.already, { origin: 'http://127.0.0.1:8080', can: false })
  w.h.clear()
  assert.equal((w.h.other as OtherState).already, null)
})

test('a computer joins the open house: its code is made only when it is asked for', async () => {
  const p = await pi('pw'), w = homes()
  await w.h.join({ address: p.address, user: 'pi', password: 'pw' })
  assert.equal(w.codes(), 1)
  assert.equal(p.got.secrets, 'pw\nABCD-EFGH-JK\n')
  assert.ok(p.got.commands.some((c) => c.endsWith("host-agent 'http://evoflock.local:8080'")))
  assert.deepEqual([w.h.other.step, w.h.other.working], ['done', false])
})

test('nothing is sent to a computer that the person does not know, or whose key is another one now', async () => {
  const p = await pi('pw'), no = homes({ trusts: false })
  await assert.rejects(no.h.build({ address: p.address, user: 'pi', password: 'pw' }), /Nothing was sent/)
  assert.deepEqual(p.got.commands, [])
  const w = homes()
  w.h.file.set({ prints: { [p.address]: 'SHA256:other' } })
  await assert.rejects(w.h.build({ address: p.address, user: 'pi', password: 'pw' }), /another key/)
  assert.deepEqual([p.got.commands, w.asked()], [[], 0])
})

test('what goes wrong there is said in plain words', async () => {
  const w = homes(), p = await pi('pw')
  await assert.rejects(w.h.build({ address: p.address, user: 'pi', password: 'wrong' }), /name or the password/)
  await assert.rejects(w.h.build({ address: '127.0.0.1:1', user: 'pi', password: 'pw' }), /SSH/)
  const mac = await pi('pw', { look: 'system=Darwin\nkind=arm64\n' })
  await assert.rejects(w.h.build({ address: mac.address, user: 'pi', password: 'pw' }), /macOS/)
  const old = await pi('pw', { refuses: 'Evoflock already runs there.' })
  await assert.rejects(w.h.build({ address: old.address, user: 'pi', password: 'pw' }), /^Error: Evoflock already runs there\.$/)
  assert.equal(w.h.other.error, 'Evoflock already runs there.')
  assert.equal(w.h.keyOf('http://127.0.0.1:8080'), null)
})
