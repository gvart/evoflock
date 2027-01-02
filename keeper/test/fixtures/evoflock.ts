// A stand-in for evoflock.com, as far as the app asks it: codes, keys, one agent, uploads. Its own tests are in its repository.
import { createHash, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

/** A second one, by another maker. Its file says what it worked with. */
const OSLO = { name: 'Oslo', needs: { may: ['commands'], connections: ['github'] }, beliefs: [{ text: 'A job is done when it is checked.', strength: 0.9, valence: 0.1 }] }
export const FILE = { format: 'evoflock-genome', v: 1, name: 'Marlow', about: 'Reads maps.', made: Date.UTC(2026, 11, 20), day: 40, generation: 2, genes: { nature: { curious: 90, careful: 20, playful: 60, talkative: 40, restless: 70 }, beliefs: [{ text: 'A map is a promise.', strength: 0.9, valence: 0.2 }], skills: [{ text: 'I find the short way.', strength: 0.8, valence: 0.3 }] } }
type Upload = { gone?: boolean; genome: any; agent: string | null; story?: any; notes?: string }

export async function evoflock() {
  const file = JSON.stringify(FILE), oslo = JSON.stringify({ ...FILE, name: OSLO.name, needs: OSLO.needs, genes: { ...FILE.genes, beliefs: OSLO.beliefs } }), uploads: Upload[] = [], names: string[] = [], keys = new Map<string, string>(), houses: unknown[] = [], confirms: Record<string, unknown>[] = [], codes = new Map<string, { code: string; answer: 'yes' | 'no' | null; may: string }>(), may = new Map<string, string>(), forms: any[] = [], /** what its maker sees of an agent beside the short line */ changes = new Map<string, any>(), whole = new Map<string, any>()
  const how = { /** the account behind @ada-l, by the site's mark of it; null: from before the site said that */ account: null as string | null, away: false, /** the form of @bo/oslo's file: 2 is from a newer app */ form: 1, /** what goes wrong with a request, by its method and address: 'lost': it is done and its answer never comes; 'drop': it never comes here; a number: refused with that, in words for a browser */ trips: (_at: string): 'lost' | 'drop' | number | null => null, /** from before the app could publish */ unpublishing: false, /** somebody looks at a first agent before others see it */ waits: false, broken: false, shared: [{ name: 'Old Moss', slug: 'old-moss', latest: 2, downloads: 14, rating: { stars: 4.5, from: 2 } }] as { name: string; slug: string; latest: number; downloads: number; rating: { stars: number; from: number } | null }[], marlow: 2, asked: [] as string[], /** the ones by Evoflock itself: none, unless a test says so */ official: [] as string[], /** the house was removed on the site */ removed: false, /** a site from before it knew houses and tickets */ old: false, /** a site from before an example could show a picture, a sound or a film: it says yes and keeps none */ plain: false, /** the tasks it chooses for a benchmark, and how many times it did */ seed: '5eed0001', tries: 0, /** it signs a receipt for each version */ receipts: true, /** what a receipt says that is not so */ lie: {} as Record<string, unknown> }
  /** its official benchmarks; `sends`: another file than the one it signed; `signedAs`: the signature is for another name */
  const benches: { text: string; sends?: string; signedAs?: string }[] = []
  let n = 0
  // as src/receipts.ts of the site signs them
  const pair = generateKeyPairSync('ed25519'), canon = (v: Record<string, unknown>) => `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(v[k])}`).join(',')}}`
  const receipt = (r: { maker: string; agent: string; version: number; sha256: string; made: number; house: boolean }) => (how.receipts ? { house: r.house, receipt: sign(null, Buffer.from(`evoflock-receipt\n${canon({ ...r, ...how.lie })}`), pair.privateKey).toString('base64url') } : {})
  /** files that agents bring, by checksum, as the site keeps them; and an agent of another maker that brings some */
  const pieces = new Map<string, Buffer>()
  const sum = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
  let brings: { files: { path: string; size: number; sha256: string; run?: true }[]; version: number } | null = null
  const s = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const sent = Buffer.concat(chunks), raw = req.headers['content-type'] === 'application/octet-stream', body = chunks.length && !raw ? JSON.parse(sent.toString()) : null, u = new URL(req.url!, 'http://x'), at = `${req.method} ${u.pathname}`
    const json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
    const trip = how.trips(at)
    if (trip === 'drop') return void req.socket.destroy()
    if (trip === 'lost') res.writeHead = () => { req.socket.destroy(); return res }
    if (typeof trip === 'number') { res.writeHead(trip, { 'content-type': 'text/html' }); return res.end('<h1>A little slower, please.</h1>') }
    if (how.away) return json(500, null)
    if (at === 'POST /api/apps/start') { names.push(body.name); const secret = `secret-SENTINEL-${++n}`, code = `ABCD-EFG${'23456789'[n % 8]}`; codes.set(secret, { code, answer: null, may: how.unpublishing ? 'uploads' : body.may ?? 'uploads' }); return json(200, { secret, code, page: 'https://evil.example/', seconds: 600, every: 5 }) }
    if (at === 'POST /api/apps/token') {
      const c = codes.get(body.secret)
      if (!c) return json(200, { state: 'gone' })
      if (!c.answer) return json(200, { state: 'waiting' })
      codes.delete(body.secret)
      if (c.answer === 'no') return json(200, { state: 'no' })
      const token = `evo_SENTINEL_${randomUUID()}`; keys.set(token, 'vera-v'); may.set(token, c.may)
      return json(200, { state: 'yes', token, username: 'vera-v', ...(how.unpublishing ? {} : { may: c.may }) })
    }
    if (at === 'GET /api/latest') { how.asked.push(u.searchParams.get('of')!); return json(200, { agents: u.searchParams.get('of')!.split(',').map((x) => ({ at: x, latest: x === '@ada-l/marlow' ? how.marlow : 1, ...(how.account && x === '@ada-l/marlow' ? { account: how.account } : {}) })) }) }
    if (at === 'GET /api/agents') {
      how.asked.push(u.search)
      const all = [{ name: 'Marlow', maker: 'ada-l', ...(how.account ? { account: how.account } : {}), agent: 'marlow', tagline: 'Reads maps and finds the short way', official: how.official.includes('marlow'), licence: 'cc-by-4.0', rating: { stars: 4.5, from: 12 }, downloads: 31, likes: 4, tags: ['maps', 'travel'], look: { sign: 'explorer', shape: 'calm', second: null, glow: null }, colour: '#7FD0C2', latest: how.marlow, odd: 0 }, { name: OSLO.name, maker: 'bo', agent: 'oslo', official: how.official.includes('oslo'), tagline: 'Finishes what others begin', licence: 'cc0-1.0', rating: null, downloads: 1, likes: 0, tags: [], look: null, colour: '#F2A07B', latest: 1, odd: 2 }, { name: 'x', maker: '../evil', agent: 'x' }]
      const l = all.filter((a) => (u.searchParams.get('official') !== '1' || a.official) && (!u.searchParams.get('q') || a.tagline?.includes(u.searchParams.get('q')!)) && (!u.searchParams.get('tag') || (a.tags as string[] | undefined)?.includes(u.searchParams.get('tag')!)))
      return json(200, { total: l.length, more: false, page: 1, tags: ['maps', 'travel'], agents: l })
    }
    const osloNow = () => oslo.replace('"v":1', `"v":${how.form}`)
    if (u.pathname === '/api/agents/@bo/oslo') return json(200, { name: OSLO.name, maker: 'bo', official: how.official.includes('oslo'), tagline: 'Finishes what others begin', licence: 'cc0-1.0', rating: null, tags: [], look: null, colour: '#F2A07B', latest: 1, versions: [{ number: 1, made: FILE.made, notes: '', sha256: createHash('sha256').update(osloNow()).digest('hex'), bytes: osloNow().length }] })
    if (u.pathname === '/@bo/oslo/v/1/file') { res.writeHead(200); return res.end(osloNow()) }
    // as the site lists its official benchmarks: each file with its checksum, signed
    if (u.pathname === '/api/benchmarks') return json(200, { packs: benches.map((b) => { const v = JSON.parse(b.text), sha256 = createHash('sha256').update(b.text).digest('hex'); return { id: v.id, name: v.name, about: v.about, category: v.category, asks: 5, briefs: 0, bytes: b.text.length, sum: sha256.slice(0, 16), sha256, url: `${base}/benchmarks/${v.id}.bench`, sig: sign(null, Buffer.from(`evoflock-bench\n${canon({ category: v.category, id: b.signedAs ?? v.id, sha256 })}`), pair.privateKey).toString('base64url') } }) })
    const bench = benches.find((b) => u.pathname === `/benchmarks/${JSON.parse(b.text).id}.bench`)
    if (bench) { res.writeHead(200); return res.end(bench.sends ?? bench.text) }
    if (u.pathname === '/api/agents/@vera-v/old-moss') return json(200, { name: 'Old Moss', maker: 'vera-v', tagline: 'Old', licence: 'cc0-1.0', rating: null, tags: [], look: null, colour: '#F2A07B', latest: 2, versions: [2, 1].map((number) => ({ number, made: FILE.made, notes: '', sha256: createHash('sha256').update(`old moss ${number}`).digest('hex'), bytes: 10, ...receipt({ maker: 'vera-v', agent: 'old-moss', version: number, sha256: createHash('sha256').update(`old moss ${number}`).digest('hex'), made: FILE.made, house: true }) })) })
    if (brings && u.pathname.includes('@mara/filmer')) {
      const { files, version } = brings, text = JSON.stringify({ ...FILE, name: 'Filmer', files })
      if (u.pathname === '/api/agents/@mara/filmer') return json(200, { name: 'Filmer', maker: 'mara', official: false, tagline: 'Films tools', licence: 'cc0-1.0', rating: null, tags: [], look: null, colour: '#F2A07B', latest: version, versions: [{ number: version, made: FILE.made, notes: '', sha256: sum(text), ...receipt({ maker: 'mara', agent: 'filmer', version, sha256: sum(text), made: FILE.made, house: true }) }] })
      const n = /\/files\/(\d+)$/.exec(u.pathname)?.[1], p = n === undefined ? null : pieces.get(files[Number(n)]!.sha256)
      if (n !== undefined && (!p || u.searchParams.get('take') !== '1')) return json(404, null)
      res.writeHead(200); return res.end(p ? (how.broken ? Buffer.from(p.toString('hex').slice(0, p.length)) : p) : text)
    }
    if (u.pathname.startsWith('/api/agents/')) {
      if (u.pathname !== '/api/agents/@ada-l/marlow') return json(404, { error: 'There is no such agent.' })
      return json(200, { name: 'Marlow', maker: 'ada-l', ...(how.account ? { account: how.account } : {}), official: how.official.includes('marlow'), tagline: 'Reads maps and finds the short way', licence: 'cc-by-4.0', rating: { stars: 4.5, from: 12 }, tags: ['maps', 'travel'], downloads: 31, story: { about: 'Ask it before you book.\n\nWeak at timetables.', example: { job: 'Three days in Lisbon', answer: 'Day 1: the tram.\nDay 2: the river.', model: 'Qwen3.5 4B', changed: Date.UTC(2026, 11, 20, 12) } }, look: { sign: 'explorer', shape: 'calm', second: null, glow: null }, colour: '#7FD0C2', latest: how.marlow, versions: Array.from({ length: how.marlow }, (_, i) => how.marlow - i).map((number) => ({ number, made: FILE.made, notes: number === 2 ? 'Knows the sea too' : '', sha256: createHash('sha256').update(file).digest('hex'), bytes: file.length, ...receipt({ maker: 'ada-l', agent: 'marlow', version: number, sha256: createHash('sha256').update(file).digest('hex'), made: FILE.made, house: false }) })) })
    }
    if (/^\/@ada-l\/marlow\/v\/\d\/file$/.test(u.pathname)) { res.writeHead(200); return res.end(how.broken ? file.replace('promise', 'command') : file) }
    if (how.unpublishing && /^\/api\/(mine|uploads)\/./.test(u.pathname)) return json(404, null)
    const key = req.headers.authorization?.replace('Bearer ', '') ?? ''
    if (!keys.has(key)) return json(401, { error: 'This app is not signed in any more.' })
    if (at === 'GET /api/me') return json(200, { username: 'vera-v', agents: how.unpublishing ? how.shared : how.shared.map((a) => { const w = whole.get(a.slug) ?? {}; return { state: 'public', tagline: '', category: 'other', licence: 'cc0-1.0', likes: 0, week: w.week ?? 0, month: w.month ?? null, updated: 0, ...(w.state ? { state: w.state } : {}), ...a } }) })
    if (at === 'DELETE /api/apps/token') { keys.delete(key); return json(200, { ok: true }) }
    // as src/confirms.ts of the site: signed by a house it knows, and compared with what the maker measured (+12, from +7 to +17)
    if (at === 'POST /api/confirms' && !how.old) {
      const { key: k, sig, ...c } = body as Record<string, unknown>, words = `evoflock-confirm\n${canon({ by: 'vera-v', ...c })}`
      if (!houses.includes(k) || !verify(null, Buffer.from(words), createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: String(k) }, format: 'jwk' }), Buffer.from(String(sig), 'base64url'))) return json(400, { error: 'This result was not signed by a computer of your account.' })
      if (c.version !== how.marlow) return json(409, { error: 'There is a newer version of this agent. Take its benchmark again with that one.' })
      const fits = (c.low as number) <= 17 && (c.high as number) >= 7
      confirms.push(c); return json(200, { fits, confirmed: fits ? 1 : 0, differed: fits ? 0 : 1 })
    }
    // as src/tickets.ts of the site: it chooses the tasks and counts the try
    if (at === 'POST /api/tickets' && !how.old) {
      const words = Buffer.from(JSON.stringify({ u: 'vera-v', b: body.bench, s: how.seed, t: Date.now(), n: ++how.tries })).toString('base64url')
      return json(200, { ticket: `${words}.${sign(null, Buffer.from(`evoflock-ticket\n${words}`), pair.privateKey).toString('base64url')}`, seed: how.broken ? 'nope' : how.seed })
    }
    if (at === 'POST /api/house' && !how.old) {
      if (how.removed) return json(403, { error: 'This computer was removed from your account. Add it again in your settings on the site.' })
      if (!verify(null, Buffer.from('evoflock-house\nvera-v'), createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: String(body.key) }, format: 'jwk' }), Buffer.from(String(body.sig), 'base64url'))) return json(400, { error: 'This is not the key of the house that asks.' })
      houses.push(body.key); return json(200, { ok: true })
    }
    // as src/apps.ts of the site: leaving a file and publishing one need two different keys
    const mine = /^\/api\/mine\/([\w-]+)(\/off)?$/.exec(u.pathname), left = /^\/api\/uploads\/draft(\d+)(\/publish)?$/.exec(u.pathname), wrong = () => json(403, { error: 'This key is not for that.' })
    const view = (slug: string) => { const a = how.shared.find((x) => x.slug === slug); return a && { state: 'public', tagline: 'Knows what lasts', category: 'other', licence: 'cc0-1.0', likes: 1, week: 0, month: null, updated: FILE.made, text: '', example: null, tags: [], trend: { days: 7, week: 0, before: null, daily: null, place: null }, grades: [], benchmarks: [], versions: [{ number: a.latest, notes: '', made: FILE.made, sha256: 'x' }], ...whole.get(slug), ...a } }
    if (mine) {
      const a = view(mine[1]!)
      if (!a) return json(404, { error: 'There is no such agent of yours.' })
      if (req.method === 'PUT') { if (may.get(key) !== 'publish') return wrong(); whole.set(a.slug, { ...whole.get(a.slug), ...(mine[2] ? { state: body.off ? 'off' : 'public' } : body) }); if (!mine[2] && body.example) changes.set(a.slug, body), whole.set(a.slug, { ...whole.get(a.slug), example: { job: body.example.job, answer: body.example.answer, model: body.example.model, ...(how.plain ? {} : { ...(body.example.film ? { film: body.example.film } : {}), ...(body.example.picture ? { media: { kind: 'picture' } } : body.example.sound ? { media: { kind: 'sound' } } : {}) }) } }) }
      return json(200, view(a.slug))
    }
    if (left) {
      if (may.get(key) !== 'publish') return wrong()
      const d = uploads[Number(left[1]) - 1]
      if (!d || d.gone) return json(404, { error: 'This upload is not here any more. Upload the file again.' })
      const old = d.agent ? view(d.agent) : null, isPrivate = (x: { text: string }) => x.text.includes('/home/'), skills = d.genome.genes.skills ?? [], genome = { ...d.genome, genes: { ...d.genome.genes, skills: skills.filter((x: { text: string }) => !isPrivate(x)) } }, sha256 = createHash('sha256').update(JSON.stringify(genome)).digest('hex')
      if (req.method === 'DELETE') { d.gone = true; return json(200, { ok: true }) }
      if (!left[2]) return json(200, { id: `draft${left[1]}`, sha256, genome, out: skills.filter(isPrivate).map((x: { text: string }) => ({ gene: 'skills', why: 'folder', text: x.text })), agent: old && { slug: old.slug, name: old.name, latest: old.latest }, form: { name: genome.name, tagline: old?.tagline ?? '', category: old?.category ?? 'music', tags: '', licence: genome.licence ?? 'cc-by-4.0', parents: '', notes: '', about: '', job: '', answer: '', model: '' }, waits: how.waits && !old, page: false })
      if (body.read !== true || body.sha256 !== sha256) return json(409, { error: 'This is not the file that you read. Read it again first.' })
      if (body.form.licence !== genome.licence || body.form.name !== genome.name) return json(409, { error: 'The signature does not cover that.' })
      d.gone = true; forms.push(body.form)
      const slug = old?.slug ?? genome.name.toLowerCase().replace(/ /g, '-')
      if (old) how.shared.find((x) => x.slug === slug)!.latest++; else how.shared.push({ name: genome.name, slug, latest: 1, downloads: 0, rating: null })
      whole.set(slug, { ...whole.get(slug), state: how.waits && !old ? 'waits' : 'public', tagline: body.form.tagline, category: body.form.category, text: body.form.about, versions: [{ number: (old?.latest ?? 0) + 1, notes: body.form.notes, made: Date.now(), sha256 }, ...(old?.versions ?? [])] })
      return json(200, view(slug))
    }
    const put = /^\/api\/uploads\/draft(\d+)\/pieces\/([0-9a-f]{64})$/.exec(u.pathname)
    if (put && req.method === 'PUT') { if (!raw || sum(sent) !== put[2]) return json(400, { error: 'This is not the file it says it is.' }); pieces.set(put[2]!, sent); return json(200, { ok: true }) }
    if (at === 'POST /api/uploads') { if ((may.get(key) ?? 'uploads') !== 'uploads') return wrong(); uploads.push({ ...(body.genome ? body : { genome: body }), agent: u.searchParams.get('agent') }); const l = [...new Set(((body.genome ?? body).files ?? []).map((f: { sha256: string }) => f.sha256))] as string[]; return json(200, { review: `${base}/new/draft${uploads.length}`, ...(how.old ? {} : { missing: l.filter((x) => !pieces.has(x)) }) }) }
    json(404, { error: 'not found' })
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  return { base, pieces, /** what an app last sent as a change with an example */ changes, /** @mara/filmer is there, with these */ filmer(version: number, l: [string, string][]) { brings = { version, files: l.map(([path, b]) => { pieces.set(sum(b), Buffer.from(b)); return { path, size: Buffer.byteLength(b), sha256: sum(b), run: true as const } }) } }, uploads, forms, whole, may, names, keys, houses, confirms, how, benches, /** the public key its receipts are signed with */ key: (pair.publicKey.export({ format: 'jwk' }) as { x: string }).x,
    answer(code: string, answer: 'yes' | 'no') { const c = [...codes.values()].find((x) => x.code === code); if (!c) throw new Error('no such code'); c.answer = answer },
    close: async () => { s.closeAllConnections(); await new Promise((r) => s.close(r)) } }
}
