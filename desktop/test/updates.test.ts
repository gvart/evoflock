import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare, lookForUpdate, newest, RELEASES } from '../src/updates.ts'

const release = (tag: string, names: string[], over = {}) => ({ draft: false, prerelease: false, html_url: `${RELEASES}/tag/${tag}`, assets: names.map((name) => ({ name })), ...over })
const look = (answer: () => Response, version = '0.9.0', platform = 'win32') => lookForUpdate({ fetch: async () => answer(), version, platform, now: 7 })

test('the newest installer for this system counts, not the newest release', () => {
  const all = [
    release('engine-9', ['engine.tgz']),
    release('v0.10.0', ['Wren-0.10.0-mac-arm64.dmg', 'Wren-0.10.0-linux-x64.AppImage']),
    release('v0.9.1', ['Wren-0.9.1-win-x64.exe', 'Wren-0.9.1-mac-arm64.dmg']),
    release('v1.0.0', ['Wren-1.0.0-win.exe'], { prerelease: true }), release('v2.0.0', ['Wren-2.0.0-win.exe'], { draft: true }),
    release('v3.0.0', ['Wren-3.0.0-win.exe'], { html_url: 'https://example.com/wren' }),
  ]
  assert.equal(newest(all, 'win32')?.version, '0.9.1')
  assert.deepEqual(newest(all, 'darwin'), { version: '0.10.0', url: `${RELEASES}/tag/v0.10.0` })
  assert.equal(newest(all, 'freebsd'), null)
  assert.ok(compare('0.10.0', '0.9.9') > 0 && compare('1.0.0', '1.0.0') === 0)
})

test('what comes of a look: newer, the newest, none published, or GitHub did not answer', async () => {
  const body = JSON.stringify([release('v0.9.1', ['Wren-0.9.1-win.exe'])])
  assert.deepEqual(await look(() => new Response(body)), { state: 'newer', version: '0.9.1', url: `${RELEASES}/tag/v0.9.1`, at: 7 })
  assert.equal((await look(() => new Response(body), '0.9.1')).state, 'newest')
  assert.equal((await look(() => new Response('[]'))).state, 'none')
  for (const bad of [() => new Response('{}'), () => new Response('x', { status: 403 }), () => { throw new Error('no network') }]) assert.equal((await look(bad)).state, 'failed')
})
