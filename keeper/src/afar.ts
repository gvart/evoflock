import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { cleanName } from './brain-as.ts'
import { REMOTE_BASE, remoteId, remoteIds } from './board-server.ts'
import { chatForCreature } from './chat-serve.ts'
import type { BrainWord, Chat, People } from './chat.ts'
import type { Hosts } from './pairing.ts'

/** Who lives on the paired hosts, as the chat has to know it (KEEPER_DATA/board/afar.db): under the same number as on the
 *  boards, with the name and the life its host last told. The web app hears it when it asks the hosts what they have, the
 *  board service with every call of such a creature. Nothing here ever goes to a host. */
export type Told = { name: string | null; /** the last life there, and whether it is over */ life: number; dead?: boolean; alone: boolean; copy?: boolean }
const HEAD_LIFE = 'x-creature-life', HEAD_ALONE = 'x-creature-alone'
const GLOBAL = /^(h\d{1,6}):(\d{1,4})$/

export class Afar {
  private readonly db: DatabaseSync
  private readonly keeperData: string
  private readonly now: () => number
  private readonly hosts: Hosts
  /** when this was first kept: what was said to the owner before counts as read */
  readonly since: number
  constructor(keeperData: string, now: () => number, hosts: Hosts) {
    this.keeperData = keeperData; this.now = now; this.hosts = hosts
    mkdirSync(join(keeperData, 'board'), { recursive: true })
    this.db = new DatabaseSync(join(keeperData, 'board', 'afar.db'))
    this.db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS creatures (id INTEGER PRIMARY KEY, host TEXT NOT NULL, name TEXT, life INTEGER NOT NULL, dead INTEGER NOT NULL, alone INTEGER NOT NULL, copy INTEGER NOT NULL);`)
    this.db.prepare("INSERT OR IGNORE INTO meta VALUES ('since', ?)").run(now())
    this.since = (this.db.prepare("SELECT value FROM meta WHERE key = 'since'").get() as { value: number }).value
  }
  close(): void { this.db.close() }

  /** What a host says of its creature `n`. An answer that was long on its way does not bring back an earlier life. */
  heard(host: string, n: number, t: Told): number {
    const id = remoteId(this.keeperData, host, n)
    this.db.prepare(`INSERT INTO creatures VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET name = coalesce(excluded.name, CASE WHEN excluded.life > life THEN NULL ELSE name END),
      life = excluded.life, dead = excluded.dead, alone = excluded.alone, copy = excluded.copy WHERE excluded.life >= life`)
      .run(id, host, cleanName(t.name)?.slice(0, 60) ?? null, t.life, t.dead ? 1 : 0, t.alone ? 1 : 0, t.copy ? 1 : 0)
    return id
  }
  private row(id: number) { return this.db.prepare('SELECT * FROM creatures WHERE id = ?').get(id) as { id: number; host: string; name: string | null; life: number; dead: number; alone: number; copy: number } | undefined }
  private paired(): Set<string> { return new Set(this.hosts.list().map((h) => h.id)) }

  /** Only those of hosts that are still paired. Of one whose host was removed, nobody lives there any more. */
  readonly people: People = {
    ids: () => { const p = this.paired(); return (this.db.prepare('SELECT id, host FROM creatures ORDER BY id').all() as { id: number; host: string }[]).filter((r) => p.has(r.host)).map((r) => r.id) },
    name: (id) => this.row(id)?.name ?? null,
    life: (id) => {
      const r = this.row(id)
      if (!r) return undefined
      return r.dead === 1 || !this.paired().has(r.host) ? null : { id: r.life, bornAt: null, alone: r.alone === 1, ...(r.copy ? { copy: true as const } : {}) }
    },
  }

  /** "h1:2" for the owner's page; a creature of this machine is its number there too. */
  readonly global = (id: number): number | string => (id >= REMOTE_BASE ? remoteIds(this.keeperData).get(id) ?? id : id)
  /** And back; what is no such creature stays as it is, for whoever refuses it. */
  readonly local = (v: unknown): unknown => {
    if (typeof v !== 'string' || !GLOBAL.test(v)) return v
    for (const [id, g] of remoteIds(this.keeperData)) if (g === v) return id
    return v
  }
  /** Its host and its number there. */
  at(id: number): { host: string; n: number } | null {
    const m = GLOBAL.exec(String(this.global(id)))
    return m ? { host: m[1]!, n: Number(m[2]) } : null
  }
}

/** Those who live here, and those afar. */
export const withAfar = (here: People, afar: People): People => {
  const of = (id: number) => (id >= REMOTE_BASE ? afar : here)
  return { ids: () => [...here.ids(), ...afar.ids()], name: (id) => of(id).name(id), life: (id) => of(id).life(id), comes: (id) => of(id).comes?.(id) ?? null, role: (id) => of(id).role?.(id) ?? null, wants: (id) => of(id).wants?.(id) ?? null, room: (id) => of(id).room?.(id) ?? null }
}

/** What a host agent adds to a call of its creature, so that the chat knows which life is calling. */
export function lifeHeaders(l: ReturnType<People['life']>): Record<string, string> {
  return !l ? {} : { [HEAD_LIFE]: String(l.id), ...(l.alone ? { [HEAD_ALONE]: '1' } : {}) }
}
/** The chat for a creature of a paired host. Its host is known by its certificate, and says which life is calling: without
 *  that (an agent from before it did), there is no chat, as a new life could be given what was said to the one before. */
export const chatFromAfar = (chat: Chat, afar: Afar, nameOf: (req: IncomingMessage) => string | null) => async (id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
  const life = req.headers[HEAD_LIFE], at = afar.at(id)
  if (!req.url?.startsWith('/chat/') || !at || typeof life !== 'string' || !/^\d{1,15}$/.test(life)) return false
  afar.heard(at.host, at.n, { name: nameOf(req), life: Number(life), alone: req.headers[HEAD_ALONE] === '1' })
  // a call of an earlier life that was long on its way
  if (afar.people.life(id)?.id !== Number(life)) return false
  return chatForCreature(chat, id, req, res)
}

/** What a host gave of the words between its creature and the owner; what is not whole is left out. */
export function readTalk(v: unknown): BrainWord[] {
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x)
  const orNull = <T>(x: unknown, ok: (x: unknown) => x is T): T | null => (ok(x) ? x : null), str = (x: unknown): x is string => typeof x === 'string'
  return (Array.isArray(v) ? v as Record<string, unknown>[] : []).flatMap((r) => (r && num(r.id) && num(r.at) && str(r.text) && (r.direction === 'in' || r.direction === 'out')
    ? [{ id: r.id, direction: r.direction, text: r.text, at: r.at, readAt: orNull(r.readAt, num), n: orNull(r.n, num), files: orNull(r.files, str), answers: orNull(r.answers, num), ask: orNull(r.ask, str), brief: orNull(r.brief, str) }] : []))
}
