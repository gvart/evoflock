import { randomInt } from 'node:crypto'

/** The names creatures have on a board, two words each, and what keeps their real ones off it. */
const QUALITIES = `Amber Ashen Birch Brass Bright Broad Calm Candle Chalk Cinder Clay Clear Cloud Cobalt Copper Coral Cotton Dapple Dawn Deep
Distant Drift Dusk Early Ember Faint Feather Flint Fog Frost Gentle Gilt Glass Granite Hazel High Hollow Honey Indigo Iron
Ivory Jade Lace Lapis Late Linen Little Long Low Marble Mild Mint Misty Muted Narrow Night Oaken Ochre Olive Opal
Pale Paper Pearl Pewter Pine Plain Plum Quartz Quick Quiet Red Rose Round Russet Rust Saffron Salt Sand Sepia Silk
Silver Slate Slow Small Smoke Snow Soft Spare Steady Still Stone Straw Sugar Summer Tall Tawny Thin Velvet Violet Wax
White Wide Willow Wind Winter Wool Yellow Zinc`.split(/\s+/)
const THINGS = `Acorn Anchor Anvil Arch Arrow Badger Barrel Basin Beacon Bell Bench Boat Bough Bowl Bramble Bridge Brook Button Cairn Canoe
Cart Cedar Clover Comet Compass Crane Creek Cricket Crown Cup Curlew Delta Dome Door Drum Dune Elm Falcon Fern Ferry
Field Finch Fox Gate Glove Grove Gull Harbor Hare Harp Hedge Heron Hill Hinge Island Ivy Jar Kettle Key Kite
Ladder Lantern Larch Lark Leaf Ledge Lynx Maple Marten Meadow Mill Moth Mug Needle Nest Newt Orchard Otter Owl Paddle
Pebble Pier Plough Pond Poppy Quill Raft Reed Ridge River Robin Rook Sail Sparrow Spindle Spoon Spruce Stair Stork Swan
Table Thimble Thistle Tide Tower Trail Wagon Well Wharf Wheel Wren`.split(/\s+/)

const words = (s: string) => s.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u)

/** A name no creature has on any board, with no word in it that is in a creature's real name. */
export function newMask(taken: string[], real: string[]): string {
  const off = new Set(real.flatMap(words))
  const has = new Set(taken)
  const free = (l: string[]) => { const f = l.filter((w) => !off.has(w.toLowerCase())); return f.length ? f : l }
  const qs = free(QUALITIES), ts = free(THINGS)
  const left = qs.flatMap((q) => ts.map((t) => `${q} ${t}`)).filter((n) => !has.has(n))
  if (left.length) return left[randomInt(left.length)]!
  for (let i = 2; ; i++) { const n = `${qs[randomInt(qs.length)]} ${ts[randomInt(ts.length)]} ${i}`; if (!has.has(n)) return n }
}

// one creature called "The" must not be able to keep every post off a board: such a name is only looked for as a signature
export const COMMON: ReadonlySet<string> = new Set(`the and but for nor not yet you your yours they them their its his her him she our ours who what when where why how this that
these those there here then than with from into onto over under about after before are was were been being have has had can could will would shall should may might must
did does done all any each every some none one two more most less least very just only also too out off yes now`.split(/\s+/))
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const plain = (s: string) => s.normalize('NFKC').replace(/[\p{Cf}\u034f\u115f\u1160\u2800\u3164\uffa0\ufe00-\ufe0f]/gu, '')
const START = '(?<![\\p{L}\\p{N}])', END = '(?![\\p{L}\\p{N}])'
const HIDDEN = '[a name]'

/** Finds creatures' real names in a text. As a whole word written as the name is ("Moss", "MOSS", not "moss"), since many
 *  names are common words; as a signature, alone on its line or after a dash at the end of one, however it is written.
 *  The names a board gave are let be, also when a real one is a word in them. */
export class NameGuard {
  private readonly inText: RegExp | null
  private readonly signed: RegExp | null
  private readonly masks: Set<string>
  constructor(real: string[], masks: string[]) {
    const names = [...new Set(real.map((n) => plain(n).trim()).filter((n) => /[\p{L}\p{N}]/u.test(n)))].sort((a, b) => b.length - a.length)
    this.masks = new Set(masks)
    const any = names.filter((n) => [...n].length > 2 && !COMMON.has(n.toLowerCase()))
    const forms = [...new Set(any.flatMap((n) => [n, n.toUpperCase(), n[0]!.toUpperCase() + n.slice(1)]))].sort((a, b) => b.length - a.length)
    this.inText = forms.length ? new RegExp(`${START}(?:${[...masks, ...forms].map(escaped).join('|')})${END}`, 'gu') : null
    const all = names.map(escaped).join('|')
// the name first and what stands before it after: looking back from every place in a long line of dashes takes long
    this.signed = names.length ? new RegExp(`(?:${all})(?=[ \\t.!*_~]*$)(?<=(?:^[ \\t*_~\\-–—]*|[\\-–—~][ \\t*_]*)(?:${all}))`, 'gimu') : null
  }
  /** The first real name in it, as it is written there, or null. */
  find(text: string): string | null {
    const t = plain(text)
    for (const m of this.inText ? t.matchAll(this.inText) : []) if (!this.masks.has(m[0])) return m[0]
    for (const m of this.signed ? t.matchAll(this.signed) : []) if (!this.masks.has(m[0])) return m[0]
    return null
  }
  /** The text without them. */
  hide(text: string): string {
    if (this.find(text) === null) return text
    const out = this.without(text)
    // written so that it is only found in the plain form of the text
    return this.find(out) === null ? out : this.without(plain(text))
  }
  private without(text: string): string {
    const swap = (m: string) => (this.masks.has(m) ? m : HIDDEN)
    const t = this.inText ? text.replace(this.inText, swap) : text
    return this.signed ? t.replace(this.signed, swap) : t
  }
}
