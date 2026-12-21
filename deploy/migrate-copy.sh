#!/usr/bin/env bash
# Dry run of the brain migration, on a copy. The original is never opened for writing.
#
#   deploy/migrate-copy.sh <brain.db>
#
# Copies the file into a temp folder, opens the copy with the engine's openBrainDb, and prints
# user_version and the row count of every Stage 1 table before and after, the integrity check,
# and whether backups/pre-migration-2.db was made. Exits 1 on any count mismatch or failed check.
set -euo pipefail

[[ $# -eq 1 && -f $1 ]] || { echo "usage: $0 <brain.db>" >&2; exit 2; }
src=$(realpath "$1")
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "$src" "$work/brain.db"
for ext in -wal -shm; do [[ -e $src$ext ]] && cp "$src$ext" "$work/brain.db$ext"; done

# shellcheck disable=SC2016  # the JS is meant to be single-quoted
node --disable-warning=ExperimentalWarning --input-type=module -e '
  import { DatabaseSync } from "node:sqlite"
  import fs from "node:fs"
  import path from "node:path"
  import { pathToFileURL } from "node:url"
  const [dir, dbModule] = process.argv.slice(1)
  const { openBrainDb } = await import(pathToFileURL(dbModule).href)
  const tables = ["wakes", "nodes", "links", "mood", "goals", "identity", "messages", "state"]
  const snapshot = (db) => ({
    version: db.prepare("PRAGMA user_version").get().user_version,
    counts: Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n])),
  })
  const raw = new DatabaseSync(path.join(dir, "brain.db"))
  const before = snapshot(raw)
  raw.close()
  const db = openBrainDb(dir, { now: () => 0 })
  const after = snapshot(db)
  const integrity = db.prepare("PRAGMA integrity_check").get().integrity_check
  db.close()
  const backup = fs.existsSync(path.join(dir, "backups", "pre-migration-2.db"))
  console.log(`user_version: ${before.version} -> ${after.version}`)
  let bad = false
  for (const t of tables) {
    const same = before.counts[t] === after.counts[t]
    if (!same) bad = true
    console.log(`${t.padEnd(9)} ${String(before.counts[t]).padStart(6)} -> ${String(after.counts[t]).padStart(6)}  ${same ? "same" : "MISMATCH"}`)
  }
  console.log(`integrity_check: ${integrity}`)
  console.log(`backups/pre-migration-2.db: ${backup ? "present" : "missing"}`)
  if (integrity !== "ok") bad = true
  if (before.version < 3 && !backup) bad = true
  if (after.version < 3) bad = true
  if (bad) { console.error("MIGRATION CHECK FAILED"); process.exit(1) }
  console.log("migration dry run ok")
' "$work" "$root/engine/src/db.ts"
