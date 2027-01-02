import { DatabaseSync } from 'node:sqlite'
import { oneLine, type Does } from './connection-asks.ts'
import { Refused } from './formats.ts'
import { usd } from './money.ts'
import { dayStart } from './spend.ts'

/** What was done with each connection, beyond looking, and what that cost by what the person says one use costs. No service
 *  tells its price in the same way, so nothing else can be counted. The place of a use is taken before the call is made. */
export type Money = { each: number; day: number } // dollars
export type NewUse = { creature: number; life: number; connection: string; does: Does | null; method: string; path: string; /** of the question it was made after */ ask?: string }
export type UseView = { id: number; creature: number; life: number; at: number; /** null: it only looked, and kept what it saw */ does: Does | null; method: string; path: string; file: string | null; /** null: nobody knows what came of it */ status: number | null; cost: number }
export type Today = { uses: number; cost: number }

const KEEP_MS = 60 * 86_400_000, KEEP_ROWS = 20_000, MAX_LIST = 100
export const SAY_SPENT = 'what may be spent with this in a day is used up. It begins again at midnight; looking still works'
const nano = (dollars: number) => Math.round(dollars * 1e9)

export function openUses(file: string, o: { zone(): string; now(): number }) {
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA busy_timeout = 2000; PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS uses (id INTEGER PRIMARY KEY, creature INTEGER NOT NULL, life INTEGER NOT NULL, connection TEXT NOT NULL, at INTEGER NOT NULL, does TEXT, method TEXT NOT NULL, path TEXT NOT NULL, file TEXT, status INTEGER, cost INTEGER NOT NULL, ask TEXT);
    CREATE TABLE IF NOT EXISTS branches (repo INTEGER NOT NULL, branch TEXT NOT NULL, creature INTEGER NOT NULL, life INTEGER NOT NULL, PRIMARY KEY (repo, branch)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ended (connection TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS uses_connection ON uses(connection, at)`)
  const today = () => dayStart(o.now(), o.zone())
  const spent = (connection: string) => (db.prepare('SELECT coalesce(sum(cost), 0) AS n FROM uses WHERE connection = ? AND at >= ?').get(connection, today()) as { n: number }).n
  return {
    /** Before a call that does more than look, or whose answer is kept. Throws when it would cost more than the day has left. */
    begin(u: NewUse, money: Money | undefined): number {
      const cost = u.does && money ? nano(money.each) : 0
      if (cost && spent(u.connection) + cost > nano(money!.day)) throw new Refused(429, SAY_SPENT)
      db.prepare('DELETE FROM uses WHERE at < ? OR (at < ? AND id <= (SELECT max(id) FROM uses) - ?)').run(o.now() - KEEP_MS, today(), KEEP_ROWS)
      return Number(db.prepare('INSERT INTO uses (creature, life, connection, at, does, method, path, cost, ask) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(u.creature, u.life, u.connection, o.now(), u.does, u.method, u.path.slice(0, 500), cost, u.ask ?? null).lastInsertRowid)
    },
    /** What the service answered. One that it refused costs nothing; after an error of its own nobody knows. */
    end(id: number, status: number, file: string | null = null): void {
      if (status >= 400 && status < 500) db.prepare('DELETE FROM uses WHERE id = ?').run(id)
      else db.prepare('UPDATE uses SET status = ?, file = ? WHERE id = ?').run(status, status < 400 ? file : null, id)
    },
    /** It never reached the service. */
    drop: (id: number): void => { db.prepare('DELETE FROM uses WHERE id = ?').run(id) },
    /** Under which name the answer to a question was kept, which is known only later. */
    keptAs: (creature: number, life: number, ask: string, file: unknown): void => { db.prepare('UPDATE uses SET file = ? WHERE ask = ? AND creature = ? AND life = ?').run(oneLine(file, 300), ask, creature, life) },
    left: (connection: string, money: Money): number => Math.max(0, usd(nano(money.day) - spent(connection))),
    /** A service said that the sign-in of this connection has ended, or it answered again: kept, so that it is known after a restart. */
    signIn(connection: string, over: boolean): void {
      if (over) db.prepare('INSERT OR IGNORE INTO ended (connection, at) VALUES (?, ?)').run(connection, o.now()); else db.prepare('DELETE FROM ended WHERE connection = ?').run(connection)
    },
    /** The connections whose sign-in has ended and that did not answer since. */
    ended: (): string[] => (db.prepare('SELECT connection FROM ended ORDER BY at').all() as { connection: string }[]).map((r) => r.connection),
    today(): Record<string, Today> {
      return Object.fromEntries((db.prepare('SELECT connection, count(does) AS uses, sum(cost) AS cost FROM uses WHERE at >= ? GROUP BY connection').all(today()) as { connection: string; uses: number; cost: number }[]).map((r) => [r.connection, { uses: r.uses, cost: usd(r.cost) }]))
    },
    /** The newest first. `before`: the id of the last one that is known already. */
    of: (connection: string, before: number | null): UseView[] => (db.prepare('SELECT id, creature, life, at, does, method, path, file, status, cost FROM uses WHERE connection = ? AND id < ? ORDER BY id DESC LIMIT ?').all(connection, before ?? Number.MAX_SAFE_INTEGER, MAX_LIST) as UseView[]).map((r) => ({ ...r, cost: usd(r.cost) })),
    /** Who pushed which branch of a project at GitHub: nobody else changes it. */
    branches: {
      ownerOf: (repo: number, branch: string) => (db.prepare('SELECT creature, life FROM branches WHERE repo = ? AND branch = ?').get(repo, branch) as { creature: number; life: number } | undefined) ?? null,
      own: (repo: number, branch: string, by: { creature: number; life: number }): void => { db.prepare('INSERT OR REPLACE INTO branches (repo, branch, creature, life) VALUES (?, ?, ?, ?)').run(repo, branch, by.creature, by.life) },
      drop: (repo: number, branch: string): void => { db.prepare('DELETE FROM branches WHERE repo = ? AND branch = ?').run(repo, branch) },
    },
    close: () => db.close(),
  }
}
export type Uses = ReturnType<typeof openUses>
