import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SensorState } from '../src/sensor-state.ts'
import { FileSensor, scanTree } from '../src/files.ts'

test('one files tick over 20 000 entries with the budgets off takes under 1.5 s of computing', () => {
  const d = mkdtempSync(join(tmpdir(), 'keeper-cost-'))
  const root = { name: 'home' as const, path: join(d, 'home'), skip: [] }
  for (let i = 0; i < 200; i++) {
    mkdirSync(join(root.path, `d${i}`), { recursive: true })
    for (let j = 0; j < 99; j++) writeFileSync(join(root.path, `d${i}`, `f${j}`), '')
  }
  const off = { maxEntries: Infinity, maxNames: Infinity, summaryBudget: Infinity }
  const scanned = scanTree(root, off)
  assert.equal(scanned.entries.size, 20_000)
  assert.deepEqual(scanned.capped, [])
  const state = new SensorState(join(d, 'sensors.db'))
  const sensor = new FileSensor(state, [root], () => {}, off)
  state.atomically(() => sensor.sample())
  const from = process.cpuUsage() // not the clock: other programs may hold this one up
  state.atomically(() => sensor.sample())
  const used = process.cpuUsage(from), ms = (used.user + used.system) / 1000
  console.log(`files tick: ${scanned.entries.size} entries in ${Math.round(ms)} ms`)
  assert.ok(ms < 1500, `${ms} ms`)
})
