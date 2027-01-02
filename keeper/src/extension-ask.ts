import { callWith } from './connection-call.ts'
import { kindFor, type Connection } from './connection-store.ts'
import { Refused } from './formats.ts'
import type { Asking } from './extension-reads.ts'
import type { Extension } from './extension.ts'
import { PARTS } from './tool-mcp.ts'

/** Asks a service for an extension, with the connection's sign-in added where connections are used. Only what looks is ever asked
 *  this way: a tool that changes something is refused before it is called, whatever the connection allows an agent. */
export async function askFor(c: Connection, a: Asking, ms = 20_000): Promise<unknown> {
  const call = 'tool' in a ? { method: 'POST', path: `/tools/${encodeURIComponent(a.tool)}`, body: Buffer.from(JSON.stringify(a.input ?? {})) } : { method: 'GET', path: a.get }
  const r = await callWith(c, call, { ms, may: 'look', reads: true })
  if (r.status !== 200) throw new Refused(502, `it answered with an error (${r.status})`)
  let text = r.body.toString('utf8')
  if (r.headers['content-type'] === PARTS) { try { text = String(JSON.parse(text).text ?? '') } catch { /* then the words as they are */ } }
  try { return JSON.parse(text) } catch { return text }
}
const same = (a: unknown, b: string) => { try { const x = new URL(String(a)), y = new URL(b); return x.origin === y.origin && x.pathname.replace(/\/+$/, '') === y.pathname.replace(/\/+$/, '') } catch { return false } }
/** Whether a connection is one of this extension's: the app's own kind by its name, a tool server by its address. */
/** The kind of the stand-in for a connection that an extension with only a program has: there is nothing to sign in to, so nothing is kept for it. */
export const BOXED = 'extension-box'
export const boxedId = (extension: string): string => `x-${extension}`
/** The kind of the stand-in for a connection of an extension from a repository whose service only has a key: the key is with the extension, and only reads use it. */
export const KEYED = 'extension-key'
export const keyedId = (extension: string): string => `k-${extension}`
export function fits(p: Extension, c: Connection): boolean {
  if (c.kind === KEYED) return p.connect.sign === 'key' && c.id === keyedId(p.id)
  if (c.kind === BOXED) return p.connect.sign === 'none' && c.id === boxedId(p.id)
  if (p.connect.sign === 'app') return c.kind === p.connect.kind
  if (p.connect.sign === 'mcp') return kindFor(c)?.use?.how === 'tools' && same(c.values.address, p.connect.at)
  return false
}
/** The message of an asking as it goes to wherever the sign-ins are, and back. */
export function askingOf(v: Record<string, unknown>): Asking {
  if (typeof v.tool === 'string' && /^[\w.:-]{1,100}$/.test(v.tool)) return { tool: v.tool, input: v.input ?? {} }
  if (typeof v.get === 'string' && v.get.startsWith('/') && v.get.length <= 2000) return { get: v.get }
  throw new Refused(400, 'a tool with its input, or a path to get')
}

/** What came of a press: in words for the person, and what the service answered. */
export type Pressed = { says: string; answer: unknown }
/** Does what a button of a card says, for the signed-in person who pressed it and said yes: in their own name, and only where
 *  connections are used. Of the app's own kinds only the tools made for a person's press are found (connection-tools.ts);
 *  no agent's call ever comes this way. */
export async function pressFor(c: Connection, v: Record<string, unknown>, ms = 30_000): Promise<Pressed> {
  if (typeof v.tool !== 'string' || !/^[\w.:-]{1,100}$/.test(v.tool) || typeof v.input !== 'object' || v.input === null || Array.isArray(v.input)) throw new Refused(400, 'a tool with its input')
  let r
  try { r = await callWith(c, { method: 'POST', path: `/tools/${encodeURIComponent(v.tool)}`, body: Buffer.from(JSON.stringify(v.input)) }, { ms, person: true }) }
  catch (err) { if (err instanceof Refused) throw err; throw new Refused(409, (err as Error).constructor.name === 'NeedsYes' ? `${c.name} wants you to confirm this itself. Do it there` : 'it could not be done') }
  let text = r.body.toString('utf8')
  if (r.headers['content-type'] === PARTS) { try { text = String(JSON.parse(text).text ?? '') } catch { /* then the words as they are */ } }
  if (r.status !== 200) throw new Refused(502, text.trim().slice(0, 300) || `it answered with an error (${r.status})`)
  let answer: unknown = text
  try { answer = JSON.parse(text) } catch { /* words */ }
  return { says: r.say ?? '', answer }
}
