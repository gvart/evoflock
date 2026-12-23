import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { CANVAS_DIR, copyCanvas, readCanvas, type CanvasIndex } from '../../src/canvas.ts'
import { makeWorld, T0 } from './seed.ts'

/** A world with a living creature whose canvas can be filled: each put() is a wake that changed it. */
export async function canvasWorld(o: Parameters<typeof makeWorld>[0] = {}) {
  let k = ''
  const w = await makeWorld({ settings: true, ...o, web: (dir) => ({ keeperData: (k = dir), ...o?.web?.(dir) }) })
  writeFileSync(join(k, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  writeFileSync(join(k, 'lives.json'), JSON.stringify([{ lifeId: 1, name: 'Moss', bornAt: T0 - 86_400_000, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }]))
  const home = mkdtempSync(join(k, 'home-')), dir = join(k, CANVAS_DIR)
  let t = T0 - 5 * 3_600_000
  const set = (f: (i: CanvasIndex) => void) => { const i = readCanvas(dir)!; f(i); writeFileSync(join(dir, 'index.json'), JSON.stringify(i)) }
  const put = async (files: Record<string, string>, picture?: Buffer | false) => {
    rmSync(join(home, 'canvas'), { recursive: true, force: true })
    for (const [p, d] of Object.entries(files)) { mkdirSync(dirname(join(home, 'canvas', p)), { recursive: true }); writeFileSync(join(home, 'canvas', p), d) }
    const v = (await copyCanvas({ home, owner: { uid: process.getuid!(), gid: process.getgid!() }, keeperData: k }, () => (t += 3_600_000 / 2)))!
    if (picture !== undefined) { set((i) => { i.versions.at(-1)!.picture = picture !== false }); if (picture) writeFileSync(join(dir, `${v.id}.png`), picture) }
    return v.id
  }
  return { w, k, put, set, picture: (id: string) => readFileSync(join(dir, `${id}.png`)) }
}

/** Stands in front of the observatory under the same address. `open`: a canvas, and the page around it, come without the headers that close it in,
 *  to see that an attack does get out there. `also` answers what the observatory has nothing for. */
export async function inFront(base: string, o: { open: boolean; /** the browser knows no list of allowed connections */ unknown?: boolean; also?: (req: IncomingMessage, res: ServerResponse) => boolean }) {
  const s = createServer((q, r) => {
    if (o.also?.(q, r)) return
    const u = new URL(base)
    const p = request({ host: u.hostname, port: u.port, path: q.url, method: q.method, headers: q.headers }, (a) => {
      const h = { ...a.headers }
      if (o.open && !q.url!.startsWith('/canvas/probe/')) for (const n of ['content-security-policy', 'connection-allowlist', 'x-dns-prefetch-control']) delete h[n]
      if (o.unknown) delete h['connection-allowlist']
      r.writeHead(a.statusCode!, h); a.pipe(r)
    })
    p.on('error', () => r.destroy()); q.pipe(p)
    r.on('close', () => p.destroy())
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return { port: (s.address() as AddressInfo).port, close: () => { s.close(); s.closeAllConnections() } }
}
