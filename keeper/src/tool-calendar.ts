import { randomBytes } from 'node:crypto'
import { Refused } from './formats.ts'
import { dayOf, escaped, eventsIn, momentIn, packedDay, packedTime, prop, readIcal, setProp, shownTime, typedTime, wallAt, writeIcal, type Comp, type Event } from './ical.ts'
import { answerOf, remembered, SIGN_AGAIN, sizeOf, Unsure, withSecret, type At, type Line, type Tool } from './tool-kit.ts'

/** A calendar on a server (CalDAV), and one that is only read, by its secret link. */
const DAY = 86_400_000
const MAX_READ = 20 * 1024 * 1024
const MAX_SPAN = 400 * DAY, SOON = 14 * DAY
type Tag = { name: string; /** what stands beside its name */ more: string; text: string; kids: Tag[] }

/** Just enough XML for what these servers answer. Names are without their prefix. */
export function readXml(s: string): Tag {
  const root: Tag = { name: '', more: '', text: '', kids: [] }, open = [root]
  const plain = (t: string) => t.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(lt|gt|amp|quot|apos));/gi, (_, d?: string, h?: string, w?: string) => (w ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[w.toLowerCase()]! : String.fromCodePoint(Math.min(0x10ffff, d ? Number(d) : parseInt(h!, 16)))))
  const re = /<!--[^]*?-->|<\?[^]*?\?>|<!\[CDATA\[([^]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/gi
  for (const m of s.matchAll(re)) {
    const now = open.at(-1)!
    if (m[1] !== undefined) now.text += m[1]
    else if (m[6] !== undefined) now.text += plain(m[6])
    else if (m[3] !== undefined) {
      if (m[2]) { if (open.length > 1) open.pop(); continue }
      if (open.length > 100) throw new Refused(502, 'it answered in a form that cannot be read')
      const t: Tag = { name: m[3].replace(/^.*:/, '').toLowerCase(), more: m[4]!, text: '', kids: [] }
      now.kids.push(t)
      if (!m[5]) open.push(t)
    }
  }
  return root
}
const find = (t: Tag | undefined, ...path: string[]): Tag | undefined => path.reduce<Tag | undefined>((x, n) => x?.kids.find((k) => k.name === n), t)
const all = (t: Tag | undefined, name: string): Tag[] => t?.kids.filter((k) => k.name === name) ?? []
/** What a server says of each thing, only what it found. */
function found(body: string): { href: string; props: Tag }[] {
  return all(find(readXml(body), 'multistatus'), 'response').flatMap((r) => {
    const good = all(r, 'propstat').filter((p) => / 2\d\d( |$)/.test(find(p, 'status')?.text ?? ' 200')).flatMap((p) => find(p, 'prop')?.kids ?? [])
    return [{ href: find(r, 'href')?.text.trim() ?? '', props: { name: 'prop', more: '', text: '', kids: good } }]
  })
}

// ---- the server
type Cal = { name: string; url: URL; writes: boolean }
type Got = { status: number; url: URL; body: string; etag: string | null }
/** The password goes to the server it was given for, and within iCloud, where each account lives on a server of its own. */
const near = (from: URL, to: URL) => (to.protocol === 'https:' || to.origin === from.origin) && (to.hostname === from.hostname || [from, to].every((u) => u.hostname.endsWith('.icloud.com')))
async function call(at: At, method: string, url: URL, more: { depth?: 0 | 1; body?: string; headers?: Record<string, string> } = {}): Promise<Got> {
  const { user } = at.values
  for (let i = 0; ; i++) {
    const r = await withSecret(at, (secret) => fetch(url, { method, redirect: 'manual', signal: at.signal, headers: { 'user-agent': 'connection', authorization: at.fresh ? `Bearer ${secret}` : `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`, ...(more.depth === undefined ? {} : { depth: String(more.depth) }), ...(more.body === undefined ? {} : { 'content-type': 'application/xml; charset=utf-8' }), ...more.headers }, ...(more.body === undefined ? {} : { body: more.body }) }))
    if (r.status >= 300 && r.status < 400) {
      await r.body?.cancel()
      const to = URL.parse(r.headers.get('location') ?? '', url)
      if (!to || i >= 4 || !near(url, to)) throw new Refused(502, 'the calendar server sends us to another address, and the password does not go there')
      url = to
      continue
    }
    const body = (await sizeOf(r, MAX_READ)).toString('utf8')
    if (r.status === 401) throw new Refused(401, at.fresh ? `Google does not accept the sign-in any more. ${SIGN_AGAIN}` : 'the calendar server does not accept the name or password')
    if (r.status === 403 && at.fresh && method === 'PROPFIND') throw new Refused(422, `Google does not let us into this calendar. ${SIGN_AGAIN}, and allow it there`)
    return { status: r.status, url, body, etag: r.headers.get('etag') }
  }
}
const ask = (at: At, url: URL, depth: 0 | 1, props: string) => call(at, 'PROPFIND', url, { depth, body: `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>` })
const ABOUT = '<d:resourcetype/><d:displayname/><d:current-user-privilege-set/><c:supported-calendar-component-set/>'
function calsIn(g: Got): Cal[] {
  return found(g.body).flatMap(({ href, props }) => {
    const url = URL.parse(href, g.url), sorts = find(props, 'supported-calendar-component-set'), may = find(props, 'current-user-privilege-set')
    if (!url || !near(g.url, url) || !find(props, 'resourcetype', 'calendar')) return []
    // one for tasks holds no events
    if (sorts?.kids.length && !sorts.kids.some((k) => /\bVEVENT\b/i.test(k.more))) return []
    const rights = all(may, 'privilege').flatMap((p) => p.kids.map((k) => k.name))
    if (!url.pathname.endsWith('/')) url.pathname += '/'
    return [{ name: find(props, 'displayname')?.text.trim() || decodeURIComponent(url.pathname.split('/').at(-2) ?? ''), url, writes: !rights.length || rights.some((x) => ['write', 'all', 'write-content', 'bind'].includes(x)) }]
  })
}
/** Every calendar of this account, or the one that was named. */
function calendars(at: At): Promise<Cal[]> {
  return remembered(at, 'calendars', async () => {
    const start = new URL(String(at.values.address))
    let cals: Cal[] = [], seen = false
    for (const url of [start, new URL('/.well-known/caldav', start)]) {
      const g = await ask(at, url, 0, `${ABOUT}<d:current-user-principal/><c:calendar-home-set/>`)
      if (g.status !== 207) continue
      seen = true
      if ((cals = calsIn(g)).length) break
      const me = found(g.body)[0]?.props
      let home = find(me, 'calendar-home-set', 'href')?.text.trim(), from = g
      const who = find(me, 'current-user-principal', 'href')?.text.trim()
      if (!home && who) {
        const to = URL.parse(who, g.url)
        if (to && near(g.url, to) && (from = await ask(at, to, 0, '<c:calendar-home-set/>')).status === 207) home = find(found(from.body)[0]?.props, 'calendar-home-set', 'href')?.text.trim()
      }
      const to = home ? URL.parse(home, from.url) : g.url
      if (!to || !near(start, to)) continue
      const l = await ask(at, to, 1, ABOUT)
      if (l.status === 207 && (cals = calsIn(l)).length) break
    }
    if (!cals.length) throw new Refused(422, seen ? 'the server has no calendar for this account' : 'there is no calendar server at this address')
    const only = String(at.values.calendar ?? '').trim()
    if (!only) return cals
    const one = cals.filter((c) => c.name.toLowerCase() === only.toLowerCase())
    if (!one.length) throw new Refused(422, `there is no calendar named ${JSON.stringify(only)} there, only ${cals.map((c) => JSON.stringify(c.name)).join(', ')}`)
    return one
  })
}
async function chosen(at: At, name: unknown, writes = false): Promise<Cal[]> {
  const cals = await calendars(at), listed = (l: Cal[]) => l.map((c) => JSON.stringify(c.name)).join(', ')
  const l = name === undefined ? cals : cals.filter((c) => c.name.toLowerCase() === String(name).trim().toLowerCase())
  if (!l.length) throw new Refused(404, `there is no calendar of that name; there are ${listed(cals)}`)
  if (!writes) return l
  const w = l.filter((c) => c.writes)
  if (!w.length) throw new Refused(422, 'this calendar can only be read')
  if (w.length > 1) throw new Refused(400, `say in which calendar: ${listed(w)}`)
  return w
}
/** The address of an event, which must lie in one of its calendars. */
async function whichOne(at: At, id: unknown): Promise<{ cal: Cal; url: URL }> {
  const s = String(id), none = new Refused(404, 'there is no such event; find_events shows the ids')
  if (!s.startsWith('/') || /[?#]|%2e%2e|\.\.(%2f|%5c)|(%2f|%5c)\.\./i.test(s)) throw none
  for (const cal of await calendars(at)) { const url = URL.parse(cal.url.origin + s); if (url?.origin === cal.url.origin && url.pathname.startsWith(cal.url.pathname) && url.pathname.length > cal.url.pathname.length) return { cal, url } }
  throw none
}
async function load(at: At, id: unknown): Promise<{ cal: Cal; url: URL; etag: string | null; ics: Comp; event: Comp; first: Event }> {
  const { cal, url } = await whichOne(at, id), g = await call(at, 'GET', url)
  if (g.status === 404 || g.status === 410) throw new Refused(404, 'this event is not there any more')
  if (g.status !== 200) throw new Refused(502, `the calendar server answers with an error (${g.status})`)
  const ics = readIcal(g.body), events = ics.comps[0]?.comps.filter((c) => c.name === 'VEVENT') ?? [], event = events.find((e) => !prop(e, 'RECURRENCE-ID')) ?? events[0]
  // as it stands, whenever it is
  const alone = event && { ...ics, comps: [{ ...ics.comps[0]!, comps: [...ics.comps[0]!.comps.filter((c) => c.name !== 'VEVENT'), { ...event, props: event.props.filter((p) => !['RRULE', 'RDATE', 'EXDATE', 'STATUS'].includes(p.name)) }] }] }
  const first = alone && eventsIn(alone, -8.64e15 / 2, 8.64e15 / 2, at.zone)[0]
  if (!event || !first) throw new Refused(502, 'this event is written in a form that cannot be read')
  return { cal, url, etag: g.etag, ics, event, first: { ...first, repeats: events.length > 1 || !!prop(event, 'RRULE') || !!prop(event, 'RDATE') } }
}

// ---- how an event is told
const span = (e: Event, zone: string) => (e.day ? { all_day: true, start: dayOf(wallAt(e.start, zone)), end: dayOf(wallAt(e.end - 1, zone)) } : { start: shownTime(e.start, zone), end: shownTime(e.end, zone) })
const told = (e: Event, id: string, calendar: string | null, zone: string, whole: boolean) => ({ id, ...(calendar === null ? {} : { calendar }), title: e.title, ...span(e, zone), ...(e.place ? { place: e.place } : {}), ...(e.text ? { text: whole || e.text.length <= 300 ? e.text : `${e.text.slice(0, 300)}…` } : {}), ...(e.repeats ? { repeats: true } : {}), ...(e.people.length ? (whole ? { by: e.by, people: e.people } : { people: e.people.length }) : {}) })
const inWords = (e: Pick<Event, 'start' | 'end' | 'day'>, zone: string) => { const s = span(e as Event, zone); return `${s.start} to ${s.end}${e.day ? ', the whole day' : ''} (${zone})` }

function asked(a: Record<string, unknown>, at: At): { from: number; to: number } {
  const t = (k: string) => { if (a[k] === undefined) return null; const v = typedTime(String(a[k]), at.zone); if (!v) throw new Refused(400, `${k} must be a day or a time, such as 2026-12-24 or 2026-12-24T14:00`); return v }
  const f = t('from'), e = t('to'), from = f?.at ?? at.now
  // a day that is named is meant as a whole
  const to = e ? (e.day ? momentIn(e.wall + DAY, at.zone) : e.at) : from + SOON
  if (to <= from) throw new Refused(400, 'to must be after from')
  if (to - from > MAX_SPAN) throw new Refused(400, 'ask for a year at most')
  return { from, to }
}
const fits = (a: Record<string, unknown>) => { const q = String(a.text ?? '').toLowerCase(); return (e: Event) => !q || `${e.title}\n${e.place}\n${e.text}`.toLowerCase().includes(q) }
const MOST = 100
const listed = (l: ReturnType<typeof told>[], at: At, a: { from: number; to: number }) => answerOf({ from: shownTime(a.from, at.zone), to: shownTime(a.to, at.zone), events: l.slice(0, MOST), ...(l.length > MOST ? { note: `there are ${l.length - MOST} more; ask for a shorter time` } : {}) })

/** When it begins and ends, as they were given. The last of whole days is one of them. */
function times(a: Record<string, unknown>, at: At, old?: Event): { start: number; end: number; day: boolean; lines: [string, string, string][] } | null {
  if (a.start === undefined && a.end === undefined) return null
  const read = (k: string) => { if (a[k] === undefined) return null; const v = typedTime(String(a[k]), at.zone); if (!v) throw new Refused(400, `${k} must be a day or a time, such as 2026-12-24 or 2026-12-24T14:00`); return v }
  const s = read('start') ?? (old ? { at: old.start, day: old.day, wall: wallAt(old.start, at.zone) } : null), e = read('end')
  if (!s) throw new Refused(400, 'start is needed')
  if (e && e.day !== s.day) throw new Refused(400, 'start and end must both be days, or both be times')
  if (s.day) {
    const days = !old?.day ? 0 : Math.round((wallAt(old.end - 1, at.zone) - wallAt(old.start, at.zone)) / DAY - 0.5)
    const last = e ? e.wall : s.wall + Math.max(0, days) * DAY
    if (last < s.wall) throw new Refused(400, 'it ends before it begins')
    return { start: s.at, end: momentIn(last + DAY, at.zone), day: true, lines: [['DTSTART', packedDay(s.wall), ';VALUE=DATE'], ['DTEND', packedDay(last + DAY), ';VALUE=DATE']] }
  }
  const end = e ? e.at : s.at + (old && !old.day ? old.end - old.start : 3_600_000)
  if (end < s.at) throw new Refused(400, 'it ends before it begins')
  return { start: s.at, end, day: false, lines: [['DTSTART', packedTime(s.at), ''], ['DTEND', packedTime(end), '']] }
}
async function save(at: At, url: URL, ics: Comp, headers: Record<string, string>): Promise<void> {
  const r = await call(at, 'PUT', url, { headers: { 'content-type': 'text/calendar; charset=utf-8', ...headers }, body: writeIcal(ics) })
  if (r.status === 412) throw new Refused(409, 'somebody changed this event just now; look at it again')
  if (r.status === 403) throw new Refused(422, 'the calendar server does not allow this')
  if (r.status < 200 || r.status > 299) throw new (r.status < 500 ? Refused : Unsure)(r.status < 500 ? 422 : 502, `the calendar server answers with an error (${r.status})`)
}
const whole = (repeats: boolean, a: Record<string, unknown>) => { if (repeats && a.all !== true) throw new Refused(400, 'this event repeats, and one time alone cannot be changed here. Give all: true if you mean every one of them') }
const lines = (e: Event, at: At): Line[] => [{ name: 'Event', value: e.title || 'without a title' }, { name: 'When', value: `${inWords(e, at.zone)}${e.repeats ? ', and it repeats' : ''}` }, ...(e.people.length ? [{ name: 'People', value: `${e.people.join(', ')}. The calendar server may tell them.` }] : [])]

const text = (about: string, max = 500) => ({ type: 'string', description: about, maxLength: max }) as const
const FROM = { from: text('a day or a time, such as 2026-12-24 or 2026-12-24T14:00; now, if you leave it out'), to: text('a day, which is meant as a whole, or a time; two weeks after from, if you leave it out'), text: text('only events with this in the title, place or text') }
const WRITE = { title: text('what it is called'), start: text('such as 2026-12-24T14:00, by the clock of the house; only the day, for something that takes whole days'), end: text('in the same form; the last day, for whole days'), place: text('where it is'), text: text('more about it', 8000) }
const ID = text('the id of the event, as find_events shows it', 2000)
export const CALENDAR: Tool[] = [
  { name: 'list_calendars', about: 'Shows the calendars there are.', looks: true, input: {}, needs: [],
    run: async (_, at) => answerOf({ calendars: (await calendars(at)).map((c) => ({ name: c.name, ...(c.writes ? {} : { only_to_read: true }) })) }) },
  { name: 'find_events', about: 'Shows the events between two times, the first one first. An event that repeats is shown each time.', looks: true, input: { ...FROM, calendar: text('the name of one calendar; all of them, if you leave it out') }, needs: [],
    async run(a, at) {
      const t = asked(a, at), ok = fits(a), cals = await chosen(at, a.calendar)
      const range = `start="${packedTime(t.from)}" end="${packedTime(t.to)}"`
      const got = await Promise.all(cals.map(async (cal) => {
        const g = await call(at, 'REPORT', cal.url, { depth: 1, body: `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ${range}/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>` })
        if (g.status !== 207) throw new Refused(502, `the calendar server answers with an error (${g.status})`)
        return found(g.body).flatMap((r) => { const id = URL.parse(r.href, g.url)?.pathname; return id ? eventsIn(readIcal(find(r.props, 'calendar-data')?.text ?? ''), t.from, t.to, at.zone).filter(ok).map((e) => ({ e, id, cal })) : [] })
      }))
      return listed(got.flat().sort((x, y) => x.e.start - y.e.start).map((x) => told(x.e, x.id, x.cal.name, at.zone, false)), at, t)
    } },
  { name: 'read_event', about: 'Shows all of one event, also who is in it. Of one that repeats, it shows the first time.', looks: true, input: { id: ID }, needs: ['id'],
    run: async (a, at) => { const x = await load(at, a.id); return answerOf(told(x.first, x.url.pathname, x.cal.name, at.zone, true)) } },
  { name: 'add_event', about: 'Puts something into the calendar. Without an end it takes an hour, or the whole day.', looks: false, does: 'changes', input: { ...WRITE, calendar: text('in which calendar, if there are several') }, needs: ['title', 'start'],
    async shows(a, at) { const [cal] = await chosen(at, a.calendar, true); return { calendar: cal!.name, start: [{ name: 'When', value: inWords(times(a, at)!, at.zone) }], end: null } },
    async run(a, at) {
      const [cal] = await chosen(at, a.calendar, true), t = times(a, at)!, uid = randomBytes(16).toString('hex'), url = new URL(`${uid}.ics`, cal!.url)
      const e: Comp = { name: 'VEVENT', props: [], comps: [] }
      for (const [k, v, p] of [['UID', uid, ''], ['DTSTAMP', packedTime(at.now), ''], ...t.lines, ['SUMMARY', escaped(String(a.title)), ''], ...(a.place ? [['LOCATION', escaped(String(a.place)), '']] : []), ...(a.text ? [['DESCRIPTION', escaped(String(a.text)), '']] : [])] as [string, string, string][]) setProp(e, k, v, p)
      const cover: Comp = { name: 'VCALENDAR', props: [], comps: [e] }
      setProp(cover, 'VERSION', '2.0'); setProp(cover, 'PRODID', '-//Evoflock//Calendar//EN')
      await save(at, url, { name: '', props: [], comps: [cover] }, { 'if-none-match': '*' })
      return answerOf({ added: url.pathname, calendar: cal!.name, when: inWords(t, at.zone) })
    } },
  { name: 'change_event', about: 'Changes what you give of an event, and leaves the rest. An empty place or text takes it away.', looks: false, does: 'changes', input: { id: ID, ...WRITE, all: { type: 'boolean', description: 'of an event that repeats: change every one of them' } }, needs: ['id'],
    async shows(a, at) { const x = await load(at, a.id); whole(x.first.repeats, a); const t = times(a, at, x.first); return { id: lines(x.first, at), ...(t ? { start: [{ name: 'New time', value: inWords(t, at.zone) }], end: null } : {}) } },
    async run(a, at) {
      const x = await load(at, a.id), t = times(a, at, x.first), e = x.event
      whole(x.first.repeats, a)
      if (t && x.first.repeats) throw new Refused(422, 'when an event is that repeats cannot be changed here, only its title, place and text')
      if (!x.cal.writes) throw new Refused(422, 'this calendar can only be read')
      if (!t && ['title', 'place', 'text'].every((k) => a[k] === undefined)) throw new Refused(400, 'say what to change: title, start, end, place or text')
      for (const [k, v, p] of t?.lines ?? []) setProp(e, k, v, p)
      if (t) setProp(e, 'DURATION', null)
      // where every one is meant, also those that were moved by themselves
      for (const one of x.ics.comps[0]!.comps.filter((c) => c.name === 'VEVENT')) for (const [k, n] of [['title', 'SUMMARY'], ['place', 'LOCATION'], ['text', 'DESCRIPTION']] as const) if (a[k] !== undefined) setProp(one, n, a[k] === '' ? null : escaped(String(a[k])))
      setProp(e, 'SEQUENCE', String((Number(prop(e, 'SEQUENCE')?.value) || 0) + 1)); setProp(e, 'DTSTAMP', packedTime(at.now)); setProp(e, 'LAST-MODIFIED', packedTime(at.now))
      await save(at, x.url, x.ics, x.etag ? { 'if-match': x.etag } : {})
      return answerOf({ changed: x.url.pathname })
    } },
  { name: 'delete_event', about: 'Takes an event out of the calendar for good.', looks: false, does: 'deletes', input: { id: ID, all: { type: 'boolean', description: 'of an event that repeats: delete every one of them' } }, needs: ['id'],
    async shows(a, at) { const x = await load(at, a.id); whole(x.first.repeats, a); return { id: lines(x.first, at) } },
    async run(a, at) {
      const x = await load(at, a.id)
      whole(x.first.repeats, a)
      const r = await call(at, 'DELETE', x.url, { headers: x.etag ? { 'if-match': x.etag } : {} })
      if (r.status === 412) throw new Refused(409, 'somebody changed this event just now; look at it again')
      if (r.status < 200 || r.status > 299) throw new (r.status < 500 ? Refused : Unsure)(r.status < 500 ? 422 : 502, `the calendar server answers with an error (${r.status})`)
      return answerOf({ deleted: x.first.title })
    } },
]
export const tryCalendar = async (at: At): Promise<string> => { const l = await calendars(at); return `It works. ${l.length === 1 ? `It has the calendar ${l[0]!.name}` : `It has ${l.length} calendars: ${l.slice(0, 5).map((c) => c.name).join(', ')}${l.length > 5 ? ' and more' : ''}`}.` }

// ---- by a secret link, only to read
/** The address behind a link; it is a secret itself. */
export function linkOf(s: unknown): URL | null {
  const u = URL.parse(String(s).trim().replace(/^webcals?:/i, 'https:'))
  return u && /^https?:$/.test(u.protocol) && !u.username && !u.password ? u : null
}
const behind = (at: At): Promise<Comp> => remembered(at, 'link', async () => {
  let url = linkOf(at.values.secret)
  for (let i = 0; url && i < 5; i++) {
    const r = await fetch(url, { redirect: 'manual', signal: at.signal, headers: { 'user-agent': 'connection', accept: 'text/calendar' } })
    if (r.status >= 300 && r.status < 400) { await r.body?.cancel(); const to: URL | null = URL.parse(r.headers.get('location') ?? '', url); url = to && (to.protocol === 'https:' || to.origin === url.origin) ? to : null; continue }
    const body = (await sizeOf(r, MAX_READ)).toString('utf8')
    if (r.status !== 200) throw new Refused(r.status === 404 || r.status === 403 || r.status === 401 ? 401 : 502, r.status < 500 ? 'there is no calendar behind this link; it may have been made anew' : `the calendar answers with an error (${r.status})`)
    const cal = readIcal(body)
    if (!cal.comps.some((c) => c.name === 'VCALENDAR')) throw new Refused(422, 'this link does not lead to a calendar in iCal form')
    return cal
  }
  throw new Refused(502, 'this link leads somewhere else')
}, 60_000)
export const LINK: Tool[] = [
  { name: 'find_events', about: 'Shows the events between two times, the first one first. An event that repeats is shown each time.', looks: true, input: FROM, needs: [],
    async run(a, at) { const t = asked(a, at), cal = await behind(at); return listed(eventsIn(cal, t.from, t.to, at.zone).filter(fits(a)).map((e) => told(e, e.uid, null, at.zone, false)), at, t) } },
  { name: 'read_event', about: 'Shows all of one event, also who is in it.', looks: true, input: { id: ID }, needs: ['id'],
    async run(a, at) {
      const cal = await behind(at), one = { ...cal, comps: cal.comps.map((c) => ({ ...c, comps: c.comps.filter((e) => e.name !== 'VEVENT' || prop(e, 'UID')?.value === a.id) })) }
      const e = eventsIn(one, at.now, at.now + 2 * MAX_SPAN, at.zone, 1)[0] ?? eventsIn(one, at.now - 10 * MAX_SPAN, at.now, at.zone).at(-1)
      if (!e) throw new Refused(404, 'there is no such event; find_events shows the ids')
      return answerOf(told(e, e.uid, null, at.zone, true))
    } },
]
export const tryLink = async (at: At): Promise<string> => { const cal = await behind(at), n = cal.comps.reduce((x, c) => x + c.comps.filter((e) => e.name === 'VEVENT').length, 0); return `It works. ${n === 1 ? 'One event is' : `${n} events are`} in it.` }
