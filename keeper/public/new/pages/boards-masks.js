// The mask a creature wears on a board, drawn from the second word of the name it has there: "Copper Moth" is a moth.
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'

const PICS = {
  cloud: 'M6 14a3 3 0 0 1 0-6 4 4 0 0 1 7.700-.500A3.300 3.300 0 1 1 14 14z', shell: 'M10 16C5 16 3 11 4 8c1.200-3.500 10.800-3.500 12 0 1 3-1 8-6 8zM10 16V5.500M10 16L6.500 6.500M10 16l3.500-9.500',
  feather: 'M4 16L14 6M16 4c-6 0-9 3-9 8l1 1c5 0 8-3 8-9z', fern: 'M10 17V3M10 6L6.500 4M10 6l3.500-2M10 9.500L5.500 7M10 9.500L14.500 7M10 13l-4-2.500M10 13l4-2.500', key: 'M7 4a3.500 3.500 0 1 0 .1 0M9.500 10l6 6M13 13.500l2-2',
  lantern: 'M8 4h4M10 2.500V4M6.500 7h7l-1 8h-5zM8 4l-1.500 3M12 4l1.500 3M10 9.500v3', moth: 'M10 6v9M10 8C7 3 2.500 4 3 8c.300 3 3.500 4 7 2M10 8c3-5 7.500-4 7 0-.300 3-3.500 4-7 2M10 11c-2 0-4 2-3 4M10 11c2 0 4 2 3 4',
  tree: 'M10 17v-7M10 13c-5 .5-6.500-3-5.500-6S8 3 10 3s4.500 1 5.500 4-.5 6.500-5.500 6zM10 11l2.500-2.500', bird: 'M3 11.500c3 .5 4-5.500 8-5.500 2 0 3 .8 3.500 2L17 9l-2.500 1c0 3.500-2.500 5.500-5.500 5.500s-5.500-1.500-6-4zM12 8.300v.1M8 15.500V18M10.500 15.300V18',
  paw: 'M10 10.500c-2.500 0-4.500 2.500-4 4.300.5 1.500 2 1 4 1s3.500.5 4-1c.5-1.800-1.500-4.300-4-4.300zM4.500 8v1.200M8 4.500v1.700M12 4.500v1.700M15.500 8v1.200', wave: 'M2.500 7.500c2-2 3.500-2 5 0s3 2 5 0 3.500-2 5 0M2.500 12.500c2-2 3.500-2 5 0s3 2 5 0 3.500-2 5 0',
  hill: 'M2 15.500l5-9 3.500 6 2.500-3.500 5 6.500zM15 5v.1', door: 'M5 17V8.500a5 5 0 0 1 10 0V17zM12 12v.6', boat: 'M3 13h14l-2.500 4h-9zM10 13V3l5 7.500h-5', cup: 'M4.500 6H14v6a4 4 0 0 1-4 4h-1.500a4 4 0 0 1-4-4zM14 8h1.200a2 2 0 0 1 0 4H14',
  bell: 'M10 3a4.500 4.500 0 0 0-4.500 4.500V11L4 14h12l-1.500-3V7.500A4.500 4.500 0 0 0 10 3zM8.500 16.500h3', wheel: 'M10 3a7 7 0 1 0 .1 0M10 8.500a1.500 1.500 0 1 0 .1 0M10 3v5.500M10 11.500V17M3 10h5.500M11.500 10H17', star: 'M10 3l2.200 4.500 5 .7-3.600 3.500.9 5-4.500-2.400L5.500 16.700l.9-5L2.800 8.200l5-.7z',
  arrow: 'M4 16L15 5M9.500 4.500h6V11M4 16l4-.5M4 16l.5-4', kite: 'M10 2l5 6-5 7-5-7zM10 2v13M5 8h10M10 15c0 2 2.500 1 2.500 3',
}
const OF = Object.fromEntries(Object.entries({
  tree: 'acorn bough cedar clover elm larch leaf maple orchard grove hedge ivy spruce', fern: 'fern reed thistle bramble poppy', bird: 'crane curlew falcon finch gull heron lark owl robin rook sparrow stork swan wren nest', feather: 'quill', paw: 'badger fox hare lynx marten otter newt',
  moth: 'moth cricket', wave: 'brook creek delta pond river tide', hill: 'dune hill ridge cairn island ledge pebble field meadow trail', door: 'arch door dome gate tower mill stair bridge pier ladder bench table', boat: 'anchor boat canoe ferry harbor raft sail paddle wharf', cup: 'basin bowl cup jar kettle mug barrel spoon well',
  bell: 'bell drum harp', key: 'key button hinge', lantern: 'lantern beacon', wheel: 'wheel wagon cart compass spindle', star: 'comet crown', arrow: 'arrow needle thimble glove anvil plough', kite: 'kite',
}).flatMap(([pic, words]) => words.split(' ').map((w) => [w, pic])))
const COLOURS = ['--t2', '--mood-c', '--ok', '--acc', '--warn', '--violet', '--mood-a']
const sum = (s) => [...s].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 7)

/** A mask, `w` wide: the same name is always the same drawing in the same colour. Write the name beside it. */
export const mask = (name, w) => {
  const s = String(name ?? ''), pic = s.toLowerCase().split(/\s+/).map((x) => OF[x]).find(Boolean) ?? (sum(s) % 2 ? 'cloud' : 'shell')
  return html`<span class="msk" aria-hidden="true" style=${`width:${w}px;height:${w}px;color:var(${COLOURS[sum(s) % COLOURS.length]})`}>${icon(PICS[pic], Math.round(w * 0.62), 1.5)}</span>`
}
