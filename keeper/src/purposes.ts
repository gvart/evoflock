import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CATEGORIES, type Category } from './bench-pack.ts'

/** What each agent and each draft is for: one of the categories of evoflock.com, so that they are told apart by more than
 *  their names. The person's choice counts first, then what the agent said that wrote the draft, then a guess by its words
 *  that has to be clear. What fits nothing is `other`. */
export const isCategory = (v: unknown): v is Category => typeof v === 'string' && (CATEGORIES as readonly string[]).includes(v)

// The words of src/categories.ts of the site, and the names that people give to agents for such work
const HINTS = new Map(Object.entries({
  team: 'team teams orchestrate orchestration orchestrator coordinate coordinates coordination delegate delegation lead leads split splits manager',
  office: 'office numbers number invoice invoices spreadsheet spreadsheets list lists finance accounting budget tax contract contracts receipt receipts',
  research: 'research researcher reading paper papers news science source sources summary summaries sums article articles report reports study studies',
  writing: 'writing write writes writer script scripts letter letters story stories text texts edit edits editing copywriting blog poem poems',
  code: 'code coding server servers log logs program programs programming bug bugs deploy devops git database api software',
  travel: 'travel trip trips map maps route routes train trains flight flights hotel hotels timetable timetables journey',
  home: 'home house cook cooks cooking recipe recipes garden family child children shopping fridge kitchen',
  learning: 'learning learn learns teach teaches teaching teacher language languages lesson lessons exam school',
  customers: 'customer customers support client clients shop complaint complaints helpdesk service',
  video: 'video videos film films picture pictures photo photos image images draw draws design subtitle subtitles thumbnail thumbnails animation',
  music: 'music song songs melody melodies chord chords lyrics compose composer composing audio sound sounds beat beats bass guitar piano singer voice narrator',
  games: 'game games gaming level levels player players quest quests character characters puzzle puzzles gameplay',
}).flatMap(([id, l]) => l.split(' ').map((w) => [w, id as Category] as const)))
/** How it begins to say who it is counts; further on, it speaks of whom it works with. */
const BEGIN = 400
/** By its name, which counts three times, and how it begins to describe itself. Null unless one is well ahead of all others. */
export function guess(name: string, about = ''): Category | null {
  const n = new Map<Category, number>(), add = (s: string, by: number) => { for (const w of s.toLowerCase().match(/[a-z]+/g) ?? []) { const c = HINTS.get(w); if (c) n.set(c, (n.get(c) ?? 0) + by) } }
  add(name, 3); add(about.slice(0, BEGIN), 1)
  const [first, second] = [...n].sort((a, b) => b[1] - a[1])
  return first && first[1] >= 3 && first[1] >= 2 * (second?.[1] ?? 0) ? first[0] : null
}

type Kept = { /** by the number of the agent and its life */ agents: Record<string, Category>; /** by name: what the person chose, or the draft said */ drafts: Record<string, { is: Category; chosen?: true }> }
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined)
const keyOf = (name: string) => name.normalize('NFKC').trim().toLowerCase()

export class Purposes {
  private readonly file: string
  private kept: Kept
  constructor(dir: string) {
    this.file = join(dir, 'purposes.json')
    this.kept = { agents: {}, drafts: {} }
    try {
      const v = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Kept>
      this.kept.agents = Object.fromEntries(Object.entries(v.agents ?? {}).filter(([, c]) => isCategory(c)))
      this.kept.drafts = Object.fromEntries(Object.entries(v.drafts ?? {}).filter(([, d]) => isCategory(d?.is)))
    } catch { /* nobody chose anything yet */ }
  }
  private save(): void { writeFileSync(`${this.file}.tmp`, JSON.stringify(this.kept), { mode: 0o640 }); renameSync(`${this.file}.tmp`, this.file) }

  /** `said`: what the draft itself says, if it does. */
  ofDraft(name: string, about: string | null, said?: Category): Category {
    const k = keyOf(name), was = own(this.kept.drafts, k)
    if (said && !was?.chosen && was?.is !== said) { this.kept.drafts[k] = { is: said }; this.save() }
    return (was?.chosen ? was.is : said ?? was?.is) ?? guess(name, about ?? '') ?? 'other'
  }
  /** One that was woken from a draft is for what the draft was, and stays that under another name. */
  ofAgent(id: number, life: number | null, name: string | null, about: string | null): Category {
    const k = `${id}/${life ?? 0}`, was = own(this.kept.agents, k)
    if (was) return was
    const draft = life !== null && name ? own(this.kept.drafts, keyOf(name)) : undefined
    if (draft) { this.kept.agents[k] = draft.is; this.save(); return draft.is }
    return guess(name ?? '', about ?? '') ?? 'other'
  }
  chooseDraft(name: string, is: Category): void { this.kept.drafts[keyOf(name)] = { is, chosen: true }; this.save() }
  chooseAgent(id: number, life: number | null, is: Category): void { this.kept.agents[`${id}/${life ?? 0}`] = is; this.save() }
}
