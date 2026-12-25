import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Doors, useDoor, whyNot, type DoorAnswer } from '../src/doors.ts'

const HOUSE = 'http://house.example:8080'
const WIN = process.platform === 'win32'
/** A home with a folder that is opened, and things around it that must stay closed. */
function laptop(change: boolean) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'home-'))), open = join(home, 'Documents', 'Blender'), bin = join(home, 'bin')
  mkdirSync(join(open, 'docs'), { recursive: true }); mkdirSync(bin); mkdirSync(join(home, '.ssh')); mkdirSync(join(open, '.git'))
  writeFileSync(join(open, 'docs', 'intro.md'), 'one\ntwo\nthree\n')
  writeFileSync(join(open, 'picture.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]))
  writeFileSync(join(open, '.git', 'config'), 'token = SECRET')
  writeFileSync(join(home, '.ssh', 'id_ed25519'), 'SECRET KEY')
  writeFileSync(join(home, 'Documents', 'taxes.txt'), 'SECRET taxes')
  const doors = new Doors(join(home, 'app', 'doors.json')), d = doors.open(HOUSE, open, change, 1)
  const trash = async (p: string) => { renameSync(p, join(bin, basename(p))) }
  const use = async (tool: string, inputs: object = {}, origin: string | null = HOUSE) => {
    const a = await useDoor(doors, origin, { id: 'x', door: d.id, tool, inputs }, { trash }, () => 2)
    assert.doesNotMatch(JSON.stringify(a), /SECRET/)
    assert.doesNotMatch(a.ok ? '' : a.error, new RegExp(home.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')), 'the full path stays on this computer')
    return a
  }
  const value = (a: DoorAnswer) => { assert.equal(a.ok, true, a.ok ? '' : a.error); return JSON.parse(Buffer.from((a as { body: string }).body, 'base64').toString()) }
  const no = (a: DoorAnswer, say: RegExp) => { assert.equal(a.ok, false); assert.match((a as { error: string }).error, say) }
  return { home, open, bin, doors, d, use, value, no }
}

test('no path leaves the folder: not by .., not from the top, not through a link, and nothing hidden is seen', async (t) => {
  const x = laptop(true)
  for (const path of ['../taxes.txt', 'docs/../../taxes.txt', '..', '/etc/passwd', join(x.home, 'Documents', 'taxes.txt'), '~/.ssh/id_ed25519', '.git/config', 'docs/.hidden', 'docs\\..\\..\\taxes.txt', 'a\u0000b', 'x:y'])
    for (const tool of ['read_file', 'get_file', 'delete']) x.no(await x.use(tool, { path }), /stay|leads out|no such file|nothing of that name|between the parts|cannot be the name/)
  x.no(await x.use('write_file', { path: '../new.txt', text: 'x' }), /stays below/)
  x.no(await x.use('move', { from: 'docs/intro.md', to: '../out.md' }), /stays below/)
  x.no(await x.use('list_folder', { path: '..' }), /stays below/)
  assert.deepEqual(x.value(await x.use('list_folder')).entries.map((e: { name: string }) => e.name), ['docs', 'picture.png'])
  if (WIN) return t.diagnostic('links are not tried on Windows')
  // links that lead out are not shown, not read, not written through and not followed by a search
  symlinkSync(join(x.home, 'Documents', 'taxes.txt'), join(x.open, 'link.txt'))
  symlinkSync(join(x.home, '.ssh'), join(x.open, 'keys'))
  symlinkSync(join(x.open, 'docs', 'intro.md'), join(x.open, 'same.md'))
  symlinkSync(join(x.open, '.git'), join(x.open, 'git'))
  assert.deepEqual(x.value(await x.use('list_folder')).entries.map((e: { name: string }) => e.name), ['docs', 'picture.png', 'same.md'])
  x.no(await x.use('read_file', { path: 'link.txt' }), /leads out/)
  x.no(await x.use('read_file', { path: 'keys/id_ed25519' }), /leads out/)
  x.no(await x.use('read_file', { path: 'git/config' }), /begin with a dot/)
  x.no(await x.use('write_file', { path: 'keys/authorized_keys', text: 'x' }), /leads out/)
  x.no(await x.use('write_file', { path: 'link.txt', text: 'x', replace: true }), /leads out/)
  x.no(await x.use('write_file', { path: 'same.md', text: 'x', replace: true }), /a link/)
  x.no(await x.use('delete', { path: 'same.md' }), /a link/)
  assert.equal(x.value(await x.use('read_file', { path: 'same.md' })).text, 'one\ntwo\nthree\n', 'a link that stays inside is read')
  assert.deepEqual(x.value(await x.use('find_files', { text: 'SECRET' })).found, [])
  assert.equal(readFileSync(join(x.home, 'Documents', 'taxes.txt'), 'utf8'), 'SECRET taxes')
  assert.equal(existsSync(join(x.home, '.ssh', 'authorized_keys')), false)
})

test('reading: a text in parts, a picture as it is, a search by name and by words', async () => {
  const x = laptop(false)
  writeFileSync(join(x.open, 'long.txt'), Array.from({ length: 1000 }, (_, i) => `line ${i + 1}`).join('\n'))
  const first = x.value(await x.use('read_file', { path: 'long.txt' }))
  assert.deepEqual([first.lines, first.more_from_line, first.text.split('\n').length], [1000, 401, 400])
  const last = x.value(await x.use('read_file', { path: 'long.txt', from_line: 801 }))
  assert.deepEqual([last.text.split('\n')[0], last.text.split('\n').at(-1), last.more_from_line], ['line 801', 'line 1000', undefined])
  x.no(await x.use('read_file', { path: 'picture.png' }), /not a text; get_file/)
  const pic = await x.use('get_file', { path: 'picture.png' })
  assert.deepEqual([pic.ok && pic.type, pic.ok && Buffer.from(pic.body, 'base64').length], ['image/png', 7])
  assert.deepEqual(x.value(await x.use('find_files', { name: 'INTRO' })).found, [{ path: 'docs/intro.md' }])
  assert.deepEqual(x.value(await x.use('find_files', { text: 'two', path: 'docs' })).found, [{ path: 'docs/intro.md', line: 2, shows: 'two' }])
  x.no(await x.use('find_files'), /give a part of a name/)
  x.no(await x.use('read_file', { path: 'docs' }), /that is a folder/)
  x.no(await x.use('format_disk'), /no tool/)
  // open for reading only: nothing is changed, whoever asks
  for (const [tool, a] of [['write_file', { path: 'a.txt', text: 'x' }], ['make_folder', { path: 'a' }], ['move', { from: 'docs', to: 'd' }], ['delete', { path: 'docs' }]] as const) x.no(await x.use(tool, a), /only open for reading/)
  assert.deepEqual(readdirSync(x.open).sort(), ['.git', 'docs', 'long.txt', 'picture.png'])
})

test('changing: nothing is lost, and nothing that the computer runs is written', async () => {
  const x = laptop(true)
  assert.deepEqual(x.value(await x.use('write_file', { path: 'notes/a/b.md', text: 'new' })), { written: 'notes/a/b.md', bytes: 3 })
  if (!WIN) assert.equal(readFileSync(join(x.open, 'notes', 'a', 'b.md'), 'utf8') && (await import('node:fs')).statSync(join(x.open, 'notes', 'a', 'b.md')).mode & 0o111, 0, 'a new file is never one that runs')
  x.no(await x.use('write_file', { path: 'docs/intro.md', text: 'x' }), /give replace/)
  assert.match(x.value(await x.use('write_file', { path: 'docs/intro.md', text: 'x', replace: true })).note, /in the bin/)
  assert.equal(readFileSync(join(x.bin, 'intro.md'), 'utf8'), 'one\ntwo\nthree\n')
  for (const path of ['run.sh', 'start.command', 'a.py', 'Tool.app', 'x.EXE', 'job.plist', 'go.desktop']) x.no(await x.use('write_file', { path, text: 'x' }), /never written from here/)
  for (const path of ['.zshrc', '.git/hooks/pre-commit', 'docs/.envrc']) x.no(await x.use('write_file', { path, text: 'x' }), /begin with a dot/)
  if (!WIN) {
    writeFileSync(join(x.open, 'build'), '#!/bin/sh\n'); chmodSync(join(x.open, 'build'), 0o755)
    x.no(await x.use('write_file', { path: 'build', text: 'rm -rf ~', replace: true }), /never written from here/)
    assert.equal(readFileSync(join(x.open, 'build'), 'utf8'), '#!/bin/sh\n')
  }
  x.no(await x.use('move', { from: 'notes/a/b.md', to: 'notes/a/b.sh' }), /never renamed into one/)
  x.no(await x.use('write_file', { path: 'Tool.app/Contents/MacOS/Tool', text: 'x' }), /never written from here/)
  x.no(await x.use('make_folder', { path: 'Tool.app' }), /nothing is made in or as/)
  x.no(await x.use('move', { from: 'notes', to: 'Notes.app' }), /never renamed into one/)
  x.no(await x.use('move', { from: 'notes/a/b.md', to: 'Tool.app/b.md' }), /never renamed into one/)
  x.no(await x.use('move', { from: 'notes/a/b.md', to: 'docs/intro.md' }), /never writes over/)
  x.no(await x.use('move', { from: 'notes', to: 'notes/a/n' }), /into itself/)
  x.no(await x.use('write_file', { path: 'big.txt', text: 'x'.repeat(1_000_001) }), /up to 1 MB/)
  x.no(await x.use('delete', { path: '' }), /not the folder itself/)
  assert.deepEqual(x.value(await x.use('move', { from: 'notes/a/b.md', to: 'kept/b.md' })), { moved: 'notes/a/b.md', to: 'kept/b.md' })
  assert.equal(x.value(await x.use('delete', { path: 'kept' })).deleted, 'kept')
  assert.ok(existsSync(join(x.bin, 'kept', 'b.md')))
  // what was done is kept for the person, the newest first
  assert.deepEqual(x.doors.used(HOUSE, 2).map((u) => [u.tool, u.what, u.ok, u.changed]), [['delete', 'kept', true, true], ['move', 'notes/a/b.md to kept/b.md', true, true]])
})

test('a door is for one house, stays closed after it was closed, and the list survives a new start', async () => {
  const x = laptop(true)
  x.no(await x.use('list_folder', {}, 'http://other.example'), /that door is closed/)
  x.no(await x.use('list_folder', {}, null), /that door is closed/)
  const again = new Doors(join(x.home, 'app', 'doors.json'))
  assert.equal(again.computer, x.doors.computer)
  assert.deepEqual(again.of(HOUSE).map((d) => [d.name, d.change, d.path]), [['Blender', true, x.open]])
  assert.throws(() => again.open(HOUSE, x.open, false, 3), /open already/)
  x.doors.close(x.d.id)
  x.no(await x.use('list_folder'), /that door is closed/)
  assert.deepEqual(new Doors(join(x.home, 'app', 'doors.json')).of(HOUSE), [])
  // a file that somebody changed by hand opens nothing
  writeFileSync(join(x.home, 'app', 'doors.json'), JSON.stringify({ computer: 'x', doors: [{ id: 'short', origin: HOUSE, path: '/', name: 'All', change: true, connection: null, openedAt: 1 }, 'x'] }))
  assert.deepEqual(new Doors(join(x.home, 'app', 'doors.json')).of(HOUSE), [])
})

test('some folders cannot be opened at all', () => {
  const x = laptop(false)
  mkdirSync(join(x.home, 'Library', 'Mail'), { recursive: true })
  assert.equal(whyNot(x.open, x.home), null)
  assert.match(whyNot(x.home, x.home)!, /whole home folder/)
  assert.match(whyNot(join(x.home, '..'), x.home)!, /whole home folder/)
  assert.match(whyNot(join(x.home, '.ssh'), x.home)!, /hidden folder/)
  assert.match(whyNot(join(x.open, '.git'), x.home)!, /hidden folder/)
  assert.match(whyNot(join(x.home, 'Library', 'Mail'), x.home)!, /settings and programs/)
  assert.match(whyNot(join(x.home, 'app'), x.home, [join(x.home, 'app')])!, /Evoflock keeps its own/)
  assert.match(whyNot(join(x.open, 'picture.png'), x.home)!, /not a folder/)
  assert.match(whyNot(join(x.home, 'nothing'), x.home)!, /can’t be read/)
  if (!WIN) { assert.match(whyNot('/', x.home)!, /whole home folder|top of the disk/); assert.match(whyNot('/etc', '/home/someone')!, /top of the disk|system/); assert.match(whyNot('/usr/lib', '/home/someone')!, /system/) }
})
