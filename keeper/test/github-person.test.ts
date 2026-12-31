import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { github } from './fixtures/github.ts'
import { world } from './fixtures/tools-world.ts'
import { GITHUB_PERSON } from '../src/github-person.ts'
import { GITHUB_TOOLS } from '../src/tool-github.ts'
import { inputsOf, type At } from '../src/tool-kit.ts'

const SHA = 'a'.repeat(40), pr = { project: 'gvart/tide-clock', number: 20, commit: SHA }
async function person(t: TestContext) {
  const hub = await github(t); hub.add('gvart/tide-clock'); hub.add('gvart/read', { permissions: { push: false } }); hub.add('gvart/elsewhere', { left: true })
  // agents work as the app here: the person's press must not
  hub.g.app = { made: [] }
  const at = { values: { ...hub.signed }, signal: AbortSignal.timeout(20_000), zone: 'UTC', now: Date.now(), key: 'x' } as unknown as At
  const press = async (name: string, a: Record<string, unknown>) => { const tool = GITHUB_PERSON.find((x) => x.name === name)!; return JSON.parse((await tool.run(inputsOf(tool, a), at, [])).body.toString()) }
  return { hub, press }
}

test('merge: only the commit that was shown, only when every check passed, in the person’s own name', async (t) => {
  const { hub, press } = await person(t), no = async (one: object, why: RegExp, a: object = {}) => { hub.g.pulls[20] = { sha: SHA, ...one } as never; await assert.rejects(press('merge', { ...pr, ...a }), why) }
  await no({ sha: 'b'.repeat(40) }, /pushed since you looked/)
  await no({ checks: [['tests', 'failure'], ['lint', 'success']] }, /a check failed: tests$/)
  await no({ checks: [['tests', 'queued']] }, /still run: tests$/)
  await no({}, /whole commit/, { commit: 'aaaaaaa' })
  await no({}, /not one of those you chose/, { project: 'gvart/elsewhere' })
  await no({}, /only read/, { project: 'gvart/read' })
  await assert.rejects(press('merge', { project: pr.project, number: 20 }), /needs commit/)
  assert.deepEqual(hub.sent, [], 'what was refused changed nothing')
  hub.g.pulls[20] = { sha: SHA }
  assert.deepEqual(await press('merge', { ...pr, number: '20' }), { merged: true, commit: 'e'.repeat(40), into: 'main' })
  assert.deepEqual(hub.sent, [{ path: 'PUT /repos/gvart/tide-clock/pulls/20/merge', body: { sha: SHA, merge_method: 'squash' } }])
  assert.deepEqual(hub.g.as, ['me'])
  assert.match((await press('merge', pr)).note, /merged already/)
  assert.equal(hub.sent.length, 1)
})

test('take back opens a pull request that undoes it, and merges nothing by itself', async (t) => {
  const { hub, press } = await person(t)
  hub.g.pulls[20] = { sha: SHA }
  await assert.rejects(press('take_back', { project: pr.project, number: 20 }), /was not merged/)
  hub.g.pulls[20] = { sha: SHA, merged: true }
  assert.equal((await press('take_back', { project: pr.project, number: 20 })).number, 21)
  assert.deepEqual(hub.sent.map((s) => s.path), ['POST /graphql'])
  assert.deepEqual(hub.g.as, ['me'])
})

test('try again starts the failed jobs of a build, and only of one that failed', async (t) => {
  const { hub, press } = await person(t), run = { project: pr.project, run: 7 }
  hub.g.runs[7] = { name: 'Tests', status: 'in_progress', conclusion: null }
  await assert.rejects(press('try_again', run), /still runs/)
  hub.g.runs[7] = { name: 'Tests', status: 'completed', conclusion: 'success' }
  await assert.rejects(press('try_again', run), /did not fail/)
  hub.g.runs[7] = { name: 'Tests', status: 'completed', conclusion: 'failure' }
  assert.equal((await press('try_again', run)).started, true)
  assert.deepEqual(hub.sent.map((s) => s.path), ['POST /repos/gvart/tide-clock/actions/runs/7/rerun-failed-jobs'])
})

test('no agent has these, and every button of the extension names one that takes what it gives', () => {
  const agents = new Set(GITHUB_TOOLS.map((x) => x.name))
  assert.deepEqual(GITHUB_PERSON.filter((x) => agents.has(x.name)), [])
  const { cards } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'extensions', 'github', 'evoflock-extension.json'), 'utf8'))
  const buttons = cards.flatMap((c: any) => c.buttons).filter((b: any) => b.tool)
  assert.deepEqual(buttons.map((b: any) => b.tool).sort(), ['merge', 'take_back', 'try_again'])
  for (const b of buttons) { const tool = GITHUB_PERSON.find((x) => x.name === b.tool)!; assert.deepEqual(Object.keys(b.input).sort(), [...tool.needs].sort()) }
})

test('an agent that calls them by name through its connection is refused, and nothing is asked of GitHub or of the person', async (t) => {
  const hub = await github(t), x = await world(t, 'githubapp', hub.signed, 'alone', {}); hub.add('gvart/tide-clock')
  hub.g.pulls[20] = { sha: SHA }; hub.g.runs[7] = { name: 'Tests', status: 'completed', conclusion: 'failure' }
  for (const [name, a] of [['merge', pr], ['take_back', { project: pr.project, number: 20 }], ['try_again', { project: pr.project, run: 7 }]] as const) await assert.rejects(x.use(name, a), new RegExp(`there is no tool .*${name}`))
  assert.deepEqual(hub.sent, [])
  assert.deepEqual((await x.person('')).asks, [])
})
