import { basename } from 'node:path'
import type { Step } from './steps.ts'

/** How a job was done, in plain lines, from the record the app keeps and not from the creature's own words. One line for each
 *  kind of thing it did, in the order it began with them. */

const NAMED = 3
const SAID_NAME = 60
// how it lives and thinks, and what it does with the job itself: nothing of that is a step of the work
const ITS_OWN = /^(job|rest|check_energy|say|ask_person|ask_all|take_back_question|rooms|remember|recall|standing_rules|revise_belief|link|feel|set_goal|step|update_goal|update_self|choose_name|save_account|remove_account|put_face|answer_question|get_file|.*_boards?|(project|room|board|team|place|connection)_.*|TodoWrite|ToolSearch|Task.*|Agent)$/
const plain = (s: string) => s.replace(/\p{C}+/gu, ' ').replace(/\s+/g, ' ').trim()
const cut = (s: string) => (s.length > SAID_NAME ? `${s.slice(0, SAID_NAME - 1)}…` : s)
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

type Kind = { key: string; name: string; line(n: number, names: string): string }
const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)
function kindOf(s: Step): Kind | null {
  switch (s.act) {
    case 'searched': return { key: 'searched', name: `“${cut(plain(s.exact))}”`, line: (n, w) => `Searched the web${n > 1 ? ` ${n} times` : ''}: ${w}` }
    case 'fetched': return { key: 'fetched', name: host(s.exact), line: (n, w) => `Read ${count(n, 'a web page', 'web pages')}${w ? `: ${w}` : ''}` }
    case 'read': return { key: 'read', name: cut(plain(basename(s.exact))), line: (n, w) => `Read ${count(n, 'a file', 'files')}: ${w}` }
    case 'looked': return { key: 'looked', name: '', line: () => 'Looked through its files' }
    case 'helped': return { key: 'helped', name: '', line: (n) => `Had ${count(n, 'a temporary helper', 'temporary helpers')} do a part of it` }
    case 'wrote': return { key: 'wrote', name: cut(plain(basename(s.exact))), line: (n, w) => `Wrote ${count(n, 'a file', 'files')}: ${w}` }
    case 'ran': return { key: 'ran', name: '', line: (n) => `Ran ${count(n, 'a command', 'commands')} on its computer` }
    case 'used': {
      const tool = plain(s.exact.split(' ')[0]!)
      if (tool === 'connection_use' || tool === 'connection_tool') {
        let to = ''
        try { const v = (JSON.parse(s.exact.slice(tool.length)) as { connection?: unknown }).connection; if (typeof v === 'string' || typeof v === 'number') to = cut(plain(String(v))) } catch { /* cut in the record */ }
        return { key: 'connected', name: to, line: (n, w) => `Used ${w ? `the connection ${w}` : 'a connection'}${n > 1 ? ` ${n} times` : ''}` }
      }
      return ITS_OWN.test(tool) ? null : { key: `used ${tool}`, name: '', line: (n) => `Used ${tool.replace(/_/g, ' ')}${n > 1 ? ` ${n} times` : ''}` }
    }
    default: return null
  }
}
/** `steps` in order. What failed is left out, and counted in a line of its own. */
export function plainSteps(steps: Step[]): string[] {
  const seen = new Map<string, { kind: Kind; things: Set<string>; names: Set<string>; n: number }>()
  let failed = 0
  for (const s of steps) {
    if (s.by !== 'engine') continue
    const kind = kindOf(s)
    if (!kind) continue
    if (s.failed) { failed++; continue }
    const had = seen.get(kind.key) ?? { kind, things: new Set<string>(), names: new Set<string>(), n: 0 }
    seen.set(kind.key, had)
    had.n++
    had.things.add(s.exact)
    if (kind.name) had.names.add(kind.name)
  }
  const lines = [...seen.values()].map(({ kind, things, names, n }) => {
    const all = [...names], shown = all.slice(0, NAMED).join(', '), more = all.length - NAMED
    // the same page or file twice is one; a command run twice is two
    return kind.line(kind.key === 'fetched' || kind.key === 'read' || kind.key === 'wrote' ? things.size : n, more > 0 ? `${shown} and ${more} more` : shown)
  })
  if (failed) lines.push(`${failed === 1 ? 'One thing' : `${failed} things`} it tried did not work`)
  return lines
}
