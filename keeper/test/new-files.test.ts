import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hashPassword, startWeb } from '../src/web.ts'

const root = join(import.meta.dirname, '..', 'public', 'new')

test('every file of the new look is served, and nothing outside its folder', async () => {
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw') } as Parameters<typeof startWeb>[0])
  const get = (p: string) => fetch(`http://127.0.0.1:${web.port}${p}`, { redirect: 'manual' })
  try {
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(js|css|html|svg)$/.test(f))
    assert.ok(files.length > 40)
    for (const f of files) { const r = await get(`/new/${f}`); assert.equal(r.status, 200, f); assert.equal(await r.text(), readFileSync(join(root, f), 'utf8'), f) }
    assert.equal((await get('/new')).headers.get('location'), '/new/')
    assert.match(await (await get('/new/')).text(), /<title>Observatory/)
    for (const p of ['/new/README.md', '/new/none.js', '/new/lib', '/new/..%2fapp.js', '/new/%252e%252e/app.js', '/new/lib/../../app.css.js', '/new/lib/x/view.js']) assert.notEqual((await get(p)).status, 200, p)
  } finally { await web.close() }
})
