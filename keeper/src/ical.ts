/** Calendars as they travel (iCalendar): reads events with their repeats, and changes single lines without losing the rest. */
export type Prop = { name: string; params: Record<string, string>; value: string; /** the whole line, as it came */ raw: string }
export type Comp = { name: string; props: Prop[]; comps: Comp[] }
/** A time as it stands there. `wall`: the clock on the wall, counted as if it were UTC. `zone` null: wherever one is. */
export type When = { wall: number; zone: string | null; day: boolean }
export type Event = { uid: string; title: string; place: string; text: string; start: number; end: number; day: boolean; repeats: boolean; people: string[]; by: string | null }

const DAY = 86_400_000, HOUR = 3_600_000
const MAX_DEEP = 10, MAX_TURNS = 20_000

export function readIcal(text: string): Comp {
  const root: Comp = { name: '', props: [], comps: [] }, open = [root]
  for (const raw of text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')) {
    const m = /^([a-z0-9-]+)((?:;[a-z0-9-]+=(?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):(.*)$/i.exec(raw)
    if (!m) continue
    const name = m[1]!.toUpperCase(), value = m[3]!
    if (name === 'BEGIN') { if (open.length > MAX_DEEP) throw new Error('nested too deep'); const c: Comp = { name: value.trim().toUpperCase(), props: [], comps: [] }; open.at(-1)!.comps.push(c); open.push(c); continue }
    if (name === 'END') { if (open.length > 1) open.pop(); continue }
    const params = Object.fromEntries([...m[2]!.matchAll(/;([a-z0-9-]+)=((?:"[^"]*"|[^";:])*)/gi)].map((p) => [p[1]!.toUpperCase(), p[2]!.replace(/"/g, '')]))
    open.at(-1)!.props.push({ name, params, value, raw })
  }
  return root
}
/** Long lines are cut in pieces of at most 75 bytes, never inside a letter. */
function fold(l: string): string {
  if (Buffer.byteLength(l) <= 75) return l
  const out: string[] = []
  let now = '', size = 0
  for (const c of l) { const n = Buffer.byteLength(c); if (size + n > 74) { out.push(now); now = ''; size = 0 } now += c; size += n }
  return [...out, now].join('\r\n ')
}
export const writeIcal = (c: Comp): string => (c.name ? [`BEGIN:${c.name}`, ...c.props.map((p) => fold(p.raw))].map((l) => `${l}\r\n`).join('') : '') + c.comps.map(writeIcal).join('') + (c.name ? `END:${c.name}\r\n` : '')
export const prop = (c: Comp, name: string) => c.props.find((p) => p.name === name)
export const unescaped = (s: string) => s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
export const escaped = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n')
/** Puts a line in the place of the one of this name, or takes it away. */
export function setProp(c: Comp, name: string, value: string | null, params = ''): void {
  const i = c.props.findIndex((p) => p.name === name), rest = c.props.filter((p) => p.name !== name)
  if (value !== null) rest.splice(i < 0 ? rest.length : Math.min(i, rest.length), 0, { name, params: {}, value, raw: `${name}${params}:${value}` })
  c.props = rest
}

// ---- time
const clocks = new Map<string, Intl.DateTimeFormat | null>()
function clockOf(zone: string): Intl.DateTimeFormat | null {
  if (!clocks.has(zone)) {
    if (clocks.size > 500) clocks.clear()
    try { clocks.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })) } catch { clocks.set(zone, null) }
  }
  return clocks.get(zone)!
}
/** What the clock on the wall says at a moment, counted as if it were UTC. */
export function wallAt(t: number, zone: string): number {
  const p = Object.fromEntries(clockOf(zone)!.formatToParts(t).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!)
}
type Ahead = (t: number) => number
const aheadIn = (zone: string): Ahead => (t) => wallAt(t, zone) - Math.floor(t / 1000) * 1000
/** The moment at which the wall says this. In the hour that is skipped in spring, the one after it. */
function momentOf(wall: number, ahead: Ahead): number {
  const a = wall - ahead(wall), b = wall - ahead(a)
  return a === b || b + ahead(b) === wall ? b : Math.max(a, b)
}
export const momentIn = (wall: number, zone: string) => momentOf(wall, aheadIn(zone))

/** "2026-12-24", "2026-12-24T14:00" or one with Z or +01:00, as somebody types it. null when it is none. */
export function typedTime(s: string, zone: string): { at: number; day: boolean; wall: number } | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s?(Z|[+-]\d\d:?\d\d)?)?$/i.exec(s.trim())
  if (!m) return null
  const n = m.slice(1, 7).map((x) => Number(x ?? 0)) as [number, number, number, number, number, number], wall = Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4], n[5])
  if (new Date(wall).toISOString().slice(0, 10) !== s.trim().slice(0, 10) || n[3] > 23 || n[4] > 59 || n[5] > 59) return null
  if (m[4] === undefined) return { at: momentIn(wall, zone), day: true, wall }
  if (!m[7]) return { at: momentIn(wall, zone), day: false, wall }
  const o = /^([+-])(\d\d):?(\d\d)$/.exec(m[7]), at = wall - (o ? (o[1] === '-' ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3])) * 60_000 : 0)
  return { at, day: false, wall: wallAt(at, zone) }
}
/** 2026-12-24T14:00+01:00, by the clock of the house. */
export function shownTime(t: number, zone: string): string {
  const wall = wallAt(t, zone), off = Math.round((wall - Math.floor(t / 1000) * 1000) / 60_000), two = (n: number) => String(n).padStart(2, '0')
  return `${new Date(wall).toISOString().slice(0, 16)}${off < 0 ? '-' : '+'}${two(Math.floor(Math.abs(off) / 60))}:${two(Math.abs(off) % 60)}`
}
export const dayOf = (wall: number) => new Date(wall).toISOString().slice(0, 10)
export const packedDay = (wall: number) => dayOf(wall).replace(/-/g, '')
export const packedTime = (t: number) => `${new Date(t).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`

export function whenOf(value: string, params: Record<string, string>): When | null {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const n = m.slice(1, 7).map((x) => Number(x ?? 0))
  return { wall: Date.UTC(n[0]!, n[1]! - 1, n[2]!, n[3]!, n[4]!, n[5]!), zone: m[7] ? 'UTC' : params.TZID ?? null, day: m[4] === undefined }
}
function lengthOf(s: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s.trim())
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2] ?? 0) * 7 * DAY + Number(m[3] ?? 0) * DAY + Number(m[4] ?? 0) * HOUR + Number(m[5] ?? 0) * 60_000 + Number(m[6] ?? 0) * 1000) : 0
}

// ---- repeats
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
type Rule = { freq: string; every: number; count: number | null; until: When | null; days: { nth: number; day: number }[]; dates: number[]; months: number[]; pos: number[]; week: number }
/** null: something is said there that is not understood here. */
export function ruleOf(s: string): Rule | null {
  const p = Object.fromEntries(s.toUpperCase().split(';').map((x) => x.split('=') as [string, string])), nums = (k: string) => (p[k] ? p[k]!.split(',').map(Number) : [])
  if (Object.keys(p).some((k) => !['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'WKST'].includes(k)) || !['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(p.FREQ ?? '')) return null
  const days = (p.BYDAY ? p.BYDAY.split(',') : []).map((x) => { const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x); return m ? { nth: Number(m[1] ?? 0), day: DAYS.indexOf(m[2]!) } : null })
  const until = p.UNTIL ? whenOf(p.UNTIL, {}) : null, every = Number(p.INTERVAL ?? 1), count = p.COUNT ? Number(p.COUNT) : null, all = [every, count ?? 1, ...nums('BYMONTHDAY'), ...nums('BYMONTH'), ...nums('BYSETPOS')]
  if (days.includes(null) || all.some((n) => !Number.isSafeInteger(n)) || every < 1 || (p.UNTIL && !until)) return null
  return { freq: p.FREQ!, every, count, until, days: days as Rule['days'], dates: nums('BYMONTHDAY'), months: nums('BYMONTH'), pos: nums('BYSETPOS'), week: Math.max(0, DAYS.indexOf(p.WKST ?? 'MO')) }
}
const lengthOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
/** The days of a month a rule names, by its dates and its weekdays. */
function inMonth(r: Rule, y: number, m: number, fallback: number): number[] {
  const n = lengthOfMonth(y, m), first = new Date(Date.UTC(y, m, 1)).getUTCDay(), out: number[] = []
  for (let d = 1; d <= n; d++) {
    const dow = (first + d - 1) % 7
    if (r.dates.length && !r.dates.some((x) => x === d || x === d - n - 1)) continue
    if (r.days.length && !r.days.some((x) => x.day === dow && (!x.nth || x.nth === Math.ceil(d / 7) || x.nth === -Math.ceil((n - d + 1) / 7)))) continue
    if (!r.dates.length && !r.days.length && d !== fallback) continue
    out.push(Date.UTC(y, m, d))
  }
  return out
}
/** Every time a rule names, by the clock on the wall, from `from` on and before `to`. */
export function turnsOf(start: number, r: Rule, from: number, to: number, last: number): number[] {
  const s = new Date(start), midnight = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()), time = start - midnight, y0 = s.getUTCFullYear(), m0 = s.getUTCMonth(), out: number[] = []
  const long = { DAILY: DAY, WEEKLY: 7 * DAY, MONTHLY: 31 * DAY, YEARLY: 366 * DAY }[r.freq]! * r.every
  // where nothing is counted, what lies long before is not gone through
  let i = r.count === null && from > start ? Math.max(0, Math.floor((from - start) / long) - 1) : 0, n = 0
  const month = (d: number) => !r.months.length || r.months.includes(new Date(d).getUTCMonth() + 1)
  for (let turns = 0; turns < MAX_TURNS; turns++, i++) {
    let days: number[], begins: number
    if (r.freq === 'DAILY') {
      begins = midnight + i * r.every * DAY
      const d = new Date(begins)
      days = month(begins) && (!r.dates.length && !r.days.length || inMonth({ ...r, days: r.days.map((x) => ({ ...x, nth: 0 })) }, d.getUTCFullYear(), d.getUTCMonth(), 0).includes(begins)) ? [begins] : []
    } else if (r.freq === 'WEEKLY') {
      begins = midnight - ((s.getUTCDay() - r.week + 7) % 7) * DAY + i * r.every * 7 * DAY
      days = Array.from({ length: 7 }, (_, k) => begins + k * DAY).filter((d) => month(d) && (r.days.length ? r.days.some((x) => x.day === new Date(d).getUTCDay()) : new Date(d).getUTCDay() === s.getUTCDay()))
    } else if (r.freq === 'MONTHLY') {
      begins = Date.UTC(y0, m0 + i * r.every, 1)
      const d = new Date(begins)
      days = month(begins) ? inMonth(r, d.getUTCFullYear(), d.getUTCMonth(), s.getUTCDate()) : []
    } else {
      const y = y0 + i * r.every
      begins = Date.UTC(y, 0, 1)
      if (!r.months.length && !r.dates.length && r.days.length) {
        const all = Array.from({ length: 12 }, (_, m) => inMonth({ ...r, days: r.days.map((x) => ({ ...x, nth: 0 })) }, y, m, 0)).flat()
        days = all.filter((d) => { const l = all.filter((x) => new Date(x).getUTCDay() === new Date(d).getUTCDay()), k = l.indexOf(d); return r.days.some((x) => x.day === new Date(d).getUTCDay() && (!x.nth || x.nth === k + 1 || x.nth === k - l.length)) })
      } else days = (r.months.length ? r.months.map((m) => m - 1).sort((a, b) => a - b) : r.dates.length ? [...Array(12).keys()] : [m0]).flatMap((m) => inMonth(r, y, m, s.getUTCDate()))
    }
    if (r.pos.length) days = days.filter((_, k) => r.pos.some((p) => p === k + 1 || p === k - days.length))
    for (const d of days) {
      const t = d + time
      if (t < start) continue
      if (t > last || (r.count !== null && ++n > r.count) || t >= to) return out
      if (t >= from) out.push(t)
    }
    if (begins > Math.min(to, last)) return out
  }
  return out
}

/** How far ahead the clocks are, for every zone a calendar names: by its name, or else by what the calendar says of it. */
function zonesOf(cal: Comp, house: string): (zone: string | null) => Ahead {
  const known = new Map<string, Ahead>()
  const own = (z: Comp): Ahead => {
    const turns = z.comps.flatMap((c) => {
      const w = whenOf(prop(c, 'DTSTART')?.value ?? '', {}), off = (k: string) => { const m = /^([+-])(\d\d)(\d\d)(\d\d)?$/.exec(prop(c, k)?.value.trim() ?? ''); return m ? (m[1] === '-' ? -1 : 1) * ((Number(m[2]) * 60 + Number(m[3])) * 60 + Number(m[4] ?? 0)) * 1000 : 0 }
      if (!w) return []
      const r = ruleOf(prop(c, 'RRULE')?.value ?? ''), before = off('TZOFFSETFROM'), to = off('TZOFFSETTO')
      const more = c.props.filter((p) => p.name === 'RDATE').flatMap((p) => p.value.split(',').map((v) => whenOf(v, {})?.wall)).filter((x) => x !== undefined)
      return [w.wall, ...more, ...(r ? turnsOf(w.wall, r, Date.UTC(1970, 0), Date.UTC(2100, 0), r.until ? r.until.wall + (r.until.zone ? before : 0) : Infinity) : [])].map((wall) => ({ at: wall - before, to, before }))
    }).sort((a, b) => a.at - b.at)
    return (t) => turns.findLast((x) => x.at <= t)?.to ?? turns[0]?.before ?? 0
  }
  return (zone) => {
    const name = zone ?? house
    let f = known.get(name)
    if (!f) {
      const z = cal.comps.find((c) => c.name === 'VTIMEZONE' && prop(c, 'TZID')?.value === name)
      known.set(name, f = clockOf(name) ? aheadIn(name) : z ? own(z) : aheadIn(house))
    }
    return f
  }
}

const personOf = (p: Prop) => { const at = p.value.replace(/^mailto:/i, ''); return p.params.CN && p.params.CN !== at ? `${p.params.CN} <${at}>` : at }
/** The events that touch a span of time, each of its repeats by itself, in the order they begin. `house`: the zone of what names none. */
export function eventsIn(cal: Comp, from: number, to: number, house: string, most = 2000): Event[] {
  const out: Event[] = []
  for (const c of cal.comps.filter((x) => x.name === 'VCALENDAR')) {
    const zones = zonesOf(c, house), groups = new Map<string, Comp[]>()
    for (const e of c.comps) if (e.name === 'VEVENT') { const id = prop(e, 'UID')?.value ?? ''; groups.set(id, [...(groups.get(id) ?? []), e]) }
    const at = (p: Prop | undefined, v = p?.value) => { const w = p && whenOf(v!, p.params); return w ? { ...w, at: momentOf(w.wall, zones(w.day ? null : w.zone)) } : null }
    const add = (e: Comp, w: When, uid: string, repeats: boolean) => {
      const s = at(prop(e, 'DTSTART'))!, x = at(prop(e, 'DTEND')), ahead = zones(w.day ? null : w.zone), start = momentOf(w.wall, ahead)
      const d = prop(e, 'DURATION')?.value
      // a day has 23 hours in spring: whole days end by the wall, everything else after its length
      const end = w.day ? momentOf(w.wall + (x ? Math.max(DAY, x.wall - s.wall) : d ? Math.max(DAY, lengthOf(d)) : DAY), ahead) : start + (x ? Math.max(0, x.at - s.at) : d ? Math.max(0, lengthOf(d)) : 0)
      if (start >= to || (end <= from && start < from) || prop(e, 'STATUS')?.value.toUpperCase() === 'CANCELLED') return
      const text = (k: string) => unescaped(prop(e, k)?.value ?? ''), by = prop(e, 'ORGANIZER')
      out.push({ uid, title: text('SUMMARY'), place: text('LOCATION'), text: text('DESCRIPTION'), start, end, day: w.day, repeats, people: e.props.filter((p) => p.name === 'ATTENDEE').map(personOf), by: by ? personOf(by) : null })
    }
    for (const [uid, all] of groups) {
      if (out.length >= most) break
      const other = all.filter((e) => prop(e, 'RECURRENCE-ID')), moved = new Set(other.map((e) => at(prop(e, 'RECURRENCE-ID'))?.at))
      for (const e of other) { const s = at(prop(e, 'DTSTART')); if (s) add(e, s, uid, true) }
      for (const e of all) {
        const s = at(prop(e, 'DTSTART')), rule = prop(e, 'RRULE'), dates = e.props.filter((p) => p.name === 'RDATE')
        if (!s || other.includes(e)) continue
        if (!rule && !dates.length) { add(e, s, uid, false); continue }
        const gone = new Set(e.props.filter((p) => p.name === 'EXDATE').flatMap((p) => p.value.split(',').map((v) => at(p, v)?.at))), ahead = zones(s.day ? null : s.zone), r = rule ? ruleOf(rule.value) : null
        const x = at(prop(e, 'DTEND')), long = x ? x.wall - s.wall : lengthOf(prop(e, 'DURATION')?.value ?? ''), wide = Math.max(long, 0) + 2 * DAY
        const last = !r?.until ? Infinity : r.until.day ? r.until.wall + DAY - 1 : r.until.zone ? r.until.wall + ahead(r.until.wall) : r.until.wall
        const turns = new Set([...(r ? turnsOf(s.wall, r, from - wide, to + 2 * DAY, last) : [s.wall]), ...dates.flatMap((p) => p.value.split(',').flatMap((v) => { const w = at(p, v); return w ? [w.at + ahead(w.at)] : [] }))])
        for (const wall of [...turns].slice(0, most)) { const t = momentOf(wall, ahead); if (!gone.has(t) && !moved.has(t)) add(e, { ...s, wall }, uid, true) }
      }
    }
  }
  return out.sort((a, b) => a.start - b.start).slice(0, most)
}
