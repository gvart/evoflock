// What writes down speech on this computer, and how it gets here: a model (NVIDIA Parakeet TDT 0.6B v3, CC BY 4.0, 25 European
// languages) and the program that runs it (sherpa-onnx, Apache 2.0). It is large, so it is no part of the app: it is fetched
// once, when the person asks for it. Only the very files that are named here by their hash are ever used.
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import unbzip2 from 'unbzip2-stream'

const NPM = 'https://registry.npmjs.org', V = '2.0.4'
/** hash: as npm writes it. size: how much is fetched. files: what of it is kept, by its last name; left out, all */
export type Part = { url: string; hash: string; size: number; into: string; files?: readonly string[] }
const program = (name: string, hash: string, size: number): Part => ({ url: `${NPM}/${name}/-/${name}-${V}.tgz`, hash: `sha512-${hash}`, size, into: `node_modules/${name}` })
const LIBRARIES: Record<string, Part> = Object.fromEntries(([
  ['linux-x64', 'jN2ZD8zg7WNLJtE9+qBytyQ6okyppEEfnjOZYE2dRQL1fLlfCwpA94y2W1RoF99dI6KxYHanvWILIqs0jsRSBQ==', 11_957_555],
  ['linux-arm64', 'iou2bxfwlEhQ+mx5D44dBL3RtpkZGdPmpFUrNEy2wORZRVJHZKSI4o+GyafWw/IkCpRF9eCGGZtFM0K1Nx6eMA==', 14_753_238],
  ['darwin-x64', '5xy7EAeHETMxumpvH9XVNCu6ObK9SuSdqgYUoU73Ov3POAh7VM0axUGjPrfenRrdfkoomcs2jaTg48NvHama1Q==', 12_045_255],
  ['darwin-arm64', 's4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q==', 10_822_267],
  ['win-x64', 'Lf1A2KpglbuiGpGDZYmZmsCmo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g==', 9_321_134],
  ['win-arm64', 'kYLuNMj2Gl+smZhqwrxeVa1t+TyM4Q/flcQ05aAWgt9xZp82augzRZCOozrROZ+Ez/z4teI1d92KmNp5tB/lww==', 8_901_508],
] as const).map(([p, hash, size]) => [p, program(`sherpa-onnx-${p}`, hash, size)]))
const MODEL: Part = {
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2',
  hash: 'sha256-RYlDJrA5SoC5KL5/gNrZN+lCdazQ672N41bJX01Tn50=', size: 488_140_948, into: 'model',
  files: ['encoder.int8.onnx', 'encoder.int8.weights', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt', 'ort.config', 'README.md'],
}
/** Null: it runs on no computer like this one. */
export function partsFor(platform: string, arch: string): Part[] | null {
  const lib = LIBRARIES[`${platform === 'win32' ? 'win' : platform}-${arch}`]
  return lib ? [program('sherpa-onnx-node', 'VAwp1vsgjFH7k9OyLiAldKujzEGW7fUqXxBLgYfxIA4nQoJL5sHbpuMA+xfT0bo6XIIlOMPQUMTHaVR96++BhA==', 15_399), lib, MODEL] : null
}
/** What it takes on the disk, once it is here and while it is being unpacked. */
export const STAYS = 720_000_000, NEEDS = 1_300_000_000

export class Trouble extends Error {}
const mark = (parts: Part[]) => parts.map((p) => p.hash).join(' ')
/** Whether all of it is there, and is what this version of the app wants. */
export function isHere(dir: string, parts: Part[]): boolean { try { return readFileSync(join(dir, 'here'), 'utf8') === mark(parts) } catch { return false } }

/** Fetches a file; what is there of it from before is not fetched again. */
async function fetchTo(at: string, p: Part, fetch_: typeof fetch, signal: AbortSignal, tell: (bytes: number) => void): Promise<void> {
  let have = existsSync(at) ? statSync(at).size : 0
  if (have > p.size) { rmSync(at); have = 0 }
  if (have < p.size) {
    const r = await fetch_(p.url, { signal, headers: have ? { range: `bytes=${have}-` } : {} })
    if (!r.ok || !r.body) throw new Trouble(`${new URL(p.url).host} answers ${r.status}.`)
    if (r.status !== 206) have = 0
    let got = have
    await pipeline(Readable.fromWeb(r.body as never), async function * (from) { for await (const c of from) { got += (c as Uint8Array).length; tell(got); yield c } }, createWriteStream(at, { flags: have ? 'a' : 'w' }), { signal })
  }
  const [kind, want] = [p.hash.slice(0, p.hash.indexOf('-')), p.hash.slice(p.hash.indexOf('-') + 1)], sum = createHash(kind)
  for await (const c of createReadStream(at)) sum.update(c as Buffer)
  if (sum.digest('base64') !== want) { rmSync(at); throw new Trouble('What was fetched is not what it should be, so it was thrown away.') }
}

/** Reads a tar and writes its files into one folder, each by its last name alone: nothing in it can lead out of there. */
export function untar(into: string, files?: readonly string[]) {
  let rest: Buffer = Buffer.alloc(0), left = 0, pad = 0, out: number | null = null
  return async function (from: AsyncIterable<Buffer>, tell: (bytes: number) => void = () => {}): Promise<string[]> {
    const names: string[] = []
    mkdirSync(into, { recursive: true })
    try {
      for await (const c of from) {
        rest = rest.length ? Buffer.concat([rest, c]) : c
        tell(c.length)
        for (;;) {
          if (left) {
            const n = Math.min(left, rest.length)
            if (!n) break
            if (out !== null) writeSync(out, rest, 0, n)
            rest = rest.subarray(n); left -= n
            if (left) break
            if (out !== null) { closeSync(out); out = null }
          }
          if (pad) { const n = Math.min(pad, rest.length); rest = rest.subarray(n); pad -= n; if (pad) break }
          if (rest.length < 512) break
          const head = rest.subarray(0, 512)
          rest = rest.subarray(512)
          if (!head[0]) continue
          const field = (a: number, n: number) => head.subarray(a, a + n).toString('utf8').replace(/\0.*$/s, ''), kind = field(156, 1), name = field(0, 100).split('/').at(-1)!
          left = Number.parseInt(field(124, 12).trim() || '0', 8)
          if (!Number.isSafeInteger(left) || left < 0) throw new Trouble('What was fetched can’t be unpacked.')
          pad = (512 - left % 512) % 512
          if ((kind === '0' || kind === '') && name && name !== '..' && !name.includes('\\') && (!files || files.includes(name))) {
            out = openSync(join(into, name), 'w', 0o600); names.push(name)
            if (!left) { closeSync(out); out = null }
          }
        }
      }
    } finally { if (out !== null) closeSync(out) }
    if (left || files?.some((f) => !names.includes(f))) throw new Trouble('What was fetched is not whole.')
    return names
  }
}

/** Brings all parts here. `tell`: how far it is, in percent. A try that broke off goes on where it was. */
export async function bring(dir: string, parts: Part[], o: { fetch: typeof fetch; signal: AbortSignal; tell(percent: number): void; needs?: number }): Promise<void> {
  if (isHere(dir, parts)) return
  mkdirSync(join(dir, 'coming'), { recursive: true, mode: 0o700 })
  const at = (i: number) => join(dir, 'coming', `${i}-${createHash('sha256').update(parts[i]!.hash).digest('hex').slice(0, 12)}`), has = (i: number) => (existsSync(at(i)) ? statSync(at(i)).size : 0)
  const disk = statfsSync(dir), needs = (o.needs ?? NEEDS) - parts.reduce((n, _p, i) => n + has(i), 0)
  if (disk.bavail * disk.bsize < needs) throw new Trouble(`It needs ${(needs / 1e9).toFixed(1)} GB of free space for a moment, and ${(STAYS / 1e9).toFixed(1)} GB afterwards.`)
  const all = parts.reduce((n, p) => n + p.size, 0)
  let before = 0, last = -1
  // unpacking takes a good part of the time too
  const tell = (part: number, from: number, to: number) => { const n = Math.floor(from + part * (to - from)); if (n !== last) { last = n; o.tell(n) } }
  for (const [i, p] of parts.entries()) { await fetchTo(at(i), p, o.fetch, o.signal, (n) => tell((before + n) / all, 0, 80)); before += p.size }
  const fresh = join(dir, 'fresh')
  rmSync(fresh, { recursive: true, force: true })
  let read = 0
  for (const [i, p] of parts.entries()) {
    const file = createReadStream(at(i), { signal: o.signal })
    file.on('data', (c) => { read += c.length; tell(read / all, 80, 100) })
    // what undoes bzip2 is a stream of the old kind
    await untar(join(fresh, p.into), p.files)(p.url.endsWith('.bz2') ? new Readable().wrap(file.pipe(unbzip2())) : file.pipe(createGunzip()))
  }
  writeFileSync(join(fresh, 'here'), mark(parts))
  for (const x of ['node_modules', 'model', 'here']) rmSync(join(dir, x), { recursive: true, force: true })
  for (const x of ['node_modules', 'model', 'here']) if (existsSync(join(fresh, x))) renameSync(join(fresh, x), join(dir, x))
  for (const x of ['fresh', 'coming']) rmSync(join(dir, x), { recursive: true, force: true })
}

export const RATE = 16_000
/** Cuts what was said into pieces that fit the model, where it is quietest: a word is not to be cut in two. */
export function pieces(sound: Float32Array, longest = 28 * RATE, earliest = 18 * RATE): Float32Array[] {
  const out: Float32Array[] = [], step = RATE / 20
  let from = 0
  while (sound.length - from > longest) {
    let cut = from + longest, least = Infinity
    for (let i = from + earliest; i + step <= from + longest; i += step / 2) {
      let loud = 0
      for (let k = i; k < i + step; k++) loud += sound[k]! ** 2
      if (loud < least) { least = loud; cut = i + step / 2 }
    }
    out.push(sound.subarray(from, cut)); from = cut
  }
  out.push(sound.subarray(from))
  return out
}
