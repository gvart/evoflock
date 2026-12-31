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
  const r = await callWith(c, call, { ms, may: 'look' })
  if (r.status !== 200) throw new Refused(502, `it answered with an error (${r.status})`)
  let text = r.body.toString('utf8')
  if (r.headers['content-type'] === PARTS) { try { text = String(JSON.parse(text).text ?? '') } catch { /* then the words as they are */ } }
  try { return JSON.parse(text) } catch { return text }
}
const same = (a: unknown, b: string) => { try { const x = new URL(String(a)), y = new URL(b); return x.origin === y.origin && x.pathname.replace(/\/+$/, '') === y.pathname.replace(/\/+$/, '') } catch { return false } }
/** Whether a connection is one of this extension's: the app's own kind by its name, a tool server by its address. */
export function fits(p: Extension, c: Connection): boolean {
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
