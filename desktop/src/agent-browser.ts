// The agents' own browser window on this computer. It is not the person's browser: it has a session of its own that is kept
// only in memory, so it knows none of their logins, and it forgets everything when the app ends or the door is closed. It
// loads only pages out on the internet (browser-rules.ts), saves no file, and is given nothing a site may ask a computer for.
// What a page says is read by an agent as text; none of it is trusted here.
import { app, BrowserWindow, session, type Session, type WebContents } from 'electron'
import { lookup as dnsLookup } from 'node:dns/promises'
import { line, needsNoNetwork, partOf, whyNotLoaded, type Lookup } from './browser-rules.ts'
import { No, type DoorAnswer } from './doors.ts'

const TEXT = 20_000, MAX_LINKS = 80, MAX_FIELDS = 40, LOAD_MS = 30_000, SETTLE_MS = 600, MAX_PICTURE = 1_000_000, NAMES_MS = 60_000
type Link = { text: string; to: string }
type Field = { name: string; type: string; value: string }
type Seen = { url: string; title: string; text: string; links: Link[]; fields: Field[]; buttons: string[] }

/** Read in a world of its own inside the page, where the page's scripts can't change what these words mean. */
const WORLD = 4242
const FIND = `
  const seen = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
  const said = (el) => (el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('placeholder') || el.getAttribute('name') || el.getAttribute('title') || el.innerText || el.value || '').trim().slice(0, 200)
  const fields = () => [...document.querySelectorAll('input, textarea, select')].filter((el) => !['hidden', 'submit', 'button', 'file', 'image', 'reset', 'checkbox', 'radio'].includes((el.getAttribute('type') || '').toLowerCase()) && !el.disabled && !el.readOnly && seen(el))
  const buttons = () => [...document.querySelectorAll('button, input[type=submit], input[type=button], [role=button]')].filter((el) => !el.disabled && seen(el))
  const press = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().slice(0, 200)
`
const LOOK = `(() => { ${FIND}
  return {
    url: location.href, title: document.title, text: document.body ? document.body.innerText : '',
    links: [...document.querySelectorAll('a[href]')].filter(seen).map((a) => ({ text: (a.innerText || a.getAttribute('aria-label') || a.getAttribute('title') || '').trim().slice(0, 200), to: a.href })).filter((l) => /^https?:/i.test(l.to)).slice(0, ${MAX_LINKS * 3}),
    fields: fields().slice(0, ${MAX_FIELDS}).map((el) => ({ name: said(el), type: el.tagName === 'INPUT' ? (el.getAttribute('type') || 'text').toLowerCase() : el.tagName.toLowerCase(), value: el.type === 'password' ? '' : String(el.value || '').slice(0, 200) })),
    buttons: buttons().slice(0, ${MAX_FIELDS}).map(press),
  } })()`
const act = (what: 'type' | 'press', n: number, text: string, enter: boolean) => `(() => { ${FIND}
  const n = ${n}, el = (${what === 'type' ? 'fields' : 'buttons'}())[n - 1]
  if (!el) return { gone: true }
  const name = ${what === 'type' ? 'said(el)' : 'press(el)'}
  return { name, go() {
    if (${what === 'press'}) { el.click(); return }
    el.focus()
    if (el.tagName === 'SELECT') { const o = [...el.options].find((x) => x.text.trim() === ${JSON.stringify(text)} || x.value === ${JSON.stringify(text)}); if (!o) return 'no such choice'; el.value = o.value }
    else { const set = Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(text)}) }
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
    if (${enter}) { if (el.form) el.form.requestSubmit(); else for (const t of ['keydown', 'keypress', 'keyup']) el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })) }
  } } })()`

const json = (v: unknown): DoorAnswer => ({ ok: true, type: 'application/json', body: Buffer.from(JSON.stringify(v)).toString('base64') })
const str = (v: unknown, name: string, max: number): string => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new No(400, `${name} is a text of up to ${max} characters`); return v }
const num = (v: unknown, name: string): number => { const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v; if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > 1000) throw new No(400, `${name} is the number of one, as the page was shown to you`); return n }
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** which tools do more than look */
const CHANGES = new Set(['type', 'press'])
export const browserChanges = (tool: string): boolean => CHANGES.has(tool) || !['open_page', 'read_more', 'follow_link', 'back', 'picture'].includes(tool)
/** One line for the person about a call. */
export function browserWhat(tool: string, a: Record<string, unknown>): string {
  const t = (v: unknown) => line(v, 120)
  return tool === 'open_page' ? t(a.url) : tool === 'follow_link' ? `link ${t(String(a.number ?? ''))}` : tool === 'type' ? `“${t(a.text)}” into “${t(a.named)}” on ${t(a.page)}` : tool === 'press' ? `“${t(a.named)}” on ${t(a.page)}` : ''
}

export class AgentBrowser {
  private win: BrowserWindow | null = null
  private ses: Session | null = null
  private last: Seen | null = null
  private readonly names = new Map<string, { until: number; why: string | null }>()
  private readonly lookup: Lookup
  private readonly o: { icon?: string; show: boolean; changed?(): void }
  /** `lookup`: only tests give another one */
  constructor(o: { icon?: string; show?: boolean; changed?(): void; lookup?: Lookup } = {}) {
    this.o = { show: true, ...o }
    app.on('before-quit', () => { this.quitting = true })
    this.lookup = o.lookup ?? (async (host) => (await dnsLookup(host, { all: true })).map((a) => a.address))
  }
  private async whyNot(url: string): Promise<string | null> {
    let host = ''
    try { host = new URL(url).host } catch { /* said below */ }
    const had = this.names.get(host)
    if (had && had.until > Date.now() && /^(https?|wss?):/i.test(url) && !/@/.test(url.split('/')[2] ?? '')) return had.why
    const why = await whyNotLoaded(url, this.lookup)
    if (host) { if (this.names.size > 2000) this.names.clear(); this.names.set(host, { until: Date.now() + NAMES_MS, why }) }
    return why
  }
  private window(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    // a name without "persist:" is kept in memory only; a new one each time, so nothing is left from before
    const ses = this.ses = session.fromPartition(`agents-${Date.now()}-${Math.random().toString(36).slice(2)}`, { cache: false })
    ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|evoflock[\w-]*)\/\S+/gi, ''))
    ses.setPermissionRequestHandler((_w, _what, done) => done(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    ses.on('will-download', (e) => e.preventDefault())
    ses.setSpellCheckerEnabled(false)
    // every request of a page, also what it loads by itself and where it is sent on to
    ses.webRequest.onBeforeRequest((d, done) => {
      if (needsNoNetwork(d.url) || d.url.startsWith('devtools:')) return done({})
      void this.whyNot(d.url).then((why) => done({ cancel: why !== null }), () => done({ cancel: true }))
    })
    const w = this.win = new BrowserWindow({
      width: 1280, height: 900, show: false, title: 'The agents’ browser', autoHideMenuBar: true, ...(this.o.icon ? { icon: this.o.icon } : {}),
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false, navigateOnDragDrop: false },
    })
    const wc = w.webContents
    // a new window is the same page in this one
    wc.setWindowOpenHandler(({ url }) => { void this.whyNot(url).then((why) => { if (why === null && !w.isDestroyed()) void wc.loadURL(url).catch(() => {}) }); return { action: 'deny' } })
    wc.on('will-navigate', (e, url) => { if (!/^https?:/i.test(url)) e.preventDefault() })
    wc.on('will-attach-webview', (e) => e.preventDefault())
    wc.on('page-title-updated', (e) => e.preventDefault())
    wc.on('login', (e) => e.preventDefault())
    wc.on('select-bluetooth-device', (e, _l, done) => { e.preventDefault(); done('') })
    // the person may close it: it is only put away, and what is in it stays for the agents
    w.on('close', (e) => { if (this.win === w && !this.ending && !this.quitting) { e.preventDefault(); w.hide() } })
    w.on('closed', () => { if (this.win === w) this.win = null })
    return w
  }
  private ending = false
  /** the app is ending: the window must not keep it from that */
  private quitting = false
  /** Closes the window and forgets everything that was in it. */
  async end(): Promise<void> {
    const w = this.win, ses = this.ses
    this.win = null; this.ses = null; this.last = null; this.names.clear()
    this.ending = true
    try { if (w && !w.isDestroyed()) w.destroy() } finally { this.ending = false }
    if (ses) await Promise.all([ses.clearStorageData(), ses.clearCache(), ses.clearAuthCache()]).catch(() => {})
  }
  get open(): boolean { return !!this.win && !this.win.isDestroyed() }
  /** Brings the window in front of the person. False when no agent has used it yet. */
  show(): boolean { if (!this.open) return false; this.win!.show(); return true }

  private async settled(wc: WebContents, going: Promise<unknown> | null): Promise<void> {
    let failed: string | null = null
    const done = new Promise<void>((resolve) => {
      const stop = () => { wc.off('did-stop-loading', stop); resolve() }
      wc.on('did-stop-loading', stop)
      setTimeout(stop, LOAD_MS)
      if (going) going.then(stop, (err: Error & { code?: string }) => { if (err.code !== 'ERR_ABORTED') failed = err.code ?? 'it could not be loaded'; stop() })
      else setTimeout(() => { if (!wc.isLoading()) stop() }, 300)
    })
    await done
    if (failed) throw new No(502, failed === 'ERR_BLOCKED_BY_CLIENT' ? 'that is not opened here' : `the page could not be loaded (${String(failed).replace(/^ERR_/, '').toLowerCase().replace(/_/g, ' ')})`)
    await sleep(SETTLE_MS)
  }
  private async look(): Promise<Seen> {
    const wc = this.window().webContents
    let v: Record<string, unknown>
    try { v = await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: LOOK }]) as Record<string, unknown> } catch { throw new No(502, 'the page cannot be read') }
    const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((y) => typeof y === 'object' && y !== null) as Record<string, unknown>[] : [])
    const links: Link[] = []
    for (const l of list(v?.links)) { const to = line(l.to, 2000); if (to && !links.some((x) => x.to === to) && links.length < MAX_LINKS) links.push({ text: line(l.text, 120), to }) }
    this.last = {
      url: line(wc.getURL(), 2000), title: line(v?.title, 200), text: typeof v?.text === 'string' ? v.text.replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2_000_000) : '',
      links, fields: list(v?.fields).slice(0, MAX_FIELDS).map((f) => ({ name: line(f.name, 120), type: line(f.type, 20), value: line(f.value, 200) })), buttons: (Array.isArray(v?.buttons) ? v.buttons : []).slice(0, MAX_FIELDS).map((b) => line(b, 120)),
    }
    this.o.changed?.()
    return this.last
  }
  private shown(s: Seen, from = 0) {
    return { page: s.url, title: s.title, ...partOf(s.text, from, TEXT), ...(from === 0 ? {
      links: s.links.map((l, i) => ({ number: i + 1, text: l.text, to: l.to })),
      ...(s.fields.length ? { fields: s.fields.map((f, i) => ({ number: i + 1, named: f.name, kind: f.type, ...(f.value ? { holds: f.value } : {}) })) } : {}),
      ...(s.buttons.length ? { buttons: s.buttons.map((b, i) => ({ number: i + 1, named: b })) } : {}),
    } : {}) }
  }
  private async go(url: string): Promise<DoorAnswer> {
    const why = await this.whyNot(url)
    if (why) throw new No(403, why)
    const w = this.window()
    if (this.o.show && !w.isVisible()) w.showInactive()
    await this.settled(w.webContents, w.webContents.loadURL(url))
    return json(this.shown(await this.look()))
  }
  /** The page as it was shown, if it is still the one in the window. */
  private same(page: unknown): Seen {
    const s = this.last, now = this.open ? this.win!.webContents.getURL() : ''
    if (!s || !now) throw new No(409, 'no page is open; open_page opens one')
    if (typeof page !== 'string' || page !== s.url || now !== s.url) throw new No(409, 'the page in the window is not the one you name; look at it again with open_page')
    return s
  }

  async use(tool: string, a: Record<string, unknown>): Promise<DoorAnswer> {
    switch (tool) {
      case 'open_page': {
        let url = str(a.url, 'url', 2000).trim()
        if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`
        return this.go(url)
      }
      case 'read_more': {
        if (!this.last) throw new No(409, 'no page is open; open_page opens one')
        const from = typeof a.from === 'number' && Number.isSafeInteger(a.from) && a.from >= 0 ? a.from : 0
        return json(this.shown(from === 0 ? await this.look() : this.last, from))
      }
      case 'follow_link': {
        if (!this.last) throw new No(409, 'no page is open; open_page opens one')
        const l = this.last.links[num(a.number, 'number') - 1]
        if (!l) throw new No(404, 'the page has no link of that number')
        return this.go(l.to)
      }
      case 'back': {
        const h = this.open ? this.win!.webContents.navigationHistory : null
        if (!h?.canGoBack()) throw new No(409, 'there is no page before this one')
        h.goBack()
        await this.settled(this.win!.webContents, null)
        return json(this.shown(await this.look()))
      }
      case 'picture': {
        if (!this.open || !this.last) throw new No(409, 'no page is open; open_page opens one')
        const wc = this.win!.webContents
        let img = await wc.capturePage().catch(() => null)
        // right after a page was opened the window has not drawn it yet
        for (let i = 0; i < 10 && (!img || img.isEmpty()) && !wc.isDestroyed(); i++) { await new Promise((r) => setTimeout(r, 200)); img = await wc.capturePage().catch(() => null) }
        if (!img || img.isEmpty()) throw new No(503, 'the window is put away, so there is no picture of it right now')
        let out = img.toJPEG(80)
        for (let i = 0; i < 4 && out.length > MAX_PICTURE; i++) { const s = img.getSize(); img = img.resize({ width: Math.round(s.width * 0.7) }); out = img.toJPEG(70) }
        return { ok: true, type: 'image/jpeg', body: out.toString('base64') }
      }
      case 'type': case 'press': {
        const s = this.same(a.page), n = num(tool === 'type' ? a.field : a.button, tool === 'type' ? 'field' : 'button'), named = line(a.named, 200)
        const text = tool === 'type' ? (typeof a.text === 'string' && a.text.length <= 5000 ? a.text : (() => { throw new No(400, 'text is a text of up to 5000 characters') })()) : ''
        const known = tool === 'type' ? s.fields[n - 1]?.name : s.buttons[n - 1]
        // the person said yes to this one by its name: another one in its place is not pressed
        if (known === undefined || line(known, 200) !== named) throw new No(409, `the page has no ${tool === 'type' ? 'field' : 'button'} of that number and name; look at it again with open_page`)
        const wc = this.win!.webContents
        let r: unknown
        try {
          r = await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `(() => { const x = ${act(tool, n, text, a.enter === true)}; if (x.gone) return 'gone'; if (x.name.replace(/\\s+/g, ' ').trim().slice(0, 120) !== ${JSON.stringify(named.slice(0, 120))}) return 'other'; return x.go() || 'done' })()` }])
        } catch { throw new No(502, 'the page did not take it', true) }
        if (r === 'gone' || r === 'other') throw new No(409, 'the page has changed since you looked; look at it again with open_page')
        if (r !== 'done') throw new No(400, line(r, 100) || 'the page did not take it')
        if (tool === 'press' || a.enter === true) await this.settled(wc, null); else await sleep(200)
        return json(this.shown(await this.look()))
      }
      default: throw new No(404, `there is no tool ${JSON.stringify(tool.slice(0, 60))} for the browser window`)
    }
  }
}
