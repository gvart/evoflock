import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hashPassword, startWeb } from '../src/web.ts'

const root = join(import.meta.dirname, '..', 'public')

test('every file of the page is served, and nothing outside its folder', async () => {
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw') } as Parameters<typeof startWeb>[0])
  const get = (p: string) => fetch(`http://127.0.0.1:${web.port}${p}`, { redirect: 'manual' })
  try {
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(js|css|html|svg)$/.test(f))
    assert.ok(files.length > 40)
    for (const f of files) { const r = await get(`/${f}`); assert.equal(r.status, 200, f); assert.equal(await r.text(), readFileSync(join(root, f), 'utf8'), f) }
    for (const p of ['/new', '/new/']) assert.equal((await get(p)).headers.get('location'), '/')
    assert.match(await (await get('/')).text(), /<title>Observatory/)
    for (const p of ['/README.md', '/none.js', '/lib', '/..%2fpackage.json', '/%252e%252e/package.json', '/lib/..%2f..%2fsrc/web.js', '/lib/../../app.css.js', '/lib/x/view.js']) assert.notEqual((await get(p)).status, 200, p)
  } finally { await web.close() }
})
