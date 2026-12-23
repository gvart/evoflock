import { execFileSync, spawn } from 'node:child_process'
import { symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MAX_BRAIN } from '../../src/brain-as.ts'

const ENDLESS = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT i AS key, i AS value FROM n'
/** A brain that holds something bad. */
export function badBrain(dataDir: string, how: string): void {
  const brain = join(dataDir, 'brain.db')
  if (how === 'a pipe') return void execFileSync('mkfifo', [brain])
  if (how === 'a link') { writeFileSync(join(dataDir, '..', 'secret'), 'not its own'); return symlinkSync(join(dataDir, '..', 'secret'), brain) }
  if (how === 'a huge file') { writeFileSync(brain, ''); return truncateSync(brain, MAX_BRAIN + 1) }
  const db = new DatabaseSync(brain)
  // read by its name and its wakes, this one never ends; 'a brain' is as it should be
  if (how === 'a view') db.exec(`CREATE VIEW state AS ${ENDLESS}; CREATE VIEW wakes AS ${ENDLESS}`)
  else db.exec("CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT); INSERT INTO state VALUES ('name', 'Moss')")
  db.close()
}

/** Pauses the next process that does `op` on this brain, as the creature could. Returns what ends the waiting for it. */
export function pauser(op: string, brain: string): () => void {
  // the brackets keep it from finding itself
  const p = spawn('sh', ['-c', `until pkill -STOP -f "[${op[0]}]${op.slice(1)} ${brain}"; do :; done`], { stdio: 'ignore' })
  return () => { p.kill('SIGKILL') }
}
