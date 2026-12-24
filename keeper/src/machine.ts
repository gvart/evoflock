import { readdirSync, readFileSync, statfsSync } from 'node:fs'
import { cpus, uptime } from 'node:os'
import { join } from 'node:path'

/** The computer this runs on, as a person knows it: what it is, its room, how warm it is and since when it is on. Whatever
 *  cannot be read is null: in a container some of it is hidden, and a virtual machine has no warmth. */
export type Machine = { model: string | null; room: { free: number; total: number } | null; /** in °C */ warmth: number | null; feels: 'fine' | 'warm' | 'hot' | null; onSince: number | null }

const text = (file: string): string => { try { return readFileSync(file, 'utf8').replaceAll('\u0000', '').trim() } catch { return '' } }
// what makers leave in when they fill in nothing
const NO_NAME = /^(to be filled|default string|system (product|manufacturer)|not (specified|applicable)|none$|unknown|o\.?e\.?m)/i
const line = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)

function modelOf(root: string): string | null {
  const info = text(join(root, 'proc/cpuinfo'))
  // a Raspberry Pi says its own name here, also inside a container
  const board = /^Model\s*:\s*(.+)$/m.exec(info)?.[1] ?? text(join(root, 'proc/device-tree/model'))
  if (board) return line(board)
  const [maker, product] = ['sys_vendor', 'product_name'].map((f) => text(join(root, 'sys/class/dmi/id', f))).map((s) => (NO_NAME.test(s) ? '' : s)) as [string, string]
  if (product) return line(product.toLowerCase().startsWith(maker.toLowerCase()) ? product : `${maker} ${product}`)
  return line(/^model name\s*:\s*(.+)$/m.exec(info)?.[1] ?? (root === '/' ? cpus()[0]?.model ?? '' : '')) || null
}
/** Of the processor. The sensors of a board by itself say little. */
function warmthOf(root: string): number | null {
  const dir = join(root, 'sys/class/thermal')
  let zones: string[] = []
  try { zones = readdirSync(dir).filter((d) => d.startsWith('thermal_zone')) } catch { /* none */ }
  const all = zones.flatMap((z) => {
    const t = Number(text(join(dir, z, 'temp')) || NaN) / 1000
    return t > 0 && t < 130 && /cpu|pkg|soc|k10|core/i.test(text(join(dir, z, 'type'))) ? [t] : []
  })
  return all.length ? Math.round(Math.max(...all)) : null
}

/** `dir`: a folder on the disk that the creatures and what is kept of them share. */
export function readMachine(dir: string, now: number, o: { root?: string; up?: () => number } = {}): Machine {
  const root = o.root ?? '/'
  let room: Machine['room'] = null, onSince: number | null = null
  try { const s = statfsSync(dir); room = { free: s.bavail * s.bsize, total: s.blocks * s.bsize } } catch { /* null */ }
  // to the minute: it is worked out anew each time, and would not stand still
  try { onSince = Math.round((now - (o.up ?? uptime)() * 1000) / 60_000) * 60_000 } catch { /* null */ }
  const warmth = warmthOf(root)
  return { model: modelOf(root), room, warmth, feels: feelsOf(warmth), onSince }
}
// a Raspberry Pi begins to go slower at 80
const feelsOf = (t: number | null): Machine['feels'] => (t === null ? null : t < 70 ? 'fine' : t < 80 ? 'warm' : 'hot')

/** What a paired host says of itself, field by field. null: it is from before it could. */
export function cleanMachine(v: unknown): Machine | null {
  if (typeof v !== 'object' || v === null) return null
  const m = v as Record<string, unknown>, r = m.room as Record<string, unknown> | null | undefined
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null)
  const free = num(r?.free), total = num(r?.total), warmth = num(m.warmth)
  return { model: typeof m.model === 'string' ? line(m.model) || null : null, room: free !== null && total !== null ? { free, total } : null, warmth, feels: feelsOf(warmth), onSince: num(m.onSince) }
}
