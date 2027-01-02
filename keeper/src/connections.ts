import { FAR_BASE } from './far.ts'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { callWith, tryConnection } from './connection-call.ts'
import { foundIn, tooLittle } from './connection-found.ts'
import { mailFile, mailText, newMails, type MailNews, type MailText } from './connection-mail.ts'
import { isSecret, kindOf, KINDS, outside, type Field, type Kind, type May, type Use, type Value, type Values } from './connection-kinds.ts'
import { byOf, settingOf, type By, type Obj, type Project } from './github-app.ts'
import { githubNews, newsAsk, newsQuery, type News, type NewsAsk, type NewsItem } from './github-news.ts'
import { beginGithub, endGithub, GITHUB_BACK, madeGithub, sofar } from './github-sign.ts'
import { secretsOfGrant } from './grants.ts'
import { beginService, endService, madeService, SERVICE_BACK, serviceSofar } from './service-sign.ts'
import { hasTools } from './connection-tools.ts'
import { beginSign, endSign, revokeAt } from './google-sign.ts'
import { signedFrom } from './service-keys.ts'
import { linkOf } from './tool-calendar.ts'
import { mailServers } from './tool-mail.ts'
import type { Money, Today, UseView } from './connection-uses.ts'
import { readDesk } from './models.ts'
import { kindFor, markOf, readStore, readTokens, saveStore, saveToken, type Connection, type Installed, type Store } from './connection-store.ts'
import { readAs, writeAs, type Owner } from './creature-fs.ts'
import type { Place } from './central-accounts.ts'
import type { Result } from './helper.ts'
import { Refused } from './minds.ts'
import { Refused as NotCalled } from './formats.ts'
import { askFor, BOXED, boxedId, fits, KEYED, keyedId, pressFor, type Pressed } from './extension-ask.ts'
import { keyFor, keyLike, keyRead, KeyRefused, type KeyWay } from './extension-key.ts'
import type { Boxes } from './extension-box.ts'
import { answerOf, fill } from './extension-read.ts'
import { builtIn, cardItem, cardOf, Reads, type Why } from './extension-reads.ts'
import { grown, readExtension, type Extension } from './extension.ts'
import { Sealed } from './seal.ts'
import { Invalid } from './settings.ts'

/** Connections, as a person sets them up: anything a creature may use without ever holding its password or key. The relay
 *  uses them for it. What is saved here is encrypted, and no answer of this file holds a secret. */
export type ConnectionCommand = { do: 'connection-list' } | { do: 'connection-kinds' }
  | { do: 'connection-add'; set: unknown } | { do: 'connection-change'; id: string; set: unknown } | { do: 'connection-remove'; id: string }
  | { do: 'connection-give'; id: string; creature: number; give: unknown; far?: FarPlace }
  | { do: 'connection-test'; id?: string; set?: unknown }
  /** a sign-in at the service itself: begun, with the port where the browser finds this house, and ended with the address it came to */
  | { do: 'connection-sign'; id: string; port: number | null } | { do: 'connection-signed'; address: unknown }
  /** whether this creature asks before it changes something, also where the connection would let it do so alone */
  | { do: 'connection-asks'; creature: number; asks: unknown; far?: FarPlace }
  /** a sign-in at GitHub: begun, with where the browser finds this house and which connection is signed in anew, and how far it is */
  | { do: 'connection-github'; origin: string | null; id?: string } | { do: 'connection-github-state'; state: string }
  /** a sign-in at any other service with one press: begun, for a kind or for a connection that is signed in anew, and how far it is */
  | { do: 'connection-in'; origin: string | null; port: number | null; id?: string; kind?: unknown; address?: unknown; trust?: unknown } | { do: 'connection-in-state'; state: string }
  /** the projects at GitHub that it may work on, and what may be done in each */
  | { do: 'connection-projects'; id: string }
  /** what is new there, for the owner's own use (starts.ts): it only looks */
  | { do: 'connection-news'; id: string; repo: unknown; /** issues, unless something else is said (github-news.ts) */ what?: unknown; label?: unknown; branch?: unknown; after?: unknown; run?: unknown }
  /** `mark`: up to where it was looked before; null: only where it is now */
  | { do: 'connection-mails'; id: string; mark: string | null }
  /** what one of them says, or a file of it */
  | { do: 'connection-mail'; id: string; mail: string; file?: number }
  /** what was done with it, the newest first */
  | { do: 'connection-uses'; id: string; before?: number }
  /** what a link shows as a card of a connection's extension (docs/extensions.md); `fresh`: ask the service now */
  | { do: 'connection-card'; link: string; fresh?: boolean }
  /** what the widgets of connected extensions show on Home */
  | /** what a start of an extension from a repository would begin now: the items of its read, each with a key that says whether it is the same as before */ { do: 'connection-start-look'; extension: unknown; start: unknown }
  | { do: 'connection-tiles' } | /** what @ in the chat box offers for these letters: searched in every connected extension that names mentions */ { do: 'connection-mentions'; q: unknown }
  /** what a person chooses once for a connection (an organization, a team), with what its service offers; and their choice */
  | { do: 'connection-choices'; id: string; project?: number } | { do: 'connection-choose'; id: string; name: string; value: string; project?: number }
  /** what the panels of connected extensions show in one project of the home. `repo`: its repository at GitHub as its page names it */
  | { do: 'connection-strips'; project: number; repo?: string | null }
  /** right after a sign-in: the person's own things there, and sentences to try */
  | { do: 'connection-first'; id: string }
  /** the extensions of this home: those of the app and those from repositories. Taking one in: the file as it was fetched at that commit, checked again here. Removing: only one from a repository */
  | { do: 'connection-extensions' } | /** before the yes: whether this file of that repository can be taken in, and what an update reaches more */ { do: 'connection-extension-fit'; from: unknown; file: unknown } | { do: 'connection-extension-add'; from: unknown; file: unknown } | /** one file of its program, in base64 */ { do: 'connection-extension-file'; id: string; path: string; data: string } | { do: 'connection-extension-remove'; id: string } | /** the key for the service an extension from a repository reads from; null takes it away */ { do: 'connection-extension-key'; id: unknown; key: unknown }
  /** the signed-in person pressed a button of a link's card. `seen`: the input as the card they looked at would give it */
  | { do: 'connection-press'; link: string; button: number; seen: unknown }
  | { do: 'connection-kind-add'; set: unknown } | { do: 'connection-kind-change'; id: string; set: unknown } | { do: 'connection-kind-remove'; id: string }
/** How a value is shown: a secret only by its end, and a short one not even by that. */
export type Shown = Value | { set: true; end: string | null; kind?: string }
export type ConnectionView = { /** what it needs from the person, as its reads told: its sign-in ended, or the service says no */ silent?: 'ended' | 'refused'; /** what its extension adds to the app now, so that removing can say what goes: the widget's name, whether links become cards, and where one removes Evoflock at the service */ adds?: { name: string; cards: boolean; tile: string | null; leave: string | null; /** something is chosen once for it, such as an organization */ chooses: boolean; /** it shows the person's own things on its page */ first: boolean }; id: string; name: string; kind: string; kindName: string; icon: string; fields: Field[]; guide: string; may: May; usable: boolean; signs?: Kind['signs']; always?: true; values: Record<string, Shown>
  who: number[]; test: { at: number; ok: boolean; say: string } | null; money: Money | null; /** null: the relay does not say */ today: Today | null }
export type KindView = Omit<Kind, 'use' | 'test'> & { usable: boolean; own: boolean; /** how the secret of one's own kind is sent, as it is given when it is made */ use?: { how: string; header?: string } | null }
export type ProjectView = { id: number; name: string; private: boolean; link: string; write: boolean; may: May; /** as whom agents work there: as the app Evoflock, or in the person's name */ by: By }
/** A link as the card of an extension: which extension and which of its cards, what its reads picked, and whether the service was silent so that this is what it said before. */
/** The widget of an extension for one connection, as Home shows it: what it is, and what its read picked. `old`: the service was silent, so this is what it said before. */
/** One thing that @ offers: what kind it is, its title, and the link that is written into the message and becomes its card. */
export type MentionView = { extension: string; name: string; kind: string; connection: { id: string; name: string; icon: string }; title: string; link: string }
export type TileView = { extension: string; name: string; connection: { id: string; name: string; icon: string }; widget: { name: string; show: string; by?: string; names?: Record<string, string>; empty?: string }; items: Record<string, unknown>[]; more: boolean; old: boolean; at: number; /** when old: why the service gave nothing (extension-reads.ts Why), so that the tile says what to do */ why?: Why }
/** One thing to choose for a connection. `chosen`: its value, also when the service offers only one and so nobody was asked. `old`: the service is silent, these are the ones it named before. */
export type ChoiceView = { key: string; name: string; options: { value: string; show: string }[]; chosen: string | null; old: boolean }
/** The panel of an extension for one connection in one project. `needs`: what must be chosen for this project first; then no part is read. A part that never answered is left out. */
export type StripView = { extension: string; name: string; connection: { id: string; name: string; icon: string }; panel: { name: string; empty?: string }; needs: { key: string; name: string }[]
  parts: { name: string; show: string; by?: string; names?: Record<string, string>; empty?: string; items: Record<string, unknown>[]; more: boolean; old: boolean; why?: Why }[] }
/** What a connection's page shows of the person's own things at the service, with sentences to try on an agent. */
export type FirstView = { extension: string; name: string; show: 'list' | 'gallery'; items: Record<string, unknown>[]; more: boolean; old: boolean; why?: Why; try: string[] }
/** An extension as the page lists it. `from`: the repository it was taken from, null for one that comes with the app. `connected`: how many connections it works with now. */
/** A start that an extension from a repository names. `what` changes whenever an update changes the start or what it reads. */
export type StartPart = { id: string; name: string; when: 'new' | 'changed' | 'before'; minutes?: number; what: string }
/** What such a start sees now. `items`: for "before" only those whose time is near. */
export type StartLook = { what: string; extension: string; name: string; when: StartPart['when']; service: string; items: { id: string; key: string; title: string; link: string | null }[] }
export type ExtensionView = { /** it connects to nothing and only changes the app itself */ home?: true; /** what can start a job for an agent, each off until its person switches it on */ starts?: StartPart[]; id: string; name: string; version: string; maker: string; about: string | null; from: Installed['from'] | null; at: number | null; reaches: string[]; connected: number; adds: string[]; /** its service only has a key: where it is sent, whether one is here, its last letters, and what the extension says about where to find one */ key?: { at: string; set: boolean; end: string | null; hint: string | null; /** the service said no to the key at the last read */ refused?: true }; /** it was taken in, and this version of the app can no longer read its file: why. It shows and does nothing until it is updated or removed */ broken?: string }
/** Before one from a repository is taken in. `no`: it can't be, and why. `update`: one of this id and this repository is here, and what the new one reaches more. */
export type FitView = { no?: string; update?: { version: string; commit: string; more: string[] } }
/** What the reads of a card call the values of their fields, and in which colour: the card shows it, the values stay as they are. */
export function wordsOf(e: Extension, card: number): { words?: Record<string, Record<string, string | [string, string]>> } {
  const c = e.cards?.[card], words: Record<string, Record<string, string | [string, string]>> = {}
  for (const name of c ? (Array.isArray(c.read) ? c.read : [c.read]) : []) for (const r of [e.reads?.[name] ?? []].flat()) for (const [f, m] of Object.entries(r.words ?? {})) words[f] = { ...words[f], ...(m as Record<string, string | [string, string]>) }
  return Object.keys(words).length ? { words } : {}
}
export type CardView = { /** what a value of a field is called on the card, and its colour */ words?: Record<string, Record<string, string | [string, string]>>; /** it is from a repository and not checked by Evoflock: a button's question names the tool it uses */ stranger?: true; extension: string; name: string; card: number; /** what the extension's card draws: its blocks and buttons */ show: unknown[]; buttons: unknown[]; connection: { id: string; name: string; icon: string }; item: Record<string, unknown>; old: boolean; at: number }
export type ConnectionAnswer = { startLook?: StartLook; /** null: the link belongs to no card of anything that is connected, or the service gave nothing */ card?: CardView | null; tiles?: TileView[]; mentions?: MentionView[]; /** no connected extension offers anything after @ */ noMentions?: true; choices?: ChoiceView[]; strips?: StripView[]; fit?: FitView; extensions?: ExtensionView[]; /** a program of an extension runs here, in its closed box */ programs?: boolean; /** they are off because the box was never tried in this kind of home */ untried?: true; /** null: its extension shows nothing at first, something is still to choose, or the service is silent */ first?: FirstView | null; /** what came of a press on a card: in words, and a link to show as a card if it made something */ pressed?: { says: string; link: string | null }; projects?: ProjectView[]; /** what Evoflock is called at GitHub; null: it can't work under its own name now */ bot?: string | null; /** of a sign-in with one press */ state?: string; direct?: boolean; made?: string | null; told?: string; connections?: ConnectionView[]; kinds?: KindView[]; kind?: KindView
  /** `old`: its engine does not know connections yet. `asks`: it asks before it changes something, whatever a connection allows */
  creatures?: { creature: number; asks: boolean; old?: true }[]
  /** those of paired computers that do not ask first */ farFree?: number[]
  /** `gone`: whoever did it lives no more */ uses?: (Omit<UseView, 'life'> & { gone?: true })[]
  /** the oldest first */ news?: NewsItem[]; /** how far that was looked */ upTo?: number; mails?: MailNews; mail?: MailText; /** in base64 */ file?: string
  /** which one a command was about */ about?: { id: string; name: string; kind: string }; test?: Tried; /** by field, what is wrong with it */ wrong?: Record<string, string>; note?: string; /** where a person signs in */ url?: string }
/** A creature that lives here, its data folder, and where it reaches the relay. */
export type Home = Place & { data: string; relay: string | null; /** it lives on a paired computer, which keeps its way in: here only the mark of its token is known, when one was made now */ far?: { mark?: string } }
/** A creature of a paired computer, as the house is told of it for one command: which life it is in, and the mark of the token its computer made for it. */
export type FarPlace = { host: string; life: number; mark?: string }

const TYPES = ['text', 'web', 'email', 'secret', 'key', 'money', 'number', 'yesno', 'choice']
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const MAX_GUIDE = 6000, MAX_OWN_KINDS = 50, MAX_CONNECTIONS = 200
const TEST_MS = 20_000
/** Said when a press was sent and its answer never came: the page then does not say "not done". As connection-call.ts says it. */
const UNSURE = 'It may have been done, or not: look before you do it again'
/** Presses that are being done now, by connection, link and button: the same one is never sent twice at once. */
const pressing = new Set<string>()
/** How long a screen waits for a service before it shows what stood there before. The asking goes on for its next look. */
const SCREEN_MS = 4000
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const only = (o: Record<string, unknown>, keys: string[]) => { if (Object.keys(o).some((k) => !keys.includes(k))) throw new Refused(400, `only these can be given: ${keys.join(', ')}`) }
const line = (v: unknown, what: string, max: number): string => {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max || CONTROL.test(v)) throw new Refused(400, `${what} must be 1 to ${max} printable characters`)
  return v.trim()
}
/** A name that no connection has yet. */
function freeName(s: Store, wish: string): string {
  let name = wish
  for (let i = 2; s.connections.some((y) => y.name.toLowerCase() === name.toLowerCase()); i++) name = `${wish} ${i}`
  return name
}
const newId = (c: string) => c + randomBytes(6).toString('hex')

/** What is wrong with the fields of a form. No text of these holds a value. */
class Wrong extends Refused {
  readonly fields: Record<string, string>
  constructor(fields: Record<string, string>) { super(400, Object.values(fields)[0]!); this.fields = fields }
}
const KEY_BLOCK = /^-----BEGIN ((?:[A-Z0-9]+ )*)PRIVATE KEY-----\n([A-Za-z0-9+/=\s:,-]+)\n-----END \1PRIVATE KEY-----$/
/** One value as it is saved, or what is wrong with it. */
function checkValue(f: Field, v: unknown): { value: Value } | { wrong: string } {
  const no = (wrong: string) => ({ wrong: `${f.name}: ${wrong}` })
  if (f.type === 'yesno') return typeof v === 'boolean' ? { value: v } : no('this is yes or no.')
  if (f.type === 'number' || f.type === 'money') {
    const n = typeof v === 'string' && /^\s*\$?-?\d{1,15}([.]\d{1,6})?\s*$/.test(v) ? Number(v.replace('$', '')) : v
    return typeof n === 'number' && Number.isFinite(n) && (f.type === 'number' || n >= 0) ? { value: n } : no('type a number, like 2.00.')
  }
  if (typeof v !== 'string' || !v.trim()) return no('this is needed.')
  if (v.length > 8000) return no('this is too long.')
  if (f.type === 'key') {
    const key = v.replace(/\r\n?/g, '\n').trim()
    return KEY_BLOCK.test(key) ? { value: key } : no('this is not a private key. It begins with -----BEGIN and ends with PRIVATE KEY-----.')
  }
  if (CONTROL.test(v)) return no('this must be on one line.')
  // a space at its end came with copying
  const s = v.trim()
  if (f.type === 'secret') return s.length >= 4 ? { value: s } : no('this is too short to be kept from a creature: at least 4 characters.')
  if (f.type === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { value: s } : no('this is not an e-mail address yet.')
  if (f.type === 'choice') return f.options?.includes(s) ? { value: s } : no('choose one of the list.')
  if (f.type === 'web') {
    const u = /^https?:\/\//i.test(s) ? URL.parse(s) : null
    if (!u?.hostname) return no('this needs to start with https:// or http://.')
    if (u.username || u.password || u.search || u.hash) return no('leave out names, keys and everything after ? or #: they would not be locked.')
    return { value: s }
  }
  return s.length <= 500 ? { value: s } : no('this is too long.')
}
/** What can only be said of all the values of a form together. */
function wrongTogether(kind: string, v: Values): Record<string, string> {
  if (kind === 'mail') { const s = mailServers(v); return 'wrong' in s ? s.wrong : {} }
  if (kind === 'youtube' && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(String(v.client))) return { client: 'This is not a Client ID of Google. It ends with .apps.googleusercontent.com.' }
  if (kind === 'callink' && !linkOf(v.secret)) return { secret: 'This is not a link. It begins with https:// or webcal:// and often ends with .ics.' }
  return {}
}
/** The values of a form. `old`: what stays when a secret is left empty. */
function checkValues(kind: Kind, v: unknown, old?: Values): Values {
  if (!isObj(v)) throw new Refused(400, 'values must be an object')
  if (Object.keys(v).some((k) => !kind.fields.some((f) => f.id === k))) throw new Refused(400, 'values has fields that this kind does not have')
  const out: Values = {}, wrong: Record<string, string> = {}
  for (const f of kind.fields) {
    if (f.made) { if (Object.hasOwn(v, f.id) && v[f.id]) throw new Refused(400, `${f.name} cannot be typed in`); continue }
    const given = Object.hasOwn(v, f.id) ? v[f.id] : isSecret(f) ? undefined : old?.[f.id]
    const empty = given === undefined || given === null || (typeof given === 'string' && !given.trim())
    if (empty && isSecret(f) && old?.[f.id] !== undefined) { out[f.id] = old[f.id]!; continue }
    if (empty && !f.needed) continue
    const r = checkValue(f, empty ? undefined : given)
    if ('wrong' in r) wrong[f.id] = r.wrong
    else out[f.id] = r.value
  }
  const { use } = kind
  // as it travels in a header or an address
  if (use && !wrong[use.secret] && typeof out[use.secret] === 'string' && use.how !== 'basic' && use.how !== 'tools' && !(use.how === 'path' ? /^[\w:-]+$/ : /^[\x21-\x7e]+$/).test(out[use.secret] as string)) wrong[use.secret] = 'A key has only letters, digits and signs, and no spaces.'
  // what a sign-in gave belongs to the values it was made with
  if (old && (kind.signs === 'service' || kind.signs === 'github') || old && kind.fields.every((f) => f.made || out[f.id] === old[f.id])) for (const f of kind.fields) if (f.made && old[f.id] !== undefined) out[f.id] = old[f.id]!
  if (!Object.keys(wrong).length) Object.assign(wrong, wrongTogether(kind.id, out))
  if (Object.keys(wrong).length) throw new Wrong(wrong)
  return out
}
/** What a creature gets to read must not have a secret in it. */
function noSecretIn(kind: Kind, c: Pick<Connection, 'name' | 'guide' | 'values'>): void {
  const seen = [c.name, c.guide, ...kind.fields.filter((f) => !isSecret(f)).map((f) => String(c.values[f.id] ?? ''))]
  for (const f of kind.fields.filter(isSecret)) if (c.values[f.id] !== undefined && seen.some((t) => t.includes(String(c.values[f.id])))) throw new Refused(400, 'the password or key is also in the name, the guide or another field, where a creature could read it; take it out there')
}
function checkGuide(v: unknown): string {
  if (typeof v !== 'string' || v.length > MAX_GUIDE || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)) throw new Refused(400, `the guide must be text of at most ${MAX_GUIDE} characters`)
  return v.replace(/\r\n?/g, '\n')
}
function checkMay(v: unknown): May {
  if (v !== 'look' && v !== 'ask' && v !== 'alone') throw new Refused(400, 'may must be look, ask or alone')
  return v
}

function checkMoney(v: unknown): Money {
  if (!isObj(v)) throw new Refused(400, 'money must say what one use costs and the most for a day')
  only(v, ['each', 'day'])
  const amount = (x: unknown, step: number) => typeof x === 'number' && x > 0 && x <= 10_000 && Math.abs(x * step - Math.round(x * step)) < 1e-6
  if (!amount(v.each, 1e4)) throw new Wrong({ each: 'Say about what one use costs, in dollars, like 0.12.' })
  if (!amount(v.day, 100)) throw new Wrong({ day: 'The most for a day must be an amount in dollars above 0, like 2.00.' })
  if ((v.day as number) < (v.each as number)) throw new Wrong({ day: 'That is less than one use costs, so it could never be used.' })
  return { each: v.each as number, day: v.day as number }
}

/** A kind a person makes. How its secret is used can be said; otherwise it follows from its fields. */
function checkKind(v: unknown, id: string, old?: Kind): Kind {
  if (!isObj(v)) throw new Refused(400, 'a kind must be an object')
  only(v, ['name', 'icon', 'about', 'fields', 'guide', 'use'])
  if (!Array.isArray(v.fields) || !v.fields.length || v.fields.length > 8) throw new Refused(400, 'a kind has 1 to 8 fields')
  const fields = v.fields.map((x, i): Field => {
    if (!isObj(x)) throw new Refused(400, 'a field must be an object')
    only(x, ['id', 'name', 'type', 'needed', 'hint', 'start', 'options'])
    const name = line(x.name, 'the name of a field', 60)
    if (typeof x.type !== 'string' || !TYPES.includes(x.type)) throw new Refused(400, `the type of a field must be one of ${TYPES.join(', ')}`)
    if (x.id !== undefined && (typeof x.id !== 'string' || !/^[a-z][a-z0-9]{0,30}$/.test(x.id))) throw new Refused(400, 'the id of a field must be small letters and digits')
    const options = x.type === 'choice' ? (Array.isArray(x.options) && x.options.length && x.options.length <= 30 ? x.options.map((o) => line(o, 'a choice', 100)) : null) : undefined
    if (options === null) throw new Refused(400, 'a choice needs 1 to 30 answers to choose from')
    if (x.start !== undefined && (x.type === 'secret' || x.type === 'key')) throw new Refused(400, 'a secret cannot begin with a text')
    return { id: (x.id as string | undefined) ?? `f${i + 1}`, name, type: x.type as Field['type'], needed: x.needed === true, ...(x.hint ? { hint: line(x.hint, 'a hint', 200) } : {}), ...(x.start ? { start: line(x.start, 'the text it begins with', 200) } : {}), ...(options ? { options } : {}) }
  })
  if (new Set(fields.map((f) => f.id)).size < fields.length) throw new Refused(400, 'two fields have the same id')
  return { id, name: line(v.name, 'the name of a kind', 60), icon: v.icon === undefined ? 'spark' : checkIcon(v.icon), about: v.about ? line(v.about, 'what it gives', 120) : '', group: 'own', fields, guide: checkGuide(v.guide ?? ''), use: v.use === undefined && old ? keptUse(fields, old) : useOf(fields, v.use) }
}
/** Where nobody says how the secret is sent, it stays as it was said before, as long as the fields for it are there. */
function keptUse(fields: Field[], old: Kind): Use | null {
  const said = isDeepStrictEqual(old.use, useOf(old.fields, undefined)) ? undefined : howOf(old.use)
  try { return useOf(fields, said) } catch { return useOf(fields, undefined) }
}
const howOf = (u: Use | null) => u && { how: u.how, ...(u.header ? { header: u.header } : {}) }
function checkIcon(v: unknown): string {
  if (typeof v !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v)) throw new Refused(400, 'icon must be the name of one of the icons')
  return v
}
function useOf(fields: Field[], v: unknown): Use | null {
  const address = fields.find((f) => f.type === 'web' && f.needed)?.id, secret = fields.find((f) => f.type === 'secret')?.id, user = fields.find((f) => f.type === 'email' || (f.type === 'text' && /user|name|login/i.test(f.name)))?.id
  if (v === undefined) return !address || !secret ? null : user ? { how: 'basic', secret, user, address } : { how: 'bearer', secret, address }
  if (v === null) return null
  if (!isObj(v)) throw new Refused(400, 'use must say how the secret is used')
  only(v, ['how', 'header'])
  if (!address || !secret) throw new Refused(400, 'to be used, a kind needs a web address that is needed, and a secret')
  if (v.how === 'bearer') return { how: 'bearer', secret, address }
  if (v.how === 'basic' && user) return { how: 'basic', secret, user, address }
  // none that says something else about a call
  if (v.how === 'header' && typeof v.header === 'string' && /^[a-z][a-z0-9-]{0,60}$/i.test(v.header) && !/^(host|connection|content-.*|transfer-encoding|upgrade|te|trailer|expect|keep-alive|proxy-.*|user-agent|accept.*)$/i.test(v.header)) return { how: 'header', header: v.header.toLowerCase(), secret, address }
  throw new Refused(400, 'the secret can be used as bearer, as basic with a user name, or in a header of its own')
}

const endOf = (s: string) => (s.length >= 12 ? s.slice(-4) : null)
function shown(f: Field, v: Value): Shown {
  if (!isSecret(f)) return v
  if (f.made) return { set: true, end: null }
  if (f.type === 'secret') return { set: true, end: endOf(String(v)) }
  const [, sort, body] = KEY_BLOCK.exec(String(v)) ?? []
  const raw = (body ?? '').replace(/\s/g, '')
  // what an OpenSSH key is stands inside it, in plain
  const inside = /ssh-(ed25519|rsa|dss)|ecdsa-sha2/.exec(Buffer.from(raw, 'base64').toString('latin1'))?.[0]
  return { set: true, end: endOf(raw.replace(/=+$/, '')), kind: inside ?? (sort?.trim() || 'private key') }
}
const kindView = ({ use, test: _, ...k }: Kind): KindView => ({ ...k, usable: use !== null, own: k.group === 'own', ...(k.group === 'own' ? { use: howOf(use) } : {}) })
const givenTo = (c: Connection, p: Pick<Place, 'id' | 'life'>) => c.given.some((g) => g.creature === p.id && (p.life === null || g.life === p.life))

/** What a creature uses the relay with: its own token, in its data folder. It opens nothing but what it was given. */
const ACCESS = 'connect.json'
function letIn(dir: string, p: Home): void {
  if (!p.relay) throw new Refused(409, 'connections cannot be reached by this creature')
  const file = join(p.data, 'control', ACCESS)
  try {
    const v: unknown = JSON.parse(readAs(p.owner, p.data, file))
    if (isObj(v) && v.url === p.relay && typeof v.token === 'string' && readTokens(dir)[p.id] === markOf(v.token)) return
  } catch { /* a new one */ }
  const token = randomBytes(32).toString('hex')
  saveToken(dir, p.id, markOf(token))
  writeAs(p.owner, p.data, file, JSON.stringify({ url: p.relay, token }) + '\n', 0o600)
}
/** Whether its engine has what it takes. */
const knows = (p: Place) => statSync(join(p.home, 'engine', 'src', 'connections.ts'), { throwIfNoEntry: false })?.isFile() === true

/** On a paired computer: the way in of a creature here whose connections are in the house. What comes back is the mark the
 *  house will know its token by; the token itself stays with the creature. */
export function letInFar(dir: string, p: Home): string {
  letIn(dir, p)
  const mark = readTokens(dir)[p.id]
  if (!mark) throw new Error('its token could not be kept')
  return mark
}
/** At a birth and a death: nothing is given to its place any more, and its token opens nothing. */
export function takeBack(dir: string, creature: number): void {
  const s = readStore(dir)
  if (s.free?.some((f) => f.creature === creature) || s.connections.some((c) => c.given.some((g) => g.creature === creature))) saveStore(dir, { ...s, free: (s.free ?? []).filter((f) => f.creature !== creature), connections: s.connections.map((c) => ({ ...c, given: c.given.filter((g) => g.creature !== creature) })) })
  if (readTokens(dir)[creature]) saveToken(dir, creature, null)
}
/** At the helper's start: whoever was given something can reach it, also after its files or ours were lost. */
export function letAllIn(dir: string, living: Home[]): void {
  const { connections } = readStore(dir)
  for (const p of living) if (!p.over && connections.some((c) => givenTo(c, p))) try { letIn(dir, p) } catch (err) { console.error(`connections of creature ${p.id}:`, (err as Error).message) }
}

/** The kinds that a creature was given something of, and that there are here. Never one a person made: its name is theirs. */
export const kindsOf = (dir: string, id: number, life: number | null): string[] => [...new Set(readStore(dir).connections.filter((c) => !c.own && givenTo(c, { id, life })).map((c) => outside(c.kind)))].sort()
export const kindsHere = (dir: string): ReadonlySet<string> => new Set(readStore(dir).connections.map((c) => outside(c.kind)))
/** Every password and key in there, so that they can be taken out of something. */
export const connectionSecrets = (dir: string): string[] => readStore(dir).connections.flatMap((x) => (kindFor(x)?.fields ?? []).filter(isSecret).map((f) => x.values[f.id]).filter((v): v is string => typeof v === 'string' && v !== '').concat(secretsOfGrant(x.values.grant)))

type AtRelay = { port: number; models: string }
/** `field`: where the wrong value stands, if that is known. `warn`: it works, but could be better */
export type Tried = { ok: boolean; say: string; field?: string; warn?: string }
const sentenceOf = (m: string) => `${m[0]!.toUpperCase()}${m.slice(1)}${/[.!?]$/.test(m) ? '' : '.'}`
/** What a service says, asked by the relay: the key of a sign-in is renewed again and again, and only one can hold the newest. */
const atGithub = (relay: AtRelay | undefined, x: Connection, what: string) => byRelay(relay, `github/${x.id}/${what}`, 'GitHub cannot be asked right now')
async function byRelay(relay: AtRelay | undefined, what: string, silent: string, send?: unknown, ms = TEST_MS + 5000): Promise<Obj> {
  let r: Response, v: Obj
  try {
    if (!relay) throw new Error('there is none')
    r = await fetch(`http://127.0.0.1:${relay.port}/${what}`, { redirect: 'error', signal: AbortSignal.timeout(ms), headers: { authorization: `Bearer ${readDesk(relay.models).ask}`, ...(send === undefined ? {} : { 'content-type': 'application/json' }) }, ...(send === undefined ? {} : { method: 'POST', body: JSON.stringify(send) }) })
    v = await r.json() as Obj
  } catch { throw new Refused(503, silent) }
  if (!r.ok) throw new Refused(r.status === 401 ? 503 : r.status, typeof v.error?.message === 'string' ? v.error.message : silent)
  return v
}
/** What the relay keeps of the uses. */
async function ofRelay(relay: { port: number; models: string }, query: string): Promise<Record<string, unknown>> {
  try {
    const r = await fetch(`http://127.0.0.1:${relay.port}/uses${query}`, { redirect: 'error', signal: AbortSignal.timeout(3000), headers: { authorization: `Bearer ${readDesk(relay.models).ask}` } })
    if (r.ok) return await r.json() as Record<string, unknown>
    await r.body?.cancel()
  } catch { /* said below */ }
  throw new Refused(503, 'what was made with it cannot be read right now')
}

/** One command about the connections. `creature`: whom one is given to or taken from. No answer holds a secret. */
/** The extensions that come with the app, read once, and what was read for them of each home's services. That is kept only
 *  while the helper runs: nothing borrowed from a service is written down here. */
let extensions: Extension[] | null = null
const ownExtensions = () => (extensions ??= builtIn(join(import.meta.dirname, '..', 'extensions')).extensions)
const MAX_INSTALLED = 30
const parsed = new Map<string, Extension | null>()
/** Those taken in from repositories, read from their kept files. One that this version of the app no longer accepts is left out, not half used. */
function installedOf(s: Store): Extension[] {
  return (s.installed ?? []).flatMap((i) => {
    const key = `${i.id} ${i.from.commit} ${i.file.length}`
    if (!parsed.has(key)) { const got = readExtension(i.file, 'repository'); parsed.set(key, 'extension' in got && got.extension.id === i.id ? got.extension : null); if (parsed.size > 200) parsed.delete(parsed.keys().next().value!) }
    const e = parsed.get(key)
    return e ? [e] : []
  })
}
/** In words, what an extension adds to the app: only what a home really does with it. `mentions`, `starts` and `news` are
 *  checked and kept, and used nowhere yet, so they are not promised; one with a key fits no connection yet, so it adds nothing. */
/** `strange`: it is one from a repository, whose starts its person switches on one by one. */
export const addsOf = (p: Extension, strange = false): string[] => ([p.cards?.some((c) => c.link) && 'cards for links in chats', p.mentions?.length && 'things to name after @ in chats', p.widget && 'a tile on Home', p.panel && 'a card on a project’s page', p.first && 'your own things on its page', strange && p.starts?.some((y) => 'read' in y) && 'jobs it can start for an agent, each off until you switch it on'].filter((x): x is string => typeof x === 'string'))
/** Other extensions than those that come with the app: for a test now, and for those from a repository later. null: the app's own again. */
export const useExtensions = (list: Extension[] | null): void => { extensions = list; readers.clear() }
const readers = new Map<string, { reads: Reads; relay?: AtRelay }>()
let boxes: Boxes | null = null
/** Where the programs of extensions run. null, as it is until this is called: no program runs, and an extension that is only a program shows nothing. */
export const useBoxes = (b: Boxes | null): void => { boxes?.end(); boxes = b }
/** Whether a program of an extension runs in this home. */
export const programsRun = (): boolean => boxes !== null
/** For tests only: a stand-in service on this computer, without encryption. */
let looseKeys: { self?: boolean; plain?: boolean; to?: string } = {}
export const useLooseKeys = (o: { self?: boolean; plain?: boolean; to?: string }): void => { looseKeys = o }
/** How long @ waits for a service: longer than this and it offers what the others found. */
const MENTION_MS = 3000
/** How long a start waits for its service: nobody looks on, and it is asked again a minute later. */
const START_MS = 20_000
let untried = false
/** Programs are off here because the box was never tried in this kind of home. */
export const programsUntried = (v: boolean): void => { untried = v }
/** Where the files of the programs are kept: below the connections, by extension and commit, for nobody to write but the helper. */
const programDir = (dir: string, i: Installed): string => join(dir, 'programs', i.id, i.from.commit)
/** One use of a tool of an extension's program, in its box. `look`: only a tool that the program itself marks as reading. */
async function inBox(dir: string, s: Store, id: string, tool: string, input: unknown, look: boolean): Promise<unknown> {
  const i = (s.installed ?? []).find((y) => boxedId(y.id) === id), e = i && installedOf(s).find((y) => y.id === i.id)
  if (!boxes || !i || !e?.program) throw new Refused(404, 'no such program runs here')
  const at = programDir(dir, i)
  // what the home would have to fetch for it, or what it would reach, is not there yet: it is not run half
  if (e.program.packages?.npm?.length || e.program.packages?.python?.length) throw new Refused(409, 'its program needs packages, which are not fetched for programs yet')
  try {
    if (look && !(await boxes.tools(i.id, at, e.program)).some((t) => t.name === tool && t.reads)) throw new Refused(403, `its program does not say that ${tool} only reads`)
    const r = await boxes.use(i.id, at, e.program, tool, input)
    // a tool that says itself that it failed did not do it: never shown as done
    if ((r as { isError?: unknown } | null)?.isError === true) { const said = answerOf(r); throw new Refused(502, `the program says it did not work${typeof said === 'string' && said.trim() ? `: ${said.trim().slice(0, 200)}` : ''}`) }
    return answerOf(r)
  } catch (err) {
    if (err instanceof Refused) throw err
    // a press whose answer never came may have been done: only the program's own refusal says that it was not
    const said = (err as Error).message.slice(0, 300)
    throw new Refused(502, look || /^the program refused|not the ones that were looked at|runs with node/.test(said) ? said : `${said}. ${UNSURE}`)
  }
}
let readClock: () => number = Date.now
/** For tests: the clock by which a read's answer grows old. */
export function useReadClock(now: (() => number) | null): void { readClock = now ?? Date.now }
function readerOf(dir: string, relay: AtRelay | undefined) {
  let r = readers.get(dir)
  if (!r) {
    const mine: { reads: Reads; relay?: AtRelay } = { reads: new Reads({ ask: async (id, asking) => {
      // an extension's own program answers in its box: only a tool that it marks as reading is used for a read
      if (id.startsWith('k-')) {
        const st = readStore(dir), i = (st.installed ?? []).find((y) => keyedId(y.id) === id), e = i && installedOf(st).find((y) => y.id === i.id)
        if (!i || !e || e.connect.sign !== 'key' || i.key?.for !== keyFor(e.connect)) throw new Refused(404, 'no key is here for it')
        if (!('get' in asking)) throw new Refused(400, 'the key of an extension is only used to read')
        return keyRead(e.connect, i.key.value, asking.get, looseKeys).catch((err: Error) => { throw err instanceof KeyRefused ? new Refused(err.status, err.message) : err })
      }
      if (id.startsWith('x-')) { if (!('tool' in asking)) throw new Refused(400, 'a program is asked by its tools'); return inBox(dir, readStore(dir), id, asking.tool, asking.input, true) }
      const x = readStore(dir).connections.find((y) => y.id === id), signs = x && kindFor(x)?.signs
      if (!x) throw new Refused(404, 'no such connection')
      // one that was signed in to has its newest key at the relay, so it is asked there
      return await (signs === 'service' || signs === 'github' ? byRelay(mine.relay, `read/${x.id}`, 'it cannot be asked right now', asking).then((r) => r.answer) : askFor(x, asking)).catch((err: Error) => {
        // the screen only shows that nothing came, so the reason is kept here. A link to what this connection may not see is nothing wrong
        if (!(err instanceof Refused && err.status === 404)) console.error(`an extension could not read from ${x.kind}:`, err.message)
        throw err
      })
    }, now: () => readClock() }) }
    readers.set(dir, r = mine)
  }
  r.relay = relay
  return r.reads
}

export async function handleConnections(dir: string, living: () => Home[], c: Record<string, unknown>, creature: number, now: () => number, relay?: { port: number; models: string }): Promise<Result> {
  const yes = (a: ConnectionAnswer): Result => ({ ok: true, connect: a })
  const about = (x: Connection) => ({ id: x.id, name: x.name, kind: x.kind })
  try {
    let s = readStore(dir)
    // the app's own come first: where two fit one connection, a stranger's never stands in for the app's
    const extensionsHere = (): Extension[] => { const own = ownExtensions(); return [...own, ...installedOf(s).filter((e) => !own.some((o) => o.id === e.id))] }
    const stranger = (p: Extension) => !ownExtensions().includes(p)
    /** The starts of an extension that read something: the only ones one from a repository can name. */
    const startsOf = (p: Extension) => (p.starts ?? []).flatMap((y) => ('read' in y ? [y] : []))
    /** Changes with the start itself, with what it reads and with where that is asked: then its person is asked again. */
    const startWhat = (p: Extension, st: ReturnType<typeof startsOf>[number]) => createHash('sha256').update(JSON.stringify([st, p.reads?.[st.read] ?? null, p.connect])).digest('hex').slice(0, 24)
    /** Why one from a repository can't be taken in beside what is here: its id or its name is another one's. Two of one name
     *  could not be told apart on a card or a tile, and a stranger's could pass for the app's own. Null: it can. */
    const clash = (e: Extension, from: { owner: string; repo: string }): string | null => {
      const like = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase(), at = (i: Installed) => `github.com/${i.from.owner}/${i.from.repo}`
      if (ownExtensions().some((o) => o.id === e.id)) return `"${e.id}" is the name of an extension that comes with the app`
      const own = ownExtensions().find((o) => like(o.name, e.name))
      if (own) return `it calls itself "${e.name}", as an extension that comes with the app. One from a repository needs a name of its own`
      const same = (s.installed ?? []).find((i) => i.id === e.id)
      if (same && !(like(same.from.owner, from.owner) && like(same.from.repo, from.repo))) return `another extension with the id "${e.id}" is here already, from ${at(same)}. Remove that one first, if you want this one`
      const named = (s.installed ?? []).find((i) => i.id !== e.id && installedOf(s).some((x) => x.id === i.id && like(x.name, e.name)))
      if (named) return `an extension called "${e.name}" is here already, from ${at(named)}. Two of one name could not be told apart`
      return null
    }
    /** What stands in for a connection where an extension has only a program: one each, kept nowhere. Only while programs may run here. */
    const places = (): Connection[] => [...s.connections, ...(boxes ? installedOf(s).filter((e) => e.connect.sign === 'none' && e.program && !ownExtensions().some((o) => o.id === e.id)).map((e): Connection => ({ id: boxedId(e.id), name: e.name, kind: BOXED, guide: '', values: {}, may: 'look', given: [] })) : []),
      // and where its service only has a key that its person typed: one each, while the key is the one typed for that address
      ...installedOf(s).filter((e) => { const i = s.installed?.find((y) => y.id === e.id); return e.connect.sign === 'key' && i?.key?.for === keyFor(e.connect) && !ownExtensions().some((o) => o.id === e.id) }).map((e): Connection => ({ id: keyedId(e.id), name: e.name, kind: KEYED, guide: '', values: {}, may: 'look', given: [] }))]
    const iconOf = (x: Connection): string => (x.kind === BOXED || x.kind === KEYED ? 'spark' : itsKind(x).icon)
    const save = (next: Partial<Store>) => { s = { ...s, ...next }; saveStore(dir, s) }
    const known = (): Connection => { const x = s.connections.find((y) => y.id === c.id); if (!x) throw new Refused(404, 'no such connection'); return x }
    const put = (x: Connection) => { save({ connections: s.connections.map((y) => (y.id === x.id ? x : y)) }); /* it was signed in again or changed: what failed before is asked at once */ readers.get(dir)?.reads.mended(x.id); if (relay) void ofRelay(relay, `?mended=${x.id}`).catch(() => {}) }
    /** What an extension lets a person choose once for the whole connection, in the order of its file: a later one may want an earlier one. */
    const choosable = (p: Extension, project = false) => Object.entries(p.choose ?? {}).filter(([, ch]) => (ch.per === 'project') === project)
    const numbered = (v: unknown): number | undefined => { if (v === undefined) return undefined; if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 1e9) throw new Refused(400, 'project must be the number of a project'); return v as number }
    const offered = async (x: Connection, p: Extension, ch: NonNullable<Extension['choose']>[string], vars: Record<string, string>) => {
      const got = await readerOf(dir, relay).get(x.id, p, ch.read, vars)
      const options = got.items.flatMap((i) => (typeof i[ch.value] === 'string' || typeof i[ch.value] === 'number' ? [{ value: String(i[ch.value]), show: String(i[ch.show] ?? i[ch.value]).slice(0, 80) }] : [])).slice(0, 100)
      return { options, old: got.old === true }
    }
    /** What the reads of an extension get by the names of its `choose`: what the person chose, and where the service offers only one, that one without a question. What is still open stays out, so a read that wants it gives nothing rather than something of the wrong organization. */
    const chosenFor = async (x: Connection, p: Extension): Promise<Record<string, string>> => {
      const vars: Record<string, string> = {}
      for (const [k, ch] of choosable(p)) {
        const had = x.chosen?.[k]
        if (had) { vars[k] = had.value; continue }
        try { const { options, old } = await offered(x, p, ch, vars); if (options.length === 1 && !old) vars[k] = options[0]!.value } catch { /* asked on its page */ }
      }
      return vars
    }
    const kindNow = (id: unknown): Kind => { const k = kindOf(id) ?? s.kinds.find((x) => x.id === id); if (!k) throw new Refused(404, 'no such kind of connection'); return k }
    const ownKind = (): Kind => { const k = s.kinds.find((x) => x.id === c.id); if (!k) throw new Refused(404, kindOf(c.id) ? 'this kind came with the app and stays as it is' : 'no such kind of connection'); return k }
    const itsKind = (x: Connection): Kind => { const k = kindFor(x); if (!k) throw new Refused(409, 'this version does not know what kind of connection this is'); return k }
    const alone = (name: string, id?: string) => { if (s.connections.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new Refused(409, 'there is a connection of this name already') }
    /** A whole connection from a form, not saved yet. */
    const made = (v: unknown): Connection => {
      if (!isObj(v)) throw new Refused(400, 'a connection must be an object')
      only(v, ['kind', 'name', 'values', 'guide', 'may', 'money'])
      const kind = kindNow(v.kind)
      if (kind.signs === 'github') throw new Refused(400, 'this one is made by signing in at GitHub')
      if (kind.signs === 'service') throw new Refused(400, 'this one is made by signing in there')
      const x: Connection = { id: newId('c'), name: v.name === undefined ? kind.name : line(v.name, 'the name', 60), kind: kind.id, ...(kind.group === 'own' ? { own: kind } : {}), guide: v.guide === undefined ? kind.guide : checkGuide(v.guide), values: checkValues(kind, v.values ?? {}), may: v.may === undefined ? 'look' : checkMay(v.may), given: [], ...(v.money === undefined || v.money === null ? {} : { money: checkMoney(v.money) }) }
      noSecretIn(kind, x)
      return x
    }
    switch (c.do) {
      case 'connection-kinds': return yes({ kinds: [...KINDS, ...s.kinds].map(kindView) })
      case 'connection-list': {
        const here = living().filter((p) => !p.over)
        // the list is there also when the relay is not
        const told = s.connections.length && relay ? await ofRelay(relay, '').then((v) => v, () => null) : null, today = told && (told.today as Record<string, Today>), over = Array.isArray(told?.ended) ? told.ended as string[] : []
        return yes({
          connections: s.connections.map((x) => {
            const k = kindFor(x)
            const p = extensionsHere().find((e) => fits(e, x)), silent = over.includes(x.id) ? 'ended' as const : readers.get(dir)?.reads.wants(x.id)
            return { ...about(x), ...(silent ? { silent } : {}), ...(p && (p.cards?.length || p.widget || p.first || choosable(p).length) ? { adds: { first: !!p.first, name: p.name, cards: !!p.cards?.some((c) => c.link), tile: p.widget?.name ?? null, leave: p.leave?.page ?? null, chooses: choosable(p).length > 0 } } : {}), kindName: k?.name ?? x.kind, icon: k?.icon ?? 'spark', fields: k?.fields ?? [], guide: x.guide, may: x.may, usable: !!k?.use, ...(k?.signs ? { signs: k.signs } : {}), ...(k?.always ? { always: true as const } : {}),
              values: Object.fromEntries((k?.fields ?? []).flatMap((f) => (x.values[f.id] === undefined ? [] : [[f.id, shown(f, x.values[f.id]!)]]))), who: [...here.filter((p) => givenTo(x, p)).map((p) => p.id), ...x.given.filter((g) => g.creature >= FAR_BASE).map((g) => g.creature)], test: x.test ?? null, money: x.money ?? null, today: today && (today[x.id] ?? { uses: 0, cost: 0 }) }
          }),
          creatures: here.map((p) => ({ creature: p.id, asks: !s.free?.some((f) => f.creature === p.id && (p.life === null || f.life === p.life)), ...(knows(p) ? {} : { old: true as const }) })),
          farFree: (s.free ?? []).filter((f) => f.creature >= FAR_BASE).map((f) => f.creature),
        })
      }
      case 'connection-add': {
        if (s.connections.length >= MAX_CONNECTIONS) throw new Refused(409, `there can be ${MAX_CONNECTIONS} connections`)
        const x = made(c.set)
        alone(x.name)
        save({ connections: [...s.connections, x] })
        return yes({ about: about(x) })
      }
      case 'connection-change': {
        const old = known(), kind = itsKind(old)
        if (!isObj(c.set)) throw new Refused(400, 'what to change must be an object')
        const v = c.set
        only(v, ['name', 'values', 'guide', 'may', 'money', 'projects', 'by'])
        const x: Connection = { ...old, ...(v.name === undefined ? {} : { name: line(v.name, 'the name', 60) }), ...(v.guide === undefined ? {} : { guide: checkGuide(v.guide) }), ...(v.may === undefined ? {} : { may: checkMay(v.may) }), ...(v.values === undefined ? {} : { values: checkValues(kind, v.values, old.values) }) }
        alone(x.name, x.id)
        noSecretIn(kind, x)
        const typed = (f: Field) => isObj(v.values) && typeof v.values[f.id] === 'string' && (v.values[f.id] as string).trim() !== ''
        // whoever has this page could otherwise send the saved secret to a server of their own
        for (const f of kind.fields.filter((f) => f.type === 'web' || f.where)) if (x.values[f.id] !== old.values[f.id]) for (const k of kind.fields.filter(isSecret)) if (old.values[k.id] !== undefined && !typed(k)) throw new Wrong({ [k.id]: `${k.name}: the saved one belongs to the old address. Type it again.` })
        if (v.values !== undefined) delete x.test
        if (v.projects !== undefined) {
          if (kind.signs !== 'github' || !isObj(v.projects) || Object.keys(v.projects).length > 1000 || !Object.keys(v.projects).every((k) => /^\d{1,15}$/.test(k))) throw new Refused(400, 'projects must say for the number of a project what may be done there')
          x.projects = { ...old.projects, ...Object.fromEntries(Object.entries(v.projects).map(([k, m]) => [k, checkMay(m)])) }
        }
        if (v.by !== undefined) {
          if (kind.signs !== 'github' || !isObj(v.by) || Object.keys(v.by).length > 1000 || !Object.entries(v.by).every(([k, b]) => /^\d{1,15}$/.test(k) && (b === 'app' || b === 'me'))) throw new Refused(400, 'by must say for the number of a project app or me')
          x.by = { ...old.by, ...v.by as Record<string, By> }
        }
        if (v.money === null) delete x.money
        else if (v.money !== undefined) x.money = checkMoney(v.money)
        put(x)
        return yes({ about: about(x) })
      }
      case 'connection-remove': {
        const x = known(), by = kindFor(x), grant = signedFrom(x.values.grant), key = by?.signs === 'google' ? x.values.grant : by?.by === 'google' ? grant?.next ?? grant?.key : undefined
        save({ connections: s.connections.filter((y) => y !== x) })
        // what was borrowed from its service goes with it, at once
        readers.get(dir)?.reads.erase(x.id)
        return yes({ about: about(x), ...(typeof key === 'string' && key && !(await revokeAt(key)) ? { note: 'Google could not be told that this ends. Remove Evoflock at myaccount.google.com/connections too.' } : {}) })
      }
      case 'connection-give': {
        const x = known()
        if (typeof c.give !== 'boolean') throw new Refused(400, 'give must be true or false')
        const p = living().find((y) => y.id === creature)
        if (!p) throw new Refused(409, 'nobody lives here')
        const rest = x.given.filter((g) => g.creature !== creature)
        if (!c.give) { put({ ...x, given: rest }); return yes({ about: about(x) }) }
        if (p.over) throw new Refused(409, 'its life is over, so nothing is given to it any more')
        if (p.life === null) throw new Refused(500, 'the record of who lives here cannot be read, so nothing is given')
        if (!itsKind(x).use) throw new Refused(409, `${itsKind(x).name} can be kept here, but nothing can use it for a creature yet`)
        // its way in first: without it the tick would say what is not so
        if (!p.far) letIn(dir, p)
        else if (p.far.mark) saveToken(dir, p.id, p.far.mark)
        else throw new Refused(409, 'its computer made no way in for it')
        put({ ...x, given: [...rest, { creature, life: p.life }] })
        return yes({ about: about(x), ...(p.far || knows(p) ? {} : { note: 'It can use this once its engine is updated.' }) })
      }
      case 'connection-uses': {
        const x = known()
        if (c.before !== undefined && !Number.isSafeInteger(c.before)) throw new Refused(400, 'before must be the id of a use')
        if (!relay) throw new Refused(503, 'what was made with it cannot be read right now')
        const here = living(), all = (await ofRelay(relay, `?of=${x.id}${c.before === undefined ? '' : `&before=${c.before}`}`)).uses as UseView[]
        return yes({ about: about(x), uses: all.map(({ life, ...u }) => ({ ...u, ...(here.some((p) => p.id === u.creature && p.life === life) || (u.creature >= FAR_BASE && x.given.some((g) => g.creature === u.creature && g.life === life)) ? {} : { gone: true as const }) })) })
      }
      case 'connection-projects': {
        const x = known()
        if (itsKind(x).signs !== 'github') throw new Refused(400, 'this one has no projects')
        const got = await atGithub(relay, x, 'projects'), all = got.projects as Project[]
        return yes({ about: about(x), projects: all.map((p) => ({ id: p.id, name: p.name, private: p.private, link: p.link, write: p.write, may: settingOf(x.projects, p), by: byOf(x.by, p.id) })), bot: typeof got.bot === 'string' ? got.bot : null })
      }
      case 'connection-news': { const x = known(); return yes({ about: about(x), ...(await newsOf(x, { project: c.repo, what: c.what, label: c.label, branch: c.branch, after: c.after, run: c.run }, relay)) }) }
      case 'connection-mails': { const x = known(); return yes({ about: about(x), mails: await newMails(x, c.mark) }) }
      case 'connection-mail': { const x = known(); return yes({ about: about(x), ...(c.file === undefined ? { mail: await mailText(x, c.mail) } : { file: await mailFile(x, c.mail, c.file) }) }) }
      case 'connection-asks': {
        if (typeof c.asks !== 'boolean') throw new Refused(400, 'asks must be true or false')
        const p = living().find((y) => y.id === creature)
        if (!p || p.over) throw new Refused(409, 'nobody lives here')
        if (p.life === null) throw new Refused(500, 'the record of who lives here cannot be read, so nothing was changed')
        save({ free: [...(s.free ?? []).filter((f) => f.creature !== creature), ...(c.asks ? [] : [{ creature, life: p.life }])] })
        return yes({})
      }
      case 'connection-card': {
        if (typeof c.link !== 'string' || c.link.length > 2000) throw new Refused(400, 'link must be an address')
        for (const x of places()) {
          const found = cardOf(extensionsHere().filter((p) => fits(p, x)), c.link)
          if (!found) continue
          const got = await cardItem(readerOf(dir, relay), x.id, found.extension, found.card, { ...await chosenFor(x, found.extension), ...found.vars }, { fresh: c.fresh === true, within: SCREEN_MS, link: true })
          const drawn = found.extension.cards![found.card]!
          return yes({ card: got && { ...(stranger(found.extension) ? { stranger: true as const } : {}), extension: found.extension.id, name: found.extension.name, card: found.card, show: drawn.show, buttons: drawn.buttons ?? [], connection: { id: x.id, name: x.name, icon: iconOf(x) }, item: got.item, old: got.old, at: got.at, ...wordsOf(found.extension, found.card) } })
        }
        return yes({ card: null })
      }
      case 'connection-start-look': {
        const p = extensionsHere().find((e) => stranger(e) && e.id === c.extension), st = p && startsOf(p).find((y) => y.id === c.start)
        if (!p || !st) throw new Refused(404, 'this extension names no such start any more')
        const x = places().find((y) => fits(p, y))
        if (!x) throw new Refused(409, `${p.name.slice(0, 40)} is not connected`)
        const got = await readerOf(dir, relay).get(x.id, p, st.read, await chosenFor(x, p), { within: START_MS }).catch(() => null)
        // what it showed before says nothing of now: a start only goes by a fresh answer
        if (!got || got.old) throw new Refused(503, `${x.name.slice(0, 40)} does not answer right now`)
        const t = now(), short = (v: unknown, n: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, n) : '')
        const items = got.items.slice(0, 100).flatMap((i) => {
          const id = short(i.id, 200)
          if (!id) return []
          let key = 'n'
          if (st.when === 'changed') key = createHash('sha256').update(JSON.stringify((st.of ?? Object.keys(i).filter((k) => k !== 'id').sort()).map((k) => [k, i[k] ?? null]))).digest('hex').slice(0, 24)
          if (st.when === 'before') { const at = typeof i[st.at!] === 'string' || typeof i[st.at!] === 'number' ? new Date(i[st.at!] as string | number).getTime() : NaN; if (!(t >= at - st.minutes! * 60_000 && t < at)) return []; key = String(at) }
          // a link is handed to an agent only when it leads to a host the extension named, which its person saw before the yes
          const to = typeof i.link === 'string' && i.link.length <= 2000 ? URL.parse(i.link) : null, link = to && to.protocol === 'https:' && !to.username && !to.password && (p.reaches ?? []).includes(to.hostname) ? to.href : null
          return [{ id, key, title: short(i.title, 120), link }]
        })
        return yes({ startLook: { what: startWhat(p, st), extension: p.name, name: st.name, when: st.when, service: x.name, items } })
      }
      case 'connection-tiles': {
        // each asked by itself and at once: one service that is slow or silent keeps no other tile from Home
        const all = places().flatMap((x) => extensionsHere().filter((p) => p.widget && fits(p, x)).map((p) => ({ x, p })))
        const tiles = await Promise.all(all.slice(0, 20).map(async ({ x, p }): Promise<TileView | null> => {
          try {
            const got = await readerOf(dir, relay).get(x.id, p, p.widget!.read, await chosenFor(x, p), { within: SCREEN_MS })
            return { extension: p.id, name: p.name, connection: { id: x.id, name: x.name, icon: iconOf(x) }, widget: { name: p.widget!.name, show: p.widget!.show, ...(p.widget!.by ? { by: p.widget!.by } : {}), ...(p.widget!.names ? { names: p.widget!.names } : {}), ...(p.widget!.empty ? { empty: p.widget!.empty } : {}) }, items: got.items.slice(0, 30), more: got.more || got.items.length > 30, old: got.old === true, at: got.at, ...(got.old && got.why ? { why: got.why } : {}) }
          } catch { return null /* never answered, or it needs something chosen first: no tile, rather than a wrong one */ }
        }))
        return yes({ tiles: tiles.filter((t): t is TileView => t !== null) })
      }
      case 'connection-mentions': {
        const q = typeof c.q === 'string' ? c.q.trim() : ''
        if (!q || q.length > 60) throw new Refused(400, 'one to sixty letters to search for')
        // each search by itself and at once, none waited for longer than a person types: one that is slow or silent offers nothing
        const all = places().flatMap((x) => extensionsHere().filter((p) => p.mentions?.length && fits(p, x)).flatMap((p) => p.mentions!.map((m) => ({ x, p, m })))).slice(0, 12)
        const found = await Promise.all(all.map(async ({ x, p, m }): Promise<MentionView[]> => {
          try {
            const got = await readerOf(dir, relay).get(x.id, p, m.search, { ...await chosenFor(x, p), q }, { within: MENTION_MS })
            if (got.old) return []
            return got.items.filter((i) => typeof i.link === 'string' && /^https:\/\//.test(i.link) && i.link.length <= 2000 && (typeof i.title === 'string' || typeof i.title === 'number') && String(i.title).trim()).slice(0, 5)
              .map((i) => ({ extension: p.id, name: p.name, kind: m.name, connection: { id: x.id, name: x.name, icon: iconOf(x) }, title: String(i.title).trim().slice(0, 120), link: i.link as string }))
          } catch { return [] }
        }))
        return yes({ mentions: found.flat().slice(0, 20), ...(all.length ? {} : { noMentions: true as const }) })
      }
      case 'connection-choices': {
        const x = known(), p = extensionsHere().find((e) => fits(e, x)), project = numbered(c.project), vars: Record<string, string> = project && p ? await chosenFor(x, p) : {}, choices: ChoiceView[] = []
        const mine = project ? x.joined?.[project] : x.chosen
        for (const [key, ch] of p ? choosable(p, !!project) : []) {
          // one that can't be asked yet (the one before it is open, or the service is silent) is shown without options, not left out
          const { options, old } = await offered(x, p!, ch, vars).catch(() => ({ options: [], old: true }))
          const had = mine?.[key], chosen = had ? had.value : options.length === 1 && !old && !project ? options[0]!.value : null
          if (chosen !== null) vars[key] = chosen
          choices.push({ key, name: ch.name, options: had && !options.some((o) => o.value === had.value) ? [{ value: had.value, show: had.show }, ...options] : options, chosen, old })
        }
        return yes({ about: about(x), choices })
      }
      case 'connection-choose': {
        // only one of those the service itself names for this sign-in can be chosen: the page sends a value, never an address or a field
        const x = known(), p = extensionsHere().find((e) => fits(e, x)), project = numbered(c.project), all = p ? choosable(p, !!project) : [], n = all.findIndex(([k]) => k === c.name)
        if (!p || n < 0 || typeof c.value !== 'string') throw new Refused(400, 'nothing by this name is chosen for it')
        const whole = await chosenFor(x, p), mine = project ? x.joined?.[project] : x.chosen, vars: Record<string, string> = project ? { ...whole } : {}
        if (project) for (const [k, ch] of choosable(p)) if (whole[k] === undefined) throw new Refused(409, `choose ${ch.name.toLowerCase()} for ${x.name} first`)
        for (const [k] of all.slice(0, n)) { const v = mine?.[k]?.value ?? (project ? undefined : whole[k]); if (v === undefined) throw new Refused(409, `choose ${p.choose![k]!.name.toLowerCase()} first`); vars[k] = v }
        const { options, old } = await offered(x, p, all[n]![1], vars).catch(() => ({ options: [], old: true }))
        const o = options.find((y) => y.value === c.value)
        if (!o) throw new Refused(old ? 503 : 400, old ? `${x.name} does not answer right now` : `${x.name} names no such one`)
        // what depends on it was chosen for the one before, so it is asked again
        const later = all.slice(n + 1).map(([k]) => k), kept = Object.fromEntries(Object.entries(mine ?? {}).filter(([k]) => !later.includes(k))), now = { ...kept, [c.name as string]: o }
        if (project && !x.joined?.[project] && Object.keys(x.joined ?? {}).length >= 500) throw new Refused(400, 'it is joined to too many projects')
        // another organization has other repositories and boards: what was chosen per project under the old one is asked again
        put(project ? { ...x, joined: { ...x.joined, [project]: now } } : (({ joined: _, ...rest }) => ({ ...rest, chosen: now }))(x))
        return yes({ about: about(x) })
      }
      case 'connection-extensions': {
        const view = (p: Extension, i: Installed | null): ExtensionView => ({ ...(i && startsOf(p).length ? { starts: startsOf(p).map((y) => ({ id: y.id, name: y.name, when: y.when, ...(y.when === 'before' ? { minutes: y.minutes! } : {}), what: startWhat(p, y) })) } : {}), id: p.id, name: p.name, version: p.version, maker: p.maker, about: p.about ?? null, from: i?.from ?? null, at: i?.at ?? null, reaches: [...(p.reaches ?? [])].sort(), connected: places().filter((x) => fits(p, x)).length, adds: addsOf(p, !!i), ...(p.connect.sign === 'key' && i ? { key: { at: new URL(p.connect.base).host, set: i.key?.for === keyFor(p.connect), end: i.key?.for === keyFor(p.connect) && i.key.value.length >= 12 ? i.key.value.slice(-4) : null, hint: p.connect.hint ?? null, ...(readers.get(dir)?.reads.wants(keyedId(p.id)) === 'refused' ? { refused: true as const } : {}) } } : {}), ...(p.connect.sign === 'home' ? { home: true as const } : {}) })
        // one that this version of the app can no longer read stays in the list, with why: else it would be gone without a word
        const broken = (s.installed ?? []).filter((i) => !installedOf(s).some((e) => e.id === i.id)).map((i): ExtensionView => {
          const got = readExtension(i.file, 'repository'), raw = (() => { try { return JSON.parse(i.file) as Record<string, unknown> } catch { return {} } })(), word = (v: unknown, or: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : or)
          return { id: i.id, name: word(raw.name, i.id), version: word(raw.version, ''), maker: word(raw.maker, ''), about: null, from: i.from, at: i.at, reaches: [], connected: 0, adds: [], broken: 'problems' in got ? `${got.problems[0]?.at || 'its file'}: ${got.problems[0]?.says ?? 'it is not as an extension must be'}`.slice(0, 300) : 'its file names another extension' }
        })
        return yes({ extensions: [...extensionsHere().map((p) => view(p, stranger(p) ? s.installed?.find((i) => i.id === p.id) ?? null : null)), ...broken], programs: programsRun(), ...(untried && !programsRun() ? { untried: true as const } : {}) })
      }
      case 'connection-extension-fit': {
        const f = c.from, got = typeof c.file === 'string' ? readExtension(c.file, 'repository') : null
        if (!isObj(f) || typeof f.owner !== 'string' || typeof f.repo !== 'string' || !got || 'problems' in got) throw new Refused(400, 'where it is from, and its file as text')
        const no = clash(got.extension, { owner: f.owner, repo: f.repo }), old = (s.installed ?? []).find((i) => i.id === got.extension.id), was = old && installedOf(s).find((e) => e.id === old.id)
        return yes({ fit: { ...(no ? { no } : {}), ...(old && !no ? { update: { version: was?.version ?? '', commit: old.from.commit, more: was ? grown(was, got.extension) : [] } } : {}) } })
      }
      case 'connection-extension-add': {
        const f = c.from
        if (!isObj(f) || typeof f.owner !== 'string' || typeof f.repo !== 'string' || typeof f.commit !== 'string' || typeof f.path !== 'string' || !/^[0-9a-f]{40}$/.test(f.commit) || ![f.owner, f.repo].every((n) => /^[\w.-]{1,100}$/.test(n as string)) || !/^[\w./-]{0,400}$/.test(f.path) || f.path.includes('..')) throw new Refused(400, 'where it is from: owner, repo, commit and path')
        if (typeof c.file !== 'string') throw new Refused(400, 'its file as text')
        // checked here again, as a stranger's: the page and the web server are not believed about it
        const got = readExtension(c.file, 'repository')
        if ('problems' in got) throw new Refused(400, `it can't be taken in: ${got.problems.slice(0, 3).map((p) => `${p.at || 'the file'}: ${p.says}`).join('; ')}`)
        const e = got.extension, had = (s.installed ?? []).filter((i) => i.id !== e.id)
        { const no = clash(e, { owner: f.owner, repo: f.repo }); if (no) throw new Refused(409, no) }
        if (had.length >= MAX_INSTALLED) throw new Refused(400, `up to ${MAX_INSTALLED} extensions from repositories`)
        const before = (s.installed ?? []).find((i) => i.id === e.id)?.key
        // a key stays over an update only while the new version sends it to the same address in the same way
        const mine: Installed = { id: e.id, from: { owner: f.owner, repo: f.repo, commit: f.commit, path: f.path }, file: c.file, at: now(), ...(before && e.connect.sign === 'key' && before.for === keyFor(e.connect) ? { key: before } : {}) }
        if (before && !mine.key) readers.get(dir)?.reads.erase(keyedId(e.id))
        // the files of its program are kept as they were fetched at that commit, and only if each is the one the file names
        const old = (s.installed ?? []).find((i) => i.id === e.id)
        boxes?.end(e.id)
        if (old) rmSync(join(dir, 'programs', old.id), { recursive: true, force: true })
        save({ installed: [...had, mine] })
        return yes({ extensions: [] })
      }
      case 'connection-extension-file': {
        // one file of the program of an extension that was just taken in: kept only if it is the one the extension's file names
        const i = (s.installed ?? []).find((y) => y.id === c.id), e = i && installedOf(s).find((y) => y.id === i.id), sum = typeof c.path === 'string' ? e?.program?.files[c.path] : undefined
        if (!i || !e || sum === undefined || !Object.hasOwn(e.program!.files, c.path as string)) throw new Refused(404, 'no such file of a program')
        const data = typeof c.data === 'string' && c.data.length <= 800_000 ? Buffer.from(c.data, 'base64') : null
        if (!data || createHash('sha256').update(data).digest('hex') !== sum) throw new Refused(400, `the program’s file ${c.path} is not the one its extension names`)
        const to = join(programDir(dir, i), c.path as string)
        mkdirSync(join(to, '..'), { recursive: true })
        rmSync(to, { force: true })
        writeFileSync(to, data, { flag: 'wx' })
        // read by nobody's account in the box, written by nobody but the helper, whatever the helper's own mask is
        chmodSync(to, 0o444)
        for (let d = join(to, '..'); d.startsWith(join(dir, 'programs')); d = join(d, '..')) chmodSync(d, 0o755)
        return yes({ extensions: [] })
      }
      case 'connection-extension-key': {
        const i = (s.installed ?? []).find((y) => y.id === c.id), e = i && installedOf(s).find((y) => y.id === i.id)
        if (!i || !e || e.connect.sign !== 'key' || ownExtensions().some((o) => o.id === e.id)) throw new Refused(404, 'no such extension that takes a key')
        if (c.key !== null && !keyLike(c.key)) throw new Refused(400, 'a key is one line of 8 to 400 letters and signs, without a blank')
        const { key: _old, ...rest } = i
        // what was read with the key before is not shown under another one, or without one
        readers.get(dir)?.reads.erase(keyedId(i.id))
        save({ installed: (s.installed ?? []).map((y) => (y === i ? { ...rest, ...(c.key === null ? {} : { key: { value: c.key as string, for: keyFor(e.connect as KeyWay) } }) } : y)) })
        readers.get(dir)?.reads.mended(keyedId(i.id))
        return yes({ extensions: [] })
      }
      case 'connection-extension-remove': {
        const i = (s.installed ?? []).find((y) => y.id === c.id)
        if (!i) throw new Refused(404, 'no such extension from a repository')
        const e = installedOf(s).find((y) => y.id === i.id)
        // what it showed of the services is erased with it
        if (e) for (const x of s.connections.filter((y) => fits(e, y))) readers.get(dir)?.reads.erase(x.id)
        boxes?.end(i.id)
        rmSync(join(dir, 'programs', i.id), { recursive: true, force: true })
        if (e) readers.get(dir)?.reads.erase(boxedId(i.id))
        readers.get(dir)?.reads.erase(keyedId(i.id))
        save({ installed: (s.installed ?? []).filter((y) => y !== i) })
        return yes({ extensions: [] })
      }
      case 'connection-first': {
        const x = known(), p = extensionsHere().find((e) => e.first && fits(e, x))
        if (!p) return yes({ about: about(x), first: null })
        try {
          const got = await readerOf(dir, relay).get(x.id, p, p.first!.read, await chosenFor(x, p))
          return yes({ about: about(x), first: { extension: p.id, name: p.name, show: p.first!.show ?? 'list', items: got.items.slice(0, 12), more: got.more || got.items.length > 12, old: got.old === true, try: p.first!.try ?? [] } })
        } catch { return yes({ about: about(x), first: null }) }
      }
      case 'connection-strips': {
        const project = numbered(c.project)
        if (!project || (c.repo != null && (typeof c.repo !== 'string' || !/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(c.repo)))) throw new Refused(400, 'the number of a project, and its repository as owner/name')
        const all = places().flatMap((x) => extensionsHere().filter((p) => p.panel && fits(p, x)).map((p) => ({ x, p })))
        const strips = await Promise.all(all.slice(0, 20).map(async ({ x, p }): Promise<StripView> => {
          const panel = p.panel!, parts = 'parts' in panel ? panel.parts : [panel], vars = await chosenFor(x, p), needs: StripView['needs'] = []
          for (const [key, ch] of choosable(p)) if (vars[key] === undefined) needs.push({ key, name: ch.name })
          for (const [key, ch] of choosable(p, true)) {
            // GitHub's repository is the one the project's own page names, unless another was chosen here
            const v = x.joined?.[project]?.[key]?.value ?? (x.kind !== BOXED && x.kind !== KEYED && itsKind(x).signs === 'github' && key === 'repo' && typeof c.repo === 'string' ? c.repo : undefined)
            if (v === undefined) needs.push({ key, name: ch.name }); else vars[key] = v
          }
          const reader = readerOf(dir, relay)
          const read = needs.length ? [] : await Promise.all(parts.map(async (part): Promise<StripView['parts'][number] | null> => {
            try { const got = await reader.get(x.id, p, part.read, vars, { within: SCREEN_MS }); return { name: part.name, show: part.show, ...(part.by ? { by: part.by } : {}), ...(part.names ? { names: part.names } : {}), ...(part.empty ? { empty: part.empty } : {}), items: got.items.slice(0, 50), more: got.more || got.items.length > 50, old: got.old === true, ...(got.old && got.why ? { why: got.why } : {}) } } catch { return null }
          }))
          return { extension: p.id, name: p.name, connection: { id: x.id, name: x.name, icon: iconOf(x) }, panel: { name: panel.name, ...(panel.empty ? { empty: panel.empty } : {}) }, needs, parts: read.filter((r): r is StripView['parts'][number] => r !== null) }
        }))
        return yes({ strips })
      }
      case 'connection-press': {
        // only the page of the signed-in person sends this, after they said yes on the card. What is done is what the extension's
        // button says, filled here from what the service said last (asked again when that is older than the read allows): the page chooses the button, never the tool or its input
        if (typeof c.link !== 'string' || c.link.length > 2000 || !Number.isInteger(c.button)) throw new Refused(400, 'a link and the number of its button')
        for (const x of places()) {
          const found = cardOf(extensionsHere().filter((p) => fits(p, x)), c.link)
          if (!found) continue
          const b = found.extension.cards![found.card]!.buttons?.[c.button as number]
          if (!b || typeof b.tool !== 'string') throw new Refused(400, 'this button does nothing here')
          if (x.kind === KEYED) throw new Refused(403, 'the key of this extension is only used to read, so nothing was done')
          const got = await cardItem(readerOf(dir, relay), x.id, found.extension, found.card, { ...await chosenFor(x, found.extension), ...found.vars }, { fresh: true })
          if (!got || got.old) throw new Refused(503, `${x.name} does not answer right now, so nothing was done`)
          const on = b.if === undefined || (got.item[b.if] !== undefined && got.item[b.if] !== null && got.item[b.if] !== '' && got.item[b.if] !== false && got.item[b.if] !== 'false')
          if (!on) throw new Refused(409, 'this can no longer be done. Look at it again')
          const input = fill(b.input ?? {}, got.item as Parameters<typeof fill>[1])
          // what was pushed, moved or changed since the person looked is never acted on unseen
          if (JSON.stringify(input) !== JSON.stringify(c.seen)) throw new Refused(409, 'it changed since you looked. Look at it again, then press')
          const signs = kindFor(x)?.signs, send = { tool: b.tool, input }, mine = `${dir} ${x.id} ${c.link} ${c.button}`
          // two windows, or a second press while the first is on its way: done once
          if (pressing.has(mine)) throw new Refused(409, 'this is being done right now. Wait for what comes of it')
          pressing.add(mine)
          let r: Pressed
          try {
            // the relay waits 30 seconds for the service, so it is given longer than that; when the relay itself falls silent after it was sent, nobody knows whether it was done
            r = (x.kind === BOXED ? { says: '', answer: await inBox(dir, s, x.id, b.tool, input, false) } : signs === 'service' || signs === 'github' ? (relay ? await byRelay(relay, `press/${x.id}`, `it did not say what came of it. ${UNSURE}`, send, 45_000) : await byRelay(relay, `press/${x.id}`, 'it cannot be done right now', send)) : await pressFor(x, send)) as Pressed
          } finally { pressing.delete(mine); /* whatever came of it, what the card shows is asked anew */ readerOf(dir, relay).erase(x.id) }
          const made = (r.answer as { link?: unknown } | null)?.link
          return yes({ pressed: { says: typeof r.says === 'string' ? r.says.slice(0, 300) : '', link: typeof made === 'string' && /^https:\/\//.test(made) ? made.slice(0, 2000) : null } })
        }
        throw new Refused(404, 'this link belongs to nothing that is connected')
      }
      case 'connection-test': {
        const x = c.id === undefined ? made(c.set) : known(), kind = itsKind(x)
        const { field, warn, ...test }: Tried = kind.signs === 'github' ? await atGithub(relay, x, 'try').then((v) => ({ ok: true, say: String(v.say) }), (err) => { if (!(err instanceof Refused)) throw err; return { ok: false, say: sentenceOf(err.message) } }) : kind.signs === 'service' ? await byRelay(relay, `signed/${x.id}/try`, 'It cannot be tried right now').then((v) => ({ ok: v.ok === true, say: String(v.say) })) : await tryIt(x, kind)
        if (c.id !== undefined) {
          // as it is now: it may have been changed meanwhile
          s = readStore(dir)
          const then = s.connections.find((y) => y.id === x.id)
          if (then && JSON.stringify(then.values) === JSON.stringify(x.values)) put({ ...then, test: { at: now(), ...test } })
        }
        return yes({ about: about(x), test: { ...test, ...(warn ? { warn } : {}), ...(field && kind.fields.some((f) => f.id === field && !f.made) ? { field } : {}) } })
      }
      case 'connection-sign': {
        const x = known()
        if (itsKind(x).signs !== 'google') throw new Refused(400, 'nobody signs in for this one')
        if (c.port !== null && !(Number.isSafeInteger(c.port) && (c.port as number) > 0 && (c.port as number) < 65536)) throw new Refused(400, 'port must be a port')
        if (!x.values.client || !x.values.pass) throw new Refused(409, 'Type the Client ID and the Client secret first.')
        return yes({ about: about(x), url: beginSign(x.id, String(x.values.client), c.port as number | null, now()) })
      }
      case 'connection-github': {
        const again = c.id === undefined ? null : known()
        if (again && itsKind(again).signs !== 'github') throw new Refused(400, 'nobody signs in at GitHub for this one')
        try { const g = beginGithub(c.origin, again?.id ?? null, now()); return yes({ url: g.url, state: g.state }) } catch (err) { throw err instanceof NotCalled ? new Refused(err.status, err.message) : err }
      }
      case 'connection-github-state': {
        try { const w = sofar(c.state, now()); return yes({ made: w.made, ...(w.wrong ? { told: w.wrong } : {}) }) } catch (err) { throw err instanceof NotCalled ? new Refused(err.status, err.message) : err }
      }
      case 'connection-in': {
        const again = c.id === undefined ? null : known(), kind = again ? itsKind(again) : kindNow(c.kind)
        if (kind.signs !== 'service') throw new Refused(400, 'nobody signs in with a press for this one')
        const typed = kind.id === 'mcpapp' && !again, address = typed ? checkValue({ ...kind.fields.find((f) => f.id === 'address')!, made: undefined } as Field, c.address) : null
        if (address && 'wrong' in address) throw new Wrong({ address: address.wrong })
        if (!again && s.connections.length >= MAX_CONNECTIONS) throw new Refused(409, `there can be ${MAX_CONNECTIONS} connections`)
        const at = address ? String(address.value) : again?.values.address === undefined ? undefined : String(again.values.address), trust = typed ? c.trust === true : again?.values.trust === true
        const g = await beginService(kind, { origin: c.origin, port: c.port, of: again?.id ?? null, trust, ...(at ? { address: at } : {}) }, now).catch((err) => { throw err instanceof NotCalled ? new Refused(err.status, err.message) : err })
        if (g) return yes({ url: g.url, state: g.state, direct: g.direct })
        if (!typed) throw new Refused(409, 'It wants no sign-in any more.')
        // nothing to sign in at: it is connected as one without a key
        s = readStore(dir)
        const plain = kindNow('mcp'), x: Connection = { id: newId('c'), name: freeName(s, new URL(at!).hostname.replace(/^(www|mcp|api)\./, '')), kind: plain.id, guide: plain.guide, values: { address: at!, ...(trust ? { trust } : {}) }, may: 'ask', given: [] }
        save({ connections: [...s.connections, x] })
        return yes({ about: about(x), made: x.id })
      }
      case 'connection-in-state': {
        try { const w = serviceSofar(c.state, now()); return yes({ made: w.made, ...(w.wrong ? { told: w.wrong } : {}) }) } catch (err) { throw err instanceof NotCalled ? new Refused(err.status, err.message) : err }
      }
      case 'connection-signed': {
        if (typeof c.address === 'string' && c.address.includes(`${SERVICE_BACK}?`)) {
          const got = await endService(c.address, now()).catch((err) => { throw err instanceof NotCalled ? new Refused(err.status, err.message) : err })
          // as it is now: it may have been changed meanwhile
          s = readStore(dir)
          try {
            const { user, owner } = got.values, same = user === undefined ? undefined : s.connections.find((y) => y.kind === got.kind && y.values.user === user), old = same ?? s.connections.find((y) => y.id === got.of)
            if (got.of && !old) throw new Refused(409, 'This connection was removed meanwhile, so nothing was saved.')
            if (got.of && old!.id !== got.of) throw new Refused(409, `You signed in as ${owner}, which is connected already as ${old!.name}.`)
            if (got.of && user !== undefined && !same) throw new Refused(409, `You signed in as ${owner}, and this connection is for ${old!.values.owner}. Connect the other account by itself.`)
            if (!old && s.connections.length >= MAX_CONNECTIONS) throw new Refused(409, `there can be ${MAX_CONNECTIONS} connections`)
            const kind = kindNow(got.kind), x: Connection = old ? { ...old, values: { ...got.values, ...(kind.fields.some((f) => f.id === 'trust') && old.values.trust !== undefined ? { trust: old.values.trust } : {}) } } : { id: newId('c'), name: freeName(s, got.name), kind: kind.id, guide: kind.guide, values: got.values, may: 'ask', given: [] }
            delete x.test
            if (old) put(x); else save({ connections: [...s.connections, x] })
            madeService(got.state, { made: x.id })
            return yes({ about: about(x) })
          } catch (err) { madeService(got.state, { wrong: err instanceof Refused ? err.message : 'It could not be saved.' }); throw err }
        }
        if (typeof c.address === 'string' && c.address.includes(`${GITHUB_BACK}?`)) {
          let got: ReturnType<typeof endGithub>
          try { got = endGithub(c.address, now()) } catch (err) { throw err instanceof NotCalled ? new Refused(err.status, err.message) : err }
          // the same account is never there twice: what was given and set for it stays
          const same = s.connections.find((y) => kindFor(y)?.signs === 'github' && y.values.user === got.values.user), old = same ?? s.connections.find((y) => y.id === got.of)
          if (got.of && old?.id !== got.of) throw new Refused(409, `You signed in as ${got.owner}, which is connected already as ${old!.name}.`)
          if (got.of && !same) throw new Refused(409, `You signed in as ${got.owner}, and this connection is for ${old!.values.owner}. Connect the other account by itself.`)
          if (!old && s.connections.length >= MAX_CONNECTIONS) throw new Refused(409, `there can be ${MAX_CONNECTIONS} connections`)
          const kind = kindNow('githubapp'), name = freeName(s, got.owner)
          const x: Connection = old ? { ...old, values: got.values } : { id: newId('c'), name, kind: kind.id, guide: kind.guide, values: got.values, may: 'alone', given: [] }
          delete x.test
          if (old) put(x); else save({ connections: [...s.connections, x] })
          madeGithub(got.state, x.id)
          return yes({ about: about(x) })
        }
        const got = await endSign(c.address, (id) => { const x = s.connections.find((y) => y.id === id); return x?.values.client && x.values.pass ? { client: String(x.values.client), pass: String(x.values.pass) } : null }, now()).catch((err) => { throw err instanceof NotCalled ? new Refused(err.status, err.message) : err })
        // as it is now: it may have been changed meanwhile
        s = readStore(dir)
        const x = s.connections.find((y) => y.id === got.connection)
        if (!x || x.values.client !== got.client) throw new Refused(409, 'This connection was changed or removed meanwhile. Start the sign-in again.')
        const { test: _, ...rest } = x
        put({ ...rest, values: { ...x.values, grant: got.grant } })
        return yes({ about: about(x) })
      }
      case 'connection-kind-add': {
        if (s.kinds.length >= MAX_OWN_KINDS) throw new Refused(409, `there can be ${MAX_OWN_KINDS} kinds of your own`)
        const k = checkKind(c.set, newId('k'))
        save({ kinds: [...s.kinds, k] })
        return yes({ kind: kindView(k) })
      }
      // what is connected already has the kind as it was
      case 'connection-kind-change': { const old = ownKind(), k = checkKind(c.set, old.id, old); save({ kinds: s.kinds.map((x) => (x === old ? k : x)) }); return yes({ kind: kindView(k) }) }
      case 'connection-kind-remove': { const old = ownKind(); save({ kinds: s.kinds.filter((x) => x !== old) }); return yes({ kind: kindView(old) }) }
      default: throw new Refused(400, 'unknown command')
    }
  } catch (err) {
    if (err instanceof Wrong) return { ok: false, status: 400, error: err.message, connect: { wrong: err.fields } }
    if (err instanceof Invalid) return { ok: false, status: err instanceof Refused ? err.status : 400, error: err.message }
    console.error('connections:', (err as Error).message)
    return { ok: false, status: 500, error: err instanceof Sealed ? `${err.message}; nothing was changed` : 'the connections could not be read or saved; the log has the details' }
  }
}

const THINGS = { issues: 'issues', pulls: 'pull requests', labels: 'issues', label: '', builds: 'builds', build: 'builds' }
/** What is new in a project on GitHub (github-news.ts). With a key it is asked here, with a sign-in by the relay, which has the newest key. */
async function newsOf(x: Connection, v: Record<string, unknown>, relay?: AtRelay): Promise<News> {
  if (x.kind !== 'github' && x.kind !== 'githubapp') throw new Refused(409, `nothing can wait for news from ${kindFor(x)?.name ?? 'this'} yet`)
  let ask: NewsAsk
  try { ask = newsAsk(v) } catch (err) { throw err instanceof NotCalled ? new Refused(400, err.message) : err }
  const read = async (path: string) => {
    const r = await callWith(x, { method: 'GET', path }, { ms: TEST_MS, may: 'look' })
    if (r.status !== 200) throw new NotCalled(r.status, `it answered with an error (${r.status})`)
    try { return JSON.parse(r.body.toString('utf8')) } catch { throw new NotCalled(502, 'it answered with something else') }
  }
  try { return x.kind === 'githubapp' ? await atGithub(relay, x, `news?${newsQuery(ask)}`) as News : await githubNews(read, ask) } catch (err) {
    if (!(err instanceof NotCalled) && !(err instanceof Refused)) throw err
    const s = err.status, may = x.kind === 'github' ? `the key of ${x.name}` : x.name
    if (s === 404 || s === 410) throw new Refused(409, ask.what === 'label' ? `there is no label ${JSON.stringify(ask.label)} in ${ask.project}, or ${may} may not see it` : `there is no ${ask.project} with ${THINGS[ask.what]}, or ${may} may not see it`)
    if (x.kind === 'github' && s === 401) throw new Refused(409, `${x.name} does not accept its key any more`)
    if (s === 403 || s === 429) throw new Refused(502, `${x.name} answers no more for now: it was asked too often, or ${x.kind === 'github' ? 'the key' : 'it'} may not see the ${THINGS[ask.what] || 'labels'}`)
    throw new Refused(502, `${x.name}: ${err.message}`)
  }
}

/** One call that changes nothing, and what it says of the address and the secret. */
async function tryIt(x: Connection, kind: Kind): Promise<Tried> {
  if (!kind.use) return { ok: false, say: `${kind.name} cannot be tried: nothing can use it yet.` }
  if (hasTools(x.kind)) return tryConnection(x, TEST_MS)
  try {
    const r = await callWith(x, { method: 'GET', path: kind.test ?? '' }, { ms: TEST_MS, free: true })
    if (r.status === 401 || r.status === 403) { const little = tooLittle(x.kind, r.body.toString('utf8')); return little ? { ok: false, say: little } : { ok: false, say: 'It answers, but it does not accept the password or key.', ...(r.status === 401 ? { field: 'secret' } : {}) } }
    if (kind.test === undefined) return r.status < 500 ? { ok: true, say: 'It answers. Whether the key is right shows when it is used.' } : { ok: false, say: `It answers with an error (${r.status}).` }
    if (r.status >= 200 && r.status < 300) return { ok: true, ...foundIn(x.kind, r.body.toString('utf8')) }
    return { ok: false, say: r.status >= 300 && r.status < 400 ? 'It sends us to another address. Type that one instead.' : `It answers with an error (${r.status}).` }
  } catch (err) {
    if (err instanceof NotCalled) return { ok: false, say: `No answer: ${err.message}.` }
    throw err
  }
}
