import { randomBytes } from 'node:crypto'
import type { FileRef } from './chat.ts'
import { Refused } from './minds.ts'
import { sureOfCounts } from './sure.ts'
import type { Line, Version } from './trainings.ts'
import { offForm } from './training-briefs.ts'
import type { Run, TrialCommand } from './trials.ts'
import type { Result } from './helper.ts'
import { programFolder, type WorkKind } from './work-files.ts'

/** Training by work: a draft for films, pictures or sounds cannot be measured by what it answers. For each version the lab writes new
 *  briefs, and has each made twice, by a copy with the draft and by the model alone, with the same model, programs and time, one after
 *  the other, as this makes a small computer hot. The person sees the two as A and B in Talk and chooses. Until then neither they nor
 *  the one that trains it can find out whose is whose: no page, no answer of the lab and no file says it.
 *  This belongs to trainings.ts, which keeps the lines and says when something may begin. */

export const KINDS: WorkKind[] = ['film', 'picture', 'sound']
export type WorkSet = { kind: WorkKind; /** for each version */ pairs: number; /** for one work */ minutes: number; /** folders in the home of the trainer */ programs: string[] }
type Side = 'own' | 'alone'
type Made = { /** its file in the lab, until the choice */ file?: string; ms: number; /** where it is not in the form that was asked for */ off?: string } | 'none'
/** One brief, made twice. making: not both are there; ready: Talk has not asked yet; asks: it waits for the person; done: chosen, or there was nothing to choose. */
export type Work = { id: string; brief: string; at: number; /** who made it first, and who stands as A: two throws of the dice */ first: Side; a: Side; own?: Made; alone?: Made; state: 'making' | 'ready' | 'asks' | 'done'; /** who had nothing in time */ late?: Side | 'both'; chosen?: Side | 'same' | 'none' | 'words'; why?: string; doneAt?: number }
/** What a page and a trainer may know of it. */
export type WorkView = Pick<Work, 'id' | 'state' | 'late' | 'chosen' | 'why' | 'doneAt'> & { /** once it can be seen in Talk */ brief?: string; /** only when it is chosen */ a?: Side; /** for a page, once it is chosen: A and B as they lie in Talk */ files?: [FileRef, FileRef]; /** where A and B are not in the form that was asked for. Everybody can see that in them, so it says nothing of whose they are */ off?: [string | null, string | null] }
export type Tally = { /** the draft was chosen so often, the model alone, and neither of them */ own: number; alone: number; same: number; late: number; open: number; word: 'better' | 'worse' | 'about the same'; says: string }
export type WorksNow = { /** of how many pairs */ pair: number; of: number; /** how long the first work of this pair took, when it is there; ms */ first: number | null; since: number; minutes: number }

/** Pairs of one version at most: the person has to look at each. */
export const MAX_PAIRS = 15
const PAIRS = 3, MINUTES = 15
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** What the trainer asked for, on top of what there was. */
export function setOf(v: unknown, was?: WorkSet): WorkSet {
  if (!isObj(v)) throw new Refused(400, 'work says the kind, pairs, minutes and programs')
  const kind = v.kind ?? was?.kind, pairs = v.pairs ?? was?.pairs ?? PAIRS, minutes = v.minutes ?? was?.minutes ?? MINUTES, programs = v.programs ?? was?.programs ?? []
  if (!KINDS.includes(kind as WorkKind)) throw new Refused(400, 'kind is film, picture or sound')
  if (pairs !== 1 && pairs !== 3 && pairs !== 5) throw new Refused(400, 'pairs is 1, 3 or 5')
  if (minutes !== 5 && minutes !== 15 && minutes !== 30) throw new Refused(400, 'minutes is 5, 15 or 30')
  if (!Array.isArray(programs) || programs.length > 5) throw new Refused(400, 'programs is a list of up to 5 folders in your home folder')
  const l = [...new Set(programs.map(programFolder))]
  if (new Set(l.map((p) => p.split('/').at(-1))).size < l.length) throw new Refused(400, 'two of these programs have the same name')
  return { kind: kind as WorkKind, pairs, minutes, programs: l }
}
const other = (s: Side): Side => (s === 'own' ? 'alone' : 'own')
const NAMES = { film: 'film', picture: 'picture', sound: 'sound' }

/** How likely it is that a coin brings one side at least so often. */
function byLuck(won: number, of: number): number { let p = 0, c = 1; for (let k = 0; k <= of; k++) { if (k >= won) p += c / 2 ** of; c = (c * (of - k)) / (k + 1) } return p }
const often = (p: number) => (p >= 0.4 ? 'every second time' : `1 time in ${Math.round(1 / p)}`)
export function tallyOf(l: Work[]): Tally {
  const n = (f: (w: Work) => boolean) => l.filter(f).length, own = n((w) => w.chosen === 'own'), alone = n((w) => w.chosen === 'alone'), same = n((w) => w.chosen === 'same' || w.chosen === 'none')
  const s = sureOfCounts(own, alone, same), word = s?.word ?? 'about the same', of = own + alone, most = Math.max(own, alone), who = own >= alone ? 'The draft' : 'The model alone'
  const says = !of ? (same ? 'You liked neither side more so far.' : 'Nothing is chosen yet.')
    : own === alone ? `Each side was chosen ${own === 1 ? 'once' : `${own} times`}, so it says nothing yet.`
      : word !== 'about the same' ? `${who} won ${most} of ${of} pairs, more than luck.` : `${who} won ${most} of ${of} ${of === 1 ? 'pair' : 'pairs'}. Luck alone does that ${often(byLuck(most, of))}, so it says little yet.`
  return { own, alone, same, late: n((w) => !!w.late), open: n((w) => w.state === 'ready' || w.state === 'asks'), word, says }
}
const offOf = (w: Work, s: Side): string | null => { const m = w[s]; return m && m !== 'none' ? m.off ?? null : null }
/** A and B. */
const offs = (w: Work): { off?: [string | null, string | null] } => { const l: [string | null, string | null] = [offOf(w, w.a), offOf(w, other(w.a))]; return w.state !== 'making' && (l[0] || l[1]) ? { off: l } : {} }
/** For its trainer: how often a side delivered nothing. Such a pair counts for nobody, and still says that a draft does not finish. */
export function missedOf(l: Work[]): { your_draft_delivered_nothing?: string; the_model_alone_delivered_nothing?: string; your_draft_did_not_keep_to_the_form?: string } {
  const all = l.filter((w) => w.state !== 'making').length, n = (s: Side) => l.filter((w) => w.late === s || w.late === 'both').length, own = n('own'), alone = n('alone'), off = l.flatMap((w) => (w.state === 'done' && offOf(w, 'own')) || []), says = (k: number) => `in ${k} of ${all} ${all === 1 ? 'pair' : 'pairs'}`
  return { ...(own ? { your_draft_delivered_nothing: says(own) } : {}), ...(alone ? { the_model_alone_delivered_nothing: says(alone) } : {}), ...(off.length ? { your_draft_did_not_keep_to_the_form: `${says(off.length)}: ${off.slice(-3).join('; ')}` } : {}) }
}
/** Nothing here says whose is whose before the choice, and neither which was made first, nor how long it took. */
export const viewOf = (w: Work): WorkView => ({ id: w.id, state: w.state, ...(w.state === 'making' ? {} : { brief: w.brief }), ...(w.late ? { late: w.late } : {}), ...(w.chosen ? { chosen: w.chosen, a: w.a } : {}), ...(w.why ? { why: w.why } : {}), ...(w.doneAt ? { doneAt: w.doneAt } : {}), ...offs(w) })

export type WorksHost = {
  now(): number; random(): number
  lab(c: TrialCommand): Promise<Result>
  tell(l: Line, text: string): void
  /** Lays the file of a work into the home of whoever trains it. */ give(creature: number, name: string, to: string): Promise<void>
  read(name: string): Promise<Buffer>
  remove(name: string): void
}
export function makeWorks(h: WorksHost) {
  const last = (l: Line): Version => l.versions.at(-1)!
  const id = (n: number) => randomBytes(n).toString('hex')
  const filesOf = (w: Work): string[] => [w.own, w.alone].flatMap((m) => (m && m !== 'none' && m.file ? [m.file] : []))
  const wanted = (l: Line, v: Version) => v.want ?? l.work!.pairs
  /** What has to be done next for a version. */
  function next(l: Line): { briefs: number } | { w: Work; side: Side } | null {
    const v = last(l), all = v.works ?? [], w = all.find((x) => x.state === 'making')
    if (w) return { w, side: w[w.first] === undefined ? w.first : other(w.first) }
    const n = wanted(l, v) - all.length
    return n > 0 ? { briefs: n } : null
  }
  /** Begins it, with the model that its trainer thinks with. Answers why it could not, or null. */
  async function begin(l: Line, model: string): Promise<string | null> {
    const v = last(l), set = l.work!, todo = next(l), was = v.run ? await h.lab({ do: 'trial-get', id: v.run }) : null, had = was?.ok ? was.trial!.run as Run : null
    if (!todo) { finish(l); return null }
    if (had?.state === 'done' || had?.state === 'running') { v.state = 'runs'; return null }
    const start = (c: object) => h.lab({ do: 'trial-start', model, start: true, ...c } as unknown as TrialCommand)
    const r = had?.state === 'stopped' ? await h.lab({ do: 'trial-more', id: had.id, start: true } as TrialCommand)
      : 'briefs' in todo ? await start({ kind: 'briefs', wish: l.skill, medium: set.kind, minutes: set.minutes, want: todo.briefs, programs: set.programs, had: l.versions.flatMap((x) => (x.works ?? []).map((w) => w.brief)) })
        : await start({ kind: 'make', who: todo.side === 'own' ? { genome: v.genome } : null, by: l.by, medium: set.kind, brief: todo.w.brief, minutes: set.minutes, programs: set.programs, to: id(6) })
    const run = r.trial?.run as Run | undefined
    if (!r.ok || !run) return r.error ?? 'the lab could not begin'
    v.run = run.id; v.state = 'runs'; delete v.why
    return null
  }
  /** A run came to its end. */
  function took(l: Line, r: Run): void {
    const v = last(l), todo = next(l), side = (): Side => (h.random() < 0.5 ? 'own' : 'alone')
    delete v.run; delete v.why
    v.state = 'waits'
    if (r.kind === 'briefs' && r.briefs) (v.works ??= []).push(...r.briefs.map((brief): Work => ({ id: id(4), brief, at: h.now(), first: side(), a: side(), state: 'making' })))
    else if (r.kind === 'make' && todo && 'w' in todo && r.brief === todo.w.brief) {
      const { w } = todo
      const off = r.made?.form && offForm(w.brief, r.made.form)
      w[todo.side] = r.made ? { file: r.to, ms: r.took ?? 0, ...(off ? { off } : {}) } : 'none'
      if (w.own !== undefined && w.alone !== undefined) both(l, v, w)
    }
    if (!next(l)) finish(l)
  }
  function both(l: Line, v: Version, w: Work): void {
    if (w.own !== 'none' && w.alone !== 'none') { w.state = 'ready'; return }
    w.late = w.own === w.alone ? 'both' : w.own === 'none' ? 'own' : 'alone'
    w.state = 'done'; w.doneAt = h.now()
    h.tell(l, `For “${w.brief}” ${w.late === 'both' ? `neither version ${v.n} of your draft “${l.name}” nor the model alone` : w.late === 'own' ? `version ${v.n} of your draft “${l.name}”` : 'the model alone'} had a ${NAMES[l.work!.kind]} that can be used after ${l.work!.minutes} minutes. So there was nothing to choose, and this pair counts for nobody.${w.late === 'alone' ? '' : ' If that was yours, let the draft make a simple whole one first.'}`)
    void hand(l, v, w)
  }
  /** Both files go to whoever trains it, and leave the lab. */
  async function hand(l: Line, v: Version, w: Work): Promise<string[]> {
    const out: string[] = [], base = `works/${(l.name.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'draft').slice(0, 40)}-v${v.n}-${v.works!.indexOf(w) + 1}`, ext = { film: 'mp4', picture: 'png', sound: 'mp3' }[l.work?.kind ?? 'film']
    for (const [side, word] of [['own', 'draft'], ['alone', 'alone']] as const) {
      const m = w[side]
      if (!m || m === 'none' || !m.file) continue
      const to = `${base}-${word}.${ext}`
      try { await h.give(l.by, m.file, to); out.push(to) } catch (err) { console.error('a work could not be given to whoever trains it:', (err as Error).message) }
      h.remove(m.file); delete m.file
    }
    return out
  }
  function finish(l: Line): void {
    const v = last(l)
    v.state = 'done'; v.doneAt = h.now(); delete v.run; delete v.why
    const open = (v.works ?? []).filter((w) => w.state === 'ready' || w.state === 'asks').length
    if (open) h.tell(l, `The lab made ${open === 1 ? 'a pair' : `${open} pairs`} of ${NAMES[l.work!.kind]}s for version ${v.n} of your draft “${l.name}”. Your person looks at them in Talk, without knowing whose is whose. You are told what they chose, and get the files then. Do not ask them which they like, and do not guess whose is whose.`)
  }
  /** What to do next: a draft that won stays as it is, since every change begins the count anew. */
  function afterAll(l: Line, t: Tally, v: Version): string {
    if (t.own <= t.alone) return 'Write the draft again where you see why it did not win, and hand it in with train_draft; the lab writes new briefs then.'
    if (t.word === 'better') return 'Leave the draft as it is, and tell your person how it stands.'
    return `It won, so leave the draft as it is: a changed one is a new version, and its count begins anew. ${(v.works ?? []).length + l.work!.pairs <= MAX_PAIRS ? 'To be surer, have this version make more pairs: train_draft with again: true.' : 'It has as many pairs as a version can have; tell your person how it stands.'}`
  }
  const find = (lines: Line[], id: unknown): { l: Line; v: Version; w: Work } | null => { for (const l of lines) for (const v of l.versions) for (const w of v.works ?? []) if (w.id === id) return { l, v, w }; return null }
  return {
    begin, took,
    /** The newest version gets so many more pairs. */
    more(l: Line): void {
      const v = last(l), all = v.works ?? [], n = l.work!.pairs
      if (l.stopped) throw new Refused(409, 'the training of this draft is stopped')
      if (v.state !== 'done') throw new Refused(409, `version ${v.n} is not made to the end yet. Wait until that is done`)
      if (all.length + n > MAX_PAIRS) throw new Refused(409, `version ${v.n} has ${all.length} pairs, and ${MAX_PAIRS} are the most`)
      v.want = all.length + n; v.state = 'waits'; delete v.doneAt
    },
    /** One of the two of a pair that is to be asked in Talk. */
    async file(lines: Line[], work: unknown, side: unknown): Promise<{ data: string; kind: WorkKind }> {
      const f = find(lines, work), m = f && (side === 'a' || side === 'b') ? f.w[side === 'a' ? f.w.a : other(f.w.a)] : undefined
      if (!f || f.w.state !== 'ready' || !m || m === 'none' || !m.file) throw new Refused(404, 'there is no such work')
      return { data: (await h.read(m.file)).toString('base64'), kind: f.l.work!.kind }
    },
    asked(lines: Line[], work: unknown): Line { const f = find(lines, work); if (!f || f.w.state !== 'ready') throw new Refused(404, 'there is no such work'); f.w.state = 'asks'; return f.l },
    async picked(lines: Line[], work: unknown, chosen: 'a' | 'b' | 'same' | 'none' | 'words', why: string | undefined): Promise<Line | null> {
      const f = find(lines, work)
      if (!f || f.w.state === 'done' || f.w.state === 'making') return null
      const { l, v, w } = f
      w.chosen = chosen === 'a' ? w.a : chosen === 'b' ? other(w.a) : chosen
      if (why) w.why = why
      w.state = 'done'; w.doneAt = h.now()
      const files = await hand(l, v, w), t = tallyOf(v.works!), missed = missedOf(v.works!)
      h.tell(l, `Your person chose between two ${NAMES[l.work?.kind ?? 'film']}s for “${w.brief}” (version ${v.n} of your draft “${l.name}”): ${w.chosen === 'own' ? 'the one by your draft' : w.chosen === 'alone' ? 'the one by the model alone' : w.chosen === 'same' ? 'both are the same to them' : w.chosen === 'none' ? 'neither is good' : 'they named none of the two'}.${w.why ? ` In their words: ${JSON.stringify(w.why)}` : ''}${offOf(w, 'own') ? ` Yours did not keep to the form that was asked for: ${offOf(w, 'own')}. Your person was told.` : ''}${files.length ? ` Both are in your home folder now, so look at them: ${files.join(' and ')}.` : ''}${v.state === 'done' && !t.open ? ` All pairs of this version are chosen: your draft ${t.own}, the model alone ${t.alone}${t.same ? `, no difference ${t.same}` : ''}. ${missed.your_draft_delivered_nothing ? `It delivered nothing ${missed.your_draft_delivered_nothing}. ` : ''}${t.word === 'better' ? 'That is more than luck.' : t.word === 'worse' ? 'The model alone is better without the draft.' : 'That can still be luck.'} ${afterAll(l, t, v)}` : ''}`)
      return l
    },
    now(l: Line, r: Run | null): WorksNow | null {
      const v = last(l), all = v.works ?? [], at = all.findIndex((w) => w.state === 'making'), w = all[at], done = w && w[w.first]
      return r ? { pair: at + 1, of: wanted(l, v), first: done === undefined ? null : done === 'none' ? 0 : done.ms, since: r.at, minutes: l.work!.minutes } : null
    },
    /** What a new version finds of the one before it that was not made to the end: what was asked stays, the rest goes. False: nothing of it is worth keeping. */
    cut(v: Version): boolean {
      for (const w of v.works ?? []) if (w.state === 'making') for (const f of filesOf(w)) h.remove(f)
      v.works = (v.works ?? []).filter((w) => w.state !== 'making')
      if (v.works.length) v.want = v.works.length
      return v.works.length > 0
    },
    files: (lines: Line[]): Set<string> => new Set(lines.flatMap((l) => l.versions.flatMap((v) => (v.works ?? []).flatMap(filesOf)))),
  }
}
