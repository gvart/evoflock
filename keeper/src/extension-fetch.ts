/** An extension from a repository at GitHub: its file is fetched at one commit, so what a person looked at is what is
 *  taken in, and a later push changes nothing here. Only api.github.com and raw.githubusercontent.com are asked, without
 *  any sign-in: the repository must be public, and GitHub learns nothing of the home but that somebody asked. */
import { Refused } from './formats.ts'
import { readExtension, reach, type Extension, type Problem } from './extension.ts'

export const FILE = 'evoflock-extension.json'
export const LIMITS = { bytes: 256 * 1024, ms: 10_000 }
export type From = { owner: string; repo: string; /** the commit's full name */ commit: string; /** the folder of the file in the repository, '' for its top */ path: string }
/** What a person is shown before it is taken in. `problems`: why it can't be; then nothing else of it is told. */
export type Looked = { from: From; extension?: Extension; reach?: ReturnType<typeof reach>; about?: { id: string; name: string; version: string; maker: string; about: string | null }; problems: Problem[] }
/** One question to GitHub: the status and the text, cut at the limit. */
export type Ask = (address: string, accept: string) => Promise<{ status: number; text: string }>

const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9_])?$/, REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/, PART = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/
/** What a person typed or pasted as a place: "owner/name", "owner/name@v1.2", "owner/name@main#folder", or the address of the repository or of a folder in it at github.com. */
export function placeOf(typed: string): { owner: string; repo: string; ref: string | null; path: string } {
  const no = () => new Refused(400, 'a repository at GitHub, as owner/name or its address there')
  const t = typed.trim()
  if (!t || t.length > 400) throw no()
  let owner: string, repo: string, ref: string | null = null, path = ''
  if (/^https?:/i.test(t)) {
    let u: URL
    try { u = new URL(t) } catch { throw no() }
    if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port) throw no()
    const [o, r, kind, ...rest] = u.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (!o || !r || (kind !== undefined && kind !== 'tree' && kind !== 'blob')) throw no()
    owner = o; repo = r.replace(/\.git$/, '')
    // after /tree/ comes the branch and then the folder: a branch with "/" in its name must be typed as owner/name@branch
    if (kind) { ref = rest[0] ?? null; path = rest.slice(1).filter((p) => p !== FILE).join('/') }
  } else {
    const m = /^([^/@#\s]+)\/([^/@#\s]+)(?:@([^#\s]+))?(?:#(\S*))?$/.exec(t)
    if (!m) throw no()
    owner = m[1]!; repo = m[2]!; ref = m[3] ?? null; path = (m[4] ?? '').replace(/^\/+|\/+$/g, '')
  }
  if (!NAME.test(owner) || !NAME.test(repo) || repo === '.' || repo === '..') throw no()
  if (ref !== null && (!REF.test(ref) || ref.includes('..') || ref.includes('//'))) throw new Refused(400, 'the branch, tag or commit has letters that do not belong there')
  if (path && !path.split('/').every((p) => PART.test(p))) throw new Refused(400, 'the folder has letters that do not belong there')
  return { owner, repo, ref, path }
}

const asked: Ask = async (address, accept) => {
  const r = await fetch(address, { headers: { accept, 'user-agent': 'evoflock' }, redirect: 'error', signal: AbortSignal.timeout(LIMITS.ms) })
  const length = Number(r.headers.get('content-length'))
  if (length > LIMITS.bytes) { await r.body?.cancel(); return { status: 413, text: '' } }
  const parts: Uint8Array[] = []
  let size = 0
  if (r.body) for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) { size += b.length; if (size > LIMITS.bytes) { await r.body.cancel().catch(() => {}); return { status: 413, text: '' } } parts.push(b) }
  return { status: r.status, text: Buffer.concat(parts).toString('utf8') }
}

/** The extension at a place, looked at and checked, with what it reaches. Nothing is kept. `commit`: look at exactly this one, as when it is taken in after the person said yes. */
export async function lookAt(typed: string, o: { ask?: Ask; commit?: string } = {}): Promise<Looked> {
  const p = placeOf(typed), ask = o.ask ?? asked, at = `${p.owner}/${p.repo}`
  if (o.commit !== undefined && !/^[0-9a-f]{40}$/.test(o.commit)) throw new Refused(400, 'a commit by its full name')
  const failed = (says: string, status = 502) => new Refused(status, says)
  let commit = o.commit
  if (!commit) {
    const r = await ask(`https://api.github.com/repos/${at}/commits/${encodeURIComponent(p.ref ?? 'HEAD')}`, 'application/vnd.github.sha').catch(() => { throw failed('GitHub did not answer') })
    if (r.status === 404 || r.status === 422) throw failed(p.ref ? `${at} has no "${p.ref}", or it is not public` : `there is no public repository ${at}`, 404)
    if (r.status === 403 || r.status === 429) throw failed('GitHub answers no more questions from here for now. Try again in an hour', 429)
    if (r.status !== 200 || !/^[0-9a-f]{40}$/.test(r.text.trim())) throw failed('GitHub did not say which commit this is')
    commit = r.text.trim()
  }
  const from: From = { owner: p.owner, repo: p.repo, commit, path: p.path }
  const file = await ask(`https://raw.githubusercontent.com/${at}/${commit}/${p.path ? `${p.path}/` : ''}${FILE}`, 'text/plain, application/json').catch(() => { throw failed('GitHub did not answer') })
  if (file.status === 404) throw failed(`${at} has no ${FILE}${p.path ? ` in ${p.path}` : ' at its top'}`, 404)
  if (file.status === 413) return { from, problems: [{ at: '', says: `the file is larger than ${LIMITS.bytes / 1024} KB` }] }
  if (file.status !== 200) throw failed('GitHub did not give the file')
  const read = readExtension(file.text, 'repository')
  if ('problems' in read) return { from, problems: read.problems.slice(0, 50) }
  const e = read.extension
  return { from, extension: e, reach: reach(e), about: { id: e.id, name: e.name, version: e.version, maker: e.maker, about: e.about ?? null }, problems: [] }
}
