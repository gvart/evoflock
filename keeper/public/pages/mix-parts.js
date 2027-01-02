// Words and small things that the pages about breeding share: what a gene is called, what somebody gives of it, and which
// side of a mix an address means.
import { coloursOf, patternOf } from '../lib/creature.js'
import { house, nameOf } from '../lib/house.js'
import { dayKey } from '../lib/time.js'

/** For each gene: its short name, the question, what is said when both give it, and when nobody does. */
export const GENES = {
  look: { name: 'Look', ask: 'What does it look like?', both: 'Two colours, and signs of both', none: 'It grows its own look' },
  nature: { name: 'Nature', ask: 'What is its nature?', both: 'In the middle of the two', none: 'It finds its own nature' },
  voice: { name: 'Voice', ask: 'How does it talk?', both: 'A bit like the one, a bit like the other', none: 'It finds its own voice' },
  self: { name: 'Self', ask: 'What does it say about itself?', both: 'What both say, side by side', none: 'It finds out who it is' },
  beliefs: { name: 'Beliefs', ask: 'What does it believe?', both: 'All of it', none: 'It starts without beliefs' },
  skills: { name: 'Skills', ask: 'What can it do?', both: 'All of it', none: 'It learns by itself' },
  dreams: { name: 'Dreams', ask: 'What does it dream of?', both: 'The dreams of both', none: 'It finds its own dream' },
  memories: { name: 'Memories', ask: 'What does it remember?', both: 'What both have lived', none: 'It starts with an empty memory' },
}
const SIGNS = { explorer: 'feelers', maker: 'busy hands', friend: 'big ears', finisher: 'a sprout', nightowl: 'wide eyes', dreamer: 'a ring', calm: 'ripples', daring: 'a flame' }
const SHAPES = { explorer: 'a pear', maker: 'a block', friend: 'a cloud', finisher: 'a stone', nightowl: 'a swirl', dreamer: 'a ghost', calm: 'a drop', daring: 'a star', explorer2: 'a hill', maker2: 'a nut', friend2: 'a heart', finisher2: 'a pillar', nightowl2: 'a kite', dreamer2: 'a bean', calm2: 'a pillow', daring2: 'a tulip' }
const GLOWS = { sunrise: 'a sunrise glow', lagoon: 'a lagoon glow', storm: 'a storm glow', ember: 'an ember glow' }
const HIGH = { curious: 'curious', careful: 'careful', playful: 'playful', talkative: 'talkative', restless: 'restless' }
const LOW = { curious: 'content with what it knows', careful: 'daring', playful: 'serious', talkative: 'quiet', restless: 'calm' }
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
export const count = (n, one, many = `${one}s`) => `${typeof n === 'number' ? n.toLocaleString('en') : n} ${n === 1 ? one : many}`
export const list = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)

/** The two sides of its nature that stand out: "curious and calm". nature: {curious: 0..100, ...} */
export function natureOf(n) {
  const l = Object.keys(HIGH).filter((t) => Number.isFinite(n?.[t]) && Math.abs(n[t] - 50) >= 8).sort((a, b) => Math.abs(n[b] - 50) - Math.abs(n[a] - 50)).slice(0, 2)
  return l.length ? list(l.map((t) => (n[t] > 50 ? HIGH : LOW)[t])) : 'a bit of everything'
}
/** One thing of a gene, in words. */
export function thingOf(gene, t) {
  if (t.gone) return 'A memory that was deleted'
  if (gene === 'look') return cap(t.key === 'glow' ? GLOWS[t.text] ?? t.text : t.key === 'shape' ? `the shape of ${SHAPES[t.text] ?? t.text}` : SIGNS[t.text] ?? t.text)
  return t.value === undefined ? t.text : `${cap(t.text)}, ${t.value} of 100`
}
/** All that somebody gives of a gene, short enough for a card. `quote`: in its own words. */
export function giftOf(gene, things) {
  const l = things.filter((t) => !t.gone)
  if (!l.length) return { text: 'It has nothing of this yet' }
  if (gene === 'look') return { text: cap(list(l.map((t) => thingOf(gene, t).replace(/^The /, 'the ').replace(/^(?!the)./, (x) => x.toLowerCase())))) }
  if (gene === 'nature') { const likes = l.filter((t) => t.value === undefined); return { text: cap(natureOf(Object.fromEntries(l.filter((t) => t.value !== undefined).map((t) => [t.key, t.value])))), more: likes.length ? count(likes.length, 'thing') + ' it likes' : '' } }
  if (gene === 'memories') return { text: count(l.length, 'memory', 'memories') }
  if (gene === 'voice') return { text: l.map((t) => t.text).slice(0, 3).join('. ') }
  const best = [...l].sort((a, b) => (b.strength ?? 0) - (a.strength ?? 0))[0]
  return { text: best.text, quote: gene !== 'skills', more: l.length > 1 ? `and ${l.length - 1} more` : '' }
}
const PLAIN = new Set('about above after again always because before being could every from good have into just like more most much never nothing only other people should some something than that their them then there these they thing things this those very want what when where which while with without would your'.split(' '))
/** What two sentences are both about, in one word of theirs. */
export function topicOf(a, b) {
  const words = (t) => t.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [], other = new Set(words(b))
  return words(a).find((w) => other.has(w) && !PLAIN.has(w)) ?? null
}

/** A side of a mix in an address: "2", "2@brain-….db" (a version), "2@life-3" (a life that is over) or "genome@<id>". */
export function sideOf(text) {
  const [who, which] = [String(text).split('@')[0], String(text).split('@').slice(1).join('@')]
  if (who === 'genome') return { genome: which }
  const creature = Number(who), life = /^life-(\d+)$/.exec(which)
  return { creature, ...(life ? { life: Number(life[1]) } : which ? { version: which } : {}) }
}
/** The same for somebody whose life is over: only that life has something to give. */
export function sideFor(id) { const c = house.creatures.find((x) => String(x.id) === String(id)); return c && !c.alive && !c.birth ? `${id}@life-${c.lifeId}` : String(id) }
/** The pattern that a child of these gets, by the same rule (keeper/src/colours.ts): that of the first, or of the next one when
 *  the first is plain. 'plain' when nobody from here gives it its look: then it gets the one of its number, which is not known yet. */
export function childPattern(kin, people = []) {
  const of = kin.filter((k) => Number.isInteger(k?.creature)).map(({ creature, life }) => {
    const c = house.creatures.find((x) => x.id === creature), lifeId = life ?? c?.lifeId ?? 1
    return patternOf({ id: creature, lifeId, pattern: people.find((p) => p.creature === creature && p.life === lifeId)?.pattern ?? (c?.lifeId === lifeId ? c.pattern : null) })
  })
  return of.find((x) => x !== 'plain') ?? of[0] ?? 'plain'
}
/** The colours that a child of these gets, by the rule that it is born with (keeper/src/colours.ts): the first one of each.
 *  Each is {creature, life}; none when nobody from here gives it its look. */
export function childColours(kin, people = []) {
  const [first, ...rest] = kin.filter((k) => Number.isInteger(k?.creature)).map(({ creature, life }) => {
    const c = house.creatures.find((x) => x.id === creature), lifeId = life ?? c?.lifeId ?? 1
    return coloursOf({ id: creature, lifeId, colours: people.find((p) => p.creature === creature && p.life === lifeId)?.colours ?? (c?.lifeId === lifeId ? c.colours : null) })
  })
  return first ? [first[0], rest.flat().find((x) => x !== first[0]) ?? null] : []
}
/** Everybody that can give something: who lives here, whose life is over, and the genomes that were brought. */
export function givers(people = [], genomes = []) {
  // a mix is made on this computer, so somebody on another one gives nothing; nor does one that has not woken yet
  const alive = house.creatures.filter((c) => c.alive && !c.host && !c.birth && c.state !== 'waking').map((c) => ({ value: String(c.id), label: nameOf(c), alive: true }))
  const over = people.filter((p) => p.died).map((p) => ({ value: `${p.creature}@life-${p.life}`, label: `${p.name ?? 'Unnamed'}, ended` }))
  return [...alive, ...over, ...genomes.map((g) => ({ value: `genome@${g.id}`, label: `${g.name}, from a file` }))]
}
const MONTHS = 'January February March April May June July August September October November December'.split(' ')
/** "24 March 2027" */
export const longDate = (ms) => { const [y, m, d] = dayKey(ms).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}` }
/** The mix that was on the page last: {id, sides, mix}. The home may forget it before it is used, and then it is begun again from this. */
export const LAST = { id: null, sides: [], mix: null }
