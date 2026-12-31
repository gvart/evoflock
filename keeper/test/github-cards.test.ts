import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { github } from './fixtures/github.ts'
import { world } from './fixtures/tools-world.ts'
import { useExtensions } from '../src/connections.ts'
import { askFor } from '../src/extension-ask.ts'
import { readStore } from '../src/connection-store.ts'
// @ts-expect-error a page's file, without types
import { tileOf } from '../public/lib/extension-tiles.js'

const SHA = 'a'.repeat(40), PR = 'https://github.com/gvart/tide-clock/pull/20', RUN = 'https://github.com/gvart/tide-clock/actions/runs/7'
/** The extension that comes with the app, a connection somebody signed in to, a real relay, and a stand-in for GitHub. */
async function here(t: Parameters<typeof github>[0] & Parameters<typeof world>[0]) {
  useExtensions(null)
  const hub = await github(t); hub.add('gvart/tide-clock'); hub.add('gvart/elsewhere', { left: true })
  const x = await world(t, 'githubapp', { ...hub.signed })
  const card = async (link: string) => { const r = await x.send({ do: 'connection-card', link, fresh: true }); assert.ok(r.ok, r.error); return r.connect!.card }
  const press = (link: string, button: number, seen: object) => x.send({ do: 'connection-press', link, button, seen })
  return { hub, x, card, press, c: () => readStore(x.dir).connections.find((y) => y.id === x.id)! }
}

test('a link to a pull request becomes a card with a real sign-in at GitHub, and its buttons merge it and take it back', async (t) => {
  const { hub, card, press } = await here(t)
  hub.g.pulls[20] = { sha: SHA }
  const got = (await card(PR))!
  assert.deepEqual([got.extension, got.item.title, got.item.sha, got.item.state, got.old], ['github', 'Show summer time', SHA, 'open', false])
  assert.deepEqual((got.item.checks as { name: string }[]).map((c) => c.name), ['tests'])
  assert.deepEqual(got.item.changed, [{ name: 'clock.ts', added: 3, removed: 1 }])
  const at = (name: string) => got.buttons.findIndex((b: any) => b.name === name), input = { project: 'gvart/tide-clock', number: '20' }
  const merged = await press(PR, at('Merge'), { ...input, commit: SHA }); assert.ok(merged.ok, merged.error)
  assert.equal(merged.connect!.pressed!.says, 'Merged pull request 20 of gvart/tide-clock')
  const back = await press(PR, at('Take it back'), input); assert.ok(back.ok, back.error)
  assert.deepEqual(back.connect!.pressed, { says: 'Pull request 21 takes back 20 of gvart/tide-clock. Merge it when its checks passed', link: 'https://x/pull/21' })
  assert.deepEqual(hub.sent.map((s) => s.path), ['PUT /repos/gvart/tide-clock/pulls/20/merge', 'POST /graphql'])
})

test('a link to a failed build becomes a card, and its button tries it again', async (t) => {
  const { hub, card, press } = await here(t)
  hub.g.runs[7] = { name: 'Tests', status: 'completed', conclusion: 'failure' }
  const got = (await card(RUN))!
  assert.deepEqual([got.item.name, got.item.result, (got.item.jobs as unknown[]).length], ['Tests', 'failure', 1])
  const r = await press(RUN, got.buttons.findIndex((b: any) => b.name === 'Try again'), { project: 'gvart/tide-clock', run: '7' }); assert.ok(r.ok, r.error)
  assert.deepEqual(hub.sent.map((s) => s.path), ['POST /repos/gvart/tide-clock/actions/runs/7/rerun-failed-jobs'])
})

test('every path the GitHub extension reads is let through, and nothing outside the chosen projects', async (t) => {
  const { hub, x, card, c } = await here(t)
  hub.g.pulls[20] = { sha: SHA }; hub.g.runs[7] = { name: 'Tests', status: 'completed', conclusion: 'failure' }
  const file = JSON.parse(readFileSync(join(import.meta.dirname, '../extensions/github/evoflock-extension.json'), 'utf8')), vars: Record<string, string> = { owner: 'gvart', project: 'tide-clock', repo: 'gvart/tide-clock', number: '20', run: '7', branch: 'main', q: 'clock' }
  const paths = Object.values(file.reads as Record<string, { get?: string }>).flatMap((r) => (r.get ? [r.get.replace(/\{(\w+)\}/g, (_, k) => vars[k]!)] : []))
  assert.ok(paths.length > 10)
  for (const get of paths) assert.ok(await askFor(c(), { get: get.replace('/issues/20', '/issues/3') }), get)
  for (const get of ['/user', '/user/repos', '/repos/gvart', '/repos/gvart/tide-clock/../../../user', '/repos/gvart/tide-clock/%2e%2e/%2e%2e/%2e%2e/user', '/repos/gvart/tide-clock/x%2F..%2F..%2Fuser', '/search/code?q=x', '//evil.example/repos/a/b', '/tools']) {
    const asked = hub.asked.length
    if (get === '/tools') assert.ok(await askFor(c(), { get })); else await assert.rejects(askFor(c(), { get }), /can be read here|no path|not one of those/, get)
    assert.deepEqual(hub.asked.slice(asked).filter((a) => !/^GET \/user\/installations/.test(a)), [], get)
  }
  await assert.rejects(askFor(c(), { get: '/repos/gvart/elsewhere/pulls/1' }), /not one of those you chose/)
  assert.equal(await card('https://github.com/gvart/elsewhere/pull/1'), null)
  // an agent still has only the tools: a path is for the person's own screen
  await assert.rejects(x.raw('GET', '/repos/gvart/tide-clock/pulls/20'), /GET \/tools shows the tools/)
})

test('Home’s tile counts what waits at GitHub, and says so when GitHub does not answer', async (t) => {
  const tile = async (x: Awaited<ReturnType<typeof world>>) => tileOf((await x.send({ do: 'connection-tiles' })).connect!.tiles![0], { now: Date.now() }).answer
  assert.equal(await tile((await here(t)).x), '1 wait for you')
  const { hub, x } = await here(t)
  hub.g.good.clear(); hub.g.away = true
  assert.equal(await tile(x), 'GitHub did not answer')
})

test('no other extension of the app reads by a path: where one begins to, it needs a way like GitHub’s', () => {
  const dir = join(import.meta.dirname, '../extensions'), by = readdirSync(dir).filter((id) => Object.values(JSON.parse(readFileSync(join(dir, id, 'evoflock-extension.json'), 'utf8')).reads ?? {}).flat().some((r) => (r as { get?: string }).get))
  assert.deepEqual(by, ['github'])
})
