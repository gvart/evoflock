// Films a page in the browser: an agent says what is done on it, a pointer does it at the speed of a person, and out comes a film
// without sound, with the second at which each step began. There is no screen where agents live, so the browser draws for itself.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { run } from "./film-check.ts";

export const DOES = ["click", "drag", "type", "press", "point", "scroll", "open", "wait"] as const;
export interface Step { do: typeof DOES[number]; on?: string; text?: string; seconds?: number; pixels?: number; /** for drag: what it is let go on, by its words or a selector; or how far to the right, with `pixels` for down */ onto?: string; right?: number; /** 2: a double click */ times?: number; /** something else that stays in the picture while it is near */ also?: string; /** a sound that begins with this step: its file, and how long it is */ say?: { file: string; seconds: number }; /** how near the picture is while this is done; 1 or nothing: all of it is seen */ zoom?: number }
export interface Shoot { page: string; width: number; height: number; scale: number; fps: number; steps: Step[]; /** false: no pointer is drawn, for titles and drawings that move by themselves */ pointer?: boolean }
export interface Shot { seconds: number; /** when each step began, when it was clicked, and where it was done */ steps: { at: number; what: string; clicked?: number; where?: [number, number, number, number]; /** when its sound begins */ said?: number }[]; /** how many different pictures came in a second while something moved */ pictures: number; last: Buffer; stopped?: string }
export const LONGEST = 300;
/** Between two voices; seconds. */
export const BREATH = 0.1;
const KEYS: Record<string, [string, number, string?]> = { Enter: ["Enter", 13, "\r"], Tab: ["Tab", 9], Escape: ["Escape", 27], Backspace: ["Backspace", 8], Delete: ["Delete", 46], ArrowUp: ["ArrowUp", 38], ArrowDown: ["ArrowDown", 40], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39], PageDown: ["PageDown", 34], PageUp: ["PageUp", 33], Home: ["Home", 36], End: ["End", 35], Space: ["Space", 32, " "] };
const wait = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms); });
const s1 = (n: number) => Math.round(n * 10) / 10;

/** A browser that is installed on this computer, for who lives on it itself. */
export function browserHere(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | null {
  const own = path.join(home, ".local", "bin");
  for (const dir of (env.PATH ?? "").split(path.delimiter)) if (dir && dir !== own) for (const n of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) { const f = path.join(dir, n); if (fs.existsSync(f)) return f; }
  const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return fs.existsSync(mac) ? mac : null;
}

/** The browser, spoken to over two pipes: no port that somebody else here could use. */
class Browser {
  private n = 0;
  private asked = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private p: ChildProcess;
  private err = "";
  on: Record<string, (p: any) => void> = {};
  session: string | undefined;
  constructor(program: string, dir: string, size: string) {
    this.p = spawn(program, ["--headless=new", "--remote-debugging-pipe", `--user-data-dir=${dir}`, `--window-size=${size}`, "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--force-color-profile=srgb", "about:blank"], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], detached: true });
    this.p.stderr!.on("data", (b: Buffer) => { this.err = (this.err + b.toString()).slice(-4000); });
    const gone = (e: Error) => { for (const a of this.asked.values()) a.no(e); this.asked.clear(); };
    this.p.on("error", gone);
    this.p.on("exit", () => gone(new Error(`the browser stopped: ${this.err.trim().split("\n").at(-1)?.slice(0, 300) ?? ""}`)));
    (this.p.stdio[3] as Writable).on("error", () => { /* its end says why */ });
    let got: Buffer[] = [];
    (this.p.stdio[4] as Readable).on("data", (b: Buffer) => {
      for (let i; (i = b.indexOf(0)) >= 0; b = b.subarray(i + 1)) { got.push(b.subarray(0, i)); const m = JSON.parse(Buffer.concat(got).toString()); got = []; this.heard(m); }
      if (b.length) got.push(b);
    });
  }
  private heard(m: any): void {
    if (m.id === undefined) { this.on[m.method]?.(m.params); return; }
    const a = this.asked.get(m.id);
    this.asked.delete(m.id);
    if (m.error) a?.no(new Error(m.error.message)); else a?.ok(m.result);
  }
  ask(method: string, params: object = {}): Promise<any> {
    if (this.p.exitCode !== null || this.p.signalCode) return Promise.reject(new Error("the browser stopped"));
    return new Promise((ok, no) => {
      const id = ++this.n, late = setTimeout(() => { this.asked.delete(id); no(new Error("the page did not answer for 30 seconds")); }, 30_000);
      this.asked.set(id, { ok: (v) => { clearTimeout(late); ok(v); }, no: (e) => { clearTimeout(late); no(e); } });
      (this.p.stdio[3] as Writable).write(`${JSON.stringify({ id, method, params, ...(this.session ? { sessionId: this.session } : {}) })}\0`);
    });
  }
  async value(code: string): Promise<any> {
    const r = await this.ask("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split("\n")[0]!.slice(0, 300));
    return r.result.value;
  }
  async end(): Promise<void> {
    const gone = new Promise<void>((ok) => { if (this.p.exitCode !== null || this.p.signalCode) ok(); else this.p.once("exit", () => ok()); });
    try { process.kill(-this.p.pid!, "SIGKILL"); } catch { this.p.kill("SIGKILL"); }
    await Promise.race([gone, wait(3000)]);
  }
}

// What runs in the page: a pointer that is drawn, as no screen shows one, and finding what a step is about
const IN_PAGE = `(() => { if (window !== top || window.__film) return; const f = window.__film = { x: -99, y: -99 }; let el;
const show = () => { if (!document.documentElement) return; if (!el) { el = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('aria-hidden', 'true'); el.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;overflow:visible;transform-origin:12.5% 8%';
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M3 2l0 17 4.5-4 3 7 3-1.3-3-6.7 6 0z'); p.setAttribute('fill', '#111'); p.setAttribute('stroke', '#fff'); p.setAttribute('stroke-width', '1.5'); p.setAttribute('stroke-linejoin', 'round'); el.append(p); }
  const size = Math.round(Math.max(28, Math.min(innerWidth, innerHeight) * .05)); el.style.width = el.style.height = size + 'px'; if (!el.isConnected) document.documentElement.append(el); el.style.translate = (f.x - size / 8) + 'px ' + (f.y - size / 12) + 'px' };
const ease = (t) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const over = (ms, step) => new Promise((ok) => { const a = performance.now(), go = () => { const t = Math.min(1, (performance.now() - a) / ms); step(ease(t)); t < 1 ? requestAnimationFrame(go) : ok() }; go() });
// what can be pressed here and how it is found, for whoever named something that isn't there
const css = (e, up = 0) => { const own = e.id ? '#' + CSS.escape(e.id) : e.tagName.toLowerCase() + [...e.classList].map((c) => '.' + CSS.escape(c)).join(''); return up > 4 || !e.parentElement || every(own).length === 1 ? own : css(e.parentElement, up + 1) + ' > :nth-child(' + ([...e.parentElement.children].indexOf(e) + 1) + ')' };
f.names = () => { const l = []; const hand = (e) => e && e.nodeType === 1 && getComputedStyle(e).cursor === 'pointer'; for (const e of every('body *').filter((e) => e.namespaceURI !== 'http://www.w3.org/2000/svg' && seen(e) && (e.matches('a,button,input,textarea,select,summary,[role=button],[role=tab],[role=menuitem],[title]') || (hand(e) && !hand(e.parentElement))))) { const t = [e.getAttribute('aria-label'), e.title, e.innerText, e.getAttribute('placeholder')].map((x) => String(x ?? '').trim().replace(/\\s+/g, ' ')).find(Boolean), n = t ? t.slice(0, 40) : css(e); if (n && !l.includes(n)) l.push(n); if (l.length > 59) break } return l };
f.field = (on) => !!f.find(on)?.matches('input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=range],[type=color]),textarea');
f.show = show; f.at = (x, y) => { f.x = x; f.y = y; show() };
f.move = (x, y, ms) => { const a = f.x, b = f.y; return over(ms, (t) => f.at(a + (x - a) * t, b + (y - b) * t)) };
f.press = () => { el.animate([{ scale: 1 }, { scale: .8 }, { scale: 1 }], { duration: 220 }); const r = document.createElement('div'); r.style.cssText = 'all:initial;position:fixed;width:44px;height:44px;box-sizing:border-box;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1.5px #0008,inset 0 0 0 1.5px #0008;pointer-events:none;z-index:2147483646;left:' + (f.x - 22) + 'px;top:' + (f.y - 22) + 'px'; r.setAttribute('aria-hidden', 'true');
  document.documentElement.append(r); r.animate([{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 480, easing: 'ease-out', fill: 'forwards' }).onfinish = () => r.remove() };
f.hide = (v) => { el.style.transition = 'opacity .15s'; el.style.opacity = v ? 0 : 1 };
const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' };
// an editor often shows what is made in a frame of the same place: that is part of the page, and where it stands counts
const docs = (d = document) => [d, ...[...d.querySelectorAll('iframe')].filter(seen).flatMap((i) => { try { return i.contentDocument ? docs(i.contentDocument) : [] } catch { return [] } })];
const every = (css) => docs().flatMap((d) => [...d.querySelectorAll(css)]);
const said = new WeakSet();
// a plain word such as HTML or Link is what stands on the page before it is the name of a tag
f.find = (on) => { const css = () => { try { return every(on).filter(seen)[0] } catch {} }, word = /^[\\w-]+$/.test(on.trim()), first = word ? null : css(); if (first) return first;
  const want = on.trim().toLowerCase().replace(/\\s+/g, ' '), says = (e) => [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.title, e.innerText ?? e.textContent, e.type === 'submit' || e.type === 'button' ? e.value : ''].filter(Boolean).map((s) => String(s).trim().toLowerCase().replace(/\\s+/g, ' '));
  const all = every('body *').filter((e) => e.namespaceURI !== 'http://www.w3.org/2000/svg' && seen(e)), rank = (e) => (e.matches('a,button,input,textarea,select,summary,label,[role=button],[role=tab],[role=link],[role=menuitem]') ? 0 : 1);
  for (const same of [(s) => s === want, (s) => s.includes(want)]) { const hit = all.filter((e) => says(e).some(same)).sort((a, b) => rank(a) - rank(b) || a.textContent.length - b.textContent.length || (a.contains(b) ? 1 : b.contains(a) ? -1 : 0))[0]; if (hit) { said.add(hit); return hit } const c = word && css(); if (c) return c } return null };
// what was found by its words is where the words are: a line of text is often as wide as the page
f.box = (e, whole) => { let r = e.getBoundingClientRect(); if (!whole && said.has(e) && !e.matches('a,button,input,textarea,select,summary,label,[role]')) { const g = e.getRootNode({ composed: true }).createRange(); g.selectNodeContents(e); const q = g.getBoundingClientRect(); if (q.width > 0 && q.width < r.width) r = q } let x = r.left, y = r.top, k = 1; for (let w = e.getRootNode({ composed: true }).defaultView; w && w !== window; w = w.parent) { const i = w.frameElement, b = i.getBoundingClientRect(), z = b.width / i.offsetWidth || 1; x = b.left + (i.clientLeft + x) * z; y = b.top + (i.clientTop + y) * z; k *= z } return [x, y, r.width * k, r.height * k] };
f.to = async (on) => { const e = f.find(on); if (!e) return null; const b = f.box(e); if (b[1] < 40 || b[1] + b[3] > innerHeight - 40) { e.scrollIntoView({ behavior: 'smooth', block: 'center' }); let last = NaN, still = 0; for (let i = 0; i < 120 && still < 6; i++) { await new Promise(requestAnimationFrame); const t = f.box(e)[1]; still = t === last ? still + 1 : 0; last = t } } return f.box(e) };
f.typing = (on) => { const e = f.find(on); if (!e) return null; let a = document.activeElement; while (a?.tagName === 'IFRAME' && a.contentDocument) a = a.contentDocument.activeElement; return a === e || (a?.isContentEditable && a.contains(e)) ? f.box(e) : null };
f.scroll = (by, ms) => { const e = [...document.elementsFromPoint(f.x, f.y)].find((x) => x !== document.documentElement && x !== document.body && x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY)) ?? document.scrollingElement, a = e.scrollTop; return over(ms, (t) => e.scrollTo({ top: a + by * t, behavior: 'instant' })) };
if (document.documentElement) show(); document.addEventListener('DOMContentLoaded', show) })()`;

/** How the picture goes near and back out, for ffmpeg: a piece of the picture that glides from one place to the next. Between pixels too, or slow movement trembles. null: it stays as it is. */
export function camera(steps: (Shot["steps"][number] & { zoom?: number })[], end: number, width: number, height: number, fps: number): string | null {
  const all = [0, 0, width, height], GLIDE = 0.8, moves: { at: number; by: number[] }[] = [], away: [number, number][] = [];
  let now = all, last: number[] | undefined;
  for (const s of steps) {
    last = s.where ?? last;
    let to = all;
    if (s.zoom && s.zoom > 1 && last) {
      const [x, y, w, h] = last as [number, number, number, number], z = Math.max(1, Math.min(s.zoom, (width * 0.9) / w, (height * 0.9) / h)), pw = width / z, ph = height / z;
      const left = Math.min(width - pw, Math.max(0, x + w / 2 - pw / 2)), top = Math.min(height - ph, Math.max(0, y + h / 2 - ph / 2));
      to = [left, top, left + pw, top + ph];
    }
    if (to.every((v, i) => Math.abs(v - now[i]!) < 1)) continue;
    moves.push({ at: Math.min(s.at, Math.max(0, end - GLIDE)), by: to.map((v, i) => v - now[i]!) });
    if (to !== all && now.every((v, i) => v === all[i])) away.push([moves.at(-1)!.at, end + 1]);
    if (to === all) away.at(-1)![1] = moves.at(-1)!.at + GLIDE;
    now = to;
  }
  if (!moves.length) return null;
  // each move adds its part, softly at both ends
  const side = (i: number) => `'${all[i]}${moves.map((m) => { const t = `clip((on/${fps}-${m.at.toFixed(2)})/${GLIDE},0,1)`; return Math.abs(m.by[i]!) < 0.01 ? "" : `+(${m.by[i]!.toFixed(2)})*pow(${t},2)*(3-2*${t})`; }).join("")}'`;
  const [l, t, r, b] = [side(0), side(1), side(2), side(3)];
  return `perspective=x0=${l}:y0=${t}:x1=${r}:y1=${t}:x2=${l}:y2=${b}:x3=${r}:y3=${b}:sense=source:interpolation=cubic:eval=frame:enable='${away.map(([x, y]) => `between(t,${x.toFixed(2)},${y.toFixed(2)})`).join("+")}'`;
}

export async function filmPage(program: string, to: string, o: Shoot, home: string): Promise<Shot> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "page-film-")), b = new Browser(program, path.join(tmp, "profile"), `${o.width},${o.height}`);
  const address = (v: string): string => {
    if (/^https?:\/\//i.test(v)) return v;
    // one page for several titles: what stands after ? or # is for the page
    const own = (x: string) => path.resolve(home, x.replace(/^~(?=\/|$)/, os.homedir())), cut = fs.existsSync(own(v)) ? v.length : v.search(/[?#]/), f = own(cut < 0 ? v : v.slice(0, cut));
    if (!fs.existsSync(f)) throw new Error(`there is no page ${v}: give the path of an HTML file, or an address with http`);
    return pathToFileURL(f).href + (cut < 0 ? "" : v.slice(cut));
  };
  try {
    const first = address(o.page);
    b.session = (await b.ask("Target.attachToTarget", { targetId: (await b.ask("Target.createTarget", { url: "about:blank" })).targetId, flatten: true })).sessionId;
    // what the picture goes near to is filmed larger, so that it stays sharp
    const near = Math.min(Math.max(1, ...o.steps.map((s) => s.zoom ?? 1)), 1.5, Math.max(1, 2880 / Math.max(o.width, o.height)));
    const w = Math.round(o.width / o.scale), h = Math.round(o.height / o.scale), W = Math.round(o.width * near), H = Math.round(o.height * near);
    await b.ask("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: o.scale * near, mobile: false });
    await b.ask("Page.enable"); await b.ask("Page.addScriptToEvaluateOnNewDocument", { source: o.pointer === false ? `${IN_PAGE}; __film.show = () => {}; __film.at = (x, y) => { __film.x = x; __film.y = y }; document.querySelector('svg[aria-hidden][style*="2147483647"]')?.remove()` : IN_PAGE });
    // a question of the page would hold everything up, and no picture shows it
    b.on["Page.javascriptDialogOpening"] = () => { void b.ask("Page.handleJavaScriptDialog", { accept: true }).catch(() => {}); };
    const open = async (url: string) => {
      const loaded = new Promise<void>((ok) => { b.on["Page.loadEventFired"] = () => ok(); });
      const r = await b.ask("Page.navigate", { url });
      if (r.errorText) throw new Error(`${url} could not be opened (${r.errorText})${/INTERNET|NAME_NOT|ADDRESS_UNREACH|TUNNEL|PROXY/.test(r.errorText) ? ". Without the internet only your own pages can be" : ""}`);
      if (r.loaderId) await Promise.race([loaded, wait(20_000)]);
      await b.value("document.fonts.ready.then(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1)))))");
    };
    // where the pointer is, also on the page that a click leads to
    let hand = [w / 2, Math.round(h * 0.6)];
    const place = () => b.value(`window.__film?.at(${hand[0]}, ${hand[1]})`).catch(() => {});
    b.on["Page.domContentEventFired"] = () => { void place(); };
    await open(first); await place();
    // what moves by itself begins with the film, not while it is made ready
    await b.value("window.__held = document.getAnimations().filter((a) => a.playState === 'running').map((a) => { a.pause(); a.currentTime = 0; return a }); 1"); await wait(300);

    // ---- pictures come when something on the page changed, each with its time
    const shots: { at: number; file: string }[] = [], writing: Promise<void>[] = [];
    let full = 0;
    b.on["Page.screencastFrame"] = (f) => {
      void b.ask("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
      const at = Number(f.metadata?.timestamp) || Date.now() / 1000, last = shots.at(-1);
      if (last && at - last.at < 0.6 / o.fps) return;
      const file = path.join(tmp, `${shots.length}.jpg`), data = Buffer.from(f.data, "base64");
      full += data.length;
      if (full > 3 * 1024 ** 3) return;
      shots.push({ at, file }); writing.push(fs.promises.writeFile(file, data));
    };
    await b.ask("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1, maxWidth: W, maxHeight: H });
    await b.value("window.__held?.forEach((a) => a.play())").catch(() => {});
    const began = Date.now() / 1000, now = () => Date.now() / 1000 - began, done: Shot["steps"] = [];
    let stopped: string | undefined;
    let held = false, load: object | null = null;
    const mouse = (type: string, x: number, y: number, n = 1) => b.ask("Input.dispatchMouseEvent", { type, x, y, ...(type === "mouseMoved" ? (held ? { button: "left", buttons: 1 } : {}) : { button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: n }) });
    // what a page gives to be dragged as the browser's own is held here, as there is no screen to drag it over
    await b.ask("Input.setInterceptDrags", { enabled: true });
    b.on["Input.dragIntercepted"] = (p) => { load = p.data; };
    const over = (type: string, x: number, y: number) => b.ask("Input.dispatchDragEvent", { type, x, y, data: load });
    const drag = async (x0: number, y0: number, x1: number, y1: number, ms: number) => {
      load = null; held = true;
      await mouse("mousePressed", x0, y0); await wait(180);
      try {
        const move = b.value(`__film.move(${x1}, ${y1}, ${ms})`), end = Date.now() + ms;
        // the page is told where the drawn pointer is, all along the way
        for (let inside = false; ;) {
          const last = Date.now() >= end, [x, y] = last ? [x1, y1] : await b.value("[__film.x, __film.y]") as [number, number];
          if (load) { if (!inside) { inside = true; await over("dragEnter", x, y); } await over("dragOver", x, y); } else await mouse("mouseMoved", x, y);
          if (last) break;
          await wait(25);
        }
        await move; await wait(250);
        if (load) { await over("dragOver", x1, y1); await over("drop", x1, y1); }
      } finally { held = false; await mouse("mouseReleased", x1, y1); load = null; }
    };
    const go = async (s: Step, mark: Shot["steps"][number]) => {
      if (!s.on) return;
      // it was clicked just now: the hands are at the keys
      const typing = s.do === "type" && await b.value(`__film.typing(${JSON.stringify(s.on)})`);
      if (typing) { mark.where = typing.map((n: number) => Math.round(n * o.scale)); return; }
      await b.value("__film.hide(false)");
      let box: number[] | null = null;
      // what a click before it opened may need a moment
      for (let i = 0; i < 25 && !box; i++) { box = await b.value(`__film.to(${JSON.stringify(s.on)})`); if (!box) await wait(200); }
      if (!box) throw new Error(`there is nothing on the page that is, or says, “${s.on}”. What can be pressed there now: ${(await b.value("__film.names()") as string[]).join(" | ")}`);
      const [x, y, bw, bh] = box as [number, number, number, number], at = s.do === "click" && (s.times ?? 1) < 2 ? 0.72 : 0.5, field = await b.value(`__film.field(${JSON.stringify(s.on)})`), tx = Math.min(w - 2, Math.max(1, x + Math.min(bw * (field ? 0.3 : at), 200))), ty = Math.min(h - 2, Math.max(1, y + bh * (field ? 0.6 : at))); // beside the words, not on them
      mark.where = [x, y, bw, bh].map((n) => Math.round(n * o.scale)) as [number, number, number, number];
      await b.value(`__film.move(${tx}, ${ty}, ${Math.round((s.do === "point" && s.seconds ? Math.min(s.seconds, 3) : 0.7) * 1000)})`);
      hand = [tx, ty]; await mouse("mouseMoved", tx, ty);
      if (s.do === "click" || s.do === "type") { await wait(120); mark.clicked = s1(now()); for (let n = 1; n <= (s.times ?? 1); n++) { await b.value("__film.press()"); await mouse("mousePressed", tx, ty, n); await wait(70); await mouse("mouseReleased", tx, ty, n); await wait(n < (s.times ?? 1) ? 90 : 150); } }
      if (s.do === "drag") {
        let to: number[] = [tx + (s.right ?? 0), ty + (s.pixels ?? 0)];
        if (s.onto) { const e = await b.value(`((e) => e && __film.box(e, true))(__film.find(${JSON.stringify(s.onto)}))`) as number[] | null; if (!e) throw new Error(`there is nothing on the page that is, or says, “${s.onto}”`); to = [e[0]! + e[2]! / 2, e[1]! + e[3]! / 2]; }
        const x1 = Math.min(w - 2, Math.max(1, to[0]!)), y1 = Math.min(h - 2, Math.max(1, to[1]!));
        // the picture shows both ends of the way
        const l = Math.min(x, x1), t = Math.min(y, y1); mark.where = [l, t, Math.max(x + bw, x1) - l, Math.max(y + bh, y1) - t].map((n) => Math.round(n * o.scale)) as [number, number, number, number];
        await wait(120); mark.clicked = s1(now()); await b.value("__film.press()");
        await drag(tx, ty, x1, y1, Math.round((s.seconds ?? Math.min(2.5, 0.8 + Math.hypot(x1 - tx, y1 - ty) / 900)) * 1000));
        hand = [x1, y1];
      }
    };
    await wait(500);
    // a voice is never spoken over by the next one: what comes with a voice of its own waits for it
    let spoken = 0;
    const heard = async () => { const left = spoken - now(); if (left > 0) await wait(left * 1000); };
    for (const s of o.steps) {
      if (s.say) await heard();
      const mark: Shot["steps"][number] = { at: s1(now()), what: `${s.times === 2 ? "double " : ""}${s.do}${s.on ? ` ${s.on}` : ""}${s.text ? ` “${s.text.slice(0, 60).replaceAll("\n", "↵")}”` : ""}${s.onto ? ` onto ${s.onto}` : ""}${s.right ? ` ${s.right} to the right` : ""}${s.pixels ? ` ${s.pixels} pixels` : ""}` };
      done.push(mark);
      if (s.say) { mark.said = now(); spoken = mark.said + s.say.seconds + BREATH; }
      try {
        if (now() > LONGEST) throw new Error(`the film is ${LONGEST / 60} minutes long, which is the most`);
        if (s.do === "open") await open(address(s.text ?? ""));
        else if (s.do === "wait") await wait((s.seconds ?? 1) * 1000);
        else if (s.do === "scroll" && !s.on) await b.value(`__film.scroll(${s.pixels ?? Math.round(h * 0.7)}, ${Math.round((s.seconds ?? 1.2) * 1000)})`);
        else await go(s, mark);
        if (s.also) {
          const e = await b.value(`((e) => e && __film.box(e))(__film.find(${JSON.stringify(s.also)}))`) as number[] | null;
          if (!e) throw new Error(`there is nothing on the page that is, or says, “${s.also}”`);
          const [x, y, bw, bh] = e.map((n) => Math.round(n * o.scale)) as [number, number, number, number], m = mark.where ?? [x, y, bw, bh], l = Math.min(x, m[0]), t = Math.min(y, m[1]);
          mark.where = [l, t, Math.max(x + bw, m[0] + m[2]) - l, Math.max(y + bh, m[1] + m[3]) - t];
        }
        if (s.do === "type") { await b.value("__film.hide(true)"); const l = [...(s.text ?? "")], each = s.seconds ? s.seconds * 1000 / Math.max(1, l.length) : 65; for (const c of l) { if (c === "\n") await key(b, "Enter"); else await b.ask("Input.insertText", { text: c }); await wait(each); } }
        if (s.do === "press") await key(b, s.text ?? "");
        if (s.do !== "wait") await wait(350);
      } catch (e) { stopped = `Step ${done.length}, ${mark.what}: ${(e as Error).message}`; break; }
    }
    if (!stopped) await heard();
    await wait(400);
    // what came after a step that did not work is of no use
    const end = stopped ? done.at(-1)!.at + 0.3 : now();
    await b.ask("Page.stopScreencast").catch(() => {});
    await Promise.all(writing);
    const last = Buffer.from((await b.ask("Page.captureScreenshot", { format: "jpeg", quality: 80 })).data, "base64");
    await b.end();
    if (!shots.length) throw new Error("the browser drew no pictures of this page");

    // each picture stays until the next one came
    const list = shots.map((s, i) => `file '${s.file}'\nduration ${Math.max(0.001, (i + 1 < shots.length ? shots[i + 1]!.at : began + end) - (i ? s.at : Math.min(s.at, began))).toFixed(4)}`).join("\n");
    fs.writeFileSync(path.join(tmp, "list.txt"), `${list}\nfile '${shots.at(-1)!.file}'\n`);
    const part = `${to}.part.mp4`, glides = camera(done.map((d, i) => ({ ...d, zoom: o.steps[i]!.zoom, ...(d.where ? { where: d.where.map((v) => v * near) as [number, number, number, number] } : {}) })), end, W, H, o.fps);
    const r = await run("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(tmp, "list.txt"), "-vf", [`fps=${o.fps}`, `scale=${glides ? W : o.width}:${glides ? H : o.height}:flags=lanczos+accurate_rnd+full_chroma_int:in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv`, "format=yuv420p", ...(glides ? [glides, `scale=${o.width}:${o.height}:flags=lanczos:in_color_matrix=bt709:out_color_matrix=bt709`] : [])].join(","), "-t", end.toFixed(3), "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", part], { signal: AbortSignal.timeout(20 * 60_000) });
    if (r.code !== 0) { fs.rmSync(part, { force: true }); throw new Error(`the pictures could not be made into a film: ${r.err.trim().split("\n").at(-1)?.slice(0, 200)}`); }
    const voices = done.flatMap((d, i) => (d.said === undefined ? [] : [{ at: d.said, file: o.steps[i]!.say!.file }]));
    if (voices.length) {
      const sound = `${to}.sound.mp4`, mix = `${voices.map((v, i) => `[${i + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${Math.round(v.at * 1000)}:all=1[v${i}]`).join(";")};${voices.map((_v, i) => `[v${i}]`).join("")}amix=inputs=${voices.length}:normalize=0:dropout_transition=0,apad[a]`;
      const m = await run("ffmpeg", ["-v", "error", "-y", "-i", part, ...voices.flatMap((v) => ["-i", v.file]), "-filter_complex", mix, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", end.toFixed(3), "-movflags", "+faststart", sound], { signal: AbortSignal.timeout(5 * 60_000) });
      fs.rmSync(part, { force: true });
      if (m.code !== 0) { fs.rmSync(sound, { force: true }); throw new Error(`the voice could not be laid over the film: ${m.err.trim().split("\n").at(-1)?.slice(0, 200)}`); }
      fs.renameSync(sound, part);
    }
    fs.renameSync(part, to);
    const gaps = shots.slice(1).map((s, i) => s.at - shots[i]!.at).filter((g) => g < 0.25).sort((a, c) => a - c);
    return { seconds: s1(end), steps: done, pictures: gaps.length > 10 ? Math.round(1 / gaps[gaps.length >> 1]!) : 0, last, ...(stopped ? { stopped } : {}) };
  } finally { await b.end(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
async function key(b: Browser, name: string): Promise<void> {
  const parts = name.split("+"), k = parts.pop() || "", mods = parts.reduce((n, m) => n | ({ Alt: 1, Control: 2, Ctrl: 2, Meta: 4, Shift: 8 }[m] ?? 0), 0), known = KEYS[k];
  if (!known && [...k].length !== 1) throw new Error(`there is no key “${name}”: ${Object.keys(KEYS).join(", ")}, or a letter, with Control+, Shift+, Alt+ or Meta+ in front`);
  const code = known ? known[1] : k.toUpperCase().charCodeAt(0), text = mods & 7 ? undefined : known ? known[2] : k, all = { key: known ? (k === "Space" ? " " : known[0]) : k, code: known ? known[0] : /[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : "", windowsVirtualKeyCode: code, modifiers: mods };
  await b.ask("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...all, ...(text ? { text } : {}) });
  await b.ask("Input.dispatchKeyEvent", { type: "keyUp", ...all });
}
