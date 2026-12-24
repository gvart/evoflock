// What the free model needs beside it: a place to download from, and a container runtime that runs a scripted server.
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startFakeOpenai } from '../../../engine/test/fixtures/fake-openai.mjs'
import type { Runner } from '../../src/container.ts'
import { OFFERS, type Offer } from '../../src/free-model.ts'

const listen = async (s: Server, port = 0) => { await new Promise<void>((r) => s.listen(port, '127.0.0.1', r)); return (s.address() as AddressInfo).port }
const gone = async (s: Server | null) => { if (!s) return; s.closeAllConnections(); await new Promise((r) => s.close(r)) }

export async function freeSide(script: Parameters<typeof startFakeOpenai>[0] = [{ text: 'hm' }]) {
  const body = Buffer.alloc(300_000, 'model ')
  const sha256 = createHash('sha256').update(body).digest('hex')
  const offers: Offer[] = OFFERS.map((x, i) => ({ ...x, sha256: i ? createHash('sha256').update('another').digest('hex') : sha256, bytes: body.length }))
  /** `cut`: a line breaks after so many bytes; `hold`: it stops there and says nothing; `wrong`: other bytes; `status`: an answer that is none */
  const net = { cut: 0, hold: 0, wrong: false, status: 0, ranges: [] as (string | undefined)[], auth: [] as (string | undefined)[] }
  const dir = join(mkdtempSync(join(tmpdir(), 'free-')), 'free-model')
  const arrived = async (n: number) => {
    const has = () => { try { return readdirSync(dir).some((f) => f.endsWith('.part') && statSync(join(dir, f)).size >= n) } catch { return false } }
    for (let i = 0; i < 1000 && !has(); i++) await sleep(5)
  }
  const files = createServer((q, r) => {
    if (q.url === '/token') return void r.end(JSON.stringify({ token: 'pass' }))
    net.auth.push(q.headers.authorization)
    net.ranges.push(q.headers.range)
    if (net.status) { r.statusCode = net.status; return void r.end() }
    const from = Number(/^bytes=(\d+)-$/.exec(q.headers.range ?? '')?.[1] ?? 0)
    const rest = (net.wrong ? Buffer.alloc(body.length, 'x') : body).subarray(from)
    r.writeHead(from ? 206 : 200, { 'content-length': rest.length })
    // only once all of it is written down there: on a busy machine a line that breaks sooner takes along what was not read yet
    if (net.cut) return void r.write(rest.subarray(0, net.cut), () => void arrived(from + Math.min(net.cut, rest.length)).then(() => r.destroy()))
    if (net.hold) return void r.write(rest.subarray(0, net.hold))
    r.end(rest)
  })
  const at = `http://127.0.0.1:${await listen(files)}`
  const chat = await startFakeOpenai(script)
  // a free port for the server that is started; it is free again until then
  const probe = createServer(), port = await listen(probe)
  await gone(probe)
  let up: Server | null = null
  const calls: { args: string[]; env?: Record<string, string> }[] = []
  const box = { image: false, noPull: false, dies: false, label: '' }
  const answer = async (args: string[], env?: Record<string, string>): Promise<string> => {
    calls.push({ args, env })
    const [verb, what] = args
    if (verb === 'image') { if (!box.image) throw new Error('no such image'); return 'sha256:1' }
    if (verb === 'pull') { if (box.noPull) throw new Error('no net'); box.image = true; return '' }
    if (verb === 'rmi') { box.image = false; return '' }
    if (verb === 'inspect') { if (!box.label) throw new Error('no such container'); return `${up !== null} ${box.label}\n` }
    if (verb === 'network' && what === 'inspect') throw new Error('no such network')
    if (verb === 'rm') { box.label = ''; const s = up; up = null; await gone(s); return '' }
    if (verb === 'run') {
      box.label = args[args.indexOf('--label') + 1]!.replace(/^free-model=/, '')
      if (box.dies) return 'c0ffee\n'
      const key = env?.LLAMA_API_KEY
      up = createServer(async (q, r) => {
        if (q.url === '/health') return void r.end('{"status":"ok"}')
        const chunks: Buffer[] = []
        for await (const c of q) chunks.push(c as Buffer)
        if (q.headers.authorization !== `Bearer ${key}`) { r.statusCode = 401; return void r.end('{}') }
        const a = await fetch(chat.url + q.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.concat(chunks) })
        r.writeHead(a.status, { 'content-type': a.headers.get('content-type')! })
        r.end(Buffer.from(await a.arrayBuffer()))
      })
      await listen(up, port)
      return 'c0ffee\n'
    }
    return ''
  }
  const runner: Runner = { kind: 'podman', run: () => { throw new Error('nothing here may hold up the helper') }, runAsync: (args, o) => answer(args, o?.env) }
  return {
    net, box, calls, offers, body, port, dir,
    options: { dir, runner, offers, image: 'reg/server@sha256:1', port, memory: 8e9, arch: 'x64', room: () => 1e12, token: `${at}/token`, blobs: `${at}/blobs/`, waitMs: 10, startMs: 2000, silentMs: 300 },
    /** its server goes away by itself */
    down: async () => { const s = up; up = null; await gone(s) },
    get up() { return up !== null },
    close: async () => { const s = up; up = null; await gone(s); await gone(files); await chat.close() },
  }
}
