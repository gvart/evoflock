// What an agent does with a project at GitHub, done by a program, to try it with a real account: it clones, commits, pushes a
// branch of its own, is refused at the main branch and at a tag, and opens a pull request. First a house with a real relay:
//   RELAY=8092 npm run demo          press Connect GitHub there, choose a project, tick Moss
//   node test/fixtures/try-github.ts <its data, as the demo said> owner/project       (without one: the only project that was chosen)
import { execFile } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectionsFrom, gitEnv } from '../../../engine/src/connections.ts'

const [its0, wanted] = process.argv.slice(2)
if (!its0 || (wanted && !/^[\w-]+\/[\w.-]+$/.test(wanted))) throw new Error('say where its data is, and owner/project')
// the house gives it the address as it is inside its container; from here the relay is on this computer
const { url, token } = JSON.parse(readFileSync(join(its0, 'control', 'connect.json'), 'utf8')) as { url: string; token: string }, data = mkdtempSync(join(tmpdir(), 'try-moss-')), relay = new URL(url)
relay.hostname = '127.0.0.1'
mkdirSync(join(data, 'control')); writeFileSync(join(data, 'control', 'connect.json'), JSON.stringify({ url: relay.origin, token }), { mode: 0o600 })
process.on('exit', () => rmSync(data, { recursive: true, force: true }))
const its = connectionsFrom(data, 'Moss')!, list = await its.list(), c = list?.find((x) => x.git?.names.some((n) => n.toLowerCase() === wanted?.split('/')[0]!.toLowerCase())) ?? list?.find((x) => x.git)
if (!c) throw new Error('Moss has no GitHub yet: tick it on the page of the connection')
const use = async (tool: string, a: object) => { const r = await its.use(c.id, { method: 'POST', path: `/tools/${tool}`, body: Buffer.from(JSON.stringify(a)).toString('base64') }); return r.waits ? { waits: r.waits } : JSON.parse(Buffer.from(r.body, 'base64').toString()) }
const mine = await use('my_projects', {}) as { projects?: { name: string; you: string }[] }, project = wanted ?? (mine.projects?.length === 1 ? mine.projects[0]!.name : null)
if (!project) throw new Error(`say which project: ${mine.projects?.map((p) => p.name).join(', ') || 'none is chosen at GitHub'}`)
const dir = mkdtempSync(join(tmpdir(), 'try-github-')), at = join(dir, 'it'), branch = `evoflock-try-${Date.now().toString(36)}`
// nothing of the person's own git may help: no saved password, no key, no settings
const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null', GIT_ASKPASS: '/usr/bin/false', GIT_SSH_COMMAND: '/usr/bin/false', ...gitEnv(data) }
const git = (...a: string[]) => new Promise<{ ok: boolean; said: string }>((r) => execFile('git', a, { cwd: a[0] === 'clone' ? dir : at, env, timeout: 120_000 }, (err, out, said) => r({ ok: !err, said: `${out}${said}`.trim() })))
const say = (what: string, ok: boolean, more = '') => { console.log(`${ok ? 'ok ' : 'NOT'} ${what}${more ? `\n      ${more.replaceAll('\n', '\n      ')}` : ''}`); if (!ok) process.exitCode = 1 }
try {
  say('its projects', !!mine.projects?.length, mine.projects?.map((p) => `${p.name}: ${p.you}`).join('\n'))
  const cloned = await git('clone', '-q', `https://github.com/${project}`, 'it')
  say('clone', cloned.ok, cloned.said)
  if (!cloned.ok) throw new Error('nothing more can be tried')
  const main = (await git('branch', '--show-current')).said
  await git('switch', '-qc', branch); appendFileSync(join(at, 'evoflock-try.md'), `Written to try Evoflock, ${new Date().toISOString()}\n`)
  await git('add', '.'); const made = await git('commit', '-qm', 'Try Evoflock')
  say('commit, by', made.ok, (await git('log', '-1', '--format=%an, address %ae')).said.replace(/address .*/, (m) => (/\[bot\]@users\.noreply\.github\.com$/.test(m) ? 'with the address of the app Evoflock' : /@users\.noreply\.github\.com$/.test(m) ? 'with the address GitHub gives everybody, so in the person’s name' : 'with another address')))
  const pushed = await git('push', 'origin', branch); say(`push to ${branch}`, pushed.ok, pushed.said)
  const no = await git('push', 'origin', `HEAD:${main}`); say(`push to ${main} is refused`, !no.ok && /nobody but your person/i.test(no.said), no.said)
  await git('tag', branch); const tag = await git('push', 'origin', `refs/tags/${branch}`); say('push of a tag is refused', !tag.ok, tag.said)
  const pr = await use('open_pull_request', { project, branch, title: 'Try Evoflock', description: 'Made while trying Evoflock with a real account. It can be closed.', draft: true })
  say(pr.waits ? 'the pull request waits for a yes' : 'pull request', !!(pr.waits || pr.number), pr.link ?? pr.url ?? JSON.stringify(pr).slice(0, 300))
  if (pr.number) { const back = await use('read_pull_request', { project, number: pr.number }); say('read it again', back.number === pr.number, `state: ${back.state}, by ${back.by}`) }
  const file = readFileSync(join(data, 'control', 'git.config'), 'utf8'); say('no key of GitHub within reach of the agent', !/gh[usopr]_/.test(file + (await git('config', '--list')).said))
} finally { rmSync(dir, { recursive: true, force: true }) }
