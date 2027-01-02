// Brings this computer to another version of Evoflock: gets that release's installer from GitHub and runs it, as the one
// command does that a person would type. Started by the helper, as root, in a unit of its own (see main-helper.ts), so it
// lives on while the installer starts the services anew. Only what Node brings is used here: the files beside this one
// are replaced while it runs.
//
//   node main-upgrade.ts 0.12.0
import { execFile } from 'node:child_process'
import { chmodSync, closeSync, ftruncateSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = process.env.EVOFLOCK_REPO ?? 'gvart/evoflock'
const version = process.argv[2] ?? ''
const dir = process.env.KEEPER_DATA ?? '/var/lib/keeper'
const at = Number(process.env.UPGRADE_AT) || Date.now()

const boot = (() => { try { return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() } catch { return '' } })()

function say(state: 'running' | 'failed', error?: string) {
  const file = join(dir, 'upgrade.json'), tmp = `${file}.tmp`, text = JSON.stringify({ to: version, state, at, ...(boot ? { boot } : {}), ...(error ? { error } : {}) })
  try {
    writeFileSync(tmp, text, { mode: 0o644 })
    chmodSync(tmp, 0o644)
    renameSync(tmp, file)
  } catch {
    // no room for another file, which is often why it failed: the one that is there has room for these few words
    try { rmSync(tmp, { force: true }) } catch { /* it may stay */ }
    const f = openSync(file, 'r+')
    try { ftruncateSync(f, writeSync(f, text, 0)) } finally { closeSync(f) }
  }
}
/** The last lines that say something: what the installer printed when it stopped. Its very last one
 *  is for somebody at a terminal, who sees the lines above it and can type the command again. */
const lastWords = (out: string) => out.replace(/\x1b\[[\d;?]*[a-zA-Z]/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('That did not work. The lines above say why.')).slice(-4).join(' ').slice(-500)

if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) { console.error('usage: main-upgrade.ts <version such as 0.12.0>'); process.exit(2) }
let work = ''
const clean = () => { if (work) rmSync(work, { recursive: true, force: true }) }
try {
  say('running')
  work = mkdtempSync(join(tmpdir(), 'evoflock-upgrade-'))
  const away = () => { throw new Error('GitHub could not be reached from that computer.') }
  const r = await fetch(`https://raw.githubusercontent.com/${REPO}/v${version}/deploy/get.sh`, { signal: AbortSignal.timeout(60_000) }).catch(away)
  if (!r.ok) throw new Error(r.status === 404 ? `There is no Evoflock ${version} at GitHub.` : `GitHub answered ${r.status}.`)
  const script = join(work, 'get.sh')
  const text = await r.text().catch(away)
  // a network that wants a sign-in first answers with a page of its own
  if (!text.startsWith('#!')) throw new Error('What came from GitHub is not the installer. Does the network of that computer ask for a sign-in?')
  writeFileSync(script, text, { mode: 0o700 })
  await new Promise<void>((resolve, reject) => {
    execFile('/bin/bash', [script, '--version', `v${version}`], { timeout: 40 * 60_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, HOME: '/root', PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' } },
      (err, stdout, stderr) => { process.stdout.write(stdout); process.stderr.write(stderr); if (!err) resolve(); else reject(new Error(err.killed && !err.code ? 'The installer took longer than 40 minutes and was stopped.' : lastWords(`${stdout}\n${stderr}`) || 'The installer stopped and did not say why.')) })
  })
  // it runs that version now, which says more than a note here: the file is only for one that is running or failed
  rmSync(join(dir, 'upgrade.json'), { force: true })
} catch (err) {
  const m = (err as Error).message
  console.error('upgrade:', m)
  clean()
  say('failed', m)
  process.exitCode = 1
} finally { clean() }
