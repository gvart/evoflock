import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { agent } from './fixtures/agents.ts'
import { Environments, nameHere, placeHere } from '../src/environments.ts'
import { Federation } from '../src/federation.ts'
import { Hosts } from '../src/pairing.ts'
import { writeSetup } from '../src/setup.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'envs-'))
const host = (id: string, name: string) => ({ id, name, url: `https://${name}:8444`, pairedAt: 1, status: 'online' as const, lastSeen: 5, linked: false, machine: null })

test('what kind of place this is: as it was written down, else by what is to be seen', () => {
  const root = dir()
  assert.equal(placeHere({}, root), 'system')
  assert.equal(placeHere({ EVOFLOCK_PLACE: 'linux-vm' }, root), 'linux-vm')
  assert.equal(placeHere({ EVOFLOCK_PLACE: 'the moon' }, root), 'system', 'a word it does not know counts for nothing')
  mkdirSync(join(root, 'mnt/lima-cidata'), { recursive: true })
  assert.equal(placeHere({}, root), 'linux-vm')
  writeFileSync(join(root, '.dockerenv'), '')
  assert.equal(placeHere({}, root), 'docker')
  assert.equal(placeHere({ EVOFLOCK_PLACE: 'system' }, root), 'system')
})

test('environments: this computer and the paired ones, each with its name, its limit and who is the default', () => {
  const d = dir(), e = new Environments(d), known = (id: string) => ['here', 'h1', 'h2'].includes(id)
  const list = () => e.list({ kind: 'docker', machine: null }, [{ ...host('h1', 'attic'), kind: 'system' }, host('h2', 'shed')], new Map([['here', 2], ['h1', 1]]))
  assert.deepEqual(list().map((x) => [x.id, x.here, x.kind, x.called, x.name, x.most, x.lives, x.full, x.default]), [
    ['here', true, 'docker', 'This computer', null, null, 2, false, true],
    ['h1', false, 'system', 'attic', null, null, 1, false, false],
    ['h2', false, null, 'shed', null, null, 0, false, false],
  ])
  e.change('h1', { name: '  The\nattic  box ', most: 1, default: true }, known)
  e.change('here', { most: 3 }, known)
  assert.deepEqual(list().map((x) => [x.id, x.name, x.most, x.full, x.default]), [['here', null, 3, false, false], ['h1', 'The attic box', 1, true, true], ['h2', null, null, false, false]])
  assert.equal(statMode(join(d, 'environments.json')), 0o640)
  // taking back a name or a limit
  e.change('h1', { name: '', most: null }, known)
  assert.deepEqual(list().map((x) => [x.name, x.most, x.full])[1], [null, null, false])
  assert.throws(() => e.change('h9', { name: 'x' }, known), /no such environment/)
  assert.throws(() => e.change('here', { most: 0 }, known), /whole number from 1 to 500/)
  assert.throws(() => e.change('here', { most: 1.5 }, known), /whole number/)
  assert.throws(() => e.change('here', { name: 7 }, known), /must be text/)
  assert.throws(() => e.change('h1', { default: false }, known), /choose another/)
  // the default left the house: this computer is the default again, and nothing is kept of the one that left
  e.change('h1', { name: 'kept' }, known)
  e.forget('h1')
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'environments.json'), 'utf8')), { default: 'here', of: { here: { most: 3 } } })
  // a default that is no longer paired, in a file from elsewhere
  writeFileSync(join(d, 'environments.json'), JSON.stringify({ default: 'h7', of: { h7: { name: 'gone' }, '../x': { name: 'no' }, here: { most: 'many', name: 'Desk' } } }))
  assert.deepEqual(list().map((x) => [x.id, x.name, x.most, x.default]), [['here', 'Desk', null, true], ['h1', null, null, false], ['h2', null, null, false]])
  writeFileSync(join(d, 'environments.json'), 'not json')
  assert.equal(list()[0]!.default, true)
})
const statMode = (f: string) => statSync(f).mode & 0o777

async function world() {
  let hosts!: Hosts, fed!: Federation, k = ''
  const w = await makeWorld({ seed: false, web: (d) => { k = d; hosts = new Hosts(d, () => T0, { boardPort: 8443 }); fed = new Federation(hosts, () => T0); return { federation: { hosts, fed }, keeperData: d } } })
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(w.base + p, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, body: await r.json() as any }
  }
  return { w, k, hosts, fed, call, cookie }
}

test('Settings › Environments: the list, a change, a full one takes no birth, one that leaves takes its settings along', async () => {
  const { w, k, hosts, fed, call, cookie } = await world()
  writeSetup(k, { setupDone: true, passwordChanged: true, choices: {} })
  const a = await agent(hosts, 'attic')
  try {
    await fed.poll()
    const first = await call('GET', '/api/environments')
    assert.equal(first.status, 200)
    assert.equal(first.body.default, 'here')
    assert.deepEqual(first.body.environments.map((e: any) => [e.id, e.here, e.called, e.status, e.most, e.default]), [['here', true, nameHere() ?? 'This computer', 'online', null, true], ['h1', false, 'attic', 'online', null, false]])
    assert.ok(['docker', 'linux-vm', 'system'].includes(first.body.environments[0].kind))
    assert.equal(first.body.environments[0].machine.room.total > 0, true)
    assert.equal((await fetch(w.base + '/api/environments')).status, 401)
    assert.ok(!JSON.stringify(first.body).includes('BEGIN'), 'no certificates to the browser')

    const lives = first.body.environments[1].lives
    const ch = await call('PATCH', '/api/environments/h1', { name: 'Attic', most: Math.max(1, lives), default: true })
    assert.equal(ch.status, 200)
    assert.deepEqual([ch.body.default, ch.body.environments[1].name, ch.body.environments[1].full], ['h1', 'Attic', lives >= 1])
    assert.equal((await call('PATCH', '/api/environments/h5', { name: 'x' })).status, 404)
    assert.equal((await call('PATCH', '/api/environments/here', { most: -1 })).status, 400)
    assert.equal((await fetch(w.base + '/api/environments/here', { method: 'PATCH', headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"name":"x"}' })).status, 403)

    assert.ok(lives >= 1, 'somebody lives on that host')
    {
      const seen = a.seen.length
      const born = await call('POST', '/api/creatures', { host: 'h1', runtime: 'container', mode: 'with', lifespanDays: 3 })
      assert.equal(born.status, 409)
      assert.match(born.body.error, /^Attic is full: you set that at most \d+ live there\./)
      assert.equal(a.seen.length, seen, 'that host was not asked')
    }

    assert.equal((await call('DELETE', '/api/hosts/h1')).status, 200)
    const after = await call('GET', '/api/environments')
    assert.deepEqual(after.body.environments.map((e: any) => [e.id, e.default]), [['here', true]])
    assert.equal(after.body.default, 'here')
  } finally { await a.close(); await w.close() }
})

test('this computer goes by its own name: what was written down, else what the system says, else what the app around it told', () => {
  assert.equal(nameHere({ EVOFLOCK_NAME: '  Studio\tMac ' }, 'x'), 'Studio Mac')
  assert.equal(nameHere({}, 'nuc-attic.local'), 'nuc-attic')
  assert.equal(nameHere({}, 'office.fritz.box'), 'office')
  // a container, the small Linux of the app and a machine without a name say nothing
  for (const h of ['3f9c2ab41d07', 'localhost', 'evoflock', 'evoflock-place', 'lima-evoflock', '']) assert.equal(nameHere({}, h), null, h)
  const d = dir(), e = new Environments(d), known = (id: string) => ['here', 'h1'].includes(id)
  const here = (called: string | null) => e.list({ kind: 'docker', machine: null, called }, [host('h1', 'attic')], new Map())[0]!
  assert.deepEqual([here(null).called, here(null).own], ['This computer', false])
  e.change('here', { called: ' Vladlens\nMacBook Pro ' }, known)
  assert.deepEqual([here(null).called, here(null).own, here(null).name], ['Vladlens MacBook Pro', true, null])
  assert.equal(here('nuc').called, 'nuc', 'what the computer says of itself comes first')
  e.change('here', { name: 'Desk' }, known)
  assert.deepEqual([here(null).called, here(null).name], ['Vladlens MacBook Pro', 'Desk'])
  assert.throws(() => e.change('h1', { called: 'x' }, known), /only this computer/)
  assert.throws(() => e.change('here', { called: 7 }, known), /must be text/)
  e.change('here', { called: null }, known)
  assert.equal(here(null).own, false)
})

test('environments carry the version each runs, whether it upgrades itself, and an upgrade that runs there', () => {
  const e = new Environments(dir())
  const l = e.list({ kind: 'system', machine: null, version: '0.12.0', upgrades: true, upgrade: null }, [{ ...host('h1', 'attic'), version: '0.11.0', upgrades: true, upgrade: { to: '0.12.0', state: 'running', at: 7 } }, host('h2', 'shed')], new Map())
  assert.deepEqual(l.map((x) => [x.id, x.version, x.upgrades, x.upgrade]), [['here', '0.12.0', true, null], ['h1', '0.11.0', true, { to: '0.12.0', state: 'running', at: 7 }], ['h2', null, false, null]])
})

test('the house is erased from its computer only where it can, after the computer’s name was sent, and through the helper', async () => {
  const { w, k, call } = await world()
  writeSetup(k, { setupDone: true, passwordChanged: true, choices: {} })
  const was = process.env.EVOFLOCK_ERASES
  try {
    process.env.EVOFLOCK_ERASES = '0'
    const here = (await call('GET', '/api/environments')).body
    assert.equal(here.erases, false)
    const name = here.environments[0].name ?? here.environments[0].called
    assert.equal((await call('POST', '/api/house/erase', { name: 'something else' })).status, 400)
    assert.equal((await call('POST', '/api/house/erase', {})).status, 400)
    // one in a container, or without the script for it, sends the person to the command
    assert.equal((await call('POST', '/api/house/erase', { name })).status, 409)
    assert.ok(!w.sent.some((c) => (c as { do: string }).do === 'erase'))
    process.env.EVOFLOCK_ERASES = '1'
    assert.equal((await call('GET', '/api/environments')).body.erases, true)
    assert.deepEqual(await call('POST', '/api/house/erase', { name: ` ${name} ` }), { status: 200, body: { ok: true } })
    assert.deepEqual(w.sent.filter((c) => (c as { do: string }).do === 'erase'), [{ do: 'erase', name }])
    // never by the route for plain commands, which asks for no name: nor an upgrade
    const before = w.sent.length
    for (const c of [{ do: 'erase' }, { do: 'erase', name }, { do: 'upgrade', version: '0.12.0' }]) assert.equal((await call('POST', '/api/command', c)).status, 400)
    assert.equal(w.sent.length, before, 'nothing of it reached the helper')
  } finally {
    if (was === undefined) delete process.env.EVOFLOCK_ERASES; else process.env.EVOFLOCK_ERASES = was
    await w.close()
  }
})

test('Settings › Environments: a paired computer says its version and is upgraded only when asked; an old one is told apart', async () => {
  const { w, k, hosts, fed, call } = await world()
  writeSetup(k, { setupDone: true, passwordChanged: true, choices: {} })
  const a = await agent(hosts, 'attic', { version: '0.11.0' }), old = await agent(hosts, 'shed')
  try {
    await fed.poll()
    const list = async () => (await call('GET', '/api/environments')).body.environments.map((e: any) => [e.id, e.version, e.upgrades, e.upgrade?.state ?? null])
    const first = await list()
    assert.deepEqual(first.slice(1), [['h1', '0.11.0', true, null], ['h2', null, false, null]])
    assert.match(String(first[0][1]), /^\d+\.\d+\.\d+$/, 'this computer says its own')
    assert.ok(!a.seen.includes('POST /api/upgrade'), 'nothing is upgraded by itself')
    // what is no version goes nowhere
    assert.equal((await call('POST', '/api/environments/h1/upgrade', { version: '0.12.0 && reboot' })).status, 400)
    assert.equal((await call('POST', '/api/environments/h9/upgrade', { version: '0.12.0' })).status, 404)
    assert.deepEqual(await call('POST', '/api/environments/h1/upgrade', { version: '0.10.0' }), { status: 409, body: { ok: false, error: 'It runs 0.11.0 already.' } })
    // asked for: it is told, and says at once that it is on its way
    const up = await call('POST', '/api/environments/h1/upgrade', { version: '0.12.0' })
    assert.equal(up.status, 200)
    assert.deepEqual(up.body.environments.find((e: any) => e.id === 'h1').upgrade, { to: '0.12.0', state: 'running', at: 1 })
    assert.equal(a.seen.filter((x) => x === 'POST /api/upgrade').length, 2)
    // one from before it could do this answers something else: the page then shows the command
    assert.equal((await call('POST', '/api/environments/h2/upgrade', { version: '0.12.0' })).status, 502)
  } finally { await a.close(); await old.close(); await w.close() }
})
