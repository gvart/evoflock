import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, chownSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, relative } from 'node:path'
import { Refused } from './minds.ts'
import { fits, firstOf, LANGUAGES, PIPER, readVoice, urlsOf, voiceOf } from './voices.ts'

/** Packages from npm and PyPI that the whole home shares. An agent says what it needs; the home fetches that once, in a
 *  container where nobody lives, and every agent sees it read-only. So a program can use a package without having the internet,
 *  and nobody can change what another one uses.
 *
 *  What is asked for together is one set: a folder with these packages and all that they need. Its lock names each of them by
 *  its exact version and checksum, and is kept with the data of the home, so that the same set can be fetched again later, also
 *  for another processor. Nothing that comes with a package is run while it is fetched. Files that are the same in two sets are
 *  one file on the disk.
 *
 *  The browser is a set too: Chromium with its libraries and fonts, from Debian, whose signatures apt checks. An old browser is
 *  not safe, so this one is not held to its version: while it is used, the newest takes its place once a month.
 *
 *  A voice is one too (voices.ts): the program that speaks, from PyPI, and the voice itself from Hugging Face, by its checksum. */
export const KINDS = ['npm', 'python', 'browser', 'voice'] as const
export type PackKind = typeof KINDS[number]
export type Want = Partial<Record<PackKind, string[]>>
type Named = { name: string; version: string }
export type PackSet = { id: string; kind: PackKind; /** the processor and the program it is for, like linux-arm64 */ on: string; /** each way in which it was asked for */ wants: string[][]
  /** what was asked for, and how many came with it */ top: Named[]; more: number; bytes: number; /** those with a script for their installation, which was not run */ scripts: string[]; at: number; by: { creature: number; life: number; at: number }[]; /** since when nobody uses it */ free?: number }
export type PackReady = { kind: PackKind; id: string; top: Named[]; more: number; scripts: string[]; /** which one it is, and what whoever speaks with it has to know */ voice?: { id: string; name: string; language: string; speaker?: number; credit?: string } }
export type PackView = { sets: Omit<PackSet, 'wants' | 'on'>[]; bytes: number; busy: string[]; /** false: this computer has nothing to fetch them in */ can: boolean }
export type PackCommand =
  | { do: 'packages-look' | 'packages-fetch'; by: unknown; npm?: unknown; python?: unknown; browser?: unknown; /** a language or a voice */ voice?: unknown }
  | { do: 'packages-list' } | { do: 'packages-remove'; /** none: all that nobody uses */ id?: unknown }
export type PackAnswer = { /** what is here already */ ready?: PackReady[]; /** all that was asked for is here */ whole?: boolean; busy?: boolean; list?: PackView; removed?: number }

export type PackHost = {
  /** where the lists and locks are: with the data of the home, so that a backup has them */ dir: string
  /** where the packages are, for all to read; not in a backup, as they can be fetched again */ at: string
  now(): number
  /** how long a fetch is waited for; ms */ patient?: number
  /** like linux-arm64; another one gets files of its own */ on: string
  life(creature: number): number | null
  /** runs this shell script where nobody lives, with the internet and with `dir` as /out and nothing else of this computer; null: there is nothing for that here */
  fetch: ((dir: string, script: string) => Promise<void>) | null
}

const MOST = 20, DAY = 86_400_000, UNUSED_MS = 30 * DAY, MAX_BYTES = 3 * 1024 ** 3, SPARE = 4 * 1024 ** 3, MAX_FILES = 200_000
/** What came out only just now is passed over: a package that was taken over by somebody is mostly found in the first days. */
const YOUNG_MS = 3 * DAY
export const REGISTRY = { npm: 'https://registry.npmjs.org/', python: 'https://files.pythonhosted.org/' } as const
// a name, and a version or a range of them. No address, no folder, no other name for it
const NPM = /^((?:@[a-z0-9~][a-z0-9._~-]{0,100}\/)?[a-z0-9][a-z0-9._~-]{0,120})(?:@([\^~]?[0-9][0-9A-Za-z.+-]{0,60}|latest))?$/i
const PYTHON = /^([A-Za-z0-9](?:[A-Za-z0-9._-]{0,100}[A-Za-z0-9])?)(\[[A-Za-z0-9,_-]{1,100}\])?((?:==|>=|<=|~=|!=|<|>)[0-9][0-9A-Za-z.*+!-]{0,60}(?:,(?:==|>=|<=|~=|!=|<|>)[0-9][0-9A-Za-z.*+!-]{0,60}){0,3})?$/
/** What the person is told before they say yes, as it was measured in December 2026 for linux-x64: what comes over the line, and what it takes on the disk. */
export const BROWSER = { load: '160 MB', room: '440 MB' }
const BROWSER_MS = 30 * DAY
const plain = (n: string) => n.toLowerCase().replace(/[-_.]+/g, '-')

/** What was asked for, looked at and in order. */
export function readWant(v: { npm?: unknown; python?: unknown; browser?: unknown; voice?: unknown }): Want {
  if (v.voice !== undefined) {
    if (v.browser || [v.npm, v.python].some((l) => Array.isArray(l) && l.length)) throw new Refused(400, 'ask for the voice alone, and for packages in another call')
    return { voice: [readVoice(Array.isArray(v.voice) && v.voice.length === 1 ? v.voice[0] : v.voice)] }
  }
  const one = Array.isArray(v.browser) ? v.browser.length === 1 && v.browser[0] === 'chromium' : v.browser === true
  if (v.browser !== undefined && v.browser !== false && !one) throw new Refused(400, 'browser is true or left out')
  if (one && [v.npm, v.python].some((l) => Array.isArray(l) && l.length)) throw new Refused(400, 'ask for the browser alone, and for packages in another call')
  if (one) return { browser: ['chromium'] }
  const of = (kind: PackKind): string[] => {
    const l = v[kind]
    if (l === undefined || l === null) return []
    if (!Array.isArray(l) || l.length > MOST || !l.every((x) => typeof x === 'string')) throw new Refused(400, `${kind} must be a list of up to ${MOST} packages`)
    const out = [...new Set((l as string[]).map((x) => (kind === 'python' ? x.replace(/\s+/g, '') : x.trim())))].sort()
    for (const x of out) if (!(kind === 'npm' ? NPM : PYTHON).test(x)) throw new Refused(400, `${JSON.stringify(x.slice(0, 80))} is no package of ${kind === 'npm' ? 'npm, like sharp or sharp@0.33.5' : 'PyPI, like numpy or numpy==2.2.1'}. Only names and versions, no addresses`)
    if (new Set(out.map((x) => (kind === 'npm' ? NPM.exec(x)![1]! : plain(PYTHON.exec(x)![1]!)))).size !== out.length) throw new Refused(400, 'each package only once')
    return out
  }
  const npm = of('npm'), python = of('python')
  if (!npm.length && !python.length) throw new Refused(400, 'say which packages')
  return { ...(npm.length ? { npm } : {}), ...(python.length ? { python } : {}) }
}

type Lock = { packages?: Record<string, { version?: string; resolved?: string; integrity?: string; link?: boolean; inBundle?: boolean; hasInstallScript?: boolean; optional?: boolean }> }
const nameAt = (path: string) => path.slice(path.lastIndexOf('node_modules/') + 13)
/** Only what npm itself has, each with its checksum. */
export function checkNpmLock(text: string): Lock {
  const lock = JSON.parse(text) as Lock
  for (const [path, p] of Object.entries(lock.packages ?? {})) {
    if (path === '' || p.inBundle) continue
    if (p.link || !p.resolved?.startsWith(REGISTRY.npm)) throw new Refused(409, `${nameAt(path)} would come from another place than npm, so it was not fetched`)
    if (!/^sha(512|384|256|1)-/.test(p.integrity ?? '')) throw new Refused(409, `${nameAt(path)} has no checksum, so it was not fetched`)
  }
  return lock
}
type Report = { install?: { metadata?: { name?: string; version?: string }; requested?: boolean; download_info?: { url?: string; archive_info?: { hashes?: { sha256?: string } } } }[] }
/** Only finished packages of PyPI, each with its checksum: whatever would have to be built runs its own program for that. */
export function checkReport(text: string): { lines: string; top: Named[]; more: number } {
  const l = (JSON.parse(text) as Report).install ?? [], lines: string[] = [], top: Named[] = []
  for (const p of l) {
    const name = p.metadata?.name ?? '', version = p.metadata?.version ?? '', url = p.download_info?.url ?? '', sha = p.download_info?.archive_info?.hashes?.sha256 ?? ''
    if (!PYTHON.test(name) || !/^[0-9A-Za-z.+!-]{1,80}$/.test(version)) throw new Refused(409, 'PyPI answered with a name that can’t be read')
    if (!url.startsWith(REGISTRY.python) || !url.endsWith('.whl')) throw new Refused(409, `${name} would have to be built here or comes from another place than PyPI, so it was not fetched`)
    if (!/^[0-9a-f]{64}$/.test(sha)) throw new Refused(409, `${name} has no checksum, so it was not fetched`)
    lines.push(`${name}==${version} --hash=sha256:${sha}`)
    if (p.requested) top.push({ name, version })
  }
  return { lines: `${lines.join('\n')}\n`, top, more: l.length - top.length }
}

/** The packages of Debian that came, as the browser needs them here. */
export function checkDebs(text: string): { top: Named[]; more: number } {
  const l = text.trim().split('\n').map((x) => /^([a-z0-9][a-z0-9+.-]*) ([0-9A-Za-z.+:~-]+) [0-9a-f]{64}$/.exec(x)), it = l.find((m) => m?.[1] === 'chromium')
  if (!it || l.some((m) => !m)) throw new Refused(409, 'Debian answered with something that can’t be read, so the browser was not kept')
  return { top: [{ name: 'chromium', version: it[2]! }], more: l.length - 1 }
}
/** apt with folders of its own, as nobody: it compares with what the image has, takes what is missing, and checks who signed it. Unpacked, never installed: no script of theirs runs. */
const APT = 'apt-get -q -y -o Dir::State=/out/apt -o Dir::Cache=/out/apt -o Dir::State::status=/var/lib/dpkg/status -o Debug::NoLocking=1 -o APT::Install-Recommends=false'
const DEBS = `set -e
mkdir -p apt/lists/partial apt/archives/partial root browser/lib
${APT} update
${APT} --download-only install chromium fonts-noto-core fonts-noto-mono fonts-noto-color-emoji
for f in apt/archives/*.deb; do echo "$(dpkg-deb -f "$f" Package) $(dpkg-deb -f "$f" Version) $(sha256sum "$f" | cut -d' ' -f1)" >>need.txt; dpkg-deb -x "$f" root; rm "$f"; done
mv root/usr/lib/chromium browser/chromium
mv root/usr/share/fonts browser/fonts
for d in root/lib/*-linux-gnu* root/usr/lib/*-linux-gnu*; do if [ -d "$d" ]; then cp -a "$d/." browser/lib/; fi; done
rm -rf browser/lib/systemd root apt`

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
const NPM_FLAGS = `--ignore-scripts --no-audit --no-fund --omit=dev --registry=${REGISTRY.npm} --userconfig=/dev/null --cache=/tmp/npm-cache`
const PIP = 'pip3 --isolated --no-cache-dir --disable-pip-version-check install --index-url https://pypi.org/simple --only-binary=:all: --break-system-packages'

export function makePackages(h: PackHost) {
  const file = join(h.dir, 'list.json'), folder = (s: Pick<PackSet, 'kind' | 'id'>) => join(h.at, s.kind, s.id), lockOf = (id: string) => join(h.dir, `${id}.lock`)
  const read = (): PackSet[] => { try { return (JSON.parse(readFileSync(file, 'utf8')) as { sets: PackSet[] }).sets } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []; throw err } }
  const write = (sets: PackSet[]) => { mkdirSync(h.dir, { recursive: true, mode: 0o700 }); writeFileSync(`${file}.tmp`, JSON.stringify({ v: 1, sets })); renameSync(`${file}.tmp`, file) }
  const change = (f: (sets: PackSet[]) => PackSet[]) => write(f(read()))
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
  const here = (s: PackSet) => s.on === h.on && existsSync(folder(s))
  const find = (kind: PackKind, want: string[]) => { const l = read().filter((s) => s.kind === kind && s.wants.some((w) => same(w, want) || (kind === 'voice' && fits(w[0]!, want[0]!)))); return { ready: l.filter(here).sort((a, b) => b.at - a.at)[0], before: l[0] } }
  const old = (s: PackSet) => s.kind === 'browser' && h.now() - s.at > BROWSER_MS
  const seen = (s: PackSet): PackReady => ({ kind: s.kind, id: s.id, top: s.top, more: s.more, scripts: s.scripts, ...((v) => (v ? { voice: { id: v.id, name: v.name, language: LANGUAGES[v.lang], ...(v.speaker === undefined ? {} : { speaker: v.speaker }), ...(v.credit ? { credit: v.credit } : {}) } } : {}))(s.kind === 'voice' ? voiceOf(s.wants[0]![0]) : undefined) })
  function used(id: string, by: number): void {
    const life = h.life(by)
    if (life !== null) change((l) => l.map((s) => { const kind = l.find((x) => x.id === id)?.kind; if (s.kind === 'browser' && kind === 'browser' && s.id !== id) return { ...s, by: s.by.filter((b) => b.creature !== by) }; if (s.id !== id || s.on !== h.on) return s; const { free: _, ...rest } = s; return { ...rest, by: [...s.by.filter((b) => b.creature !== by || b.life !== life), { creature: by, life, at: h.now() }] } }))
  }

  /** What came: only folders, files and links that stay inside. It belongs to nobody who lives here, and nobody but root can change it. */
  function settle(dir: string): number {
    let bytes = 0, n = 0
    const own = process.getuid?.() === 0, walk = (at: string): void => {
      for (const e of readdirSync(at, { withFileTypes: true })) {
        const p = join(at, e.name), st = lstatSync(p)
        if (++n > MAX_FILES) throw new Refused(409, 'these packages have too many files')
        if (st.isSymbolicLink()) {
          const to = readlinkSync(p)
          if (to.startsWith('/') || relative(dir, normalize(join(dirname(p), to))).startsWith('..')) throw new Refused(409, 'a package has a link that leads out of it, so it was not kept')
          continue
        }
        if (st.isDirectory()) walk(p)
        else if (!st.isFile()) throw new Refused(409, 'a package has something in it that is no file')
        else bytes += st.size
      }
    }
    walk(dir)
    if (bytes > MAX_BYTES) throw new Refused(409, `together these packages have ${(bytes / 1024 ** 3).toFixed(1)} GB; up to 3 GB are shared`)
    if (own) execFileSync('chown', ['-hR', '0:0', dir], { stdio: 'ignore', timeout: 300_000 })
    execFileSync('chmod', ['-R', 'ug-s,a+rX,go-w', dir], { stdio: 'ignore', timeout: 300_000 })
    return bytes
  }
  /** Whatever another set has already is not kept twice. */
  function layer(dir: string): void {
    const pool = join(h.at, 'files')
    mkdirSync(pool, { recursive: true, mode: 0o700 })
    const walk = (at: string): void => {
      for (const e of readdirSync(at, { withFileTypes: true })) {
        const p = join(at, e.name)
        if (e.isDirectory()) { walk(p); continue }
        if (!e.isFile()) continue
        const st = lstatSync(p)
        if (st.size < 1024) continue
        const kept = join(pool, `${createHash('sha256').update(readFileSync(p)).digest('hex')}-${(st.mode & 0o777).toString(8)}`)
        try {
          if (!existsSync(kept)) linkSync(p, kept)
          else { linkSync(kept, `${p}.~`); renameSync(`${p}.~`, p) }
        } catch (err) { if (!['EMLINK', 'EPERM', 'EXDEV', 'ENOTSUP'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err /* then it is there twice */ }
      }
    }
    walk(dir)
  }
  const prune = () => { const pool = join(h.at, 'files'); if (existsSync(pool)) for (const f of readdirSync(pool)) if (lstatSync(join(pool, f)).nlink === 1) rmSync(join(pool, f)) }

  /** The versions that others here use already are taken again, so that the home has one of each where it can. */
  function exact(kind: PackKind, want: string[]): string[] {
    const top = new Map(read().filter((s) => s.kind === kind).sort((a, b) => a.at - b.at).flatMap((s) => s.top.map((t) => [kind === 'npm' ? t.name : plain(t.name), t.version] as const)))
    return want.map((w) => { const m = (kind === 'npm' ? NPM : PYTHON).exec(w)!, v = top.get(kind === 'npm' ? m[1]! : plain(m[1]!)); return (kind === 'npm' ? m[2] : m[3]) || !v ? w : kind === 'npm' ? `${w}@${v}` : `${w}==${v}` })
  }
  async function get(kind: PackKind, asked: string[]): Promise<string> {
    if (!h.fetch) throw new Refused(409, 'this home can’t fetch packages: it has nothing that keeps them apart from everything else')
    const { ready, before } = find(kind, asked), want = kind === 'voice' ? [before?.wants[0]![0] ?? firstOf(asked[0]!).id] : asked
    if (ready && !old(ready)) return ready.id
    mkdirSync(h.at, { recursive: true, mode: 0o755 }); try { chmodSync(h.at, 0o755) } catch { /* not ours to change */ }
    const disk = statfsSync(h.at)
    if (disk.bavail * disk.bsize < SPARE) throw new Refused(409, 'there is too little room left on this computer for packages')
    const tmp = join(h.at, `.new-${createHash('sha256').update(`${kind}${want.join(' ')}`).digest('hex').slice(0, 12)}`)
    rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { mode: 0o755 })
    const put = (name: string, text: string) => writeFileSync(join(tmp, name), text, { mode: 0o644 }), got = (name: string) => readFileSync(join(tmp, name), 'utf8')
    const run = async (script: string) => {
      if (process.getuid?.() === 0) { chownSync(tmp, NOBODY, NOBODY); for (const f of readdirSync(tmp)) chownSync(join(tmp, f), NOBODY, NOBODY) }
      try { await h.fetch!(tmp, `cd /out && export HOME=/tmp && (${script}) >/out/said 2>&1`) } catch (err) {
        let said = ''
        try { said = got('said') } catch { /* it did not get that far */ }
        console.error('packages:', (err as Error).message, said.slice(-2000))
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new Refused(409, 'this home can’t fetch packages: it has no containers, which keep that apart from everything else')
        throw new Refused(409, why(said, kind))
      }
    }
    try {
      let lock: string, top: Named[], more: number, scripts: string[] = []
      if (kind === 'npm') {
        const names = want.map((w) => NPM.exec(w)![1]!)
        if (before) { const k = JSON.parse(readFileSync(lockOf(before.id), 'utf8')) as { manifest: string; lock: string }; put('package.json', k.manifest); put('package-lock.json', k.lock) } else {
          put('package.json', JSON.stringify({ name: 'shared', version: '1.0.0', private: true, dependencies: Object.fromEntries(exact(kind, want).map((w) => { const m = NPM.exec(w)!; return [m[1]!, m[2] ?? 'latest'] })) }))
          await run(`npm install --package-lock-only ${NPM_FLAGS} --before=${new Date(h.now() - YOUNG_MS).toISOString()}`)
        }
        const text = got('package-lock.json'), l = checkNpmLock(text).packages!
        lock = JSON.stringify({ manifest: got('package.json'), lock: text })
        await run(`npm ci ${NPM_FLAGS}`)
        const came = Object.entries(l).filter(([p]) => p !== '' && existsSync(join(tmp, p)))
        top = names.map((name) => ({ name, version: l[`node_modules/${name}`]?.version ?? '' })); more = came.length - names.length
        scripts = [...new Set(came.filter(([, p]) => p.hasInstallScript).map(([p]) => nameAt(p)))]
        if (!existsSync(join(tmp, 'node_modules'))) throw new Refused(409, 'npm brought nothing')
      } else if (kind === 'browser') {
        await run(DEBS)
        lock = got('need.txt'); ({ top, more } = checkDebs(lock))
        if (!existsSync(join(tmp, 'browser', 'chromium', 'chromium'))) throw new Refused(409, 'Debian brought no browser')
      } else if (kind === 'voice') {
        // two voices share one program
        const v = voiceOf(want[0])!, other = read().filter((s) => s.kind === 'voice' && s.on === h.on).sort((a, b) => b.at - a.at)[0], from = urlsOf(v)
        let lines = other ? (JSON.parse(readFileSync(lockOf(other.id), 'utf8')) as { lines: string }).lines : ''
        if (!lines) { await run(`${PIP} --dry-run --ignore-installed --report /out/report.json ${quote(PIPER)}`); lines = checkReport(got('report.json')).lines }
        put('need.txt', lines)
        await run(`mkdir -p voice && curl -fsSL --proto =https --proto-redir =https --retry 3 -o voice/model.onnx ${quote(from.model)} && curl -fsSL --proto =https --proto-redir =https --retry 3 -o voice/model.onnx.json ${quote(from.config)}`)
        for (const [name, sum] of [['model.onnx', v.model], ['model.onnx.json', v.config]] as const) if (createHash('sha256').update(readFileSync(join(tmp, 'voice', name))).digest('hex') !== sum) throw new Refused(409, 'what came is not the voice that was asked for, so it was not kept')
        await run(`${PIP} --no-deps --require-hashes --target /out/voice/site -r /out/need.txt`)
        lock = JSON.stringify({ voice: v.id, model: v.model, lines }); top = [{ name: v.name, version: `${LANGUAGES[v.lang]} voice` }]; more = lines.trim().split('\n').length
      } else {
        const again = before?.on === h.on, had = before ? readFileSync(lockOf(before.id), 'utf8') : ''
        if (again) lock = had
        else {
          // for another processor the same versions, as other files
          const l = before ? had.trim().split('\n').map((x) => x.split(' ')[0]!) : exact(kind, want)
          await run(`${PIP} --dry-run --ignore-installed --report /out/report.json ${l.map(quote).join(' ')}`)
          lock = checkReport(got('report.json')).lines
        }
        const all = lock.trim().split('\n').map((x) => { const [name, version] = x.split(' ')[0]!.split('=='); return { name: name!, version: version! } }), asked = new Set(want.map((w) => plain(PYTHON.exec(w)![1]!)))
        top = all.filter((x) => asked.has(plain(x.name))); more = all.length - top.length
        put('need.txt', lock)
        await run(`${PIP} --no-deps --require-hashes --target /out/site -r /out/need.txt`)
      }
      const id = createHash('sha256').update(`${kind}\n${h.on}\n${lock}`).digest('hex').slice(0, 16), part = { npm: 'node_modules', python: 'site', browser: 'browser', voice: 'voice' }[kind], to = join(h.at, kind, id)
      if (!existsSync(to)) {
        const made = join(tmp, 'set')
        mkdirSync(made)
        renameSync(join(tmp, part), join(made, part))
        const bytes = settle(made)
        layer(made)
        mkdirSync(join(h.at, kind), { recursive: true, mode: 0o755 }); try { chmodSync(join(h.at, kind), 0o755) } catch { /* not ours to change */ }
        mkdirSync(h.dir, { recursive: true, mode: 0o700 }); writeFileSync(lockOf(id), lock, { mode: 0o600 })
        renameSync(made, to); chmodSync(to, 0o755)
        change((l) => [...l.filter((s) => s.id !== id && !(before && s.id === before.id && !here(s))), { id, kind, on: h.on, wants: before ? before.wants : [want], top, more, bytes, scripts, at: h.now(), by: kind === 'browser' ? [] : before?.by ?? [] }])
      } else if (kind === 'browser') change((l) => l.map((s) => (s.id === id ? { ...s, at: h.now() } : s))) // there is no newer one yet
      else change((l) => l.map((s) => (s.id === id && !s.wants.some((w) => same(w, want)) ? { ...s, wants: [...s.wants, want] } : s)))
      return id
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }

  // one after another: two at once would fetch the same twice
  const going = new Map<string, Promise<string>>(), failed = new Map<string, { said: Error; at: number }>()
  let line: Promise<unknown> = Promise.resolve()
  const keyOf = (kind: PackKind, want: string[]) => `${kind} ${want.join(' ')}`
  /** Under which names it is fetched: a voice is asked for by its language, and comes by its name. */
  const keysOf = (kind: PackKind, want: string[], of: Map<string, unknown>) => (kind === 'voice' ? [...of.keys()].filter((x) => x.startsWith('voice ') && (x.slice(6) === want[0] || fits(x.slice(6), want[0]!))) : of.has(keyOf(kind, want)) ? [keyOf(kind, want)] : [])
  function start(kind: PackKind, want: string[]): Promise<string> {
    const key = keyOf(kind, want), now = going.get(key)
    if (now) return now
    failed.delete(key)
    const p = line.then(() => get(kind, want))
    line = p.catch(() => {})
    going.set(key, p)
    p.catch((err: Error) => { failed.set(key, { said: err, at: h.now() }) }).finally(() => { going.delete(key) })
    return p
  }
  const each = (w: Want) => KINDS.flatMap((k) => (w[k] ? [[k, w[k]!] as const] : []))

  return {
    /** Those that are here for it, now noted as in use by whoever asks. */
    look(by: number, w: Want): PackAnswer {
      const l = each(w).map(([k, want]) => ({ k, want, s: find(k, want).ready }))
      for (const x of l) if (x.s) used(x.s.id, by)
      // it works on with the one that is here, and has the newer one the next time
      for (const x of l) if (x.s && old(x.s) && h.fetch && !(h.now() - (failed.get(keyOf(x.k, x.want))?.at ?? -Infinity) < DAY)) void start(x.k, x.want).catch(() => {})
      const bad = l.flatMap((x) => keysOf(x.k, x.want, failed).map((k) => failed.get(k))).find((f) => f && h.now() - f.at < 10 * 60_000), busy = l.some((x) => keysOf(x.k, x.want, going).length)
      if (bad && !busy && l.some((x) => !x.s)) { for (const x of l) for (const k of keysOf(x.k, x.want, failed)) failed.delete(k); throw bad.said }
      return { ready: l.flatMap((x) => (x.s ? [seen(x.s)] : [])), whole: l.every((x) => x.s), busy: busy && l.some((x) => !x.s) }
    },
    /** Fetches what is missing. */
    async fetch(by: number, w: Want): Promise<PackAnswer> {
      const ids = await Promise.all(each(w).map(([k, want]) => start(k, want)))
      for (const id of ids) used(id, by)
      return { ready: read().filter((s) => ids.includes(s.id) && here(s)).map(seen), whole: true }
    },
    list(): PackView {
      const sets = read().filter(here)
      let bytes = 0
      const pool = join(h.at, 'files'), size = new Map(sets.map((s) => [s.id, s.bytes]))
      // what lies on the disk, and not the sum of the sets: most of it is shared
      try { bytes = existsSync(pool) ? readdirSync(pool).reduce((n, f) => n + lstatSync(join(pool, f)).size, 0) : 0 } catch { /* it changes right now */ }
      return { sets: sets.map(({ wants: _w, on: _o, ...s }) => ({ ...s, by: s.by.filter((b) => h.life(b.creature) === b.life) })).sort((a, b) => b.at - a.at), bytes: bytes || [...size.values()].reduce((a, b) => a + b, 0), busy: [...going.keys()], can: h.fetch !== null }
    },
    /** Takes one away, or all that nobody uses. */
    remove(id?: unknown): number {
      if (id === undefined) this.tidy()
      const gone = read().filter((s) => (id === undefined ? s.free !== undefined : s.id === id))
      if (id !== undefined && !gone.length) throw new Refused(404, 'there is no such package')
      for (const s of gone) { rmSync(folder(s), { recursive: true, force: true }); rmSync(lockOf(s.id), { force: true }) }
      change((l) => l.filter((s) => !gone.some((g) => g.id === s.id)))
      prune()
      return gone.length
    },
    /** Once a day: whoever is gone uses nothing any more, and what nobody has used for a month goes. */
    tidy(): void {
      if (!existsSync(file)) return
      const now = h.now()
      change((l) => l.map((s) => { const by = s.by.filter((b) => h.life(b.creature) === b.life), { free, ...rest } = s; return { ...rest, by, ...(by.length ? {} : { free: free ?? now }) } }))
      for (const s of read()) if (s.free !== undefined && now - s.free > UNUSED_MS) this.remove(s.id)
    },
    async handle(c: PackCommand): Promise<PackAnswer> {
      if (c.do === 'packages-list') return { list: this.list() }
      if (c.do === 'packages-remove') return { removed: this.remove(c.id) }
      if (typeof c.by !== 'number' || h.life(c.by) === null) throw new Refused(409, 'nobody lives there')
      const w = readWant(c)
      if (c.do === 'packages-look') return this.look(c.by, w)
      // it can take minutes, and whoever asked looks again
      const by = c.by, done = this.fetch(by, w)
      done.catch(() => {})
      return Promise.race([done, new Promise<PackAnswer>((r) => { setTimeout(() => r({ ready: [], whole: false, busy: true }), h.patient ?? 10_000).unref() })])
    },
  }
}
const NOBODY = 65534

/** Why it did not work, from what npm or pip said, in words an agent can use. */
function why(said: string, kind: PackKind): string {
  if (kind === 'voice') return /No matching distribution/.test(said) ? 'the program that speaks does not exist for this computer' : 'The voice did not come. Try again later'
  const none = /404 Not Found - GET \S+\/([^\s/]+)|No matching distribution found for (\S+)|No matching version found for (\S+?)\.?(?:\s|$)|notarget (No matching version[^\n]*)/.exec(said)
  if (none) return kind === 'npm' ? `npm has no such package or version: ${decodeURIComponent((none[1] ?? none[3] ?? none[4] ?? '').slice(0, 120))}. What is younger than three days is passed over` : `PyPI has no finished package for this computer: ${(none[2] ?? '').slice(0, 120)}. What would have to be built here is not fetched`
  if (/ERESOLVE|ResolutionImpossible|conflicting dependencies/.test(said)) return 'these versions do not fit together'
  if (kind === 'browser' && /Could not resolve|Failed to fetch|Unable to (?:connect|locate)|Could not connect|Temporary failure/.test(said)) return 'Debian could not be reached. Try again later'
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|Temporary failure|Connection/.test(said)) return `${kind === 'npm' ? 'npm' : 'PyPI'} could not be reached. Try again later`
  if (kind === 'browser') return 'Debian did not bring the browser. Try again later'
  return `${kind === 'npm' ? 'npm' : 'PyPI'} did not bring them. Try other versions, or fewer at once`
}
