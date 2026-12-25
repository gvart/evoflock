// The heap: everyone as one crowd that falls, leans and climbs on each other, in one canvas. Nothing they do is made up: who
// talks, doesn't answer or is angry comes from the server, and without anything new they only breathe, look around and hop.
import { colourOf, creature } from '../lib/creature.js'
import { still } from '../lib/ui.js'
import { text } from '../lib/view.js'

const TAU = Math.PI * 2, INK = '#1A1220'
const GLOW = { sunrise: '255,190,92', lagoon: '74,214,206', storm: '150,120,255', ember: '255,110,72' }
/** Its body as paths to draw with: the same drawing as everywhere else, taken apart. */
function shapeOf(c) {
  const box = document.createElement('template')
  box.innerHTML = text(creature(c, 50, { face: 'none' }))
  const main = box.content.querySelector('.bmain'), parts = [...box.content.querySelectorAll('.bpt > path')].map((p) => ({ front: !!(main.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING), fill: p.getAttribute('fill'), stroke: p.getAttribute('stroke'), width: Number(p.getAttribute('stroke-width')), path: new Path2D(p.getAttribute('d')) }))
  const d = main.getAttribute('d'), ring = new Path2D('M-400 -400H400V400H-400z'); ring.addPath(new Path2D(d))
  return { body: new Path2D(d), ring, parts }
}
const lookKey = (c) => JSON.stringify([c.lifeId, c.body])
let seed = 4711
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

/** heap(canvas, {press(creature, spot), away()}) then feed() with who lives here, and stop() at the end.
 *  feed.homes: Map of id to [where the middle of its group is, how wide its place is], both as parts of the width; without it all are one crowd.
 *  feed.hit: a Set of the ids that are meant, the others are pale; null for all. */
export function heap(canvas, on) {
  const g = canvas.getContext('2d'), quiet = still(), bodies = new Map()
  let all = [], W = 0, H = 0, R = 40, time = 0, last = 0, frame = 0, held = null, over = null, mouse = null, chosen = null, hit = null, homes = null, ties = [], marks = new Map(), acts = new Map(), low = 78

  // ---- who is there
  function feed(o) {
    marks = o.marks; ties = o.ties; chosen = o.chosen; hit = o.hit ?? null; homes = o.homes ?? null; low = o.low
    const ids = new Set(o.creatures.map((c) => String(c.id))), fresh = []
    for (const id of bodies.keys()) if (!ids.has(id)) bodies.delete(id)
    for (const c of o.creatures) {
      const id = String(c.id)
      let b = bodies.get(id)
      if (!b) { b = { id, size: 0.86 + rnd() * 0.3, x: 0, y: 0, vx: 0, vy: 0, a: 0, squash: 0, lx: 0, ly: 0, load: 0, phase: rnd() * 7, blink: rnd() * 5, next: 1 + rnd() * 5 }; bodies.set(id, b); fresh.push(b) }
      b.c = c; b.up = c.awake; b.name = o.nameOf(c); b.colour = colourOf(c)
      if (b.look !== lookKey(c)) { b.look = lookKey(c); b.shape = shapeOf(c) }
    }
    all = [...bodies.values()]
    acts = new Map()
    for (const t of ties) {
      if (t.talking) { acts.set(t.a, { act: 'talk', to: t.b }); acts.set(t.b, { act: 'talk', to: t.a }) }
      else if (t.line === 'angry') { acts.set(t.a, { act: 'angry', to: t.b }); acts.set(t.b, { act: 'angry', to: t.a }) }
      else if (t.line === 'silent') { if (t.silentA) acts.set(t.a, { act: 'away', to: t.b }); if (t.silentB) acts.set(t.b, { act: 'away', to: t.a }) }
    }
    measure()
    if (fresh.length) { place(fresh); if (quiet) for (let i = 0; i < 500; i++) step(1 / 60); else for (let i = 0; i < 20; i++) step(1 / 60) }
    if (quiet) paint()
  }
  function measure() {
    const w = canvas.clientWidth, h = canvas.clientHeight, n = all.length || 1, narrow = w < 600
    if (!w || !h) return false
    const dpr = Math.min(2, devicePixelRatio || 1)
    if (W !== w || H !== h || canvas.width !== Math.round(w * dpr)) { const from = W; W = w; H = h; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); if (from) for (const b of all) b.x *= W / from }
    g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
    // they fill about the same part of the picture, however many they are
    R = Math.min(narrow ? 58 : 92, H * (n < 6 ? 0.21 : 0.17), Math.sqrt((W * H * (narrow ? (n > 30 ? 0.42 : 0.3) : n > 45 ? 0.4 : n > 30 ? 0.34 : 0.26)) / (n * 3.5)))
    // in groups the fullest one says how big they can be
    if (homes) { const full = new Map(); for (const b of all) { const [x, w_] = homeOf(b); full.set(x, [(full.get(x)?.[0] ?? 0) + 1, w_]) } for (const [k, w_] of full.values()) R = Math.min(R, Math.sqrt((W * w_ * (H - low) * 0.62) / (Math.max(k, 3) * 3.5))) }
    for (const b of all) b.r = R * b.size
    return true
  }
  const homeOf = (b) => homes?.get(b.id) ?? [0.5, 1]
  /** Sleepers first, so they lie at the bottom; each group over its own place. */
  function place(list) {
    if (!W) return
    const parts = new Map()
    for (const b of list) { const k = homeOf(b)[0]; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(b) }
    for (const [mid, l] of parts) {
      const wide = homeOf(l[0])[1] * W, there = all.filter((b) => homeOf(b)[0] === mid).length, per = Math.max(3, Math.floor(wide / (R * 2.3))), base = l.length === there ? 0 : Math.ceil(there / per)
      l.sort((a, b) => Number(a.up) - Number(b.up)).forEach((b, k) => {
        const inRow = Math.min(per, l.length - Math.floor(k / per) * per), x = (k % per) - (inRow - 1) / 2
        b.x = W * mid + x * R * 2.3 + (rnd() - 0.5) * 8; b.y = H - 60 - (base + Math.floor(k / per)) * R * 2.2 - rnd() * 20
      })
    }
  }
  const ground = (x) => H - low - Math.sin((x / W) * Math.PI) * 14

  // ---- how they move
  function step(d) {
    if (!W || !d) return
    const h = d / 3
    for (let s = 0; s < 3; s++) {
      for (const b of all) {
        if (b === held && mouse) { b.vx = (mouse.x - b.x) * 14; b.vy = (mouse.y - b.y) * 14 } else { b.vy += 1500 * h; b.vx += (homeOf(b)[0] * W - b.x) * (homes ? 2.6 : 0.12) * h }
        b.vx *= 1 - 1.6 * h; b.x += b.vx * h; b.y += b.vy * h; b.load *= 0.9
      }
      for (let it = 0; it < 4; it++) {
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) apart(all[i], all[j])
        for (const b of all) {
          const low_ = ground(b.x) - b.r * 0.86
          if (b.y > low_) { b.y = low_; if (b.vy > 0) b.vy *= -0.18; b.vx *= 0.94 }
          if (b.x < b.r * 1.1) { b.x = b.r * 1.1; b.vx = Math.abs(b.vx) * 0.4 }
          if (b.x > W - b.r * 1.1) { b.x = W - b.r * 1.1; b.vx = -Math.abs(b.vx) * 0.4 }
          if (b.y < b.r && b !== held) { b.y = b.r; b.vy = Math.abs(b.vy) * 0.3 }
        }
      }
    }
    for (const b of all) { b.squash += (b.load * 0.13 - Math.min(0.12, Math.abs(b.vy) / 5200) - b.squash) * 0.12; b.a += (Math.max(-0.5, Math.min(0.5, b.vx / 420)) - b.a) * 0.12 }
  }
  function apart(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, near = (a.r + b.r) * 0.93, q = dx * dx + dy * dy
    if (q >= near * near || q < 0.01) return
    const l = Math.sqrt(q), u = dx / l, v = dy / l, push = (near - l) * 0.5, wa = a === held ? 0.1 : 1, wb = b === held ? 0.1 : 1
    a.x -= u * push * wa; a.y -= v * push * wa; b.x += u * push * wb; b.y += v * push * wb
    const along = (b.vx - a.vx) * u + (b.vy - a.vy) * v
    if (along < 0) { const k = along * 0.52; a.vx += u * k; a.vy += v * k; b.vx -= u * k; b.vy -= v * k }
    if (v > 0.35) b.load = Math.min(1, b.load + 0.06)
    if (v < -0.35) a.load = Math.min(1, a.load + 0.06)
    const side = (b.vx - a.vx) * -v + (b.vy - a.vy) * u
    a.vx -= v * side * 0.04; b.vx += v * side * 0.04
  }
  /** One that is awake hops now and then. */
  function think(d) { for (const b of all) { if (!b.up || b === held) continue; b.next -= d; if (b.next > 0) continue; b.next = 3 + rnd() * 9; b.vy -= 380 + rnd() * 260; b.vx += (rnd() - 0.5) * 320 } }

  // ---- how they look
  const line = (r, ex, ey, p) => { g.beginPath(); g.moveTo(p[0] * r + ex, p[1] * r + ey); if (p.length > 4) g.quadraticCurveTo(p[2] * r + ex, p[3] * r + ey, p[4] * r + ex, p[5] * r + ey); else g.lineTo(p[2] * r + ex, p[3] * r + ey); g.stroke() }
  const eye = (r, ex, ey, x, w, h) => { g.beginPath(); g.ellipse(x * r + ex, -0.1 * r + ey, w * r, h * r, 0, 0, TAU); g.fill() }
  function parts(b, front) { g.lineCap = 'round'; for (const p of b.shape.parts) { if (p.front !== front) continue; if (p.stroke) { g.strokeStyle = p.stroke; g.lineWidth = p.width; g.stroke(p.path) } else { g.fillStyle = p.fill; g.fill(p.path) } } }
  /** What it does is seen on the one that is chosen and on those it has to do with; the others stay calm. */
  const actOf = (b) => { const a = acts.get(b.id); return a && (a.act === 'talk' || (chosen && (b.id === chosen || a.to === chosen))) ? a : null }
  function one(b, pale) {
    const r = b.r, up = b.up || b === held, a = actOf(b), breath = quiet ? 0 : Math.sin(time * (up ? 2.4 : 1.2) + b.phase) * 0.018, k = r / 100
    g.save()
    g.globalAlpha = pale ? 0.22 : 1
    g.translate(b.x, b.y + r * 0.86); g.rotate(b.a); g.scale(1 + b.squash + breath, 1 - b.squash - breath); g.translate(0, -r * 0.9)
    const glow = GLOW[b.c.body?.glow]
    if (glow && !pale) { const q = g.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 1.7); q.addColorStop(0, `rgba(${glow},.6)`); q.addColorStop(1, `rgba(${glow},0)`); g.fillStyle = q; g.beginPath(); g.arc(0, 0, r * 1.7, 0, TAU); g.fill() }
    g.save(); g.scale(k, k)
    parts(b, false)
    if (b.id === chosen) { g.strokeStyle = colours.acc; g.lineWidth = 10 / k; g.lineJoin = 'round'; g.stroke(b.shape.body) }
    g.fillStyle = b.colour; g.fill(b.shape.body)
    g.save(); g.clip(b.shape.body)
    g.translate(-19, -23); g.fillStyle = 'rgba(0,0,0,.16)'; g.fill(b.shape.ring, 'evenodd')
    g.translate(35, 43); g.fillStyle = 'rgba(255,255,255,.26)'; g.fill(b.shape.ring, 'evenodd'); g.translate(-16, -20)
    if (a?.act === 'angry') { g.fillStyle = 'rgba(230,40,40,.22)'; g.fillRect(-200, -200, 400, 400) }
    if (!up) { g.fillStyle = 'rgba(20,18,40,.3)'; g.fillRect(-200, -200, 400, 400) }
    g.restore(); g.restore()
    face(b, r, up, a)
    g.save(); g.scale(k, k); parts(b, true); g.restore()
    g.restore()
  }
  function face(b, r, up, a) {
    const other = a && bodies.get(a.to)
    let tx = quiet ? 0 : Math.sin(time * 0.5 + b.phase * 3) * 0.5, ty = 0
    if (other) { const l = Math.hypot(other.x - b.x, other.y - b.y) || 1, s = a.act === 'talk' ? 1 : -1; tx = ((other.x - b.x) / l) * s; ty = s > 0 ? (other.y - b.y) / l : a.act === 'away' ? -0.6 : 0 }
    else if (mouse && Math.hypot(mouse.x - b.x, mouse.y - b.y) < r * 5) { const l = Math.hypot(mouse.x - b.x, mouse.y - b.y) || 1; tx = (mouse.x - b.x) / l; ty = (mouse.y - b.y) / l }
    const soft = quiet ? 1 : 0.12
    b.lx += (tx - b.lx) * soft; b.ly += (ty - b.ly) * soft
    const ex = b.lx * r * 0.16, ey = b.ly * r * 0.1, l = (...p) => line(r, ex, ey, p)
    g.fillStyle = g.strokeStyle = INK; g.lineCap = 'round'; g.lineWidth = Math.max(1.6, r * 0.07)
    if (!up) { l(-0.46, 0, -0.2, 0); l(0.2, 0, 0.46, 0); return }
    if (!quiet && (time + b.blink) % 4.3 < 0.12) { l(-0.4, -0.1, -0.22, -0.1); l(0.22, -0.1, 0.4, -0.1) } else { const q = b === held || b.load > 0.8 ? 0.12 : 0.09; eye(r, ex, ey, -0.31, q, q * 1.45); eye(r, ex, ey, 0.31, q, q * 1.45) }
    const angry = a?.act === 'angry', sad = !a && b.id === chosen && (b.c.feels?.valence ?? 0) < -0.25
    if (angry) { l(-0.5, -0.42, -0.18, -0.26); l(0.5, -0.42, 0.18, -0.26); l(-0.16, 0.34, 0, 0.2, 0.16, 0.34) }
    else if (sad) { l(-0.5, -0.28, -0.22, -0.4); l(0.5, -0.28, 0.22, -0.4); l(-0.13, 0.32, 0, 0.18, 0.13, 0.32) }
    else if (a?.act === 'talk' || b === held) { g.beginPath(); g.ellipse(ex, 0.26 * r + ey, r * 0.11, r * (b === held ? 0.14 : 0.05 + (quiet ? 0.04 : Math.abs(Math.sin(time * 9 + b.phase)) * 0.09)), 0, 0, TAU); g.fill() }
    else if (a?.act === 'away') l(-0.1, 0.27, 0.12, 0.25)
    else l(-0.17, 0.2, 0, 0.42, 0.17, 0.2)
    if (!angry && !sad) { g.fillStyle = 'rgba(255,90,150,.3)'; for (const x of [-0.56, 0.56]) { g.beginPath(); g.ellipse(x * r + ex * 0.6, 0.2 * r, r * 0.13, r * 0.08, 0, 0, TAU); g.fill() } }
  }
  /** The sign over one that needs you: its shape says which, not only its colour. */
  function sign(b, pale) {
    const m = marks.get(b.id)
    if (pale) return
    if (!m) { if (!b.up && b !== held && b.phase % 1 < 0.34) { const q = quiet ? 0.4 : (time * 0.35 + b.phase) % 1; g.globalAlpha = 1 - q; g.fillStyle = colours.t1; g.textAlign = 'center'; g.font = `700 ${14 + q * 6}px system-ui, sans-serif`; g.fillText('z', b.x + b.r * 0.4 + q * 12, b.y - b.r * 0.7 - q * 26); g.globalAlpha = 1 } return }
    const z = Math.max(13, b.r * 0.34), x = b.x + b.r * 0.62, y = Math.max(z + 2, b.y - b.r * 0.86) + (quiet ? 0 : Math.sin(time * 2.2 + b.phase) * 3)
    g.beginPath(); g.arc(x, y, z, 0, TAU); g.fillStyle = m.kind === 'failed' ? colours.danger : m.kind === 'wrote' ? colours.acc : colours.warn; g.fill()
    g.lineWidth = 3; g.strokeStyle = colours.ring; g.stroke()
    g.fillStyle = colours.bg; g.font = `800 ${Math.round(z * 1.3)}px system-ui, sans-serif`; g.textAlign = 'center'
    g.fillText(m.kind === 'failed' ? '!' : m.kind === 'wrote' ? '…' : '?', x, y + z * (m.kind === 'wrote' ? 0.22 : 0.45))
  }
  function thread(me, t) {
    const e = bodies.get(t.a === me.id ? t.b : t.a)
    if (!e) return
    g.beginPath(); g.setLineDash(t.line === 'silent' ? [3, 9] : []); g.lineWidth = 3; g.lineCap = 'round'; g.strokeStyle = t.line === 'angry' ? colours.danger : t.line === 'silent' ? colours.t2 : colours.rest
    if (t.line === 'angry') for (let i = 0; i <= 12; i++) { const u = i / 12, x = me.x + (e.x - me.x) * u, y = me.y + (e.y - me.y) * u + (i && i < 12 ? (i % 2 ? -7 : 7) : 0); if (i) g.lineTo(x, y); else g.moveTo(x, y) }
    else { g.moveTo(me.x, me.y); g.quadraticCurveTo((me.x + e.x) / 2, Math.min(me.y, e.y) - R * 1.1, e.x, e.y) }
    g.stroke(); g.setLineDash([])
  }
  let colours = {}
  function readColours() { const s = getComputedStyle(document.documentElement), v = (n) => s.getPropertyValue(n).trim(); colours = { acc: v('--acc'), warn: v('--warn'), danger: v('--danger'), t1: v('--t1'), t2: v('--t2'), bg: v('--bg'), ring: v('--sky-1'), rest: v('--day-rest'), surface: v('--surface') } }
  const mine = () => (chosen ? ties.filter((t) => t.line && (t.a === chosen || t.b === chosen)).slice(0, 4) : [])
  function paint() {
    if (!W) return
    readColours()
    g.clearRect(0, 0, W, H)
    const pale = (b) => !!hit && !hit.has(b.id), me = chosen && bodies.get(chosen), lines = mine(), order = [...all].sort((a, b) => b.y - a.y)
    for (const b of order) one(b, pale(b))
    if (me) { for (const t of lines) thread(me, t); one(me, false) }
    const friends = lines.map((t) => bodies.get(t.a === chosen ? t.b : t.a)).filter(Boolean)
    for (const b of friends) one(b, false)
    for (const b of order) sign(b, pale(b))
    const named = [...new Set([me, ...(W < 600 ? [] : friends), over])].filter(Boolean)
    g.font = '650 15px system-ui, sans-serif'; g.textAlign = 'center'
    for (const b of named) {
      const w = g.measureText(b.name).width + 18, y = Math.min(H - 14, b.y + b.r * 0.62), x = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, b.x))
      g.fillStyle = b === me ? colours.acc : colours.surface; g.beginPath(); g.roundRect(x - w / 2, y - 12, w, 24, 12); g.fill()
      g.fillStyle = b === me ? colours.bg : colours.t1; g.fillText(b.name, x, y + 5)
    }
  }

  // ---- the hand
  let from = null, under = null
  const at = (e) => { const b = canvas.getBoundingClientRect(); mouse = { x: ((e.clientX - b.left) / b.width) * W, y: ((e.clientY - b.top) / b.height) * H }; let hit = null, best = Infinity; for (const x of all) { const d = Math.hypot(x.x - mouse.x, x.y - mouse.y); if (d < x.r * 1.08 && d < best) { best = d; hit = x } } return hit }
  const events = {
    pointerdown(e) { if (e.button) return; under = at(e); from = [e.clientX, e.clientY]; if (under && e.pointerType !== 'touch' && !quiet) { held = under; canvas.setPointerCapture(e.pointerId) } },
    pointermove(e) { const b = at(e); canvas.style.cursor = held ? 'grabbing' : b ? 'grab' : 'default'; canvas.dataset.id = b?.id ?? ''; if (over !== b) { over = b; if (quiet) paint() } },
    pointerup(e) {
      const b = under
      if (held) { held.vx = Math.max(-1200, Math.min(1200, held.vx)); held.vy = Math.max(-1200, Math.min(1200, held.vy)) }
      held = under = null
      if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 8) { if (b) { if (!quiet) b.vy -= 220; on.press(b.id, { x: b.x, y: b.y, r: b.r, w: W, h: H }) } else on.away() }
      from = null
      if (e.pointerType === 'touch') { mouse = over = null }
    },
    pointercancel() { held = under = from = mouse = null },
    pointerleave() { if (!held) { mouse = over = null; if (quiet) paint() } },
  }
  for (const [k, fn] of Object.entries(events)) canvas.addEventListener(k, fn)

  const go = (n) => {
    frame = requestAnimationFrame(go)
    const d = Math.min(0.04, (n - last) / 1000); last = n
    if (document.hidden || !canvas.clientWidth) return
    if (canvas.clientWidth !== W || canvas.clientHeight !== H) measure()
    time += d; think(d); step(d); paint()
  }
  const sized = new ResizeObserver(() => { if (quiet && measure()) { for (let i = 0; i < 200; i++) step(1 / 60); paint() } })
  sized.observe(canvas)
  if (!quiet) frame = requestAnimationFrame((n) => { last = n; go(n) })
  return { feed, spot: (id) => { const b = bodies.get(String(id)); return b ? { x: b.x, y: b.y, r: b.r, w: W, h: H } : null }, stop() { cancelAnimationFrame(frame); sized.disconnect(); for (const [k, fn] of Object.entries(events)) canvas.removeEventListener(k, fn) } }
}
