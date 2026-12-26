// Brings this computer to another version of Evoflock: gets that release's installer from GitHub and runs it, as the one
// command does that a person would type. Started by the helper, as root, in a unit of its own (see main-helper.ts), so it
// lives on while the installer starts the services anew. Only what Node brings is used here: the files beside this one
// are replaced while it runs.
//
//   node main-upgrade.ts 0.12.0
import { execFile } from 'node:child_process'
import { chmodSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = process.env.EVOFLOCK_REPO ?? 'gvart/evoflock'
const version = process.argv[2] ?? ''
const dir = process.env.KEEPER_DATA ?? '/var/lib/keeper'
const at = Number(process.env.UPGRADE_AT) || Date.now()

function say(state: 'running' | 'failed', error?: string) {
  const file = join(dir, 'upgrade.json'), tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify({ to: version, state, at, ...(error ? { error } : {}) }), { mode: 0o644 })
  chmodSync(tmp, 0o644)
  renameSync(tmp, file)
}
/** The last lines that say something: what the installer printed when it stopped. */
const lastWords = (out: string) => out.split('\n').map((l) => l.trim()).filter(Boolean).slice(-4).join(' ').slice(-500)

if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) { console.error('usage: main-upgrade.ts <version such as 0.12.0>'); process.exit(2) }
const work = mkdtempSync(join(tmpdir(), 'evoflock-upgrade-'))
try {
  say('running')
  const r = await fetch(`https://raw.githubusercontent.com/${REPO}/v${version}/deploy/get.sh`, { signal: AbortSignal.timeout(60_000) })
  if (!r.ok) throw new Error(r.status === 404 ? `There is no Evoflock ${version} at GitHub.` : `GitHub answered ${r.status}.`)
  const script = join(work, 'get.sh')
  writeFileSync(script, await r.text(), { mode: 0o700 })
  await new Promise<void>((resolve, reject) => {
    execFile('/bin/bash', [script, '--version', `v${version}`], { timeout: 40 * 60_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, HOME: '/root', PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' } },
      (err, stdout, stderr) => { process.stdout.write(stdout); process.stderr.write(stderr); if (err) reject(new Error(lastWords(`${stdout}\n${stderr}`) || err.message)); else resolve() })
  })
  // it runs that version now, which says more than a note here: the file is only for one that is running or failed
  rmSync(join(dir, 'upgrade.json'), { force: true })
} catch (err) {
  const m = (err as Error).message
  console.error('upgrade:', m)
  say('failed', /fetch failed|timeout|aborted/i.test(m) ? 'GitHub could not be reached from that computer.' : m)
  process.exitCode = 1
} finally { rmSync(work, { recursive: true, force: true }) }
