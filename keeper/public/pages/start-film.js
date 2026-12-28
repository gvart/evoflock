// The film of the welcome, 12 seconds, once: one agent gets a job, a team shares one, two of them are mixed, their child does
// it better, and there are many. frame(t) draws any moment of it, so it can't drift and can be stopped anywhere. After the
// end the small world goes on turning. Lengths are steps of that world, which has a radius of R; z is pixels to a step.
import { outline, signs } from '../lib/creature.js'

export const END = 12.7
const TITLE = END - 0.9, JUMP = END - 0.6
const TAU = Math.PI * 2, R = 1000, HIT = 1.02, AWAY = 9.35 // when the star lands, and when we begin to move away
const PINK = 'rgb(255,158,208)', SAND = 'rgb(236,190,122)', BLUE = 'rgb(169,184,254)', INK = 'rgb(26,18,32)', GOLD = 'rgb(255,214,140)', WARM = 'rgb(255,226,150)'
const WORDS = [[1.3, 2.6, 'Give one a job.'], [2.7, 4.3, 'Or give it to a team.'], [4.4, 5.95, 'See who does what.'], [6.1, 7.8, 'Mix the best two.'], [7.95, 9.5, 'Give the child the same tests.'], [9.75, 11.2, 'Keep what works.']]

// ---- numbers
const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), at = (t, a, b) => cl((t - a) / (b - a)), lp = (a, b, k) => a + (b - a) * k
const io = (k) => k * k * k * (k * (6 * k - 15) + 10), out = (k) => 1 - (1 - k) ** 3, spr = (t, f = 9, d = 5) => (t <= 0 ? 0 : 1 - Math.exp(-d * t) * Math.cos(f * t))
const rnd = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x) }
const round = (a) => Math.atan2(Math.sin(a), Math.cos(a)) // an angle between -PI and PI
const mixc = (a, b, k) => a.map((v, i) => Math.round(lp(v, b[i], k))), rgb = (c, a = 1) => `rgba(${c.join(',')},${a})`, num = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number)
const bez = (a, b, c, d, k) => { const m = 1 - k; return [0, 1].map((i) => m * m * m * a[i] + 3 * m * m * k * b[i] + 3 * m * k * k * c[i] + k * k * k * d[i]) }
const jump = (t, a, b, h) => { const k = at(t, a, b); return k <= 0 || k >= 1 ? 0 : 4 * k * (1 - k) * h }
const land = (t, a) => (t > a && t < a + 0.8 ? Math.exp(-(t - a) * 7) * Math.cos((t - a) * 22) * 0.26 : 0)
const blink = (t, p) => { const q = (t + p) % 2.7; return q < 0.13 ? Math.abs(q - 0.065) / 0.065 : 1 }

// ---- who and what is there at the end
const SHAPES = ['explorer', 'maker', 'friend', 'finisher', 'dreamer', 'calm', 'daring', 'born'], COLOURS = [[255, 158, 208], [236, 190, 122], [143, 203, 139], [127, 208, 194], [240, 154, 122], [196, 164, 245], [241, 211, 107], [150, 178, 250]].map((c) => rgb(c))
const crowd = (n) => Array.from({ length: n }, (_, i) => { const a = round(((i + 1.5) / (n + 2)) * TAU); return { a: a + (rnd(i) - 0.5) * 0.07, z: lp(70, 104, rnd(i + 40)), s: SHAPES[(i * 5 + 1) % 8], sign: SHAPES[(i * 3 + 2) % 7], c: COLOURS[(i * 5 + 3) % 8], m: i % 4 === 1 ? COLOURS[(i * 3 + 1) % 8] : null, d: AWAY + 0.4 + Math.abs(a) * 0.52 + rnd(i + 9) * 0.16, ph: rnd(i + 70) * 6, nap: i % 7 === 3 } })
const TREES = Array.from({ length: 30 }, (_, i) => ({ a: (i / 30) * TAU + rnd(i + 200) * 0.14, h: lp(90, 190, rnd(i + 230)), k: i % 3 })).filter((x) => Math.abs(round(x.a)) > 0.42)
const HOMES = [-0.62, 0.74, 1.62, -1.5, 2.5, -2.4]
const STARS = Array.from({ length: 260 }, (_, i) => [rnd(i + 300), rnd(i + 700), rnd(i + 900) ** 3 * 1.7 + 0.5, rnd(i + 1200), 0.3 + rnd(i + 33) * 0.7])
const LAMPS = Array.from({ length: 17 }, (_, i) => [i * 2.4 + 0.5, 0.14 + 0.72 * Math.sqrt((i + 0.4) / 17), rnd(i + 800)])
const ROADS = LAMPS.flatMap(([a, d], i) => LAMPS.map(([b, e], j) => [i, j, Math.hypot(Math.sin(a) * d - Math.sin(b) * e, Math.cos(a) * d - Math.cos(b) * e)]).filter((x) => x[1] > i && x[2] < 0.42)).sort((x, y) => x[2] - y[2]).slice(0, 22)
const GROUND = [[0.32, 0.5, 0.2, 0], [2.1, 0.55, 0.26, 1], [-1.25, 0.42, 0.24, 0], [-2.5, 0.66, 0.17, 1], [1.2, 0.8, 0.13, 0], [0, 0.02, 0.15, 1]] // meadows and water: where, how far in, how big, water
// the sky: night, one working day, the night of a birth, then the evening it all ends in, or the day when the app is light
const SKIES = { night: [[7, 9, 30], [28, 24, 66], [74, 48, 96]], warm: [[38, 42, 104], [150, 88, 142], [255, 168, 132]], day: [[28, 98, 160], [92, 172, 208], [206, 228, 214]], evening: [[12, 15, 44], [40, 33, 78], [96, 60, 108]], light: [[178, 208, 230], [206, 222, 235], [240, 230, 226]] }
const DARK = { night: 1, evening: 0.9, warm: 0.35, day: 0, light: 0 }

/** Plays it on a canvas. `from`: the second to begin at, END when it was seen before. `still`: only the last picture.
 *  `onend` is called when the title may come. Gives {skip, stop, now}. */
export function film(cv, { from = 0, still = false, light = false, onend = () => {} } = {}) {
  const g = cv.getContext('2d'), W = cv.clientWidth, H = cv.clientHeight, phone = W < 960, Q = Math.min(2, Math.max(1.5, devicePixelRatio || 1))
  cv.width = W * Q; cv.height = H * Q
  const folk = crowd(phone ? 20 : 26), pairs = Array.from({ length: phone ? 7 : 10 }, (_, i) => [(i * 5 + 2) % folk.length, (i * 5 + 4 + (i % 3)) % folk.length])

  // ---- drawing a body, as everywhere in the app
  const shapes = {}, marks = {}
  const shapeOf = (s) => (shapes[s] ??= new Path2D(outline(s))), marksOf = (s, k, c) => (marks[s + k + c] ??= signs(s, k, c).map((x) => ({ layer: x[0], fill: x[1] === 'f', p: new Path2D(x[2]), c: x[3], w: x[4] })))
  function body(o) { // x y z(size) rot c m s signs:[[sign, scale]] eye look joy sx sy rim
    const P = shapeOf(o.s), z = o.z / 100, up = o.eye ?? 1
    g.save(); g.translate(o.x, o.y); g.rotate(o.rot || 0); g.scale(z * (o.sx || 1), z * (o.sy || 1)); g.translate(0, -87); g.lineCap = 'round'
    const mark = (layer) => { for (const [name, k] of o.signs ?? []) if (k > 0.01) for (const x of marksOf(o.s, name, o.c)) if (x.layer === layer) { g.save(); g.translate(0, -40); g.scale(k, k); g.translate(0, 40); if (x.fill) { g.fillStyle = x.c; g.fill(x.p) } else { g.strokeStyle = x.c; g.lineWidth = x.w; g.stroke(x.p) } g.restore() } }
    mark(0)
    g.fillStyle = o.c; g.fill(P); g.save(); g.clip(P)
    if (o.m) { g.fillStyle = o.m; g.beginPath(); g.moveTo(8, -140); g.bezierCurveTo(40, -60, -40, 20, 10, 140); g.lineTo(200, 140); g.lineTo(200, -140); g.fill() }
    if (o.z > 26) {
      for (const [dx, dy, f] of [[-19, -23, 'rgba(0,0,0,.17)'], [16, 20, 'rgba(255,255,255,.28)']]) { const around = new Path2D(); around.rect(-400, -400, 800, 800); around.addPath(P); g.save(); g.translate(dx, dy); g.fillStyle = f; g.fill(around, 'evenodd'); g.restore() }
      if (o.rim > 0.01) { const q = g.createRadialGradient(-30, -60, 10, -30, -60, 230); q.addColorStop(0, `rgba(255,255,255,${0.5 * o.rim})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(-140, -140, 280, 280) }
    }
    g.restore()
    const [lx, ly] = o.look ?? [0, 0]; g.fillStyle = g.strokeStyle = INK
    for (const x of [-32, 32]) {
      if (o.joy) { g.lineWidth = 6.5; g.beginPath(); g.moveTo(x - 12, -4); g.quadraticCurveTo(x, -22, x + 12, -4); g.stroke() } else if (up < 0.15) { g.lineWidth = 7; g.beginPath(); g.moveTo(x - 13, -3); g.lineTo(x + 13, -3); g.stroke() } else {
        g.beginPath(); g.ellipse(x + lx, -9 + ly, 10, 14.5 * up, 0, 0, TAU); g.fill()
        if (o.z > 40) { g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(x + lx + 3.4, -14 * up + ly, 3.6 * up, 0, TAU); g.fill(); g.fillStyle = INK }
      }
    }
    if (up > 0.5) { g.lineWidth = 5.5; g.beginPath(); g.moveTo(-15 + lx, 20 + ly * 0.6); g.quadraticCurveTo(lx, (o.joy ? 46 : 36) + ly * 0.6, 15 + lx, 20 + ly * 0.6); g.stroke(); g.fillStyle = 'rgba(255,90,150,.34)'; for (const x of [-57, 57]) { g.beginPath(); g.ellipse(x + lx, 24, 12, 6.5, 0, 0, TAU); g.fill() } }
    mark(1); g.restore()
  }
  // soft light, drawn once for each colour
  const lights = {}
  function glow(x, y, r, c, a) {
    if (a <= 0.004 || r <= 0) return
    let s = lights[c]
    if (!s) { s = lights[c] = document.createElement('canvas'); s.width = s.height = 128; const q = s.getContext('2d'), h = q.createRadialGradient(64, 64, 0, 64, 64, 64), n = num(c); for (const [p, v] of [[0, 1], [0.18, 0.62], [0.42, 0.22], [0.7, 0.06], [1, 0]]) h.addColorStop(p, rgb(n, v)); q.fillStyle = h; q.fillRect(0, 0, 128, 128) }
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, a); g.drawImage(s, x - r, y - r, 2 * r, 2 * r); g.restore()
  }
  /** One of the three lines of a job, `r` half its width: `done` 0 to 1 is how much of it is written. */
  function piece(x, y, r, done, colour, a = 1) {
    if (r < 2) return
    const h = r * 0.52, box = x - r + h / 2, from = x - r + h, wide = 2 * r - h * 1.5, tick = at(done, 0.85, 1)
    g.save(); g.globalAlpha = a; g.lineCap = g.lineJoin = 'round'
    g.fillStyle = 'rgb(255,250,240)'; g.beginPath(); g.roundRect(x - r, y - h / 2, 2 * r, h, h * 0.32); g.fill()
    g.lineWidth = h * 0.24; g.strokeStyle = 'rgba(26,18,50,.2)'; g.beginPath(); g.moveTo(from + h * 0.12, y); g.lineTo(from + wide, y); g.stroke()
    if (done > 0) { g.strokeStyle = colour; g.beginPath(); g.moveTo(from + h * 0.12, y); g.lineTo(from + h * 0.12 + (wide - h * 0.12) * done, y); g.stroke() }
    g.fillStyle = tick ? 'rgb(46,140,92)' : 'rgba(26,18,50,.2)'; g.beginPath(); g.arc(box, y, h * (0.27 + 0.06 * Math.sin(tick * Math.PI)), 0, TAU); g.fill()
    if (tick) { g.strokeStyle = 'rgb(255,250,240)'; g.lineWidth = h * 0.09; g.beginPath(); g.moveTo(box - h * 0.12, y); g.lineTo(box - h * 0.03, y + h * 0.1); g.lineTo(box + h * 0.13, y - h * 0.1); g.stroke() }
    g.restore()
  }
  const LINE = 0.6 // from one line of a job to the next, in half widths

  // ---- where we look from
  const U = Math.min(W * (phone ? 0.0021 : 0.0013), H * 0.00185), last = phone ? { x: W * 0.5, y: H * 0.245, r: W * 0.255 } : { x: W * 0.745, y: H * 0.5, r: Math.min(H * 0.265, W * 0.19) }
  const PATH = [[0, 0.9, 0, 0.7], [1.1, phone ? 0.98 : 0.94, 0, 0.7], [2.2, phone ? 1.06 : 0.88, 0, 0.72], [3, phone ? 0.5 : 0.84, 0, 0.72], [5.7, phone ? 0.52 : 0.87, 0, 0.72], [6.6, phone ? 0.66 : 0.88, 0.18, 0.73], [AWAY, phone ? 0.69 : 0.92, 0.18, 0.73]] // second, closeness, angle, height of the ground
  function camera(t) {
    let i = 0
    while (i < PATH.length - 2 && t >= PATH[i + 1][0]) i++
    const a = PATH[i], b = PATH[i + 1], k = io(at(t, a[0], b[0])), z = lp(a[1], b[1], k) * U, away = io(at(t, AWAY, AWAY + 3.15)), py = H * lp(a[3], b[3], k)
    // moving away looks even when the zoom moves in powers
    const zz = z * (last.r / R / z) ** away, q = away ** 1.6
    return { z: zz, x: lp(W / 2, last.x, q), y: away ? lp(py, last.y - last.r, q) + R * zz : py + R * z, r: -lp(a[2], b[2], k) * (1 - away) - (away ? 0.55 * away + Math.max(0, t - AWAY - 2.65) * 0.02 : 0) }
  }
  function sky(t) {
    const S = [[0, 'night'], [2.2, 'night'], [2.9, 'warm'], [3.5, 'day'], [5.6, 'day'], [6.6, 'warm'], [8, 'night'], [AWAY, 'night'], [light ? 10.6 : 12, light ? 'warm' : 'evening'], [12.4, light ? 'light' : 'evening']]
    let i = S.length - 1
    while (i > 0 && t < S[i][0]) i--
    const a = S[i], b = S[i + 1] ?? a, k = a === b ? 0 : io(at(t, a[0], b[0]))
    return [SKIES[a[1]].map((c, j) => mixc(c, SKIES[b[1]][j], k)), lp(DARK[a[1]], DARK[b[1]], k)]
  }
  function words(t, a, b, s) {
    if (t < a || t > b) return
    const size = phone ? Math.min(40, W * 0.1) : Math.min(76, W * 0.053), gone = at(t, b - 0.28, b), lines = [[]]
    g.save(); g.font = `700 ${size}px system-ui,-apple-system,"Segoe UI",sans-serif`; if ('letterSpacing' in g) g.letterSpacing = `${-size * 0.035}px`
    let x = 0, n = 0
    const space = g.measureText(' ').width
    for (const w of s.split(' ')) { const m = g.measureText(w).width; if (x + m > W - 40) { lines.push([]); x = 0 } lines.at(-1).push([w, x, m]); x += m + space }
    lines.forEach((l, j) => { const wide = l.at(-1)[1] + l.at(-1)[2]; for (const [w, wx] of l) { const k = out(at(t, a + n * 0.09, a + n * 0.09 + 0.42)); n++; g.globalAlpha = k * (1 - gone); g.fillStyle = 'rgb(255,250,240)'; g.fillText(w, W / 2 - wide / 2 + wx, H * (phone ? 0.84 : 0.91) + (j - (lines.length - 1) / 2) * size * 1.08 + (1 - k) * size * 0.55 - gone * size * 0.3) } })
    g.restore()
  }

  function frame(t) {
    const C = camera(t), z = C.z, rr = R * z, far = io(at(t, AWAY, AWAY + 3.15)), [S, night] = sky(t), day = 1 - night
    const shake = t > HIT && t < HIT + 0.5 ? Math.exp(-(t - HIT) * 9) * 13 : 0
    const pos = (a, h) => { const q = a + C.r; return [C.x + Math.sin(q) * (R + h) * z, C.y - Math.cos(q) * (R + h) * z, q] }, seen = (p, m = 160) => p[0] > -m && p[0] < W + m && p[1] > -m && p[1] < H + m
    const standing = (p, fn) => { g.save(); g.translate(p[0], p[1]); g.rotate(p[2]); fn(); g.restore() }
    const shadow = (p, s, k = 1) => standing(p, () => { g.fillStyle = `rgba(4,8,24,${0.34 * k})`; g.beginPath(); g.ellipse(0, 5 * z, s * 0.82 * (0.6 + 0.4 * k), s * 0.16, 0, 0, TAU); g.fill() })
    const sparks = (x, y, since, wide, n, colours) => { if (since > 0 && since < 0.7) for (let j = 0; j < n; j++) { const a = (j / n) * TAU, d = (70 + wide * out(since / 0.7)) * z; glow(x + Math.cos(a) * d, y + Math.sin(a) * d, (4 + 22 * (1 - since / 0.7)) * z, colours[j % colours.length], 1 - since / 0.7) } }
    g.setTransform(Q, 0, 0, Q, 0, 0)

    const G = g.createLinearGradient(0, 0, 0, H); S.forEach((c, i) => G.addColorStop([0, 0.55, 1][i], rgb(c))); g.fillStyle = G; g.fillRect(0, 0, W, H)
    // stars: nearer ones move more
    if (night > 0.01) for (const [x, y, r, p, near] of phone ? STARS.slice(0, 130) : STARS) { const a = night * (0.45 + 0.55 * Math.sin(t * (1 + p * 2) + p * 40)) * (0.5 + 0.5 * p); if (a < 0.03) continue; g.fillStyle = `rgba(255,248,232,${a})`; g.beginPath(); g.arc(((x + C.r * 0.05 * near + 2) % 1) * W, lp(y * H, H / 2 + (y * H - H / 2) * 0.86, far * near), r, 0, TAU); g.fill() }
    // the sun of the one working day
    const noon = at(t, 2.5, 7.2)
    if (noon > 0 && noon < 1) { const a = Math.PI * (1 - noon), x = W / 2 + Math.cos(a) * W * 0.46, y = H * 0.66 - Math.sin(a) * H * 0.5, r = phone ? 24 : 42; glow(x, y, r * 7, GOLD, 0.9); g.fillStyle = 'rgb(255,240,206)'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill() }

    g.save(); g.translate(Math.sin(t * 91) * shake, Math.cos(t * 77) * shake)
    // far hills, only while we are near
    const near = 1 - at(t, AWAY + 0.05, AWAY + 1.15)
    if (near > 0) [[0.16, 0.55, 0.13, 31], [0.3, 0.63, 0.1, 57]].forEach(([slow, y, h, seed], j) => {
      g.globalAlpha = near; g.fillStyle = rgb(mixc(mixc(S[1], S[2], 0.35), mixc([16, 14, 44], [22, 84, 104], day), 0.45 + j * 0.25)); g.beginPath(); g.moveTo(-60, H + 40)
      for (let x = -60; x <= W + 60; x += 24) { const u = (x / W) * 4 + seed - C.r * slow * 9; g.lineTo(x, H * (y - h * (0.5 + 0.3 * Math.sin(u) + 0.2 * Math.sin(u * 2.3 + 1)) + (1 - near) * 0.5)) }
      g.lineTo(W + 60, H + 40); g.fill(); g.globalAlpha = 1
    })

    // ---- the world: trees and homes grow when many come
    if (far > 0.05) glow(C.x, C.y, rr * 1.75, 'rgb(90,190,235)', 0.5 * far * (light ? 0.35 : 1))
    const E1 = mixc([44, 104, 104], [112, 176, 128], day), E2 = mixc([22, 40, 74], [46, 110, 116], day), grow = (a) => spr(t - (AWAY + 0.25 + Math.abs(round(a)) * 0.5), 8, 5)
    for (const x of TREES) { const k = grow(x.a), p = pos(x.a, -6); if (k > 0.01 && seen(p)) standing(p, () => {
      g.scale(z * k, z * k); g.fillStyle = rgb(mixc(E2, [60, 40, 60], 0.4)); g.fillRect(-7, -x.h * 0.45, 14, x.h * 0.45); g.fillStyle = rgb(mixc([48, 132, 112], x.k ? [92, 170, 122] : [150, 120, 190], 0.45)); g.beginPath()
      if (x.k === 1) { g.moveTo(0, -x.h * 1.15); g.quadraticCurveTo(x.h * 0.2, -x.h * 0.6, x.h * 0.34, -x.h * 0.28); g.lineTo(-x.h * 0.34, -x.h * 0.28); g.quadraticCurveTo(-x.h * 0.2, -x.h * 0.6, 0, -x.h * 1.15) } else g.ellipse(0, -x.h * 0.7, x.h * 0.33, x.h * 0.42, 0, 0, TAU)
      g.fill()
    }) }
    HOMES.forEach((a, i) => { const k = grow(a), p = pos(a, -8); if (k <= 0.01 || !seen(p)) return
      standing(p, () => { g.scale(z * k, z * k); g.fillStyle = 'rgb(214,186,160)'; g.beginPath(); g.roundRect(-74, -96, 148, 100, 14); g.fill(); g.fillStyle = ['rgb(222,104,92)', 'rgb(150,120,208)', 'rgb(238,166,84)'][i % 3]; g.beginPath(); g.moveTo(-98, -88); g.quadraticCurveTo(-60, -186, 0, -188); g.quadraticCurveTo(60, -186, 98, -88); g.closePath(); g.fill(); g.fillStyle = 'rgb(66,44,58)'; g.beginPath(); g.roundRect(-20, -58, 40, 62, [20, 20, 0, 0]); g.fill(); g.fillStyle = 'rgb(255,220,130)'; for (const x of [-50, 50]) { g.beginPath(); g.arc(x, -48, 12, 0, TAU); g.fill() } })
      if (!light) glow(p[0], p[1] - 40 * z, 150 * z, 'rgb(255,200,110)', 0.5 * k) })
    if (far > 0.02) { const q = g.createRadialGradient(C.x - rr * 0.35, C.y - rr * 0.45, rr * 0.1, C.x, C.y, rr); q.addColorStop(0, rgb(mixc(E1, [255, 255, 255], 0.12))); q.addColorStop(0.55, rgb(E1)); q.addColorStop(1, rgb(E2)); g.fillStyle = q } else { const q = g.createLinearGradient(0, C.y - rr, 0, C.y - rr + H * 0.42); q.addColorStop(0, rgb(E1)); q.addColorStop(1, rgb(E2)); g.fillStyle = q }
    g.beginPath(); g.arc(C.x, C.y, rr, 0, TAU); g.fill(); g.save(); g.clip()
    for (const [a, d, s, water] of GROUND) standing([C.x + Math.sin(a + C.r) * d * rr, C.y - Math.cos(a + C.r) * d * rr, a + C.r], () => { g.fillStyle = water ? rgb(mixc([72, 158, 204], E1, 0.25), 0.85 * far) : rgb(mixc(E1, [150, 210, 140], 0.3), 0.7 * far); g.beginPath(); g.ellipse(0, 0, s * rr * 1.25, s * rr * 0.72, 0, 0, TAU); g.fill() })
    if (far > 0.05) { // lamps and the roads between them
      const lit = LAMPS.map(([a, d, p]) => [C.x + Math.sin(a + C.r) * d * rr, C.y - Math.cos(a + C.r) * d * rr, p]); g.lineCap = 'round'
      ROADS.forEach(([i, j], n) => { const A = lit[i], B = lit[j], from = AWAY + 1.25 + n * 0.07, k = out(at(t, from, from + 0.5)); if (k <= 0) return; g.strokeStyle = `rgba(255,232,176,${0.3 * far})`; g.lineWidth = Math.max(1, 5 * z); g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(lp(A[0], B[0], k), lp(A[1], B[1], k)); g.stroke(); const v = (t * 0.45 + n * 0.37) % 1; if (t > AWAY + 2.25) glow(lp(A[0], B[0], v), lp(A[1], B[1], v), 26 * z + 3, 'rgb(255,240,200)', 0.9 * Math.sin(v * Math.PI)) })
      lit.forEach(([x, y, p], n) => { const from = AWAY + 0.95 + n * 0.06, k = at(t, from, from + 0.3); glow(x, y, (62 + 30 * p) * z, 'rgb(255,206,128)', k * (0.75 + 0.25 * Math.sin(t * 2 + p * 9))); g.fillStyle = `rgba(255,248,224,${k})`; g.beginPath(); g.arc(x, y, (8 + 6 * p) * z, 0, TAU); g.fill() })
    }
    g.lineWidth = Math.max(2, 13 * z); g.strokeStyle = `rgba(190,255,226,${light ? 0.5 : 0.34})`; g.beginPath(); g.arc(C.x, C.y, rr - 5 * z, 0, TAU); g.stroke()
    if (far > 0.1) { const q = g.createRadialGradient(C.x - rr * 0.5, C.y - rr * 0.6, rr * 0.5, C.x - rr * 0.2, C.y - rr * 0.2, rr * 1.35); q.addColorStop(0, 'rgba(6,8,30,0)'); q.addColorStop(1, `rgba(6,8,30,${0.6 * far * (light ? 0.5 : 1)})`); g.fillStyle = q; g.fillRect(C.x - rr, C.y - rr, 2 * rr, 2 * rr) }
    g.restore()
    if (z > U * 0.45) { g.strokeStyle = rgb(mixc(E1, [180, 240, 180], 0.3), cl((z / U - 0.45) * 3)); g.lineWidth = 3.4 * z; g.lineCap = 'round'; for (let i = -110; i < 120; i++) { const p = pos(i * 0.0085 + rnd(i + 500) * 0.012, -2), q = 6 + rnd(i + 90) ** 2 * 24, s = Math.sin(t * 2.6 + i) * 4; if (seen(p, 20)) standing(p, () => { g.scale(z, z); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(s * 0.4, -q * 0.6, s, -q); g.stroke() }) } }

    // ---- 1. a star falls, and somebody wakes
    const spot = pos(0, 0)
    if (t > 0.12 && t < HIT + 0.02) {
      const k = at(t, 0.12, HIT) ** 2.1, e = pos(0, 30), s0 = [e[0] + W * 0.36, -H * 0.12], P = (q) => bez(s0, [lp(s0[0], e[0], 0.45), H * 0.02], [lp(s0[0], e[0], 0.9), H * 0.2], e, q), p = P(k)
      for (let i = 26; i >= 0; i--) { const q = P(Math.max(0, k - i * 0.012 * (0.4 + k))), f = 1 - i / 27; glow(q[0], q[1], (16 + 40 * k) * f * (U / 1.2) * 1.4, i % 2 ? PINK : GOLD, 0.55 * f) }
      glow(p[0], p[1], 90 * U, 'rgb(255,244,214)', 1); g.fillStyle = 'rgb(255,252,240)'; g.beginPath(); g.arc(p[0], p[1], 9 * U, 0, TAU); g.fill()
    }
    if (t > HIT && t < HIT + 1.3) {
      const u = t - HIT; glow(spot[0], spot[1], (260 + 560 * out(at(u, 0, 0.5))) * z, 'rgb(255,226,190)', Math.exp(-u * 4.2) * 1.3)
      for (const i of [0, 1]) { const k = out(at(u, i * 0.1, i * 0.1 + 0.75)); if (k > 0 && k < 1) { g.strokeStyle = `rgba(255,220,236,${(1 - k) * 0.85})`; g.lineWidth = (1 - k) * 13 * z; g.beginPath(); g.ellipse(spot[0], spot[1], k * (430 - i * 130) * z, k * (92 - i * 28) * z, 0, 0, TAU); g.stroke() } }
      for (let i = 0; i < 30; i++) { const a = -Math.PI * (0.08 + 0.84 * rnd(i + 60)), v = 300 + 620 * rnd(i + 61), y = spot[1] + (Math.sin(a) * v * u + 760 * u * u) * z; if (y < spot[1] + 6) glow(spot[0] + Math.cos(a) * v * u * z, y, (9 + 13 * rnd(i)) * z * 1.6, i % 3 ? GOLD : PINK, 1.1 - u * 0.9) }
    }

    // ---- 2. a job: for one, then a third of it for each of three. The child of 4. gets one of its own
    const TEAM = [0, 0.29, -0.29], TINT = [PINK, SAND, BLUE], DEEP = ['rgb(232,86,160)', 'rgb(206,140,52)', 'rgb(96,116,226)'], working = t > 3.6 && t < 5, wob = Math.sin(t * 3) * 0.018, party = (p) => (t > AWAY + 0.65 ? Math.max(0, Math.sin(t * 5.2 + p)) * 26 : 0)
    const beat = (i) => (working ? Math.max(0, Math.sin((t - 3.6) * 9 + i * 2.1)) * 20 : 0), happy = (t > 5.55 && t < 6.05) || (t > 9.15 && t < AWAY + 1.05)
    // ---- 3. the three of them
    const hA = jump(t, 5.55, 5.95, 80) + jump(t, 6.98, 7.4, 90) + beat(0) + party(0), inn = spr(t - HIT - 0.1, 12, 6), stretch = wob - land(t, 5.95) - land(t, 7.4)
    if (t > HIT + 0.1) { const p = pos(0, hA); shadow(spot, 108 * z * inn, 1 - Math.min(0.8, hA / 260)); glow(p[0], p[1] - 90 * z, 330 * z, PINK, 0.42 * (1 - far * 0.85))
      body({ x: p[0], y: p[1], rot: p[2] + Math.sin(t * 2.2) * 0.02, z: 108 * z * inn, c: PINK, s: 'maker', signs: [['explorer', spr(t - 1.3, 13, 6)]], eye: at(t, 1.35, 1.5) * blink(t, 0.4), look: t < 3.6 && t > 1.5 ? [0, -9] : working ? [Math.sin(t * 9) * 4, -9] : t > 6 && t < 8 ? [11, t > 7.4 ? -10 : 0] : t > 8 && t < 9.2 ? [11, -6] : [0, 0], joy: happy, sx: 1 - stretch, sy: 1 + stretch, rim: 1 - at(t, HIT, 2.2) }) }
    const aM = 0.36, aK = aM / 2 // where the second of two stands, and their child
    const come = (i) => at(t, 2.35 + i * 0.12, 2.95 + i * 0.12), comer = (i, o) => { // hops in from the side
      const k = come(i); if (k <= 0) return
      const side = Math.sign(TEAM[i]), leaves = o.leaves ? at(t, 5.98, 6.5) : 0, a = o.leaves ? lp(lp(-1.05, TEAM[i], k), -1.05, leaves) : lp(lp(1.05, TEAM[i], k), aM, io(at(t, 5.98, 6.5))), h = (k < 1 ? 4 * k * (1 - k) * 230 : 0) + 4 * leaves * (1 - leaves) * 230 + beat(i) + (o.leaves ? jump(t, 5.55, 5.95, 80) : jump(t, 5.55, 5.95, 80) + jump(t, 6.98, 7.4, 90) + party(1.7)), p = pos(a, h), q = wob - land(t, 2.95 + i * 0.12) - land(t, 5.95) - (o.leaves ? 0 : land(t, 7.4))
      if (leaves >= 1) return
      shadow(pos(a, 0), 108 * z, 1 - Math.min(0.8, h / 330)); body({ x: p[0], y: p[1], rot: p[2] + (1 - k) * side * -0.5, z: 110 * z, c: TINT[i], s: o.s, signs: [[o.sign, 1]], eye: blink(t, 1.3 * i), look: t < 3.6 || working ? [0, -9] : !o.leaves && t > 6 && t < 9.2 ? [-11, t > 7.4 ? -8 : 0] : [0, 0], joy: happy, sx: 1 - q, sy: 1 + q })
    }
    comer(2, { s: 'born', sign: 'friend', leaves: true }); comer(1, { s: 'finisher', sign: 'finisher' })
    if (t > 1.45 && t < 6.3) {
      const drop = spr(t - 1.45, 8, 6), gone = at(t, 5.75, 6.25), whole = pos(0, lp(760, 322, drop) + gone * 260), size = 74 * z * (1 - gone * 0.55)
      for (const i of [0, 1, 2]) {
        const go = io(at(t, 3.0 + i * 0.05, 3.55 + i * 0.05)), back = io(at(t, 5.1, 5.55)), away = go * (1 - back), own = [pos(TEAM[i], 150)[0], pos(TEAM[i], 296)[1]], arc = 4 * away * (1 - away) * 70 * z, done = io(at(t, 3.7 + i * 0.12, 4.75 + i * 0.12))
        const x = lp(whole[0], own[0], away), y = lp(whole[1] + (i - 1) * LINE * size, own[1], away) - arc
        if (done > 0 && done < 1) glow(x, y, 120 * z, TINT[i], 0.5 + 0.3 * Math.sin(t * 14 + i)); piece(x, y, size, done, DEEP[i], 1 - gone)
      }
      sparks(whole[0], whole[1], t - 5.55, 200, 16, [GOLD, 'rgb(127,216,255)']); glow(whole[0], whole[1], 260 * z, WARM, at(t, 5.45, 5.6) * (1 - gone) * 0.4)
    }

    // ---- 4. two of them, and what they make
    const up = pos(aK, 372)
    if (t > 6.95 && t < 8.1) {
      const fade = 1 - at(t, 7.82, 8.02), kh = at(t, 7, 7.85), N = 72, open = (v) => Math.abs(v - 0.5) * 2 >= 1 - kh * 1.02
      const strand = (v, w) => { const b = pos(lp(0.012, aM - 0.012, v), 214 + 158 * Math.sin(v * Math.PI)), an = v * 11 - t * 5 + w * Math.PI, r = Math.sin(an) * 34 * z * Math.sin(v * Math.PI) ** 0.45, n = Math.cos(v * Math.PI) * 0.75; return [b[0] - r * n, b[1] - r * Math.sqrt(1 - n * n), Math.cos(an)] }
      const line = (A, B, w, c, a) => { g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.stroke() }
      g.lineCap = 'round'
      for (let i = 2; i < N - 1; i += 3) if (open(i / N)) line(strand(i / N, 0), strand(i / N, 1), 3.2 * z, 'rgb(255,246,230)', 0.55 * fade)
      for (const front of [false, true]) for (const w of [0, 1]) for (let i = 0; i < N; i++) { const v = i / N; if (!open(v) || !open(v + 1 / N)) continue; const A = strand(v, w), B = strand(Math.min(1, v + 1 / N), w), c = w ? SAND : PINK; if ((A[2] > 0) !== front) continue; line(A, B, (7 + 5 * (A[2] + 1) / 2) * z, c, fade * (0.6 + 0.2 * (A[2] + 1))); if (i % 6 === 0) glow(A[0], A[1], 32 * z, c, 0.55 * fade) }
      g.globalAlpha = 1; const k = at(t, 7.35, 7.85); glow(up[0], up[1], 210 * z * k, 'rgb(255,244,220)', k * fade * 1.1)
    }
    if (t > 7.85) {
      const u = t - 7.85, flash = Math.exp(-u * 5); glow(up[0], up[1], 640 * z, 'rgb(255,240,214)', flash * 0.95); sparks(up[0], up[1], u, 300, 26, [SAND, PINK])
      const kf = at(t, 7.98, 8.3), h = kf < 1 ? 290 * (1 - kf * kf) : jump(t, 9.12, 9.5, 90) + party(0.8), p = pos(aK, h), q = wob - land(t, 8.3) * 1.3 - land(t, 9.5)
      shadow(pos(aK, 0), 78 * z, 1 - Math.min(0.9, h / 460)); body({ x: p[0], y: p[1], rot: p[2], z: 84 * z * spr(t - 7.88, 11, 6), c: PINK, m: SAND, s: 'maker', signs: [['finisher', 1], ['explorer', 1]], eye: at(t, 8.3, 8.42) * blink(t, 0.9), look: t < 9.12 ? [0, -9] : [0, 0], sx: 1 - q, sy: 1 + q, joy: happy, rim: flash })
      if (t > 8.35 && t < AWAY + 1.1) { // all of it, alone, in a third of the time
        const gone = at(t, AWAY + 0.5, AWAY + 1.05), o = pos(aK, lp(760, 330, spr(t - 8.35, 10, 7)) + gone * 200), size = 82 * z * (1 - gone * 0.55); [0, 1, 2].forEach((i) => piece(o[0], o[1] + (i - 1) * LINE * size, size, io(at(t, 8.62 + i * 0.14, 8.86 + i * 0.14)), DEEP[i % 2], 1 - gone))
        const full = at(t, 9.12, 9.24); glow(o[0], o[1], 380 * z, WARM, full * (1 - gone) * 0.45); sparks(o[0], o[1], t - 9.12, 330, 26, [GOLD, SAND, PINK])
        if (full) { g.strokeStyle = GOLD; g.globalAlpha = 1 - gone; g.lineCap = 'round'; g.lineWidth = 6 * z; for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU + t * 0.5, r0 = size * 1.24, r1 = r0 + 24 * z * spr(t - 9.12, 12, 6); g.beginPath(); g.moveTo(o[0] + Math.cos(a) * r0, o[1] + Math.sin(a) * r0); g.lineTo(o[0] + Math.cos(a) * r1, o[1] + Math.sin(a) * r1); g.stroke() } g.globalAlpha = 1 }
      }
    }

    // ---- 5. many of them, and what they tell each other
    for (const x of folk) {
      const u = t - x.d
      if (u <= 0) continue
      const kf = at(u, 0, 0.42), nap = x.nap && t > END - 0.8, h = kf < 1 ? 520 * (1 - kf * kf) : u > 0.8 && !nap ? Math.max(0, Math.sin(t * (2.2 + (x.ph % 1)) + x.ph)) ** 3 * 60 : 0, a = x.a + (Math.abs(x.a) < 0.62 ? Math.sign(x.a - aK) * 0.32 : 0) + (nap ? 0 : Math.sin(t * 0.32 + x.ph) * 0.035), p = pos(a, h)
      if (!seen(p)) continue
      const q = kf >= 1 && u < 1.2 ? -Math.exp(-(u - 0.42) * 7) * Math.cos((u - 0.42) * 22) * 0.3 : Math.sin(t * 3 + x.ph) * 0.02
      if (kf >= 1 && u < 0.85) { const v = (u - 0.42) / 0.43; standing(pos(a, 0), () => { g.fillStyle = `rgba(220,250,236,${0.45 * (1 - v)})`; for (const s of [-1, 1]) { g.beginPath(); g.arc(s * (60 + 70 * v) * z, -8 * z, (16 + 12 * v) * z, 0, TAU); g.fill() } }) }
      body({ x: p[0], y: p[1], rot: p[2], z: x.z * z * Math.min(1, u * 6), c: x.c, m: x.m, s: x.s, signs: [[x.sign, 1]], eye: nap ? 0 : blink(t, x.ph), look: [Math.sin(t * 0.8 + x.ph) * 8, 0], joy: u < 1.3 || h > 34, sx: 1 - q, sy: 1 + q })
    }
    pairs.forEach(([i, j], n) => {
      const a = folk[i], b = folk[j], from = Math.max(a.d, b.d) + 0.6 + n * 0.08, D = round(b.a - a.a), k = ((t - from) % (2.2 + n * 0.17)) / 1.15
      if (t < from || Math.abs(D) > 1.5 || k > 1.15) return
      for (let e = 0; e < 14; e++) { const v = k - e * 0.024; if (v < 0 || v > 1) continue; const p = pos(a.a + D * v, 130 + Math.sin(v * Math.PI) * (110 + Math.abs(D) * 170)); glow(p[0], p[1], (46 - e * 2.4) * z + 1.5, [GOLD, 'rgb(127,216,255)', PINK][n % 3], (1 - e / 15) * (light ? 1 : 0.95)) }
    })
    g.restore()
    for (const [a, b, s] of WORDS) words(t, a, b, s)
    const dark = 1 - at(t, 0, 0.35); if (dark > 0) { g.fillStyle = `rgba(5,6,18,${dark})`; g.fillRect(0, 0, W, H) }
  }

  // ---- the clock
  let raf = 0, start = null, now = still ? END + 4 : from, ended = false
  const end = () => { if (!ended) { ended = true; onend() } }
  const tick = (n) => { raf = requestAnimationFrame(tick); start ??= n - now * 1000; now = (n - start) / 1000; frame(now); if (now >= TITLE) end() }
  if (still) { frame(now); queueMicrotask(end) } else raf = requestAnimationFrame(tick)
  return { get now() { return now }, frame, skip() { if (!still && now < JUMP) { now = JUMP; start = null; end() } }, stop() { cancelAnimationFrame(raf) } }
}
