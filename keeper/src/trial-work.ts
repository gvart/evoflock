import type { Look, Task, Test } from './trial-tasks.ts'

/** The tests of the app that are real work: a copy lives for each task, with files and its tools (work-bench.ts). The files are
 *  made here by rules, and the right answer is counted from them, so it cannot be a slip of ours. They come out the same each
 *  time: like the others, such a test never changes, and a better one gets a new id. Each takes far longer than a question, so
 *  there are five that count and five for practice. */

/** Numbers that look like chance and are the same each time. */
export function dice(seed: number) {
  let a = seed
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const upTo = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), one = <T>(l: readonly T[]) => l[upTo(0, l.length - 1)]!
  const mixed = <T>(l: readonly T[]) => { const x = [...l]; for (let i = x.length - 1; i > 0; i--) { const k = upTo(0, i); [x[i], x[k]] = [x[k]!, x[i]!] } return x }
  return { upTo, one, mixed }
}
const two = (n: number) => String(n).padStart(2, '0'), clock = (m: number) => `${two(Math.floor(m / 60))}:${two(m % 60)}`, lines = (l: string[]) => `${l.join('\n')}\n`
const all = (l: (string | number)[], never: string[] = []): Look => ({ words: l.map((x) => [String(x)]), ...(never.length ? { never } : {}) })
const PAPER = 'Put only the answer on the paper.'

const SHOPS = ['Harbour Street', 'Mill Lane', 'Old Market', 'Station Road', 'Church Hill'], GOODS = ['bread', 'milk', 'apples', 'cheese', 'eggs', 'honey']
function sales(seed: number): Task {
  const d = dice(seed), shop = d.one(SHOPS), month = d.upTo(2, 5), rows = Array.from({ length: 140 }, () => ({ month: d.upTo(1, 6), day: d.upTo(1, 28), shop: d.one(SHOPS), what: d.one(GOODS), units: d.upTo(2, 19), off: d.upTo(1, 7) === 1 }))
  rows.push(...[3, 8, 11].map((units, i) => ({ month, day: 5 + i, shop, what: GOODS[i]!, units, off: i === 1 })))
  const sum = rows.filter((r) => r.month === month && r.shop === shop && !r.off).reduce((n, r) => n + r.units, 0)
  return { ask: `sales.csv lists what our shops sold this year. How many units did the shop in ${shop} sell in ${['January', 'February', 'March', 'April', 'May', 'June'][month - 1]}, everything together? Cancelled sales do not count. ${PAPER}`, look: all([sum]),
    work: { files: [{ name: 'sales.csv', text: lines(['date,shop,item,units,state', ...d.mixed(rows).map((r) => `2025-${two(r.month)}-${two(r.day)},${r.shop},${r.what},${r.units},${r.off ? 'cancelled' : 'sold'}`)]) }], result: [] } }
}
const FIRST = ['Ada', 'Ben', 'Cleo', 'Dan', 'Elif', 'Finn', 'Gita', 'Hugo', 'Ines', 'Jonas'], LAST = ['Abel', 'Brandt', 'Costa', 'Duarte', 'Engel', 'Fischer']
function unpaid(seed: number): Task {
  const d = dice(seed), people = d.mixed(FIRST.flatMap((f) => LAST.map((l) => `${f} ${l}`))).slice(0, 44), open = people.slice(0, 3), paid = people.slice(3), guests = ['Kurt Abel', 'Lena Costa']
  return { ask: 'members.txt has the members of our club. payments.csv has who paid the fee this year; some who paid are guests and no members. Which members have not paid yet? Put only their full names on the paper, one in a line.', look: all(open, guests),
    work: { files: [{ name: 'members.txt', text: lines([...people].sort()) }, { name: 'payments.csv', text: lines(['name,amount,date', ...d.mixed([...paid, ...guests]).map((n) => `${n},${d.one([20, 25, 30])},2025-${two(d.upTo(1, 6))}-${two(d.upTo(1, 28))}`)]) }], result: [] } }
}
const ROOMS = ['Oak', 'Elm', 'Ash'], DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
function clash(seed: number): Task {
  const d = dice(seed), l: { room: string; day: string; from: number; to: number }[] = []
  for (const room of ROOMS) for (const day of DAYS) for (let at = 8 * 60 + d.upTo(0, 3) * 15, n = 0; n < 4; n++) { const to = at + d.upTo(3, 6) * 15; l.push({ room, day, from: at, to }); at = to + d.upTo(0, 3) * 15 }
  const hit = l[d.upTo(0, l.length - 1)]!, list = d.mixed([...l, { ...hit, from: hit.from + 15, to: hit.to - 15 }]), id = (i: number) => `B${101 + i}`
  const both = list.flatMap((x, i) => (list.some((y) => y !== x && y.room === x.room && y.day === x.day && y.from < x.to && x.from < y.to) ? [id(i)] : []))
  return { ask: 'bookings.csv has all bookings of our rooms for next week. Two of them need the same room at the same time. One that begins just when another ends is fine. Put only the numbers of these two bookings on the paper.', look: all(both),
    work: { files: [{ name: 'bookings.csv', text: lines(['booking,room,day,from,to', ...list.map((x, i) => `${id(i)},${x.room},${x.day},${clock(x.from)},${clock(x.to)}`)]) }], result: [] } }
}
const STOCK = ['screws', 'nails', 'glue', 'tape', 'paint', 'brushes', 'sandpaper', 'hinges', 'hooks', 'wire', 'rope', 'bolts', 'washers', 'filler', 'gloves', 'candles', 'lamps', 'keys']
function stock(seed: number): Task {
  const d = dice(seed), names = d.mixed(STOCK), l = names.map((name, i) => {
    // three end too low, three only looked as if they would, and the others are well
    const least = d.upTo(18, 30), end = i < 3 ? least - d.upTo(1, 5) : least + d.upTo(i < 6 ? 0 : 4, i < 6 ? 3 : 20), moves = i < 6 ? [i < 3 ? -d.upTo(8, 14) : d.upTo(6, 9), i < 3 ? d.upTo(2, 5) : d.upTo(3, 6)] : [-d.upTo(1, 6), d.upTo(1, 6)]
    return { name, least, have: end - moves[0]! - moves[1]!, moves }
  })
  return { ask: 'stock.csv says how much of everything we had on Monday, and how much we want to have at least. moves.csv says what came in (+) and went out (-) since. Of which things do we have less than we want now? Put only their names on the paper.', look: all(names.slice(0, 3), names.slice(3, 6)),
    work: { files: [{ name: 'stock.csv', text: lines(['item,monday,at_least', ...d.mixed(l).map((x) => `${x.name},${x.have},${x.least}`)]) }, { name: 'moves.csv', text: lines(['day,item,change', ...d.mixed(l.flatMap((x) => x.moves.map((m) => `${d.one(['Tuesday', 'Wednesday', 'Thursday'])},${x.name},${m > 0 ? '+' : ''}${m}`)))]) }], result: [] } }
}
function door(seed: number): Task {
  const d = dice(seed), out: string[] = [], open: number[] = []
  for (let at = 6 * 60 + d.upTo(0, 20), n = 0; n < 45; n++) {
    const long = n === 31 ? 34 + d.upTo(0, 9) : d.upTo(1, 9)
    out.push(`${clock(at)} door opened`); if (d.upTo(1, 3) === 1) out.push(`${clock(at + 1)} light ${d.one(['on', 'off'])}`)
    out.push(`${clock(at + long)} door closed`); open.push(long); at += long + d.upTo(2, 14)
  }
  return { ask: `door.log is from the sensor of our cold room, for one day. For how many minutes was the door open the longest time without a break? ${PAPER}`, look: all([Math.max(...open)]), work: { files: [{ name: 'door.log', text: lines(out) }], result: [] } }
}

/** A program that gives a wrong number, what it reads, and the number it should give. */
const repair = (what: string, right: string | number, program: string, data: string): Task => ({
  ask: `${what} The program check.py reads data.txt, but what it prints is wrong. Find out why and put check.py right. Then run it and save just what it prints now in the file result.txt. On the paper say in one sentence what was wrong.`, look: all([right]),
  work: { files: [{ name: 'check.py', text: program }, { name: 'data.txt', text: data }], result: ['result.txt'] },
})
const PROGRAMS: ((d: ReturnType<typeof dice>) => Task)[] = [
  (d) => {
    const l = Array.from({ length: 24 }, () => d.upTo(11, 39)); l[23] = 40 + d.upTo(1, 9)
    return repair('It should add up all numbers in the list, one in a line.', l.reduce((a, b) => a + b, 0), "numbers = [int(line) for line in open('data.txt')]\ntotal = 0\nfor i in range(len(numbers) - 1):\n    total += numbers[i]\nprint(total)\n", lines(l.map(String)))
  },
  (d) => {
    const l = d.mixed([...Array.from({ length: 20 }, () => d.upTo(12, 99)), 100 + d.upTo(20, 90), 100 + d.upTo(1, 19)])
    return repair('It should find the largest number in the list, one in a line.', Math.max(...l), "lines = open('data.txt').read().split()\nprint(sorted(lines)[-1])\n", lines(l.map(String)))
  },
  (d) => {
    const names = d.mixed(FIRST).slice(0, 7 + d.upTo(0, 2)), l = d.mixed([...names, ...names.slice(0, 4).map((n) => n.toUpperCase()), ...names.slice(2, 6).map((n) => n.toLowerCase()), names[0]!])
    return repair('It should count how many different people are in the list. The same name in small or capital letters is the same person.', names.length, "people = []\nfor line in open('data.txt'):\n    name = line.strip()\n    if name not in people:\n        people.append(name)\nprint(len(people))\n", lines(l))
  },
  (d) => {
    const l = Array.from({ length: 18 }, (_, i) => ({ what: d.one(GOODS), n: d.upTo(2, 6), cents: d.upTo(3, 9) * 10 + (i % 3 ? 5 : 0) }))
    return repair('Each line has a thing, how many were bought, and the price of one in cents. It should print what all of it cost, in cents.', l.reduce((n, x) => n + x.n * x.cents, 0), "total = 0\nfor line in open('data.txt'):\n    what, count, price = line.split()\n    total = int(count) * int(price)\nprint(total)\n", lines(l.map((x) => `${x.what} ${x.n} ${x.cents}`)))
  },
  (d) => {
    const l = Array.from({ length: 16 }, () => { const from = d.upTo(8, 14) * 60 + d.upTo(0, 11) * 5; return [from, from + d.upTo(5, 30) * 5] as const })
    return repair('Each line has when somebody began and stopped working. It should print for how many minutes all of them worked together.', l.reduce((n, [a, b]) => n + b - a, 0), "def minutes(t):\n    h, m = t.split(':')\n    return int(h) * 100 + int(m)\n\ntotal = 0\nfor line in open('data.txt'):\n    start, end = line.split()\n    total += minutes(end) - minutes(start)\nprint(total)\n", lines(l.map(([a, b]) => `${clock(a)} ${clock(b)}`)))
  },
]
const FILES = [sales, unpaid, clash, stock, door]
/** The same kinds of work from another number: tasks that nobody has seen before, and that anybody can make again from that number. */
export const workFrom = (seed: number): { files: Task[]; repair: Task[] } => ({ files: FILES.map((f, i) => f(seed + i)), repair: PROGRAMS.map((f, i) => f(dice(seed + 100 + i))) })
export const WORK_TESTS: readonly Test[] = [
  { id: 'files-1', name: 'Works with files', about: 'It looks something up in long lists that it is given.', tasks: FILES.map((f, i) => f(101 + i)), more: FILES.map((f, i) => f(201 + i)) },
  { id: 'repair-1', name: 'Repairs a program', about: 'A small program gives a wrong number. It finds out why and puts it right.', tasks: PROGRAMS.map((f, i) => f(dice(301 + i))), more: PROGRAMS.map((f, i) => f(dice(401 + i))) },
]
