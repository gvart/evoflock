import { callWith } from './connection-call.ts'
import type { Connection } from './connection-store.ts'
import { Refused as NotCalled } from './formats.ts'
import { Refused } from './minds.ts'

/** New mails of a mailbox, for the owner's own automatic jobs (starts.ts). It is only looked at: everything stays unread. */

/** `at`: only the address. `uid` rises. */
export type NewMail = { id: string; uid: number; from: string; at: string; subject: string }
/** What came after `mark`, the oldest first, and up to where it was looked now. A mark is the age of the folder's counting and
 *  a number there, or '' for an empty folder. */
export type MailNews = { mark: string; mails: NewMail[] }
export type MailText = { text: string; files: { number: number; name: string }[]; more: number }

const MS = 20_000, PAGE = 50, PAGES = 20, MAX_FILES = 10
async function ask(c: Connection, tool: string, input: object): Promise<Buffer> {
  if (c.kind !== 'mail') throw new Refused(409, `${c.name} is not a mailbox`)
  let r: Awaited<ReturnType<typeof callWith>>
  try { r = await callWith(c, { method: 'POST', path: `/tools/${tool}`, body: Buffer.from(JSON.stringify(input)) }, { ms: MS, may: 'look' }) } catch (err) { if (err instanceof NotCalled) throw new Refused(err.status, `${c.name}: ${err.message}`); throw err }
  if (r.status !== 200) throw new Refused(502, `${c.name} answered with an error (${r.status})`)
  return r.body
}
const json = async <T>(c: Connection, tool: string, input: object) => JSON.parse((await ask(c, tool, input)).toString('utf8')) as T
const place = (id: string) => { const l = id.split(':'); return { validity: l.at(-2)!, uid: Number(l.at(-1)) } }
/** The address alone; a name can hold one too, so only what stands last counts. */
const addressOf = (from: string) => (/<([^<>]*)>$/.exec(from)?.[1] ?? from).toLowerCase()

export async function newMails(c: Connection, mark: unknown): Promise<MailNews> {
  if (mark !== null && (typeof mark !== 'string' || !/^(\d{1,12}:\d{1,12})?$/.test(mark))) throw new Refused(400, 'mark is wrong')
  const page = async (skip: number, limit: number) => (await json<{ mails: { id: string; from: string; subject: string }[] }>(c, 'find_mail', { limit, skip })).mails.map((m) => ({ ...m, ...place(m.id) }))
  const first = await page(0, mark === null ? 1 : PAGE), top = first[0]
  // an empty folder keeps its counting, so what was seen there stays seen
  if (!top) return { mark: mark ?? '', mails: [] }
  const now = `${top.validity}:${top.uid}`, [validity, had] = mark ? mark.split(':') : [top.validity, '0']
  // counted anew, for example after the mailbox moved: nobody can tell what is new, so it goes on from here
  if (mark === null || validity !== top.validity) return { mark: now, mails: [] }
  const from = Number(had), all = new Map(first.map((m) => [m.uid, m]))
  let last = first
  for (let i = 1; i < PAGES && last.length === PAGE && last.at(-1)!.uid > from; i++) { last = await page(i * PAGE, PAGE); for (const m of last) if (m.validity === validity) all.set(m.uid, m) }
  return { mark: now, mails: [...all.values()].filter((m) => m.uid > from).sort((a, b) => a.uid - b.uid).map((m) => ({ id: m.id, uid: m.uid, from: m.from, at: addressOf(m.from), subject: m.subject })) }
}
export async function mailText(c: Connection, id: unknown): Promise<MailText> {
  const m = await json<{ text: string; files?: { number: number; name: string }[] }>(c, 'read_mail', { id }), files = m.files ?? []
  return { text: m.text, files: files.slice(0, MAX_FILES).map(({ number, name }) => ({ number, name })), more: Math.max(0, files.length - MAX_FILES) }
}
export const mailFile = async (c: Connection, id: unknown, number: unknown): Promise<string> => (await ask(c, 'get_file', { id, number })).toString('base64')
