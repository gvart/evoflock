import type { AskShown } from './connection-asks.ts'
import type { Answer, Call } from './connection-call.ts'
import type { Does } from './connection-asks.ts'
import { Refused } from './formats.ts'
import { CALENDAR, LINK, linkOf, tryCalendar, tryLink } from './tool-calendar.ts'
import { seenAs } from './file-types.ts'
import { heldId, nameOfFile } from './held-files.ts'
import { BUFFERED, bufferPlace, tryBuffer } from './tool-buffer.ts'
import { blueskyPlace, ON_BLUESKY, tryBluesky } from './tool-bluesky.ts'
import { tryYoutube, YOUTUBE, youtubePlace } from './tool-youtube.ts'
import { answerOf, inputsOf, laterTime, sizeOfFile, type At, type Back, type File, type Line, type Tool } from './tool-kit.ts'
import { BROWSER, browserPlace, tryBrowser } from './tool-browser.ts'
import { FOLDER, folderPlace, tryFolder } from './tool-folder.ts'
import { GITHUB_TOOLS, githubPlace, tryGithub } from './tool-github.ts'
import { GITHUB_PERSON } from './github-person.ts'
import { MAIL, mailPlace, tryMail } from './tool-mail.ts'
import { mcpSays, mcpTool, mcpTools, useMcp } from './tool-mcp.ts'
import { isPlaced, kindOf, type May, type Values } from './connection-kinds.ts'

/** Connections that offer tools: GET /tools shows them, POST /tools/<name> uses one, with its inputs as JSON. That is the same
 *  for a mailbox, a calendar and any tool server. */
const OWN: Record<string, { tools: Tool[]; place(v: Values): string; test(at: At): Promise<string> }> = {
  mail: { tools: MAIL, place: mailPlace, test: tryMail },
  calendar: { tools: CALENDAR, place: (v) => `${v.address}${v.calendar ? `, only ${v.calendar}` : ''}`, test: tryCalendar },
  callink: { tools: LINK, place: (v) => linkOf(v.secret)?.host ?? '', test: tryLink },
  youtube: { tools: YOUTUBE, place: youtubePlace, test: tryYoutube },
  youtubeapp: { tools: YOUTUBE, place: youtubePlace, test: tryYoutube },
  bufferapp: { tools: BUFFERED, place: bufferPlace, test: tryBuffer },
  buffer: { tools: BUFFERED, place: bufferPlace, test: tryBuffer },
  bluesky: { tools: ON_BLUESKY, place: blueskyPlace, test: tryBluesky },
  githubapp: { tools: GITHUB_TOOLS, place: githubPlace, test: tryGithub },
  folder: { tools: FOLDER, place: folderPlace, test: tryFolder },
  browser: { tools: BROWSER, place: browserPlace, test: tryBrowser },
}
const MAX_LIST = 30_000, MAX_NAMED = 500
/** Kinds whose tools a server names itself: one on the web, with a key or where somebody signed in, or one that the app on a person's computer started for a program. */
const signed = (kind: string) => kind === 'mcpapp' || kind === 'gcal' || isPlaced(kind)
/** Whether it is believed when it says that a tool only reads: a server somebody ticked, and those whose address and maker came with the app. */
const believed = (kind: string, v: Values) => v.trust === true || kind === 'gcal' || isPlaced(kind)
/** Whether a tool that a server names only reads. What costs money never does, whatever it says of itself. */
const onlyReads = (kind: string, v: Values, t: { name: string; reads: boolean }) => believed(kind, v) && t.reads && !kindOf(kind)?.pays?.includes(t.name)
const served = (kind: string) => kind === 'mcp' || kind === 'program' || signed(kind)
export const hasTools = (kind: string) => served(kind) || Object.hasOwn(OWN, kind)
export const isToolCall = (kind: string, path: string) => (kind === 'mcp' ? /^\/tools(\/|$)/.test(path) : hasTools(kind))
/** Where its calls go, in words that hold no secret. null: it has an address like any other. */
export const toolPlace = (kind: string, v: Values): string | null => (kind === 'program' ? `${String(v.program ?? 'A program')} on ${String(v.on ?? 'a computer')}` : signed(kind) ? String(v.address) : Object.hasOwn(OWN, kind) ? OWN[kind]!.place(v) : null)

export type Ready = { looks: boolean; /** it waits for a yes whatever is allowed */ always: boolean; /** where it may only look at what this call names */ only?: true; does: Does; /** the call as it is kept until somebody says yes */ call: Call; path: string; shows(): Promise<AskShown>; /** `back`: the answer of a person to what the service asked when it was made before */ run(back?: { asked: Back; choice: string }): Promise<Answer> }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const FILES = '$files'

function read(body: Buffer | undefined, at: At): { inputs: Record<string, unknown>; files: File[]; given: Record<string, unknown> } {
  let v: unknown = {}
  try { if (body?.length) v = JSON.parse(body.toString('utf8')) } catch { throw new Refused(400, 'the inputs of a tool must be one JSON object') }
  if (!isObj(v)) throw new Refused(400, 'the inputs of a tool must be one JSON object')
  const { [FILES]: f, ...inputs } = v
  if (f !== undefined && (!Array.isArray(f) || f.length > 20 || !f.every((x) => isObj(x) && typeof x.name === 'string' && (typeof x.data === 'string' || heldId(x.held))))) throw new Refused(400, 'files must be a list of names with what is in them')
  return { inputs, given: v, files: ((f ?? []) as { name: string; data?: string; held?: string }[]).map((x) => {
    if (x.data !== undefined) return { name: nameOfFile(x.name), data: Buffer.from(x.data, 'base64') }
    const held = at.held?.(x.held!)
    if (!held) throw new Refused(410, `the file ${JSON.stringify(nameOfFile(x.name))} is not here any more; hand it over again`)
    return { name: held.name, data: Buffer.alloc(0), held }
  }) }
}
const bytes = (n: number) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`)
const word = (k: string) => { const s = k.replace(/[_-]+/g, ' ').trim(); return s ? s[0]!.toUpperCase() + s.slice(1) : k }
const lineOf = (v: unknown) => (v === '' ? 'nothing' : typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join(', ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : JSON.stringify(v))
/** What a person reads of a call: each input with its name. */
function linesOf(a: Record<string, unknown>, instead: Record<string, string | Line[] | null>, files: File[]): Line[] {
  const said = Object.keys(instead).filter((k) => !(k in a)).concat(Object.keys(a))
  return [...said.flatMap((k): Line[] => { const x = instead[k]; return x === null ? [] : Array.isArray(x) ? x : [{ name: word(k), value: x ?? lineOf(a[k]) }] }), ...files.map((f) => ({ name: 'File', value: `${f.name}, ${bytes(sizeOfFile(f))}` }))]
}
/** One of the files of a call that waits. */
export function fileOf(body: Buffer | undefined, at: At, n: number): File { const f = read(body, at).files[n]; if (!f) throw new Refused(404, 'there is no such file'); return f }

/** The list of its tools. Where all of it is too long to read, only names, and each can be looked at by itself. */
async function list(kind: string, at: At, one?: string): Promise<Answer> {
  const said = served(kind) ? await mcpSays(at) : ''
  const all = served(kind) ? (await mcpTools(at)).map((t) => ({ name: t.name, about: t.about, ...(onlyReads(kind, at.values, t) ? { looks: true } : {}), inputs: t.input }))
    : OWN[kind]!.tools.map((t) => ({ name: t.name, about: t.about, ...(t.looks ? { looks: true } : {}), ...(t.files ? { takes_files: true } : {}), ...(t.large ? { takes_large_files: true } : {}), ...(t.always ? { always_needs_a_yes: true } : {}), inputs: { type: 'object', properties: t.input, required: t.needs } }))
  const give = (v: unknown): Answer => { const r = answerOf(v); return { status: 200, headers: { 'content-type': r.type }, body: r.body } }
  if (one !== undefined) { const t = all.find((x) => x.name === one); if (!t) throw new Refused(404, `there is no tool ${JSON.stringify(one.slice(0, 100))}`); return give(t) }
  const full = { ...(said ? { about: said } : {}), tools: all }
  if (JSON.stringify(full).length <= MAX_LIST) return give(full)
  return give({ ...(said ? { about: said } : {}), note: `These are only the names. GET /tools/<name> shows the inputs of one.${all.length > MAX_NAMED ? ` ${all.length - MAX_NAMED} more are left out.` : ''}`, tools: all.slice(0, MAX_NAMED).map((t) => ({ name: t.name, about: t.about.split('\n')[0]!.slice(0, all.length > 150 ? 60 : 160) })) })
}

/** Understands a call before anything is done: whether it only looks, what it does, and how it is made. */
/** What only the signed-in person does, by pressing a button on a card: never among the tools an agent is shown or may use. */
const PERSON: Record<string, Tool[]> = { githubapp: GITHUB_PERSON }

/** `person`: the signed-in person pressed a button. Of a kind's own tools only those made for that are then found. */
export async function readyTool(kind: string, a: Call, at: At, person = false): Promise<Ready> {
  const how = 'GET /tools shows the tools, and POST /tools/<name> uses one, with its inputs as a JSON object', path = a.path.split('?')[0]!
  if (path.includes('#') || path.length > 1000) throw new Refused(400, how)
  let name: string | undefined
  try { name = /^\/tools\/([^/]+)$/.exec(path)?.[1]; if (name) name = decodeURIComponent(name) } catch { throw new Refused(400, how) }
  if (a.method === 'GET' && (path === '/tools' || name)) return { looks: true, always: false, does: 'changes', path, call: { method: 'GET', path }, shows: async () => ({ lines: [] }), run: () => list(kind, at, name) }
  if (a.method !== 'POST' || !name) throw new Refused(400, how)
  const { inputs, files, given } = read(a.body, at)
  let looks: boolean, always = false, only = false, does: Does, use: (back?: { asked: Back; choice: string }) => Promise<Awaited<ReturnType<Tool['run']>>>, lines: () => Promise<Line[]>, wants: string | undefined, kept: Record<string, unknown>
  if (served(kind)) {
    if (files.length) throw new Refused(400, 'the tools of this server take no files; give what is in it as an input')
    const t = await mcpTool(at, name)
    name = t.name
    // what a server says of itself is only believed where the person said so
    looks = onlyReads(kind, at.values, t)
    always = !looks && kindOf(kind)?.always === true
    does = 'changes'; use = (back) => useMcp(at, t, inputs, back); lines = async () => linesOf(inputs, {}, []); kept = inputs
  } else {
    const mine = person ? PERSON[kind] ?? [] : OWN[kind]!.tools, t = mine.find((x) => x.name === name)
    if (!t) throw new Refused(404, person ? 'this button does nothing here' : `there is no tool ${JSON.stringify(name.slice(0, 100))}; there are ${mine.map((x) => x.name).join(', ')}`)
    if (files.length && !t.files) throw new Refused(400, `${t.name} takes no files`)
    if (!t.large && files.some((f) => f.held)) throw new Refused(413, `${t.name} takes files up to 3 MB together`)
    const v = inputsOf(t, inputs)
    looks = t.looks; always = t.always === true
    const there: May = t.may ? await t.may(v, at) : 'alone'
    if (there === 'look') only = true
    if (there === 'ask') always = true
    does = t.does ?? 'changes'; use = () => t.run(v, at, files); lines = async () => linesOf(v, (await t.shows?.(v, at, files)) ?? {}, files)
    wants = t.wants
    kept = { ...v, ...(files.length ? { [FILES]: given[FILES] } : {}) }
  }
  const to = `/tools/${encodeURIComponent(name)}`
  return {
    looks, always, ...(only ? { only: true as const } : {}), does, path: to, call: { method: 'POST', path: to, headers: {}, body: Buffer.from(JSON.stringify(kept)) },
    shows: async () => ({ tool: word(name), ...(wants ? { wants } : {}), lines: await lines(), ...(files.some((f) => seenAs(f.name)) ? { files: files.flatMap((f, n) => { const type = seenAs(f.name); return type ? [{ n, name: f.name, type, size: sizeOfFile(f) }] : [] }) } : {}) }),
    async run(back) { const r = await use(back); return { status: r.failed ? 500 : 200, headers: { 'content-type': r.type }, body: r.body, ...(r.say ? { say: r.say } : {}) } },
  }
}
const sentBy = (kind: string, path: string, body: Buffer | undefined) => {
  const t = Object.hasOwn(OWN, kind) ? OWN[kind]!.tools.find((x) => `/tools/${x.name}` === path) : undefined
  return t?.after && body ? { t, a: JSON.parse(body.toString('utf8')) as Record<string, unknown> } : null
}
/** From when what this call sent out is there for everyone; null when nobody looks at it later. */
export function outFrom(kind: string, path: string, body: Buffer | undefined, at: At): number | null {
  const s = sentBy(kind, path, body)
  return s && (laterTime(s.a.publish_at, at, true) ?? at.now)
}
/** What is wrong by now with what a call sent out, in words; null when it is as it should be. */
export async function lookAfterIt(kind: string, path: string, body: Buffer | undefined, got: Buffer, at: At): Promise<string | null> {
  const s = sentBy(kind, path, body)
  return s ? s.t.after!(s.a, JSON.parse(got.toString('utf8')) as Record<string, unknown>, at) : null
}
/** Tries it out without changing anything, and says what is there. It throws what is wrong. */
export async function tryTools(kind: string, at: At): Promise<string> {
  if (!served(kind)) return OWN[kind]!.test(at)
  const n = (await mcpTools(at)).length
  return n ? `It works. It has ${n === 1 ? 'one tool' : `${n} tools`}.` : 'It answers, but it has no tools.'
}
