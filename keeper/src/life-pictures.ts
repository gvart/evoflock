import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CANVAS_COPIES } from './canvas.ts'
import { checkRel } from './home-files.ts'

/** The pictures that somebody whose life is over left behind: those in its home and its canvas, read from the archive of that
 *  life. Nobody writes there any more, but it holds what the creature made, links to elsewhere too: none is followed. */

export type LeftPicture = { path: string; at: number; size: number }
const ROOTS = ['home', 'canvas'] as const
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' }
const MAX_LOOKED = 20_000, MAX_DEEP = 12
export const MAX_PICTURES = 300, MAX_PICTURE = 20 * 1024 * 1024

export const pictureType = (name: string): string | null => TYPES[/\.([a-z]+)$/i.exec(name)?.[1]!.toLowerCase() ?? ''] ?? null
const shown = (rel: string): boolean => { try { checkRel(rel); return true } catch { return false } }

/** The newest first. `more`: there are others, or not all folders were looked through. */
export async function picturesLeft(archive: string): Promise<{ pictures: LeftPicture[]; more: boolean }> {
  const found: LeftPicture[] = []
  let looked = 0, more = false
  const walk = async (rel: string, deep: number): Promise<void> => {
    let list
    try { list = await readdir(join(archive, rel), { withFileTypes: true }) } catch { return }
    for (const d of list) {
      if (++looked > MAX_LOOKED || deep > MAX_DEEP) { more = true; return }
      const p = `${rel}/${d.name}`
      if (d.name === 'node_modules' || d.name.startsWith('.') || !shown(p)) continue
      if (d.isDirectory()) await walk(p, deep + 1)
      else if (d.isFile() && pictureType(d.name)) try { const s = await lstat(join(archive, p)); found.push({ path: p, at: Math.round(s.mtimeMs), size: s.size }) } catch { /* it cannot be read */ }
    }
  }
  for (const r of ROOTS) if (await plain(archive, [r], 'folder')) await walk(r, 0)
  found.sort((a, b) => b.at - a.at || (a.path < b.path ? -1 : 1))
  return { pictures: found.slice(0, MAX_PICTURES), more: more || found.length > MAX_PICTURES }
}

/** Whether each step on the way is what it seems, and no link. */
async function plain(archive: string, parts: string[], last: 'file' | 'folder'): Promise<boolean> {
  let p = archive
  for (const [i, x] of parts.entries()) {
    p = join(p, x)
    try { const s = await lstat(p); if (!(i === parts.length - 1 && last === 'file' ? s.isFile() && s.size <= MAX_PICTURE : s.isDirectory())) return false } catch { return false }
  }
  return true
}
export async function pictureLeft(archive: string, rel: unknown): Promise<{ data: Buffer; type: string } | null> {
  let parts: string[]
  try { parts = checkRel(rel) } catch { return null }
  const type = pictureType(parts.at(-1)!)
  if (!type || parts.length < 2 || !(ROOTS as readonly string[]).includes(parts[0]!) || parts.some((x) => x.startsWith('.')) || !await plain(archive, parts, 'file')) return null
  try { return { data: await readFile(join(archive, ...parts)), type } } catch { return null }
}
export const canvasLeft = (archive: string): string => join(archive, CANVAS_COPIES)
