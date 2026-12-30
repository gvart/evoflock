import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tellDelivery } from '../src/project-serve.ts'

test('the relay is told what the teams may send out, with the word of the home, and a relay that is away breaks nothing', async (t) => {
  const got: { path: string; word: string; body: unknown }[] = []
  const s = createServer((req, res) => { const l: Buffer[] = []; req.on('data', (b: Buffer) => l.push(b)); req.on('end', () => { got.push({ path: `${req.method} ${req.url}`, word: req.headers.authorization ?? '', body: JSON.parse(Buffer.concat(l).toString()) }); res.writeHead(got.length === 2 ? 500 : 200); res.end('{}') }) })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { s.close(); s.closeAllConnections() })
  const said = t.mock.method(console, 'error', () => {})
  const d = { passes: [{ repo: 'a/b', number: 1, commit: 'c'.repeat(40), creature: 4, life: 1 }], undo: [], operators: [{ creature: 4, life: 1 }] }
  let word: string | undefined = 'the word'
  const tell = tellDelivery({ delivery: () => d }, `http://127.0.0.1:${(s.address() as AddressInfo).port}`, () => word)
  await tell()
  assert.deepEqual(got, [{ path: 'PUT /delivery', word: 'Bearer the word', body: d }])
  // the relay says no, there is no word, or nothing listens: nobody who works in a project hears of it
  await tell()
  assert.match(String(said.mock.calls.at(-1)!.arguments[0]), /did not take what the teams may send out \(500\)/)
  word = undefined
  await tell()
  assert.equal(got.length, 2)
  await tellDelivery({ delivery: () => d }, 'http://127.0.0.1:1', () => 'w')()
  assert.match(String(said.mock.calls.at(-1)!.arguments[0]), /could not be told/)
})
