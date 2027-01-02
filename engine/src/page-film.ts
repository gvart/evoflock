// Films a page in the browser: an agent says what is done on it, a pointer does it at the speed of a person, and out comes a film
// without sound, with the second at which each step began. There is no screen where agents live, so the browser draws for itself.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { run } from "./film-check.ts";

export const DOES = ["click", "type", "press", "point", "scroll", "open", "wait"] as const;
export interface Step { do: typeof DOES[number]; on?: string; text?: string; seconds?: number; pixels?: number; /** how near the picture is while this is done; 1 or nothing: all of it is seen */ zoom?: number }
export interface Shoot { page: string; width: number; height: number; scale: number; fps: number; steps: Step[]; /** false: no pointer is drawn, for titles and drawings that move by themselves */ pointer?: boolean }
export interface Shot { seconds: number; /** when each step began, when it was clicked, and where it was done */ steps: { at: number; what: string; clicked?: number; where?: [number, number, number, number] }[]; /** how many different pictures came in a second while something moved */ pictures: number; last: Buffer; stopped?: string }
export const LONGEST = 300;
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
const IN_PAGE = `(() => { if (window.__film) return; const f = window.__film = { x: -99, y: -99 }; let el;
const show = () => { if (!document.documentElement) return; if (!el) { el = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('aria-hidden', 'true'); el.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;overflow:visible;transform-origin:3px 2px';
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M3 2l0 17 4.5-4 3 7 3-1.3-3-6.7 6 0z'); p.setAttribute('fill', '#111'); p.setAttribute('stroke', '#fff'); p.setAttribute('stroke-width', '1.5'); p.setAttribute('stroke-linejoin', 'round'); el.append(p); }
  if (!el.isConnected) document.documentElement.append(el); el.style.translate = (f.x - 3) + 'px ' + (f.y - 2) + 'px' };
const ease = (t) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const over = (ms, step) => new Promise((ok) => { const a = performance.now(), go = () => { const t = Math.min(1, (performance.now() - a) / ms); step(ease(t)); t < 1 ? requestAnimationFrame(go) : ok() }; go() });
f.show = show; f.at = (x, y) => { f.x = x; f.y = y; show() };
f.move = (x, y, ms) => { const a = f.x, b = f.y; return over(ms, (t) => f.at(a + (x - a) * t, b + (y - b) * t)) };
f.press = () => { el.animate([{ scale: 1 }, { scale: .8 }, { scale: 1 }], { duration: 220 }); const r = document.createElement('div'); r.style.cssText = 'all:initial;position:fixed;width:44px;height:44px;box-sizing:border-box;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1.5px #0008,inset 0 0 0 1.5px #0008;pointer-events:none;z-index:2147483646;left:' + (f.x - 22) + 'px;top:' + (f.y - 22) + 'px'; r.setAttribute('aria-hidden', 'true');
  document.documentElement.append(r); r.animate([{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 480, easing: 'ease-out', fill: 'forwards' }).onfinish = () => r.remove() };
f.hide = (v) => { el.style.transition = 'opacity .15s'; el.style.opacity = v ? 0 : 1 };
const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' };
f.find = (on) => { let l = []; try { l = [...document.querySelectorAll(on)].filter(seen) } catch {} if (l.length) return l[0];
  const want = on.trim().toLowerCase().replace(/\\s+/g, ' '), says = (e) => [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.title, e.innerText ?? e.textContent, e.type === 'submit' || e.type === 'button' ? e.value : ''].filter(Boolean).map((s) => String(s).trim().toLowerCase().replace(/\\s+/g, ' '));
  const all = [...document.querySelectorAll('body *')].filter((e) => !(e instanceof SVGElement) && seen(e)), rank = (e) => (e.matches('a,button,input,textarea,select,summary,label,[role=button],[role=tab],[role=link],[role=menuitem]') ? 0 : 1);
  for (const same of [(s) => s === want, (s) => s.includes(want)]) { const hit = all.filter((e) => says(e).some(same)).sort((a, b) => rank(a) - rank(b) || a.textContent.length - b.textContent.length)[0]; if (hit) return hit } return null };
f.box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] };
f.to = async (on) => { const e = f.find(on); if (!e) return null; const r = e.getBoundingClientRect(); if (r.top < 40 || r.bottom > innerHeight - 40) { e.scrollIntoView({ behavior: 'smooth', block: 'center' }); let last = NaN, still = 0; for (let i = 0; i < 120 && still < 6; i++) { await new Promise(requestAnimationFrame); const t = e.getBoundingClientRect().top; still = t === last ? still + 1 : 0; last = t } } return f.box(e) };
f.typing = (on) => { const e = f.find(on); return e && e === document.activeElement ? f.box(e) : null };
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
    const f = path.resolve(home, v.replace(/^~(?=\/|$)/, os.homedir()));
    if (!fs.existsSync(f)) throw new Error(`there is no page ${v}: give the path of an HTML file, or an address with http`);
    return pathToFileURL(f).href;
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
    const mouse = (type: string, x: number, y: number) => b.ask("Input.dispatchMouseEvent", { type, x, y, ...(type === "mouseMoved" ? {} : { button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 }) });
    const go = async (s: Step, mark: Shot["steps"][number]) => {
      if (!s.on) return;
      // it was clicked just now: the hands are at the keys
      const typing = s.do === "type" && await b.value(`__film.typing(${JSON.stringify(s.on)})`);
      if (typing) { mark.where = typing.map((n: number) => Math.round(n * o.scale)); return; }
      await b.value("__film.hide(false)");
      let box: number[] | null = null;
      // what a click before it opened may need a moment
      for (let i = 0; i < 25 && !box; i++) { box = await b.value(`__film.to(${JSON.stringify(s.on)})`); if (!box) await wait(200); }
      if (!box) throw new Error(`there is nothing on the page that is, or says, “${s.on}”`);
      const [x, y, bw, bh] = box as [number, number, number, number], at = s.do === "click" ? 0.72 : 0.5, tx = Math.min(w - 2, Math.max(1, x + Math.min(bw * at, 200))), ty = Math.min(h - 2, Math.max(1, y + bh * at)); // beside the words, not on them
      mark.where = [x, y, bw, bh].map((n) => Math.round(n * o.scale)) as [number, number, number, number];
      await b.value(`__film.move(${tx}, ${ty}, ${Math.round((s.do === "point" && s.seconds ? Math.min(s.seconds, 3) : 0.7) * 1000)})`);
      hand = [tx, ty]; await mouse("mouseMoved", tx, ty);
      if (s.do === "click" || s.do === "type") { await wait(120); mark.clicked = s1(now()); await b.value("__film.press()"); await mouse("mousePressed", tx, ty); await wait(70); await mouse("mouseReleased", tx, ty); await wait(150); }
    };
    await wait(500);
    for (const s of o.steps) {
      const mark: Shot["steps"][number] = { at: s1(now()), what: `${s.do}${s.on ? ` ${s.on}` : ""}${s.text ? ` “${s.text.slice(0, 60)}”` : ""}${s.pixels ? ` ${s.pixels} pixels` : ""}` };
      done.push(mark);
      try {
        if (now() > LONGEST) throw new Error(`the film is ${LONGEST / 60} minutes long, which is the most`);
        if (s.do === "open") await open(address(s.text ?? ""));
        else if (s.do === "wait") await wait((s.seconds ?? 1) * 1000);
        else if (s.do === "scroll" && !s.on) await b.value(`__film.scroll(${s.pixels ?? Math.round(h * 0.7)}, ${Math.round((s.seconds ?? 1.2) * 1000)})`);
        else await go(s, mark);
        if (s.do === "type") { await b.value("__film.hide(true)"); const l = [...(s.text ?? "")], each = s.seconds ? s.seconds * 1000 / Math.max(1, l.length) : 65; for (const c of l) { if (c === "\n") await key(b, "Enter"); else await b.ask("Input.insertText", { text: c }); await wait(each); } }
        if (s.do === "press") await key(b, s.text ?? "");
        if (s.do !== "wait") await wait(350);
      } catch (e) { stopped = `Step ${done.length}, ${mark.what}: ${(e as Error).message}`; break; }
    }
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
