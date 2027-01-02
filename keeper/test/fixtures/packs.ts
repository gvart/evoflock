import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PackHost } from '../../src/shared-packages.ts'
import { VOICES } from '../../src/voices.ts'

const sums = VOICES.map((v) => ({ model: v.model, config: v.config }))
/** The checksums as they are, after a pretended voice changed them. */
export const trueVoices = () => VOICES.forEach((v, i) => Object.assign(v, sums[i]))
/** A pretended npm and pip: it does what the scripts say, with files from here. */
export function fakePacks(o: { on?: string } = {}) {
  const ran: string[] = [], debian = { version: '156.0.1-1~deb12u1' }, npm = { resolved: 'https://registry.npmjs.org/', extra: {} as Record<string, string>, fail: '' }, voice = { model: 'm'.repeat(5000), config: '{}' }, sum = (b: string) => createHash('sha256').update(b).digest('hex')
  // the pretended voice is the right one, until a test changes what comes
  for (const v of VOICES) Object.assign(v, { model: sum(voice.model), config: sum(voice.config) })
  const fetch: NonNullable<PackHost['fetch']> = async (dir, script) => {
    ran.push(script)
    const put = (p: string, b: string) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), b) }
    if (npm.fail) { put('said', npm.fail); throw new Error('failed') }
    if (script.includes('install chromium')) { put('browser/chromium/chromium', 'x'.repeat(2000)); put('browser/lib/libnss3.so', 'y'); put('need.txt', `chromium ${debian.version} ${'c'.repeat(64)}\nlibnss3 2:3.87.1-1+deb12u4 ${'d'.repeat(64)}\n`) } else if (script.includes('--package-lock-only')) {
      const deps = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies as Record<string, string>, one = (name: string, v: string) => ({ version: v === 'latest' ? '2.0.0' : v, resolved: `${npm.resolved}${name}/-/x.tgz`, integrity: 'sha512-abc', ...(name === 'built' ? { hasInstallScript: true } : {}) })
      put('package-lock.json', JSON.stringify({ packages: { '': {}, ...Object.fromEntries(Object.entries(deps).map(([n, v]) => [`node_modules/${n}`, one(n, v)])), 'node_modules/common': one('common', '1.0.0') } }))
    } else if (script.includes('npm ci')) for (const [p, x] of Object.entries((JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')) as any).packages)) { if (p) { put(`${p}/index.js`, `${p} ${(x as any).version} `.repeat(200)); put(`${p}/package.json`, '{}') } }
    else if (script.includes('voice/model.onnx')) { put('voice/model.onnx', voice.model); put('voice/model.onnx.json', voice.config) } else if (script.includes('/out/voice/site')) put('voice/site/piper_tts/voice.py', '# piper\n'.repeat(200))
    else if (script.includes('--dry-run')) put('report.json', JSON.stringify({ install: [...script.matchAll(/'([A-Za-z_-]+)(?:==([\d.]+))?'/g)].map((m) => ({ requested: true, metadata: { name: m[1], version: m[2] ?? '3.0' }, download_info: { url: `https://files.pythonhosted.org/${m[1]}-${o.on ?? 'x'}.whl`, archive_info: { hashes: { sha256: (o.on === 'arm' ? 'b' : 'a').repeat(64) } } } })) }))
    else put('site/numpy/__init__.py', '# numpy\n'.repeat(200))
    for (const [p, b] of Object.entries(npm.extra)) put(p, b)
  }
  return { fetch, ran, npm, debian, voice }
}
