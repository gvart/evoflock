import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addCreature, isCreature, pathsOf, readRegistry, updateEntry } from '../src/creatures.ts'

test('the registry hands out ids from 2, each with its own uid, and ignores what it cannot read', () => {
  const k = mkdtempSync(join(tmpdir(), 'reg-'))
  assert.deepEqual(readRegistry(k), [])
  const a = addCreature(k, 5)
  const b = addCreature(k, 6)
  assert.deepEqual([a.id, a.uid, b.id, b.uid], [2, 60002, 3, 60003])
  assert.equal(a.enabled, false)
  updateEntry(k, 2, { enabled: true, containerId: 'abc' })
  assert.deepEqual(readRegistry(k).map((c) => [c.id, c.enabled, c.containerId]), [[2, true, 'abc'], [3, false, null]])
  assert.equal(isCreature(k, 1), true)
  assert.equal(isCreature(k, 3), true)
  assert.equal(isCreature(k, 4), false)
  writeFileSync(join(k, 'creatures.json'), JSON.stringify([{ id: 1, runtime: 'container', uid: 1 }, { id: 9, runtime: 'vm', uid: 1 }, 'x']))
  assert.deepEqual(readRegistry(k), [])
})

test('each creature has its own folders, env file, keeper data, lives folder and network', () => {
  const p = pathsOf({ keeperData: '/k', creaturesDir: '/var/lib/creatures', envDir: '/etc/creatures', livesDir: '/l' }, 7)
  assert.deepEqual(p, {
    root: '/var/lib/creatures/7', home: '/var/lib/creatures/7/home', data: '/var/lib/creatures/7/data', engine: '/var/lib/creatures/7/home/engine',
    envFile: '/etc/creatures/7.env', keeper: '/k/creatures/7', lives: '/l/c7', name: 'creature-7', network: 'creature-7', subnet: '10.90.7.0/24', gateway: '10.90.7.1',
  })
})
