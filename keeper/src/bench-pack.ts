import { createHash } from 'node:crypto'
import { dice } from './trial-work.ts'
import { isRight, worth } from './trial-marks.ts'
import type { Look, Task } from './trial-tasks.ts'
import type { Bench, Key, PartTasks } from './bench-tasks.ts'

/** A benchmark that comes as a file: a pack.
 *
 *  The benchmarks of the app are for everybody, and no rule of ours can say what good work is in every field. So the tasks of a
 *  field come from outside, as a text file that anybody can read, and the app takes it with the same method as its own: new
 *  tasks for each run from a seed, each several times, against the model alone, marked by rules.
 *
 *  A pack holds no program. It holds tasks, and for each the words a right answer has; where a run should not see the same
 *  tasks as the last, it holds more tasks than are asked (`take`), several ways of one task (`any`), or blanks with a list of
 *  what may stand in them (`blanks`). The seed chooses. So a pack of a stranger can be loaded without running anything of theirs.
 *
 *  With each task comes an answer that must count as right and one that must not. They are tried when the pack is read, for
 *  every way and for every filling, and a pack whose rules get one of them wrong is refused: whoever writes a pack finds out
 *  here that a rule is too loose or too tight, and not from a grade that nobody can explain.
 *
 *  A pack never changes: its id ends in a number, and its checksum stays with every result. The next better one has the next number. */

export const CATEGORIES = ['team', 'office', 'research', 'writing', 'code', 'travel', 'home', 'learning', 'customers', 'video', 'music', 'games', 'other'] as const
export type Category = (typeof CATEGORIES)[number]

/** One way of a task. `{name}` in any of its texts is a blank, when its part names it in `blanks`; other braces are just text. */
export type Way = { ask: string; notes?: string[]; look: Look; right: string; wrong: string }
export type PackTask = Way | { any: Way[] }
/** Work that has no right answer: a piece of the field's real work, and what a good result shows. No rule marks it. What
 *  somebody makes of it is laid beside what its model alone makes of it, without names, and a judge says which is better. */
export type Brief = { ask: string; notes?: string[]; good: string }
/** A part has tasks that rules mark, or briefs that are judged: never both, as the two results are never added together. */
export type PackPart = { id: string; name: string; about: string; /** so many of its tasks or briefs are asked in one run; all, without it */ take?: number; /** what may stand in a blank: the same in every text of a task */ blanks?: Record<string, string[]>; tasks: PackTask[]; briefs?: Brief[] }
export type Pack = { pack: 1; id: string; name: string; about: string; category: Category; by?: string; parts: PackPart[] }
export type Read = { pack: Pack; /** the checksum of the file as it came, 16 figures from 0 to f */ sum: string }

export const PACK_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*-[1-9][0-9]{0,2}$/
export const MAX_PACK = 400_000
const MAX = { parts: 8, tasks: 200, any: 12, briefs: 60, judged: 30, good: 600, ask: 6000, text: 300, about: 400, notes: 20, note: 600, groups: 8, words: 30, word: 120, blanks: 6, values: 60, value: 80, asked: 100 }
const NAME = /^[a-z][a-z0-9_]{0,23}$/, BLANK = /\{([a-z][a-z0-9_]{0,23})\}/g

class Bad extends Error {}
const bad = (where: string, what: string): never => { throw new Bad(`${where}: ${what}`) }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const only = (v: Record<string, unknown>, keys: string[], where: string) => { const x = Object.keys(v).filter((k) => !keys.includes(k)); if (x.length) bad(where, `unknown fields: ${x.join(', ')}`) }
// no control characters but a new line and a tab: what a model is asked must be what a person sees in the file
const str = (v: unknown, max: number, where: string): string => { if (typeof v !== 'string' || !v.trim()) return bad(where, 'a text is missing'); if (v.length > max) return bad(where, `longer than ${max} letters`); if (/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)) return bad(where, 'has letters that cannot be seen'); return v }
const strs = (v: unknown, most: number, max: number, where: string): string[] => { if (!Array.isArray(v) || !v.length || v.length > most) return bad(where, `must be a list of 1 to ${most} texts`); return v.map((x, i) => str(x, max, `${where} ${i + 1}`)) }

function lookOf(v: unknown, where: string): Look {
  if (!isObj(v)) return bad(where, 'look is missing: it says what a right answer has')
  // an answer that an AI has to read is no rule: such a task is a brief, which a pack cannot hold yet
  if ('judge' in v) return bad(where, 'look.judge cannot be in a pack: only rules mark its tasks')
  if ('result' in v) { only(v, ['result'], where); return { result: strs(v.result, MAX.words, MAX.word, `${where}, result`) } }
  only(v, ['words', 'never'], where)
  const never = v.never === undefined ? undefined : strs(v.never, MAX.words, MAX.word, `${where}, never`)
  if (v.words === undefined) return never ? { never } : bad(where, 'look needs words, result or never')
  if (!Array.isArray(v.words) || !v.words.length || v.words.length > MAX.groups) return bad(where, `words must be 1 to ${MAX.groups} groups of words`)
  return { words: v.words.map((g, i) => strs(g, MAX.words, MAX.word, `${where}, words ${i + 1}`)), ...(never ? { never } : {}) }
}
function wayOf(v: unknown, where: string): Way {
  if (!isObj(v)) return bad(where, 'is no task')
  only(v, ['ask', 'notes', 'look', 'right', 'wrong'], where)
  return { ask: str(v.ask, MAX.ask, `${where}, ask`), ...(v.notes === undefined ? {} : { notes: strs(v.notes, MAX.notes, MAX.note, `${where}, notes`) }), look: lookOf(v.look, where), right: str(v.right, MAX.ask, `${where}, right`), wrong: str(v.wrong, MAX.ask, `${where}, wrong`) }
}

const texts = (w: Way): string[] => [w.ask, ...(w.notes ?? []), w.right, w.wrong, ...('result' in w.look ? w.look.result : []), ...('words' in w.look ? w.look.words.flat() : []), ...('never' in w.look ? w.look.never ?? [] : [])]
const put = (t: string, fill: Record<string, string>): string => t.replace(BLANK, (all, k: string) => fill[k] ?? all)
/** A way with its blanks filled. */
function filled(w: Way, fill: Record<string, string>): Way {
  const p = (t: string) => put(t, fill), look: Look = 'result' in w.look ? { result: w.look.result.map(p) } : 'words' in w.look ? { words: w.look.words.map((g) => g.map(p)), ...(w.look.never ? { never: w.look.never.map(p) } : {}) } : 'never' in w.look ? { never: w.look.never.map(p) } : w.look
  return { ask: p(w.ask), ...(w.notes ? { notes: w.notes.map(p) } : {}), look, right: p(w.right), wrong: p(w.wrong) }
}
const used = (w: Way, blanks: Record<string, string[]> | undefined): string[] => [...new Set(texts(w).flatMap((t) => [...t.matchAll(BLANK)].map((m) => m[1]!)))].filter((b) => blanks?.[b]).sort()
/** Is the right answer right and the wrong one wrong, by the rule of this task? */
const keeps = (w: Way): string | null => !isRight(worth(w.look, w.right)) ? 'its rule does not count the answer in "right" as right' : isRight(worth(w.look, w.wrong)) ? 'its rule counts the answer in "wrong" as right' : 'words' in w.look && isRight(worth(w.look, w.ask)) ? 'its rule counts the question itself as a right answer: the words it looks for are in the question' : null

/** Reads a pack and tries every rule in it. Throws with a sentence that says where it is wrong. */
export function readPack(text: string, taken: readonly string[] = []): Read {
  if (typeof text !== 'string' || text.length > MAX_PACK) throw new Bad(`a pack is a text of at most ${MAX_PACK} letters`)
  let v: unknown
  try { v = JSON.parse(text) } catch { throw new Bad('this is no pack: the file is not JSON') }
  if (!isObj(v) || v.pack !== 1) throw new Bad('this is no pack: it must begin with "pack": 1')
  only(v, ['pack', 'id', 'name', 'about', 'category', 'by', 'parts'], 'the pack')
  const id = str(v.id, 40, 'id')
  if (!PACK_ID.test(id)) bad('id', 'must be small letters, figures and hyphens and end in a number, like music-1')
  if (taken.includes(id)) bad('id', `${id} is the name of a benchmark of the app`)
  if (!CATEGORIES.includes(v.category as Category)) bad('category', `must be one of: ${CATEGORIES.join(', ')}`)
  if (!Array.isArray(v.parts) || !v.parts.length || v.parts.length > MAX.parts) bad('parts', `must be a list of 1 to ${MAX.parts} parts`)
  const ids = new Set<string>()
  let asked = 0, judged = 0
  const parts = (v.parts as unknown[]).map((p, i): PackPart => {
    const at = `part ${i + 1}`
    if (!isObj(p)) return bad(at, 'is no part')
    only(p, ['id', 'name', 'about', 'take', 'blanks', 'tasks', 'briefs'], at)
    const pid = str(p.id, 24, `${at}, id`)
    if (!/^[a-z][a-z0-9-]*$/.test(pid) || ids.has(pid)) bad(`${at}, id`, 'must be small letters, figures and hyphens, and no part may have the id of another')
    ids.add(pid)
    if ((p.tasks === undefined) === (p.briefs === undefined)) bad(at, 'has either tasks, which rules mark, or briefs, which are judged')
    if (p.briefs !== undefined) {
      if (!Array.isArray(p.briefs) || !p.briefs.length || p.briefs.length > MAX.briefs) bad(at, `briefs must be a list of 1 to ${MAX.briefs} briefs`)
      if (p.blanks !== undefined) bad(at, 'a part with briefs has no blanks')
      const briefs = (p.briefs as unknown[]).map((b, k): Brief => {
        const here = `${at}, brief ${k + 1}`
        if (!isObj(b)) return bad(here, 'is no brief')
        only(b, ['ask', 'notes', 'good'], here)
        return { ask: str(b.ask, MAX.ask, `${here}, ask`), ...(b.notes === undefined ? {} : { notes: strs(b.notes, MAX.notes, MAX.note, `${here}, notes`) }), good: str(b.good, MAX.good, `${here}, good`) }
      })
      if (new Set(briefs.map((b) => b.ask)).size < briefs.length) bad(at, 'has the same brief twice')
      const take = p.take === undefined ? undefined : Number.isInteger(p.take) && (p.take as number) >= 1 && (p.take as number) <= briefs.length ? p.take as number : bad(`${at}, take`, `must be a whole number from 1 to ${briefs.length}, the number of its briefs`)
      judged += take ?? briefs.length
      return { id: pid, name: str(p.name, MAX.text, `${at}, name`), about: str(p.about, MAX.about, `${at}, about`), ...(take === undefined ? {} : { take }), tasks: [], briefs }
    }
    if (!Array.isArray(p.tasks) || !p.tasks.length || p.tasks.length > MAX.tasks) bad(at, `tasks must be a list of 1 to ${MAX.tasks} tasks`)
    const blanks: Record<string, string[]> = {}
    if (p.blanks !== undefined) {
      if (!isObj(p.blanks) || Object.keys(p.blanks).length > MAX.blanks) bad(`${at}, blanks`, `must name at most ${MAX.blanks} blanks`)
      for (const [k, l] of Object.entries(p.blanks as Record<string, unknown>)) {
        if (!NAME.test(k)) bad(`${at}, blanks`, `${k} is no name for a blank`)
        const values = strs(l, MAX.values, MAX.value, `${at}, blank ${k}`)
        if (values.some((x) => /[{}]/.test(x))) bad(`${at}, blank ${k}`, 'a value may not hold a blank itself')
        if (new Set(values).size < values.length) bad(`${at}, blank ${k}`, 'names a value twice')
        blanks[k] = values
      }
    }
    const tasks = (p.tasks as unknown[]).map((t, k): PackTask => {
      const here = `${at}, task ${k + 1}`
      if (isObj(t) && 'any' in t) {
        only(t, ['any'], here)
        if (!Array.isArray(t.any) || t.any.length < 2 || t.any.length > MAX.any) bad(here, `any must be a list of 2 to ${MAX.any} ways of the task`)
        return { any: (t.any as unknown[]).map((w, n) => wayOf(w, `${here}, way ${n + 1}`)) }
      }
      return wayOf(t, here)
    })
    // every way, with every value of every blank it has: one blank at a time, the others at their first value, so that the
    // number of tries stays small and every value has been in a tried task once
    tasks.forEach((t, k) => ('any' in t ? t.any : [t]).forEach((w, n) => {
      const here = `${at}, task ${k + 1}${'any' in t ? `, way ${n + 1}` : ''}`, names = used(w, blanks)
      const first = Object.fromEntries(names.map((b) => [b, blanks[b]![0]!]))
      for (const fill of [first, ...names.flatMap((b) => blanks[b]!.slice(1).map((x) => ({ ...first, [b]: x })))]) {
        const why = keeps(filled(w, fill))
        if (why) bad(here, `${why}${names.length ? ` (with ${names.map((b) => `${b} = ${fill[b]}`).join(', ')})` : ''}`)
      }
    }))
    const take = p.take === undefined ? undefined : Number.isInteger(p.take) && (p.take as number) >= 1 && (p.take as number) <= tasks.length ? p.take as number : bad(`${at}, take`, `must be a whole number from 1 to ${tasks.length}, the number of its tasks`)
    asked += take ?? tasks.length
    return { id: pid, name: str(p.name, MAX.text, `${at}, name`), about: str(p.about, MAX.about, `${at}, about`), ...(take === undefined ? {} : { take }), ...(Object.keys(blanks).length ? { blanks } : {}), tasks }
  })
  if (asked > MAX.asked) bad('the pack', `asks ${asked} tasks in one run; at most ${MAX.asked}`)
  if (judged > MAX.judged) bad('the pack', `has ${judged} briefs in one run; at most ${MAX.judged}, as each is read twice`)
  // a grade stands on what rules mark; what a judge prefers is told beside it
  if (!asked) bad('the pack', 'needs at least one part with tasks that rules mark; briefs alone are not possible yet')
  const pack: Pack = { pack: 1, id, name: str(v.name, MAX.text, 'name'), about: str(v.about, MAX.about, 'about'), category: v.category as Category, ...(v.by === undefined ? {} : { by: str(v.by, 80, 'by') }), parts }
  return { pack, sum: createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16) }
}
export const isBad = (e: unknown): e is Error => e instanceof Bad

/** How many tasks one run of it asks. */
export const asksOf = (p: Pack): number => p.parts.reduce((n, x) => n + (x.briefs ? 0 : x.take ?? x.tasks.length), 0)
/** How many briefs one run of it has. */
export const briefsOf = (p: Pack): number => p.parts.reduce((n, x) => n + (x.briefs ? x.take ?? x.briefs.length : 0), 0)
/** A pack as the lab lists its benchmarks. */
export const benchOf = (p: Pack): Bench => ({ id: p.id, name: p.name, about: p.about, field: true, parts: p.parts.filter((x) => !x.briefs).map(({ id, name, about }) => ({ id, name, about })) })

/** Each part has dice of its own, as in the benchmarks of the app. */
const part = (seed: number, n: number) => dice((seed ^ Math.imul(n + 1, 0x9e3779b1)) | 0)
/** The tasks of a pack for a seed: the same for the same seed and the same file, in every house. */
export function packTasks(p: Pack, seed: string): PartTasks[] {
  if (!/^[0-9a-f]{8}$/.test(seed)) throw new Error('no seed of eight figures from 0 to f')
  const n = Number.parseInt(seed, 16)
  return p.parts.flatMap((x, i) => {
    if (x.briefs) return []
    const d = part(n, i), made = d.mixed(x.tasks).slice(0, x.take ?? x.tasks.length).map((t) => {
      const w = 'any' in t ? d.one(t.any) : t
      return filled(w, Object.fromEntries(used(w, x.blanks).map((b) => [b, d.one(x.blanks![b]!)])))
    })
    return [{ id: x.id, name: x.name, about: x.about, tasks: made.map((w): Task => ({ ask: w.ask, ...(w.notes ? { notes: w.notes } : {}), look: w.look })), keys: made.map((w): Key => ({ right: w.right, wrong: w.wrong })) }]
  })
}
/** The briefs of a pack for a seed, each with the part it is of. */
export function packBriefs(p: Pack, seed: string): (Brief & { part: string })[] {
  if (!/^[0-9a-f]{8}$/.test(seed)) throw new Error('no seed of eight figures from 0 to f')
  const n = Number.parseInt(seed, 16)
  return p.parts.flatMap((x, i) => (x.briefs ? part(n, i).mixed(x.briefs).slice(0, x.take ?? x.briefs.length).map((b) => ({ ...b, part: x.id })) : []))
}
