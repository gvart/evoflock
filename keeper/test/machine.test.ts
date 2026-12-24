import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { cleanMachine, readMachine } from '../src/machine.ts'
import { savePicture } from '../src/kind-pictures.ts'

const NOW = 1_800_000_000_000
function disk(t: { after(f: () => void): void }, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'machine-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), s) }
  return root
}
const read = (root: string) => readMachine(root, NOW, { root, up: () => 3600.4 })

test('a Raspberry Pi says what it is, its room, its warmth and since when it is on', (t) => {
  const m = read(disk(t, { 'proc/cpuinfo': 'processor\t: 0\n\nRevision\t: d04170\nModel\t\t: Raspberry Pi 5 Model B Rev 1.0\n', 'sys/class/thermal/thermal_zone0/type': 'cpu-thermal\n', 'sys/class/thermal/thermal_zone0/temp': '52300\n' }))
  assert.deepEqual([m.model, m.warmth, m.feels, m.onSince], ['Raspberry Pi 5 Model B Rev 1.0', 52, 'fine', NOW - 3_600_000])
  assert.ok(m.room!.total >= m.room!.free && m.room!.free > 0)
})

test('any other computer by its maker, or else its processor; what cannot be read is null', (t) => {
  const dmi = (sys_vendor: string, product_name: string) => ({ 'sys/class/dmi/id/sys_vendor': sys_vendor, 'sys/class/dmi/id/product_name': product_name, 'proc/cpuinfo': 'model name\t: Some CPU @ 3 GHz\n' })
  assert.equal(read(disk(t, dmi('LENOVO', 'ThinkCentre M70q'))).model, 'LENOVO ThinkCentre M70q')
  assert.equal(read(disk(t, dmi('HP', 'HP EliteDesk 800'))).model, 'HP EliteDesk 800')
  assert.equal(read(disk(t, dmi('To Be Filled By O.E.M.', 'System Product Name'))).model, 'Some CPU @ 3 GHz')
  const hot = read(disk(t, { 'sys/class/thermal/thermal_zone0/type': 'acpitz', 'sys/class/thermal/thermal_zone0/temp': '99000', 'sys/class/thermal/thermal_zone1/type': 'x86_pkg_temp', 'sys/class/thermal/thermal_zone1/temp': '81000' }))
  assert.deepEqual([hot.model, hot.warmth, hot.feels], [null, 81, 'hot'])
  const none = read(disk(t, {}))
  assert.deepEqual([none.model, none.warmth, none.feels], [null, null, null])
})

test('what a paired host says is taken field by field', () => {
  assert.deepEqual(cleanMachine({ model: 'Pi\n4', room: { free: 1, total: 2, x: 3 }, warmth: 75, feels: '<b>', onSince: 5, more: 1 }), { model: 'Pi 4', room: { free: 1, total: 2 }, warmth: 75, feels: 'warm', onSince: 5 })
  assert.deepEqual(cleanMachine({ model: 7, room: 'x', warmth: 'hot' }), { model: null, room: null, warmth: null, feels: null, onSince: null })
  assert.equal(cleanMachine(null), null)
})

test('pictures that nobody uses go after a day; one that is used stays', (t) => {
  const dir = disk(t, {})
  const png = (n: number) => { const b = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); b[23] = n; return b }
  const [a, b] = [savePicture(dir, png(1), new Set(), Date.now()), savePicture(dir, png(2), new Set(), Date.now())]
  assert.equal(readdirSync(dir).length, 2)
  for (const f of [a, b]) utimesSync(join(dir, f), 1000, 1000)
  const c = savePicture(dir, png(3), new Set([a]), Date.now())
  assert.deepEqual(readdirSync(dir).sort(), [a, c].sort())
  assert.throws(() => savePicture(dir, Buffer.from('GIF89a'), new Set(), 0), /must be a picture/)
})
