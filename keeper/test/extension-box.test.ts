import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boxArgs, Boxes, intact, LIMITS } from '../src/extension-box.ts'

const SERVER = join(import.meta.dirname, 'fixtures', 'box', 'server.js')
const sum = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
/** A folder with the program's file, and the program as its extension names it. */
function folder(t: { after(f: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'box-')), text = readFileSync(SERVER)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'server.js'), text)
  return { dir, program: { run: ['node', 'server.js'], files: { 'server.js': sum(text) } } }
}
/** In place of the runtime: the program itself, started in its folder, with what the runtime was told kept to look at. */
const standIn = (dir: string, seen: string[][]) => ({ runtime: 'podman', image: 'evoflock-agents', memoryLimit: true, spawn: (args: string[]) => { seen.push(args); return spawn(process.execPath, [join(dir, 'server.js')], { stdio: ['pipe', 'pipe', 'ignore'] }) } })

test('the box has no network, no capability, nobody’s account and a root it cannot write', () => {
  const a = boxArgs({ image: 'img', dir: '/etc/creature-connections/programs/tides/abc', run: ['node', 'server.js', '--quiet'], name: 'extension-box-1', memoryLimit: true })
  const has = (...w: string[]) => a.join(' ').includes(w.join(' '))
  assert.ok(has('--network', 'none')); assert.ok(has('--cap-drop=ALL')); assert.ok(has('--security-opt', 'no-new-privileges')); assert.ok(has('--user', '65534:65534'))
  assert.ok(has('--read-only')); assert.ok(a.includes('--read-only-tmpfs=false'), 'podman adds no writable place of its own'); assert.ok(has('--shm-size', '1m')); assert.ok(!boxArgs({ runtime: 'docker', image: 'img', dir: '/x', run: ['node', 'a.js'], name: 'n', memoryLimit: true }).includes('--read-only-tmpfs=false'), 'docker does not know the word and adds none'); assert.ok(has('--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=64m')); assert.ok(has('--pids-limit', '64')); assert.ok(has('--memory', '512m')); assert.ok(has('--rm'))
  assert.deepEqual(a.filter((x, i) => a[i - 1] === '-v'), ['/etc/creature-connections/programs/tides/abc:/extension:ro'], 'its own files to read, and nothing else of this computer')
  assert.deepEqual(a.filter((x, i) => a[i - 1] === '-e').map((e) => e.split('=')[0]), ['HOME', 'NODE_DISABLE_COMPILE_CACHE', 'PYTHONDONTWRITEBYTECODE'], 'no secret is handed in')
  assert.deepEqual(a.slice(a.indexOf('img')), ['img', 'node', 'server.js', '--quiet'])
  assert.ok(!a.includes('--privileged') && !a.some((x) => x.startsWith('--env-file')))
  assert.throws(() => boxArgs({ image: 'img', dir: '/x', run: ['sh', '-c', 'curl'], name: 'n', memoryLimit: false }), /node or python3/)
})

test('only the files that were looked at are run: a changed, missing, linked or too large one is not', (t) => {
  const { dir, program } = folder(t)
  assert.equal(intact(dir, program.files), true)
  assert.equal(intact(dir, { ...program.files, 'other.js': sum('x') }), false, 'one is missing')
  assert.equal(intact(dir, {}), false)
  symlinkSync('/etc/hostname', join(dir, 'link.js'))
  assert.equal(intact(dir, { 'link.js': sum(readFileSync('/etc/hostname')) }), false, 'a link is no file of it')
  writeFileSync(join(dir, 'big.js'), Buffer.alloc(LIMITS.fileBytes + 1))
  assert.equal(intact(dir, { 'big.js': sum(Buffer.alloc(LIMITS.fileBytes + 1)) }), false)
  writeFileSync(join(dir, 'server.js'), 'process.exit(1)')
  assert.equal(intact(dir, program.files), false)
  assert.throws(() => new Boxes(standIn(dir, [])).use('tides', dir, program, 'tide_at', {}), /not the ones that were looked at/)
})

test('a program is spoken to as a tool server: its tools, one use, and what it asks of the home gets no answer', async (t) => {
  const { dir, program } = folder(t), seen: string[][] = [], boxes = new Boxes(standIn(dir, seen))
  t.after(() => boxes.end())
  assert.deepEqual(await boxes.tools('tides', dir, program), [{ name: 'tide_at', reads: true }, { name: 'set_harbour', reads: false }])
  const got = await boxes.use('tides', dir, program, 'tide_at', { day: '2026-12-31' }) as { content: { text: string }[] }
  assert.deepEqual(JSON.parse(got.content[0]!.text), { tides: [{ at: '2026-12-31', high: 3.2 }] })
  assert.equal(seen.length, 1, 'one box for both'); assert.equal(boxes.count, 1)
  assert.ok(seen[0]!.includes('none') && seen[0]!.includes(`${dir}:/extension:ro`))
  await assert.rejects(boxes.use('tides', dir, program, 'nothing', {}), /the program refused: no tool nothing/)
  // removed: its box ends, and the next asking would start a new one
  boxes.end('tides'); assert.equal(boxes.count, 0)
  await boxes.tools('tides', dir, program); assert.equal(seen.length, 2)
})

test('a program that floods or falls silent is ended, and the asking fails in words', async (t) => {
  const { dir, program } = folder(t), boxes = new Boxes(standIn(dir, []))
  t.after(() => boxes.end())
  await assert.rejects(boxes.use('tides', dir, program, 'flood', {}), /said more than is listened to/)
  assert.equal(boxes.count, 0)
  const quick = Object.assign({}, LIMITS); Object.assign(LIMITS, { callMs: 200 })
  t.after(() => Object.assign(LIMITS, quick))
  await assert.rejects(boxes.use('tides', dir, program, 'sleep', {}), /did not answer in time/)
})

test('a program that answers and then never stops talking is ended, though every line of it could be read', async (t) => {
  const { dir, program } = folder(t), kids: ReturnType<typeof spawn>[] = [], runs = standIn(dir, [])
  const boxes = new Boxes({ ...runs, spawn: (args: string[]) => { const p = runs.spawn(args); kids.push(p); return p } })
  t.after(() => { boxes.end(); kids.forEach((k) => k.kill('SIGKILL')) })
  assert.deepEqual((await boxes.use('tides', dir, program, 'talk', {}) as { content: unknown }).content, [{ type: 'text', text: 'answered' }])
  for (let i = 0; i < 100 && boxes.count; i++) await new Promise((r) => setTimeout(r, 50))
  assert.equal(boxes.count, 0, 'it is ended by what it said, not by its five minutes of rest')
  // what the home reads of it from then on is nothing
  const before = process.cpuUsage(); await new Promise((r) => setTimeout(r, 600)); const used = process.cpuUsage(before)
  assert.ok((used.user + used.system) / 1000 < 300, `the home used ${Math.round((used.user + used.system) / 1000)} ms of its processor in 600 ms after that`)
  // an honest one is started again at its next use, and many questions in a row are answered as before
  for (let i = 0; i < 30; i++) assert.ok(await boxes.tools('tides', dir, program))
})

