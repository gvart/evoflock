import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isCategory } from './purposes.ts'
import type { Category } from './bench-pack.ts'

/** What an agent prepared for the page of a draft of its own on evoflock.com: words only. The person reads it in the steps
 *  that publish, changes what they like, and publishes or sends it back. Nothing here reaches evoflock.com: the key for
 *  that is in the desktop app alone, and no agent has it. One for each draft of each writer; a new one takes its place. */
export type Prepared = {
  /** the draft, by the name inside its file */ draft: string; by: number; life: number; at: number
  tagline: string; category: Category | null; /** the text of its page, Markdown and blocks */ about: string
  example: { job: string; answer: string; model: string } | null; /** what is new, for a version */ notes: string
  /** to the person: what to look at */ note: string
  /** waiting: to be read. back: the person wants it changed, with `said`. done: published */ state: 'waiting' | 'back' | 'done'; said?: string
}
export const MOST = { tagline: 120, about: 8000, job: 300, answer: 2000, model: 60, notes: 300, note: 500, said: 500 } as const
const MAX_KEPT = 200
export class BadPublication extends Error {}

const line = (v: unknown, name: string, most: number, need = false): string => {
  if (v === undefined || v === null) { if (need) throw new BadPublication(`give ${name}`); return '' }
  if (typeof v !== 'string') throw new BadPublication(`${name} must be text`)
  const t = v.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').trim()
  if (need && !t) throw new BadPublication(`give ${name}`)
  if (t.length > most) throw new BadPublication(`${name} is too long: at most ${most} letters, and it has ${t.length}`)
  return t
}
/** What an agent handed in, checked. */
export function readPrepared(b: Record<string, unknown>): Pick<Prepared, 'draft' | 'tagline' | 'category' | 'about' | 'example' | 'notes' | 'note'> {
  const e = b.example
  if (e !== undefined && e !== null && (typeof e !== 'object' || Array.isArray(e))) throw new BadPublication('example must have job and answer')
  const x = e as Record<string, unknown> | undefined | null
  if (b.category !== undefined && b.category !== null && !isCategory(b.category)) throw new BadPublication('there is no such category')
  const tagline = line(b.tagline, 'tagline', MOST.tagline, true)
  if (tagline.includes('\n')) throw new BadPublication('tagline must be one line')
  return {
    draft: line(b.draft, 'draft', 80, true), tagline, category: (b.category as Category | undefined) ?? null, about: line(b.about, 'about', MOST.about),
    example: x ? { job: line(x.job, 'the job of the example', MOST.job, true), answer: line(x.answer, 'the answer of the example', MOST.answer, true), model: line(x.model, 'the model of the example', MOST.model) } : null,
    notes: line(b.notes, 'notes', MOST.notes), note: line(b.note, 'note', MOST.note),
  }
}
const key = (name: string) => name.normalize('NFKC').trim().toLowerCase()

/** Kept in one small file that the side of the agents writes and the side of the pages reads and answers. */
export function makePublications(file: string, now: () => number) {
  const read = (): Prepared[] => { try { const v = JSON.parse(readFileSync(file, 'utf8')) as unknown; return Array.isArray(v) ? v as Prepared[] : [] } catch { return [] } }
  const save = (l: Prepared[]) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, JSON.stringify(l.slice(-MAX_KEPT))); renameSync(`${file}.tmp`, file) }
  const same = (p: Prepared, by: number, draft: string) => p.by === by && key(p.draft) === key(draft)
  return {
    put(by: number, life: number, p: ReturnType<typeof readPrepared>): Prepared {
      const next: Prepared = { ...p, by, life, at: now(), state: 'waiting' }
      save([...read().filter((x) => !same(x, by, p.draft)), next])
      return next
    },
    /** Of one writer's draft, while that writer still lives the life it wrote it in. */
    of(by: number, life: number | null, draft: string): Prepared | null { return read().find((x) => same(x, by, draft) && x.life === life) ?? null },
    all: read,
    /** The person's word on it: sent back with what to change, or published. */
    say(by: number, draft: string, state: 'back' | 'done', said = ''): Prepared | null {
      const l = read(), was = l.find((x) => same(x, by, draft))
      if (!was) return null
      const { said: _, ...rest } = was, next: Prepared = { ...rest, state, ...(state === 'back' && said ? { said: said.slice(0, MOST.said) } : {}) }
      save(l.map((x) => (x === was ? next : x)))
      return next
    },
  }
}
export type Publications = ReturnType<typeof makePublications>
