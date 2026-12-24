import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createBrain } from './seed.ts'

const ENDLESS = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT i AS key, i AS value FROM n'
/** A brain that holds something bad. */
export function badBrain(dataDir: string, how: string): void {
  const brain = join(dataDir, 'brain.db')
  if (how === 'a pipe') return void execFileSync('mkfifo', [brain])
  if (how === 'a link') { writeFileSync(join(dataDir, '..', 'secret'), 'not its own'); return symlinkSync(join(dataDir, '..', 'secret'), brain) }
  if (how === 'a huge file') { writeFileSync(brain, ''); return truncateSync(brain, 257 * 1024 * 1024) }
  if (how === 'a loop') return loop(brain)
  const db = new DatabaseSync(brain)
  // read by its name and its wakes, this one never ends; 'a brain' is as it should be
  if (how === 'a view') db.exec(`CREATE VIEW state AS ${ENDLESS}; CREATE VIEW wakes AS ${ENDLESS}`)
  else db.exec("CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT); INSERT INTO state VALUES ('name', 'Moss')")
  // as it should be too, but a copy takes long enough that a pauser on a busy computer comes in time
  if (how === 'a long brain') db.exec('CREATE TABLE much (a TEXT); CREATE INDEX i ON much (a); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300000) INSERT INTO much SELECT i * 7919 % 300007 FROM n')
  db.close()
}

/** The ordinary table of wakes, and a small file: each of its pages leads 300 times to the next one, so to count it takes 300^13 steps. */
function loop(brain: string): void {
  const db = createBrain(brain, { wal: false }), size = 4096
  for (let i = 0; i < 13; i++) db.exec(`CREATE TABLE spare${i} (a); INSERT INTO spare${i} VALUES (1)`)
  const pages = (db.prepare("SELECT rootpage AS r FROM sqlite_schema WHERE name = 'wakes' OR name LIKE 'spare%' ORDER BY name = 'wakes' DESC").all() as { r: number }[]).map((x) => x.r)
  db.close()
  const b = readFileSync(brain)
  for (const [i, page] of pages.slice(0, -1).entries()) { // the last one stays as it is
    const at = (page - 1) * size, next = pages[i + 1]!, n = 300
    b.fill(0, at, at + size)
    b[at] = 5; b.writeUInt16BE(n, at + 3); b.writeUInt16BE(size - n * 6, at + 5); b.writeUInt32BE(next, at + 8)
    for (let k = 0; k < n; k++) { const cell = size - (k + 1) * 6; b.writeUInt16BE(cell, at + 12 + 2 * k); b.writeUInt32BE(next, at + cell); b[at + cell + 4] = 1 }
  }
  writeFileSync(brain, b)
}

/** Pauses the next process that does `op` on this brain, as the creature could. Returns what ends the waiting for it. */
export function pauser(op: string, brain: string): () => void {
  // the brackets keep it from finding itself
  const p = spawn('sh', ['-c', `until pkill -STOP -f "[${op[0]}]${op.slice(1)} ${brain}"; do :; done`], { stdio: 'ignore' })
  return () => { p.kill('SIGKILL') }
}

/** Another process that keeps the brain open, for `ms` if that is given. Returns what ends it. */
export async function holdOpen(brain: string, ms?: number): Promise<() => void> {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `const db = new (require('node:sqlite').DatabaseSync)(process.argv[1], { readOnly: true })
    db.prepare('SELECT count(*) FROM state').get(); console.log('open'); setTimeout(() => db.close(), ${ms ?? 600_000})`, brain], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((resolve) => p.stdout.once('data', resolve))
  return () => { p.kill('SIGKILL') }
}
