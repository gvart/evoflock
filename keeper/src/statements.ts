import type { DatabaseSync, StatementSync } from 'node:sqlite'

/** So many different sentences are kept ready; what is put together for one question only must not pile up. */
const KEPT = 400

/** The same sentence is read by SQLite once, and not at each of the thousands of times a long list asks it. */
export function statements(db: DatabaseSync): (sql: string) => StatementSync {
  const kept = new Map<string, StatementSync>()
  return (sql) => {
    let s = kept.get(sql)
    if (!s) { if (kept.size >= KEPT) kept.clear(); kept.set(sql, s = db.prepare(sql)) }
    return s
  }
}
