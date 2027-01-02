import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkPrefs, DEFAULTS, isKey, Settings } from '../src/settings.ts'

const file = () => join(mkdtempSync(join(tmpdir(), 'desk-')), 'sub', 'app.json')

test('settings are kept, and a broken file or value falls back to the default', () => {
  const f = file()
  const s = new Settings(f)
  assert.deepEqual(s.now, DEFAULTS)
  s.set({ onClose: 'sleep', origin: 'http://evoflock.local:8080' })
  assert.equal(new Settings(f).now.onClose, 'sleep')
  writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), theme: 'pink', origin: 'file:///x', key: 'A', edge: false, extra: 1 }))
  const again = new Settings(f).now
  assert.deepEqual([again.theme, again.origin, again.key, again.edge, again.onClose, 'extra' in again], ['dark', null, 'Alt+Space', false, 'sleep', false])
  writeFileSync(f, '{"half')
  assert.deepEqual(new Settings(f).now, DEFAULTS)
})

test('dark at first, also where an older file holds what nobody chose; a choice made since is kept', () => {
  const f = file(), s = new Settings(f)
  assert.equal(s.now.theme, 'dark')
  s.set({ theme: 'system' })
  assert.equal(new Settings(f).now.theme, 'system')
  const { darkFirst: _, ...older } = JSON.parse(readFileSync(f, 'utf8'))
  writeFileSync(f, JSON.stringify(older))
  assert.equal(new Settings(f).now.theme, 'dark')
  writeFileSync(f, JSON.stringify({ ...older, theme: 'light' }))
  assert.equal(new Settings(f).now.theme, 'light')
})

test('what was opened from evoflock.com before there is a house is there after a restart, and nothing else is taken for it', () => {
  const f = file()
  for (const good of ['#/agent/@ada-l/marlow', '#/agent/@ada-l/marlow/3', '#/pair/@ada-l/marlow/@bo/oslo', '#/version/new/@ada-l/marlow']) { new Settings(f).set({ opened: good }); assert.equal(new Settings(f).now.opened, good) }
  for (const bad of ['#/settings', '#/agent/@ada-l/../x', 'http://x', '#/agent/@ada-l/marlow?a=1', 3]) { writeFileSync(f, JSON.stringify({ opened: bad })); assert.equal(new Settings(f).now.opened, null, String(bad)) }
})

test('a page can change choices only, and only to what they can be', () => {
  assert.deepEqual(checkPrefs({ edge: false, key: 'Control+Shift+K', tellAsks: false, lookForUpdates: true }), { edge: false, key: 'Control+Shift+K', tellAsks: false, lookForUpdates: true })
  for (const bad of [null, [], { origin: 'http://x' }, { away: [] }, { toldVersion: '1.0.0' }, { edge: 1 }, { onClose: 'die' }, { toString: 1 }, { key: 'K' }]) assert.throws(() => checkPrefs(bad))
})

test('a key for every program has a modifier', () => {
  for (const good of ['', 'Alt+Space', 'Control+Alt+K', 'Command+Shift+F5', 'Super+1', 'Control+F12']) assert.ok(isKey(good), good)
  for (const bad of ['Space', 'K', 'Shift+K', 'Alt', 'Alt+Alt+K', 'Alt+é', 'Alt+F25', 3, null]) assert.ok(!isKey(bad), String(bad))
})
