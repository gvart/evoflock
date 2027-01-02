import { actsOf, ONLY_TODAY, PACKAGES, PREPARE, TRAIN, type AccessAsk, type Grant, type Right } from './access.ts'
import type { RoleTool, Standing } from './roles.ts'
import { BROWSER } from './shared-packages.ts'
import { firstOf, LANGUAGES, shown, type VoiceShown } from './voices.ts'

/** What a permission is, in words: for the person on the card with its buttons, and for whoever asked for it. */
export type Permit = { /** what it wants to do, after "wants to" */ title: string; /** what a yes lets it do */ can: string[]; /** and what it does not */ not: string; /** a yes can also hold until it is taken back */ always: boolean; /** a yes that is not for always is for this one thing, not for a day */ once?: true; /** it is one yes for good, with limits that stand on the card: only for training drafts */ trains?: true; /** several at once: the person can leave some out, and answers with the ids of the rest in `acts` */ parts?: { id: string; text: string; /** in a list after “to” */ short: string }[]
  /** a voice to choose: the yes says which in `choice`, else it is the first */ voices?: { list: VoiceShown[]; first: string } }
/** What a yes to one act can allow from now on: `say` goes on after "to". */
export type Always = { id: 'one' | 'all' | 'daily'; text: string; say: string }

type NameOf = (id: number) => string | null
type Words = { do(who: string, n: number, more: boolean): string; can?: string; not: string }
const several = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)
const PAID = 'New ones think with the same model as it does, or with another one that you connected. If that model costs money, each may use up to $2 a day.'
const SMALL = 'It can’t read thoughts or end a life with this.'
const LOOK = 'It can’t change anything with this.'
const TOOLS: Record<Exclude<RoleTool, 'computer' | 'board'>, Words> = {
  how: { do: (w, _n, more) => `see how ${w} ${more ? 'are' : 'is'}`, can: 'Sees who is awake, how the last wake ended and what today cost.', not: LOOK },
  story: { do: (w) => `read the story and files of ${w}`, not: 'It can’t read thoughts or talks with this.' },
  thoughts: { do: (w) => `read the thoughts and memories of ${w}`, not: LOOK },
  talks: { do: (w) => `read your talks with ${w}`, not: LOOK },
  remind: { do: (w) => `send reminders to ${w}`, not: SMALL },
  wake: { do: (w) => `wake ${w} early`, not: SMALL },
  pause: { do: (w, _n, more) => `pause ${w}, and let ${more ? 'them' : 'it'} go on`, not: SMALL },
  rest: { do: (w) => `send ${w} to rest`, not: SMALL },
  stop: { do: (w) => `stop ${w} at once`, can: 'What is being done at that moment can be lost.', not: SMALL },
  restart: { do: (w) => `start ${w} again`, not: SMALL },
  save: { do: (w) => `save versions of ${w}`, not: SMALL },
  energy: { do: (w) => `give ${w} more energy`, can: 'Only until midnight, and never more than its role allows.', not: 'It can’t change limits for good with this.' },
  room: { do: (w) => `give ${w} more room for files`, not: SMALL },
  limits: { do: (w) => `change how much ${w} may use`, can: 'From then on, and never more above what you set than its role allows.', not: SMALL },
  model: { do: (w) => `choose the model of ${w}`, can: 'Only among the models you connected.', not: SMALL },
  join: { do: (w) => `bring ${w} into rooms`, not: SMALL },
  connection: { do: (w) => `give your connections to ${w}`, can: 'Any connection you set up, one at a time.', not: 'It never sees a password.' },
  back: { do: (w) => `take ${w} back to an earlier version`, can: 'How it is now is kept as a version too.', not: SMALL },
  born: { do: (_w, n) => `wake ${several(n, 'a new agent', 'new agents')}`, can: PAID, not: 'It can’t end a life with this.' },
  breed: { do: (w, n) => `make ${several(n, 'a child', 'children')} of ${w}`, can: PAID, not: 'It can’t change the parents with this.' },
  copy: { do: (w, n) => `make ${several(n, 'a copy', 'copies')} of ${w}`, can: 'A copy has the whole mind, and is a guest until you keep it.', not: 'It can’t end a life with this.' },
  end: { do: (w) => `end the life of ${w}`, can: 'This can’t be undone.', not: 'It can’t end any other life.' },
}
/** In a list, for the same ones: "remind, wake and start again Juno". */
const SHORT: Partial<Record<RoleTool, string>> = { how: 'see how they are', story: 'read their story and files', remind: 'send reminders', wake: 'wake early', pause: 'pause', rest: 'send to rest', stop: 'stop at once', restart: 'start again', save: 'save versions', energy: 'give more energy', room: 'give more room', limits: 'change limits', model: 'choose models', join: 'bring into rooms', connection: 'give connections', back: 'take back to earlier versions' }
const shortOf = (act: string) => SHORT[act.slice('agent:'.length) as RoleTool] ?? act
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const isTool = (t: string): t is keyof typeof TOOLS => Object.hasOwn(TOOLS, t)
const list = (l: string[]) => (l.length < 2 ? l[0] ?? 'nobody' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const nameIn = (nameOf: NameOf, id: number) => nameOf(id) ?? `agent ${id}`
const whoOf = (on: string[], nameOf: NameOf): string => list(on.map((t) => { const id = /^agent:(\d+)$/.exec(t)?.[1]; return id ? nameIn(nameOf, Number(id)) : t.startsWith('maker:') ? 'the agents it made itself' : 'others' }))
/** Many by name would fill the card. */
const few = (on: string[], nameOf: NameOf): string => (on.length > 3 ? `${whoOf(on.slice(0, 2), nameOf).replace(' and ', ', ')} and ${on.length - 2} more` : whoOf(on, nameOf))
type What = { also?: string[]; act: string; on: string[]; times: number | null; named: string }

/** What it is, as it goes on after "wants to". */
export function doing(w: What, nameOf: NameOf): string {
  if (w.act === 'self:model') return `think with ${w.named || 'any model you connected'}`
  if (w.act === 'work:start') return w.named ? `start the team project “${w.named}”` : 'start team projects'
  if (w.act === 'lab:take') return w.named || 'take a test in the lab'
  if (w.act === PACKAGES) return w.named ? `use ${w.named}` : 'use packages from npm and PyPI that this home fetches for it'
  if (w.act === TRAIN) return 'train its drafts in the lab'
  if (w.act === PREPARE) return 'prepare publications of its drafts for you to review'
  if (w.also) return `${list(actsOf(w).map(shortOf))}, for ${few(w.on, nameOf)}, without asking each time`
  const tool = w.act.slice('agent:'.length)
  if (!isTool(tool)) return w.act
  const counted = ['born', 'breed', 'copy', 'end'].includes(tool), more = w.on.length > 1 || w.on[0]?.startsWith('maker:') === true
  return `${TOOLS[tool].do(few(w.on, nameOf), w.times ?? 1, more)}${!counted && w.times !== null ? `, ${w.times === 1 ? 'once' : `up to ${w.times} times`}` : ''}`
}
const whatOf = (a: AccessAsk, r: Right): What => ({ act: a.act, on: r.on, times: r.times, named: r.project?.name ?? a.named, ...(r.also ? { also: r.also } : {}) })
export const wantsTo = (a: AccessAsk, nameOf: NameOf): string => doing(whatOf(a, a.right!), nameOf)
/** The card for one that waits. */
export function permitOf(a: AccessAsk, nameOf: NameOf): Permit {
  const r = a.right!, always = !ONLY_TODAY.includes(a.act), title = wantsTo(a, nameOf)
  if (r.project) {
    const { team, most, about, lead, files } = r.project, others = team.filter((id) => id !== a.creature)
    return { title, always, once: true, can: [...(about ? [about] : []), `${others.length ? `Team: ${list(others.map((id) => nameIn(nameOf, id)))}. ` : ''}${lead !== undefined && lead !== a.creature ? `${nameIn(nameOf, lead)} leads and makes the plan.` : 'It leads and makes the plan.'}`, ...(files?.length ? [`It gives the team ${files.length === 1 ? 'this file' : `these ${files.length} files`}: ${list(files.map((f) => f.name))}.`] : []), `At most $${most} or 10% of your plan’s week. You can change that when you see the plan.`], not: 'Nothing begins before you say yes to the plan.' }
  }
  if (r.also) return { title: 'go ahead without asking you each time', always, can: [], parts: actsOf({ act: a.act, also: r.also }).map((act) => ({ id: act, text: upper(doing({ act, on: r.on, times: null, named: '' }, nameOf)), short: shortOf(act) })), not: 'This changes nothing about ending a life, thoughts and talks, or posting and paying.' }
  if (r.lab) return { title, always, once: true, can: [r.lab.cost, r.lab.kind === 'train' ? 'It practises on paper, and what it learned waits for your yes in the lab.' : 'It answers on paper; nothing in its mind changes.'], not: 'It can’t start another one with this.' }
  const all = [...(r.packages?.npm ?? []), ...(r.packages?.python ?? [])]
  if (r.packages?.voice) { const v = firstOf(r.packages.voice[0]!), l = shown(r.packages.voice[0]!); return { title, always: false, once: true, voices: { list: l, first: v.id }, can: [`The home downloads a voice once, about ${l.find((x) => x.id === v.id)!.mb} MB with its program: ${v.name}, who speaks ${LANGUAGES[v.lang]}. Then every agent here can use it, and speaking costs nothing.`, 'Texts stay on this computer, and films with it may be shown in public and for money.'], not: 'Nothing is sent to a service that speaks.' } }
  if (r.packages?.browser) return { title, always: false, once: true, can: [`The home fetches Chromium and fonts once, from Debian: ${BROWSER.load} to download, ${BROWSER.room} on this computer. Then every agent here can use it.`, 'While it is used, the home fetches a newer one about once a month, as an old browser is not safe.'], not: 'The internet stays as you set it: an agent without it can only open pages of its own.' }
  if (r.packages) return { title, always: !r.packages.each, once: true, can: [...(all.length > 6 ? [`All of them: ${all.join(', ')}`] : []), 'The home fetches them once from npm or PyPI, with all that they need. No script of theirs runs while that happens.', 'npm and PyPI see the names, and that this home asks.'], not: 'It gets no internet with this. A package that it uses can do what this agent can do, and no more.' }
  if (a.act === TRAIN) return { title, always: true, trains: true, can: ['You are asked once. It then measures its own drafts and writes them again, and you can watch.'], not: 'It can’t wake or publish one.' }
  if (a.act === PREPARE) return { title, always: true, can: ['You are asked once. It then writes what the page of a draft of its own says: what it is good at, the text, an example of its work. You read it in the steps that publish, and change what you like.'], not: 'It can’t publish. The key for that stays in this app.' }
  if (a.act === 'self:model') return { title, always, can: ['From its next wake on. It gets no more money a day than you gave it.'], not: 'It can’t choose for others with this.' }
  const tool = a.act.slice('agent:'.length), t = isTool(tool) ? TOOLS[tool] : null
  return { title, always, can: t?.can ? [t.can] : [], not: t?.not ?? '' }
}
/** A grant, for the Access page and for whoever has it. */
export const grantText = (g: Pick<Grant, 'act' | 'on' | 'times' | 'named' | 'also'>, nameOf: NameOf): string => doing(g, nameOf)
/** What the person can allow from now on with a yes to one act: for this one, for all it looks after, and the small everyday
 *  help for all of them. */
export function alwaysOf(s: Standing, nameOf: NameOf): Always[] {
  const any = `any of its ${s.all.length} agents`, words = (who: string, more: boolean) => TOOLS[s.tool as keyof typeof TOOLS].do(who, 1, more)
  const one = words(nameIn(nameOf, s.one), false), all = words(any, true), daily = list(s.daily.map((t) => SHORT[t]!))
  return [{ id: 'one', text: upper(one), say: one }, ...(s.all.length > 1 ? [{ id: 'all' as const, text: upper(all), say: all }] : []), ...(s.daily.length > 1 ? [{ id: 'daily' as const, text: `Everyday help for ${s.all.length > 1 ? `all ${s.all.length}` : nameIn(nameOf, s.one)}: ${s.daily.map((t) => (t === 'restart' ? 'start again' : t)).join(', ')}`, say: `${daily}, for ${s.all.length > 1 ? any : nameIn(nameOf, s.one)}` }] : [])]
}
