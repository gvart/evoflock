import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { AppUpdater } from 'electron-updater'
import { canInstall, compare, Installer, lookForUpdate, newest, RELEASES } from '../src/updates.ts'

const release = (tag: string, names: string[], over = {}) => ({ draft: false, prerelease: false, html_url: `${RELEASES}/tag/${tag}`, assets: names.map((name) => ({ name })), ...over })
const look = (answer: () => Response, version = '0.9.0', platform = 'win32') => lookForUpdate({ fetch: async () => answer(), version, platform, now: 7, installs: true })

test('the newest installer for this system counts, not the newest release', () => {
  const all = [
    release('engine-9', ['engine.tgz']),
    release('v0.10.0', ['Evoflock-0.10.0-mac-arm64.dmg', 'Evoflock-0.10.0-linux-x64.AppImage']),
    release('v0.9.1', ['Evoflock-0.9.1-win-x64.exe', 'Evoflock-0.9.1-mac-arm64.dmg']),
    release('v1.0.0', ['Evoflock-1.0.0-win.exe'], { prerelease: true }), release('v2.0.0', ['Evoflock-2.0.0-win.exe'], { draft: true }),
    release('v3.0.0', ['Evoflock-3.0.0-win.exe'], { html_url: 'https://example.com/evoflock' }),
  ]
  assert.equal(newest(all, 'win32')?.version, '0.9.1')
  assert.deepEqual(newest(all, 'darwin'), { version: '0.10.0', url: `${RELEASES}/tag/v0.10.0` })
  assert.equal(newest(all, 'freebsd'), null)
  // as GitHub answers once the repository has the new name
  const url = 'https://github.com/gvart/evoflock/releases/tag/v1.1.0'
  assert.deepEqual(newest([release('v1.1.0', ['Evoflock-1.1.0-win.exe'], { html_url: url })], 'win32'), { version: '1.1.0', url })
  assert.ok(compare('0.10.0', '0.9.9') > 0 && compare('1.0.0', '1.0.0') === 0)
})

test('what comes of a look: newer, the newest, none published, or GitHub did not answer', async () => {
  const body = JSON.stringify([release('v0.9.1', ['Evoflock-0.9.1-win.exe'])])
  assert.deepEqual(await look(() => new Response(body)), { state: 'newer', version: '0.9.1', url: `${RELEASES}/tag/v0.9.1`, at: 7, installs: true, percent: null })
  assert.equal((await look(() => new Response(body), '0.9.1')).state, 'newest')
  assert.equal((await look(() => new Response('[]'))).state, 'none')
  for (const bad of [() => new Response('{}'), () => new Response('x', { status: 403 }), () => { throw new Error('no network') }]) assert.equal((await look(bad)).state, 'failed')
})

test('only an installed app is replaced', () => {
  const at = (o: object) => canInstall({ packaged: true, platform: 'linux', signedForMac: false, resources: '/nowhere', env: {}, ...o })
  assert.deepEqual([at({}), at({ env: { APPIMAGE: '/home/a/Evoflock.AppImage' } }), at({ platform: 'win32' }), at({ platform: 'darwin' }), at({ platform: 'darwin', signedForMac: true }), at({ platform: 'win32', packaged: false })], [false, true, true, false, true, false])
})

test('it is fetched only when asked, a .deb never asks for a password at quitting, and what goes wrong later is told too', async () => {
  const done: string[] = []
  let there = true
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => ({ isUpdateAvailable: there, updateInfo: { version: '0.9.1' } }),
    downloadUpdate: async () => { for (const percent of [0.4, 1.2, 1.9, 100]) updater.emit('download-progress', { percent }) },
    quitAndInstall: (silent: boolean, again: boolean) => done.push(`quit ${silent} ${again}`),
  })
  const make = (platform: string, env = {}) => new Installer(updater as unknown as AppUpdater, { percent: (n) => done.push(`${n} %`), failed: (e) => done.push(e.message) }, platform, env)
  const asIs = updater as unknown as AppUpdater
  make('linux', { APPIMAGE: '/a' })
  assert.equal(asIs.autoInstallOnAppQuit, true)
  updater.removeAllListeners()
  const i = make('linux')
  assert.deepEqual([asIs.autoInstallOnAppQuit, asIs.autoDownload, asIs.requestHeaders], [false, false, { 'x-user-staging-id': 'none' }])
  assert.equal(await i.fetch(), '0.9.1')
  updater.emit('error', new Error('not signed by the same'))
  i.restart()
  assert.deepEqual(done, ['1 %', '100 %', 'not signed by the same', 'quit true true'])
  there = false
  await assert.rejects(i.fetch(), /nothing for this system/)
})
