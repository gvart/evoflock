// The creatures. One function draws every body: sixteen shapes (two for each side), eight signs, eight patterns, four glows, and the face. What a body looks like
// comes from its evolution (keeper/src/evolve.ts); its colour and its pattern are its own from birth (keeper/src/colours.ts); the face says whether it is awake.
import { html, raw } from './view.js'

const drawBody = (() => {
  let id = 0
  const TAU = Math.PI * 2, sup = (n, a) => { const c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** (2 / n), Math.sign(s) * Math.abs(s) ** (2 / n)]; }, up = (s) => Math.max(0, -s), dn = (s) => Math.max(0, s), pow = (d, w) => Math.exp(-(d * d) / (2 * w * w)), dif = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const SH = { born: (a) => { const c = Math.cos(a), s = Math.sin(a), [x, y] = sup(s > 0 ? 2.5 : 2.05, a); return [x * 98 + 5 * up(s) * up(s), s < 0 ? y * 95 : y * 87]; }, explorer: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c * (82 + 20 * s) + 10 * up(s) * up(s), s * (s < 0 ? 110 : 88)]; }, maker: (a) => { const [x, y] = sup(4.2, a); return [x * 90, y * 87]; }, friend: (a) => { const k = 0.9 + 0.17 * Math.abs(Math.cos(3.5 * (a + Math.PI / 2))) ** 0.8; return [Math.cos(a) * 95 * k, Math.sin(a) * 86 * k]; }, finisher: (a) => { const s = Math.sin(a), [x, y] = sup(s > 0 ? 3.6 : 2.3, a); return [x * 107, y < 0 ? y * 72 : y * 88]; }, nightowl: (a) => { const c = Math.cos(a), s = Math.sin(a), t = pow(dif(a, -1.02), 0.2); return [c * 90 + 44 * t, s * 90 - 26 * t]; }, dreamer: (a) => { const c = Math.cos(a), s = Math.sin(a); return s < 0 ? [c * 86, s * 98] : [Math.sign(c) * Math.abs(c) ** 0.42 * 86, s * 70 + 13 * Math.cos(c * 9.4) * s]; }, calm: (a) => { const c = Math.cos(a), s = Math.sin(a), t = pow(dif(a, -Math.PI / 2), 0.26); return [c * 92 * (1 - 0.3 * t), s * 86 - 34 * t]; }, daring: (a) => { const k = 1 + 0.15 * Math.cos(5 * (a + Math.PI / 2)); return [Math.cos(a) * 95 * k, Math.sin(a) * 92 * k]; },
    // the second shape of each side: a hill, a nut, a heart, a pillar, a kite, a bean, a pillow, a tulip
    explorer2: (a) => { const k = 1 + 0.17 * Math.cos(3 * (a + Math.PI / 2)); return [Math.cos(a) * 98 * k, Math.sin(a) * 90 * k + 10]; },
    maker2: (a) => { const t = ((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3), r = 0.72 * Math.cos(Math.PI / 6) / Math.cos(t - Math.PI / 6) + 0.29; return [Math.cos(a) * 104 * r, Math.sin(a) * 96 * r]; },
    friend2: (a) => { const t = a + Math.PI / 2, hx = 16 * Math.sin(t) ** 3, hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)); return [0.74 * hx * 6.1 + 0.26 * Math.cos(a) * 92, 0.74 * (hy + 1.5) * 5.9 + 0.26 * Math.sin(a) * 90 - 2]; },
    finisher2: (a) => { const [x, y] = sup(3.2, a); return [x * 79, y * 94 - 3]; },
    nightowl2: (a) => { const [x, y] = sup(1.42, a); return [x * 108, y * 100 - 3]; },
    dreamer2: (a) => { const k = 0.96 + 0.2 * Math.cos(2 * (a - 0.3)) + 0.05 * Math.cos(a + 1); return [Math.cos(a) * 90 * k, Math.sin(a) * 100 * k + 2]; },
    calm2: (a) => { const k = 0.93 + 0.15 * Math.abs(Math.cos(2 * a)) ** 1.3; return [Math.cos(a) * 98 * k, Math.sin(a) * 90 * k]; },
    daring2: (a) => { const c = Math.cos(a), s = Math.sin(a), k = 1 + 0.3 * up(s) ** 0.8 * Math.cos(6 * (a + Math.PI / 2)); return [c * 92 * (1 + 0.06 * up(s)), s * (s < 0 ? 84 * k : 88) + 6]; } }, M = {};
  const pts = (n) => M[n] || (M[n] = Array.from({ length: 60 }, (_, i) => (SH[n] || SH.born)((i / 60) * TAU - Math.PI / 2))), F = (v) => v.toFixed(1), path = (n) => { const p = pts(n), N = p.length; let d = 'M' + F(p[0][0]) + ' ' + F(p[0][1]); for (let i = 0; i < N; i++) { const a = p[(i + N - 1) % N], b = p[i], c = p[(i + 1) % N], e = p[(i + 2) % N]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map(F).join(' '); } return d + 'z'; };
  const T = (n, x) => { let m = 1e9; pts(n).forEach((p) => { if (Math.abs(p[0] - x) < 9 && p[1] < m) m = p[1]; }); return m === 1e9 ? 0 : m; }, X = (n, y) => { let m = -1e9; pts(n).forEach((p) => { if (Math.abs(p[1] - y) < 9 && p[0] > m) m = p[0]; }); return m; };
  const rgb = (c) => { const h = /^#(..)(..)(..)$/.exec(c); return h ? h.slice(1).map((x) => parseInt(x, 16)) : (c.match(/[\d.]+/g) || [200, 200, 200]).slice(0, 3).map(Number); }, mix = (c, t, k) => { const a = rgb(c); return 'rgb(' + a.map((v, i) => Math.round(v + (t[i] - v) * k)).join(',') + ')'; }, GOLD = 'rgb(255,196,84)', WHT = 'rgb(255,250,235)', INK = 'rgb(26,18,32)';
  // a part: [layer 0 behind, 1 in front; 'f' fill or 's' stroke; path; colour; stroke width; class]
  const circ = (x, y, r, q = r) => 'M' + F(x - r) + ' ' + F(y) + 'a' + r + ' ' + q + ' 0 1 0 ' + 2 * r + ' 0a' + r + ' ' + q + ' 0 1 0 ' + -2 * r + ' 0z';
  const SG = { explorer: (n, c) => [-1, 1].flatMap((q) => { const x = q * 24, y = T(n, x) + 6; return [[0, 's', 'M' + x + ' ' + F(y) + 'q' + q * 2 + ' -34 ' + q * 26 + ' -50', mix(c, [30, 10, 40], 0.3), 7, 'bsw'], [0, 'f', circ(x + q * 27, y - 53, 10.5), GOLD, 0, 'bsw'], [0, 'f', circ(x + q * 27 - 3, y - 56, 3.4), WHT, 0, 'bsw']]; }),
    maker: (n, c) => { const x = X(n, 30); return [-1, 1].flatMap((q) => [[1, 'f', circ(q * (x + 4), 34, 21, 18), mix(c, [255, 255, 255], 0.18)], [1, 'f', circ(q * (x + 12), 27, 5), 'rgb(94,190,232)'], [1, 'f', circ(q * (x + 1), 41, 5), q < 0 ? GOLD : 'rgb(240,104,104)']]); },
    friend: (n, c) => [-1, 1].flatMap((q) => { const x = q * 62, y = T(n, x) + 4; return [[0, 'f', circ(x + q * 9, y - 10, 29, 31), mix(c, [30, 10, 40], 0.16)], [0, 'f', circ(x + q * 9, y - 8, 17, 19), mix(c, [255, 90, 140], 0.4)]]; }),
    finisher: (n, c) => { const y = T(n, 2) + 5; return [[0, 's', 'M2 ' + F(y) + 'q-3 -20 2 -36', 'rgb(70,130,72)', 7, ''], [0, 'f', 'M4 ' + F(y - 32) + 'c6 -30 32 -38 52 -32c-4 24 -26 38 -52 32z', 'rgb(134,206,112)', 0, 'bsw'], [0, 'f', 'M3 ' + F(y - 28) + 'c-4 -22 -24 -30 -42 -26c4 20 20 32 42 26z', 'rgb(98,176,92)', 0, 'bsw']]; },
    nightowl: (n, c, o) => (o === 'friend' ? [] : [-1, 1].map((q) => { const x = q * 48, y = T(n, x) + 14; return [0, 'f', 'M' + (x - 19) + ' ' + F(y) + 'L' + (x + q * 12) + ' ' + F(y - 40) + 'L' + (x + 21) + ' ' + F(y + 2) + 'z', mix(c, [30, 10, 40], 0.22)]; })),
    dreamer: (n, c) => [[0, 's', 'M-128 6A128 30 -12 0 1 124 -22', mix(c, [255, 255, 255], 0.45), 8, ''], [1, 's', 'M-128 6A128 30 -12 0 0 124 -22', mix(c, [255, 255, 255], 0.62), 8, ''], [1, 'f', circ(-104, 30, 12), GOLD], [1, 'f', circ(-108, 26, 3.6), WHT]],
    calm: (n, c) => [[0, 's', 'M-134 84A134 22 0 0 0 134 84', 'rgb(127,216,255)', 5, 'bbr'], [0, 's', 'M-112 72A112 26 0 0 0 112 72', 'rgb(127,216,255)', 5, '']],
    daring: (n, c) => { const y = T(n, 0) + 12; return [[0, 'f', 'M-38 ' + F(y) + 'C-50 ' + F(y - 38) + ' -26 ' + F(y - 42) + ' -26 ' + F(y - 62) + 'C-6 ' + F(y - 54) + ' -4 ' + F(y - 66) + ' 4 ' + F(y - 92) + 'C22 ' + F(y - 66) + ' 24 ' + F(y - 56) + ' 38 ' + F(y - 64) + 'C34 ' + F(y - 42) + ' 50 ' + F(y - 30) + ' 38 ' + F(y) + 'z', 'rgb(240,104,72)', 0, 'bfl'], [0, 'f', 'M-20 ' + F(y) + 'C-28 ' + F(y - 28) + ' -8 ' + F(y - 34) + ' 2 ' + F(y - 58) + 'C12 ' + F(y - 36) + ' 28 ' + F(y - 26) + ' 20 ' + F(y) + 'z', GOLD, 0, 'bfl']]; } };
  const GL = { sunrise: ['rgb(255,190,92)', () => '<g class="bbr">' + Array.from({ length: 18 }, (_, i) => i).filter((i) => Math.abs(Math.sin((i * TAU) / 18)) > 0.6).map((i) => '<path d="M0 -140V-' + (i % 2 ? 152 : 164) + '" transform="rotate(' + (i * 360) / 18 + ')" stroke="rgb(255,206,120)" stroke-width="6" stroke-linecap="round"/>').join('') + '</g>'], lagoon: ['rgb(74,214,206)', () => [132, 154].map((r, i) => '<g class="bbr' + (i ? ' b2' : '') + '"><circle r="' + r + '" fill="none" stroke="rgb(110,228,218)" stroke-width="' + (i ? 2.5 : 4) + '"/></g>').join('')], storm: ['rgb(150,120,255)', () => [[-140, -70, 1], [128, -92, 2], [-128, 56, 3], [142, 30, 1]].map(([x, y, k]) => '<g class="bzp b' + k + '"><path d="M' + x + ' ' + y + 'l12 16l-13 4l14 20" fill="none" stroke="rgb(196,176,255)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g>').join('')], ember: ['rgb(255,110,72)', () => [-112, -76, -30, 24, 70, 114].map((x, i) => '<circle class="bem" style="animation-delay:-' + i * 0.7 + 's" cx="' + x + '" cy="' + (-20 - ((i * 37) % 90)) + '" r="' + (3 + (i % 3)) + '" fill="rgb(255,150,96)"/>').join('')] };
  // the patterns lie on the body, under its light and its face
  const PT = {
  spots: (c) => [[-58, -52, 21], [54, -62, 15], [72, 2, 12], [-70, 44, 14], [30, 66, 19], [-14, -82, 10]].map(([x, y, r]) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + mix(c, [40, 10, 60], 0.24) + '"/>').join(''),
  stripes: (c) => [-1, 1].map((q) => [-58, -22, 14].map((y, i) => '<path d="M' + q * 130 + ' ' + (y - 12) + 'L' + q * (40 + i * 7) + ' ' + (y + 4) + 'L' + q * 130 + ' ' + (y + 16) + 'z" fill="' + mix(c, [40, 10, 60], 0.3) + '"/>').join('')).join(''),
  belly: (c) => '<ellipse cx="0" cy="74" rx="66" ry="52" fill="' + mix(c, [255, 255, 255], 0.5) + '"/>',
  freckles: (c) => [[-70, 2], [-60, -8], [-50, 4], [-62, 12], [-78, -8], [70, 2], [60, -8], [50, 4], [62, 12], [78, -8], [-8, -66], [6, -74], [18, -62], [-22, -76]].map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="3.6" fill="' + mix(c, [60, 10, 40], 0.42) + '"/>').join(''),
  dip: (c) => '<path d="M-140 40q18 -16 35 0t35 0t35 0t35 0t35 0t35 0t35 0t35 0V140H-140z" fill="' + mix(c, [40, 10, 60], 0.28) + '"/>',
  patch: (c) => '<path d="M-78 -64C-40 -86 8 -64 4 -22C0 14 -40 24 -74 8C-110 -10 -108 -46 -78 -64z" fill="' + mix(c, [255, 255, 255], 0.46) + '"/>',
  cap: (c) => '<path d="M-140 -140H140V-44q-17 18 -34 2q-16 -12 -30 6q-18 22 -38 0q-14 -14 -30 0q-22 18 -40 -2q-16 -14 -30 0q-20 16 -38 -6z" fill="' + mix(c, [255, 255, 255], 0.42) + '"/>',
  stars: (c) => [[-62, -50, 1.2], [58, -58, 0.9], [74, 34, 1], [-74, 44, 0.8], [8, 70, 1.1], [-20, -78, 0.7], [44, 78, 0.6], [-84, -6, 0.6]].map(([x, y, k]) => '<path transform="translate(' + x + ' ' + y + ') scale(' + k + ')" d="M0 -10L3 -3L10 0L3 3L0 10L-3 3L-10 0L-3 -3z" fill="' + mix(c, [255, 255, 255], 0.72) + '"/>').join('') };
  const parse = (t) => { const o = {}; (t || '').split(';').forEach((x) => { const i = x.indexOf(':'); if (i > 0) o[x.slice(0, i)] = x.slice(i + 1); }); return o; }, parts = (o) => [o.b, o.a].filter((k) => SG[k]).flatMap((k) => SG[k](o.s || 'born', o.c, k === o.a ? o.b : o.a));
  const svg = (o) => { const n = o.s || 'born', c = o.c || 'rgb(255,159,200)', d = path(n), I = 'bc' + ++id, L = parts({ ...o, c }), P = (l) => L.filter((p) => p[0] === l).map((p) => '<g class="bpt"><path d="' + p[2] + '" ' + (p[1] === 'f' ? 'fill="' + p[3] + '"' : 'fill="none" stroke-linecap="round" stroke-width="' + p[4] + '" stroke="' + p[3] + '"') + '/></g>').join(''), g = GL[o.g], up = o.f !== 'asleep', big = o.a === 'nightowl' || o.b === 'nightowl', R = 'M-400 -400H400V400H-400z' + d;
    const E = (x) => (o.f === 'happy' ? '<path d="M' + (x - 12) + ' -4q12 -18 24 0" fill="none" stroke="' + INK + '" stroke-width="6" stroke-linecap="round"/>' : !up ? '<path d="M' + (x - 14) + ' -3h28" stroke="' + INK + '" stroke-width="7" stroke-linecap="round"/>' : big ? '<circle cx="' + x + '" cy="-10" r="22" fill="' + WHT + '"/><circle cx="' + x + '" cy="-9" r="16" fill="' + INK + '"/><circle cx="' + (x + 5) + '" cy="-15" r="5.500" fill="' + WHT + '"/>' : '<ellipse cx="' + x + '" cy="-9" rx="9.500" ry="13.500" fill="' + INK + '"/>');
    return '<svg class="bsv" viewBox="-100 -96 200 184" aria-hidden="true">' + (g ? '<defs><radialGradient id="g' + I + '"><stop offset=".3" stop-color="' + g[0] + '" stop-opacity=".62"/><stop offset="1" stop-color="' + g[0] + '" stop-opacity="0"/></radialGradient></defs><circle r="190" fill="url(#g' + I + ')"/>' + g[1]() : '') + '<g class="' + (up && o.w > 55 ? 'blv' : '') + '">' + P(0) + '<clipPath id="' + I + '"><path d="' + d + '"/></clipPath><path class="bmain" d="' + d + '" fill="' + c + '"/>' + (o.m ? '<g clip-path="url(#' + I + ')"><path d="M8 -140C40 -60 -40 20 10 140H200V-140z" fill="' + o.m + '"/></g>' : '') + (PT[o.p] ? '<g clip-path="url(#' + I + ')">' + PT[o.p](c) + '</g>' : '') + '<g clip-path="url(#' + I + ')"><path d="' + R + '" fill-rule="evenodd" transform="translate(-19 -23)" fill="rgba(0,0,0,.16)"/><path d="' + R + '" fill-rule="evenodd" transform="translate(16 20)" fill="rgba(255,255,255,.26)"/>' + (o.r === 'gold' ? '<path d="M-96 -34L-60 -40L-46 -66L-20 -96M-60 -40L-66 44L-90 62M34 90L44 46L74 34L104 -10" fill="none" stroke="' + GOLD + '" stroke-width="5" stroke-linejoin="round"/>' : '') + '</g>' + (o.r === 'crown' ? [-60, -30, 0, 30, 60].map((x, i) => '<path transform="translate(' + x + ' ' + (T(n, x) - 24 - (i % 2) * 8) + ')" d="M0 -10L3 -3L10 0L3 3L0 10L-3 3L-10 0L-3 -3z" fill="' + GOLD + '"/>').join('') : '') + (o.f === 'none' ? '' : E(-32) + E(32) + (up ? '<path d="M-15 ' + (big ? 24 : 20) + 'q15 20 30 0" fill="none" stroke="' + INK + '" stroke-width="5.500" stroke-linecap="round"/><ellipse cx="-57" cy="24" rx="12" ry="6.500" fill="rgb(255,90,150)" opacity=".34"/><ellipse cx="57" cy="24" rx="12" ry="6.500" fill="rgb(255,90,150)" opacity=".34"/>' : '')) + P(1) + '</g></svg>'; };
  const made = new Map() // the same body is the same drawing, so a page drawn again changes nothing
  return Object.assign((o) => { const k = JSON.stringify(o); if (!made.has(k)) { if (made.size > 400) made.clear(); made.set(k, svg(o)) } return made.get(k) }, { path, parts })
})()
/** The same body for a canvas: its outline, as a path, and its signs [0 behind it or 1 before it, 'f' filled or 's' drawn, path, colour, width]. */
export const outline = (shape) => drawBody.path(shape)
export const signs = (shape, sign, colour) => drawBody.parts({ s: shape, a: sign, c: colour })

/** The colours to choose from; the server knows the same twelve (src/colours.ts). */
export const COLOURS = ['#FF9ECF', '#E3B878', '#A9B8FF', '#B7D36A', '#7FD0C2', '#F2A07B', '#C4A8FF', '#8FC7E8', '#E5D36B', '#E58FA8', '#9BD69B', '#D6AE9A']
export const GONE = '#7C868C'
/** One or two colours: those it got from its parents, or was given, or else the one of its number. */
export const coloursOf = (c) => {
  // only colours: these end up inside a drawing, and a creature on another computer says its own
  if (c.colours?.length && c.colours.every((x) => /^#[0-9a-f]{6}$/i.test(x))) return c.colours
  const n = String(c.id).split(':').reduce((a, x) => a * 31 + (Number(x.replace(/\D/g, '')) || 0), 0) + (c.lifeId ?? 1) - 1
  return [COLOURS[(((n - 1) % COLOURS.length) + COLOURS.length) % COLOURS.length]]
}
// a number stirred well, so that the patterns don't follow the colours round
const stir = (n) => { let h = Math.imul(n ^ (n >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return (h ^ (h >>> 16)) >>> 0 }
/** The patterns a body can have; 'plain' is none. The server knows the same nine (src/colours.ts). */
export const PATTERNS = ['spots', 'stripes', 'belly', 'freckles', 'dip', 'patch', 'cap', 'stars', 'plain']
/** Its pattern: the one it got from whom it takes after, or else the one of its number. It has it from its first day. */
export const patternOf = (c) => {
  if (!c) return 'plain'
  if (PATTERNS.includes(c.pattern)) return c.pattern
  const n = String(c.id).split(':').reduce((a, x) => a * 31 + (Number(x.replace(/\D/g, '')) || 0), 0) + (c.lifeId ?? 1) - 1
  return PATTERNS[stir(n) % PATTERNS.length]
}
/** The side a shape belongs to: each side has two shapes, its own name and that name with a 2. */
export const sideOf = (shape) => (typeof shape === 'string' && shape.endsWith('2') ? shape.slice(0, -1) : shape)
/** A creature keeps its colour through its life, the same on every page and on every visit. */
export const colourOf = (c) => (!c || c.alive === false ? GONE : coloursOf(c)[0])
const plain = (w, colour, awake, mix) => {
  const px = (v) => `${Math.max(2, Math.round(v))}px`, s = Math.max(2, Math.round(w * 0.1))
  const eye = (side) => (awake ? html`<i style=${`top:38%;${side}:29%;width:${px(w * 0.095)};height:${px(w * 0.135)};border-radius:50%`}></i>` : html`<i style=${`top:47%;${side}:24%;width:${px(w * 0.14)};height:${px(w * 0.035)};border-radius:3px`}></i>`)
  return html`<span class="cr-plain" style=${`background:${mix ? `linear-gradient(100deg,${colour} 56%,${mix} 57%)` : colour};box-shadow:inset -${s}px -${Math.round(s * 1.2)}px 0 rgba(0,0,0,.16),inset ${Math.round(s * 0.8)}px ${s}px 0 rgba(255,255,255,.26)`}>${eye('left')}${eye('right')}</span>`
}
/** Its body alone, as the text of an SVG: for the desktop app's menu, which has none of the pages' code. */
export const bodyOf = (c) => {
  const [colour, second] = coloursOf(c), pattern = patternOf(c), b = c.body
  return drawBody({ c: colour, s: b?.shape ?? 'born', b: b?.sign ?? '', a: b?.second ?? '', g: '', f: c.awake ? 'awake' : 'asleep', w: 40, r: '', ...(second ? { m: second } : {}), ...(pattern !== 'plain' ? { p: pattern } : {}) }).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
}
/** A creature, `w` wide. `c` is one of house.creatures; below 38 px it is drawn plain. Purely a picture: write its name and
 *  its state beside it, or give `label`. `colour` and `mix`: other colours than its own; a child that takes after two has a second one, `mix`.
 *  `mark`: 'gold' or 'crown', for one that lives long as it is. `pattern`: another one than its own; one that is gone has none. */
export function creature(c, w, o = {}) {
  const colour = o.colour ?? colourOf(c), mix = o.mix ?? (o.colour || !c || c.alive === false ? null : coloursOf(c)[1]), awake = o.awake ?? !!c?.awake, pattern = o.pattern ?? (o.colour || c?.alive === false ? 'plain' : patternOf(c)), face = o.face ?? (awake ? 'awake' : 'asleep'), b = o.body ?? c?.body
  const box = `width:${w}px;height:${Math.round(w * 0.92)}px`
  const inside = w < 38 ? plain(w, colour, awake, mix) : raw(drawBody({ c: colour, s: b?.shape ?? 'born', b: b?.sign ?? '', a: b?.second ?? '', g: b?.glow ?? '', f: face, w, r: o.mark ?? '', ...(mix ? { m: mix } : {}), ...(pattern !== 'plain' ? { p: pattern } : {}) }))
  const lit = awake && w >= 90 ? html`<span class="cgl" style=${`background:radial-gradient(closest-side,${colour},transparent)`}></span>` : ''
  return o.label ? html`<span class="cr" role="img" aria-label=${o.label} style=${box}>${lit}${inside}</span>` : html`<span class="cr" aria-hidden="true" style=${box}>${lit}${inside}</span>`
}
/** The colour one will have that nobody woke yet: always the same for a name. */
export const colourFor = (name) => COLOURS[[...name.trim().toLowerCase()].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 7) % COLOURS.length]
/** A draft of an agent, asleep. */
export const drafted = (name, w, body) => creature(null, w, { colour: colourFor(name), body, awake: false })
