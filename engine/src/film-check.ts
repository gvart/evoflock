// A film or a sound, looked at before anybody else gets it: an agent sees a film only as single pictures, so what a program can
// measure is measured here, with ffmpeg, which is there anyway. It goes through the file once, on one processor and behind
// everything else, as a small computer gets hot. What nobody can measure is said each time.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** What was asked for. Everything that is left out is told, and not judged. */
export type Want = { width?: number; height?: number; seconds?: number; at_most?: number; sound?: boolean };
/** wrong: it is not what was asked for, or cannot be played everywhere; look: it may be meant. */
export type Found = { is: string; wrong: string[]; look: string[]; good: string[]; /** a few pictures of it in one, and when they are */ sheet: { jpeg: Buffer; at: number[] } | null; /** the picture was only looked at now and then */ sparse: boolean };

/** So much may the length differ: a cut falls on a picture, and a sound ends a little later than its film. */
export const NEAR_S = 0.5;
/** Longer or larger films are only looked at where a whole picture is stored: this many pixels are three minutes of full HD. */
const MAX_PIXELS = 1920 * 1080 * 30 * 180;
const MAX_MS = 5 * 60_000, SAMPLES = 40, SHOWN = 6, LONG_SIDE = 960;
/** Loudness in LUFS: outside of this most people reach for the volume. */
const QUIET = -24, LOUD = -9, SILENT = -60;
const LIKES_BLACK_S = 1;

const s1 = (n: number) => `${Math.round(n * 10) / 10}`;
const secs = (n: number) => `${s1(n)} ${s1(n) === "1" ? "second" : "seconds"}`;

/** Runs a program on one processor, behind everything else. */
export function run(program: string, args: string[], o: { input?: Buffer; out?: (b: Buffer) => void; signal: AbortSignal }): Promise<{ code: number | null; err: string }> {
  return new Promise((done, no) => {
    const p = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], signal: o.signal, killSignal: "SIGKILL" });
    if (p.pid) try { os.setPriority(p.pid, os.constants.priority.PRIORITY_LOW); } catch { /* it runs like the rest then */ }
    let err = "";
    p.stdout.on("data", (b: Buffer) => o.out?.(b));
    // only the lines that are read later, and the last ones, are kept of a long film
    p.stderr.on("data", (b: Buffer) => { err += b.toString("latin1"); if (err.length > 2_000_000) err = err.slice(-1_000_000); });
    p.stdin.on("error", () => { /* its own end says why */ });
    p.stdin.end(o.input);
    p.on("error", (e: NodeJS.ErrnoException) => no(e.name === "AbortError" ? new Error("it took longer than five minutes to look at this file, so it was stopped") : e.code === "ENOENT" ? new Error(`${program} is not on this computer`) : e));
    p.on("close", (code) => done({ code, err }));
  });
}

/** Whether text seems to run out of a gray picture: rows full of strokes, as high as a line of text, in one even color, that reach
 *  its very edge. It is a guess, so an agent is shown the picture and says itself. */
export function cutAt(g: Uint8Array, w: number, h: number): ("left" | "right" | "top" | "bottom")[] {
  const STEP = 70, out: ("left" | "right" | "top" | "bottom")[] = [], tallest = Math.round(Math.max(w, h) * 0.16);
  const px = (x: number, y: number) => g[y * w + x]!;
  /** how often it goes from dark to light or back in a part of a row */
  const strokes = (y: number, from: number, to: number) => { let n = 0, was = 0; for (let x = from + 2; x < to; x++) { const d = px(x, y) - px(x - 2, y), now = d > STEP ? 1 : d < -STEP ? -1 : 0; if (now && now !== was) n++; if (now) was = now; } return n; };
  /** text is mostly two even colors: its own and what is around it; a photo has many */
  const even = (x0: number, x1: number, y0: number, y1: number) => {
    const bins = new Array<number>(32).fill(0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) bins[px(x, y) >> 3]!++;
    const all = (x1 - x0) * (y1 - y0), near = bins.map((_, i) => (bins[i - 1] ?? 0) + bins[i]! + (bins[i + 1] ?? 0)), a = near.indexOf(Math.max(...near));
    const b = Math.max(...near.map((n, i) => (Math.abs(i - a) > 8 ? n : 0)));
    return near[a]! + b > all * 0.6 && b > all * 0.08;
  };
  /** stretches of rows that have strokes, over at most two rows without */
  const bands = (from: number, to: number, least: number) => {
    const l: [number, number][] = [];
    for (let y = 0; y < h; y++) if (strokes(y, from, to) >= least) { const last = l.at(-1); if (last && y - last[1] <= 2) last[1] = y + 1; else l.push([y, y + 1]); }
    return l.filter(([a, b]) => b - a >= 7 && b - a <= tallest);
  };
  const strip = Math.round(Math.max(w, h) * 0.16);
  for (const [side, from, to, edge] of [["left", 0, Math.min(w, strip), 1], ["right", Math.max(0, w - strip), w, w - 2]] as const)
    for (const [a, b] of bands(from, to, 4)) {
      // a stroke stands at the very edge, and ends above or below the line, which a frame around the picture does not
      let min = 255, max = 0;
      for (let y = Math.max(0, a - 4); y < Math.min(h, b + 4); y++) { min = Math.min(min, px(edge, y)); max = Math.max(max, px(edge, y)); }
      if (max - min > STEP && even(from, to, a, b)) { out.push(side); break; }
    }
  for (const [a, b] of bands(0, w, 6)) {
    if (a > 1 && b < h - 1) continue;
    let left = w, right = 0;
    const y0 = a <= 1 ? 1 : h - 2;
    for (let x = 2; x < w; x++) if (Math.abs(px(x, y0) - px(x - 2, y0)) > STEP) { left = Math.min(left, x); right = x; }
    if (right > left && strokes(y0, left, right + 1) >= 6 && even(Math.max(0, left - 4), Math.min(w, right + 4), a, b)) out.push(a <= 1 ? "top" : "bottom");
  }
  return out;
}

type Stream = { codec_type?: string; codec_name?: string; width?: number; height?: number; pix_fmt?: string; sample_aspect_ratio?: string; avg_frame_rate?: string; duration?: string; channels?: number; sample_rate?: string; disposition?: { attached_pic?: number }; side_data_list?: { rotation?: number }[] };
const ratio = (v: string | undefined, by: string) => { const [a, b] = (v ?? "").split(by).map(Number); return a && b ? a / b : 0; };

export async function checkFilm(file: string, want: Want, signal: AbortSignal = AbortSignal.timeout(MAX_MS)): Promise<Found> {
  const at = `file:${file}`, only = ["-protocol_whitelist", "file"];
  let json = "";
  const probed = await run("ffprobe", ["-v", "error", ...only, "-print_format", "json", "-show_format", "-show_streams", at], { out: (b) => { json += b.toString(); }, signal });
  const info = (() => { try { return JSON.parse(json) as { streams?: Stream[]; format?: { duration?: string; format_name?: string; size?: string } }; } catch { return {}; } })();
  // the cover of a song is a picture, and no film
  const v = info.streams?.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic), a = info.streams?.find((s) => s.codec_type === "audio");
  if (probed.code !== 0 || (!v && !a)) throw new Error(`this is no film or sound that can be opened${probed.err.trim() ? `: ${probed.err.trim().split("\n").at(-1)!.replace(at, path.basename(file)).slice(0, 200)}` : ""}. If it was just made, look whether that came to its end`);
  const wrong: string[] = [], look: string[] = [], good: string[] = [], named = info.format?.format_name ?? "";

  // ---- what it is
  const turned = Math.abs(v?.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90, wide = Math.round((v?.width ?? 0) * (ratio(v?.sample_aspect_ratio, ":") || 1)), [w, h] = turned ? [v!.height!, wide] : [wide, v?.height ?? 0];
  const fps = ratio(v?.avg_frame_rate, "/"), whole = Number(info.format?.duration) || 0, own = (s: Stream | undefined) => Number(s?.duration) || whole, seconds = v ? own(v) : own(a);
  const mb = (Number(info.format?.size) || fs.statSync(file).size) / 1024 / 1024;
  const is = [secs(whole), ...(v ? [`${w} × ${h} pixels`, ...(fps ? [`${s1(fps)} pictures a second`] : []), `${v.codec_name} (${v.pix_fmt})`] : []), a ? `sound ${a.codec_name}, ${a.channels === 1 ? "mono" : a.channels === 2 ? "stereo" : `${a.channels} channels`}` : "no sound", `${mb < 1 ? "under 1" : Math.round(mb)} MB`].join(", ");
  if (v && want.width && want.height) (w === want.width && h === want.height ? good : wrong).push(w === want.width && h === want.height ? "the size" : `It has ${w} × ${h} pixels, and ${want.width} × ${want.height} were asked for.`);
  if (!v && (want.width || want.height)) wrong.push("It has no picture, only sound.");
  if (want.seconds) { const near = Math.abs(whole - want.seconds) <= NEAR_S; (near ? good : wrong).push(near ? "the length" : `It is ${secs(whole)} long, and ${secs(want.seconds)} were asked for.`); }
  if (want.at_most) { const under = whole <= want.at_most + 0.05; (under ? good : wrong).push(under ? "the length" : `It is ${secs(whole)} long, and may have ${secs(want.at_most)} at most.`); }
  if (v && /mp4|mov/.test(named)) {
    if (v.codec_name === "h264" && !/^yuvj?420p$/.test(v.pix_fmt ?? "")) wrong.push(`Its colors are stored as ${v.pix_fmt}, which many phones and browsers cannot show. Make it with -pix_fmt yuv420p.`);
    else if (v.codec_name === "h264") good.push("that it plays everywhere");
    else if (!["av1", "vp9"].includes(v.codec_name ?? "")) look.push(`It is stored as ${v.codec_name}, which some browsers cannot show. H.264 (libx264, yuv420p) plays everywhere.`);
  }
  if (v && a && Math.abs(own(v) - own(a)) > NEAR_S) look.push(own(a) < own(v) ? `The sound ends ${secs(own(v) - own(a))} before the picture.` : `The picture ends ${secs(own(a) - own(v))} before the sound.`);
  if (!a && want.sound) wrong.push("It has no sound, and sound was asked for.");
  else if (!a) look.push("It has no sound.");
  else if (want.sound === false) wrong.push("It has a sound track, and none was asked for.");

  // ---- once through it
  const sparse = !!v && w * h * (fps || 30) * seconds > MAX_PIXELS;
  const long = Math.max(w, h, 1), k = Math.min(1, LONG_SIDE / long), sw = Math.max(2, Math.round((w * k) / 2) * 2), sh = Math.max(2, Math.round((h * k) / 2) * 2), every = Math.max(1, seconds / SAMPLES);
  const picks: { t: number; rgb: Buffer; cut: string[] }[] = [], size = sw * sh * 3;
  let left = Buffer.alloc(0);
  const graph: string[] = [], maps: string[] = [];
  if (v) {
    graph.push(`[0:V:0]split=2[all][some]`, `[all]scale=320:-2:flags=fast_bilinear,blackdetect=d=0:pic_th=0.9999:pix_th=0.08[black]`,
      `[some]select='isnan(prev_selected_t)+gte(t-prev_selected_t,${every.toFixed(3)})',showinfo=checksum=0,scale=${sw}:${sh}:flags=bilinear,format=rgb24[seen]`);
    maps.push("-map", "[seen]", "-fps_mode", "passthrough", "-f", "rawvideo", "pipe:1", "-map", "[black]", "-f", "null", "-");
  }
  // framelog=verbose keeps its ten lines a second away; "quiet" is not known to ffmpeg 5, which the image for agents has
  if (a) { graph.push("[0:a:0]ebur128=peak=true:framelog=verbose,silencedetect=noise=-50dB:d=2[heard]"); maps.push("-map", "[heard]", "-f", "null", "-"); }
  const frames: Buffer[] = [];
  const keep = (rgb: Buffer) => {
    const g = new Uint8Array(sw * sh);
    for (let i = 0, j = 0; i < g.length; i++, j += 3) g[i] = (rgb[j]! * 77 + rgb[j + 1]! * 150 + rgb[j + 2]! * 29) >> 8;
    picks.push({ t: 0, rgb, cut: cutAt(g, sw, sh) });
  };
  const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", ...only, "-threads", "1", "-filter_threads", "1", "-filter_complex_threads", "1", ...(sparse ? ["-skip_frame", "nokey"] : []), "-i", at, "-filter_complex", graph.join(";"), ...maps], {
    signal,
    out: (b) => {
      frames.push(b);
      let have = left.length + frames.reduce((n, x) => n + x.length, 0);
      if (have < size) return;
      left = Buffer.concat([left, ...frames]); frames.length = 0;
      for (; have >= size; have -= size) { keep(Buffer.from(left.subarray(0, size))); left = Buffer.from(left.subarray(size)); }
    },
  });
  if (r.code !== 0) throw new Error(`it could not be played to its end: ${r.err.trim().split("\n").at(-1)!.slice(0, 200)}`);
  const broken = r.err.split("\n").filter((l) => /error while decoding|corrupt|invalid data|concealing/i.test(l)).length;
  if (broken) wrong.push("Parts of the file are broken. Make it again.");
  // when each picture was: a turned film says so in lines of its own, in between
  [...r.err.matchAll(/showinfo.*? pts_time:\s*([\d.]+)/g)].forEach((m, i) => { if (picks[i]) picks[i].t = Number(m[1]); });

  if (v) {
    // ---- black, and text that runs out of the picture
    const one = fps ? 1 / fps : 0.04, black = [...r.err.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    const dark = black.reduce((n, [x, y]) => n + y - x, 0);
    if (seconds && dark > seconds * 0.9) wrong.push("It is black from its beginning to its end.");
    else {
      const says = black.map(([x, y]) => {
        if (x < one / 2) return y - x > LIKES_BLACK_S ? `It is black for the first ${secs(y - x)}.` : "It begins with black: that is also the still that stands for it before it is played.";
        if (y > seconds - one * 1.5) return y - x > LIKES_BLACK_S ? `It is black for the last ${secs(y - x)}.` : "";
        return y - x < 0.15 ? `Black for a moment at ${secs(x)}, ${Math.max(1, Math.round((y - x) / one))} ${Math.round((y - x) / one) <= 1 ? "picture" : "pictures"} long: mostly a mistake in a cut.` : `Black from ${s1(x)} to ${secs(y)}.`;
      }).filter(Boolean);
      look.push(...says.slice(0, 5), ...(says.length > 5 ? [`It is black at ${says.length - 5} more places.`] : []));
      if (!says.length && !sparse) good.push("no black pictures");
    }
    const cut = picks.filter((p) => p.cut.length);
    if (cut.length) look.push(`Text may be cut off at the ${[...new Set(cut.flatMap((p) => p.cut))].join(" and the ")} edge at ${cut.slice(0, 5).map((p) => s1(p.t)).join(", ")}${cut.length > 5 ? " and later" : ""} seconds. This is a guess: look at the pictures.`);
    else good.push(`no sign of text at an edge in ${picks.length} ${picks.length === 1 ? "picture" : "pictures"}`);
  }
  if (a) {
    // ---- how loud it is
    const sum = r.err.slice(r.err.lastIndexOf("Summary:")), n = (re: RegExp) => { const m = re.exec(sum); return m ? (m[1] === "-inf" ? -Infinity : Number(m[1])) : null; }, loud = n(/I:\s+(-?[\d.]+|-inf) LUFS/), peak = n(/Peak:\s+(-?[\d.]+|-inf) dBFS/);
    // it is told as −70 when there was too little of it to measure
    if (peak !== null && peak <= SILENT) (want.sound || !v ? wrong : look).push("Its sound track is silent.");
    else {
      if (loud !== null && loud > -70) {
        const says = `${s1(loud)} LUFS`;
        if (loud < QUIET) look.push(`It is quiet: ${says}. About −14 is usual for films and music on the web, −16 for speech. ffmpeg sets it on the finished film: -i film.mp4 -c:v copy -af loudnorm=I=-14:TP=-1.5 -ar 48000 -movflags +faststart louder.mp4.`);
        else if (loud > LOUD) look.push(`It is very loud: ${says}. About −14 is usual on the web.`);
        else good.push(`the loudness (${says})`);
      }
      if (peak !== null && peak > 0) look.push(`Its loudest moments go ${s1(peak)} dB over what can be stored, and may crackle.`);
      const quiet = [...r.err.matchAll(/silence_start: (-?[\d.]+)(?:[\s\S]*?silence_end: ([\d.]+))?/g)].map((m) => [Math.max(0, Number(m[1])), m[2] ? Number(m[2]) : own(a)] as const);
      for (const [x, y] of quiet.slice(0, 4)) look.push(`Nothing is heard from ${s1(x)} to ${secs(y)}.`);
    }
  }
  return { is, wrong, look, good, sheet: picks.length ? await sheetOf(picks, sw, sh, signal) : null, sparse };
}

/** A few pictures beside each other: those where something may be cut off first, the others spread over the film. */
async function sheetOf(picks: { t: number; rgb: Buffer; cut: string[] }[], w: number, h: number, signal: AbortSignal): Promise<Found["sheet"]> {
  const cut = picks.filter((p) => p.cut.length), some = new Set(cut.filter((_, i) => i % Math.ceil(cut.length / 3) === 0).slice(0, 3)), n = Math.min(SHOWN, picks.length);
  for (let i = 0; some.size < n && i < n; i++) some.add(picks[n === 1 ? 0 : Math.round((i * (picks.length - 1)) / (n - 1))]!);
  for (const p of picks) if (some.size < n) some.add(p);
  const l = [...some].sort((a, b) => a.t - b.t), across = Math.min(l.length, w >= h ? 2 : 3), jpeg: Buffer[] = [];
  const r = await run("ffmpeg", ["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${w}x${h}`, "-i", "pipe:0", "-vf", `scale=${w >= h ? "720:-2" : "-2:800"},tile=${across}x${Math.ceil(l.length / across)}:padding=8:color=0x808080`, "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "4", "pipe:1"], { input: Buffer.concat(l.map((p) => p.rgb)), out: (b) => { jpeg.push(b); }, signal });
  return r.code === 0 && jpeg.length ? { jpeg: Buffer.concat(jpeg), at: l.map((p) => p.t) } : null;
}

/** What nobody can measure stands in every answer, so that a clean check is not taken for a good film. */
export const NOT_SEEN = "This cannot tell whether a movement looks good, whether cuts and sound fit, whether words are right and well spoken, or whether it is what your person wants. Look at the pictures yourself, and take single pictures close to each other where something moves. Say to your person what you could not check.";
export function saysOf(name: string, f: Found, want: Want): string {
  const list = (head: string, l: string[]) => (l.length ? `${head}\n${l.map((x) => `- ${x}`).join("\n")}` : "");
  return [
    `${name}: ${f.is}.`,
    list("Wrong, so make it again:", f.wrong),
    list("Look at this. Change it unless it is meant so:", f.look),
    f.good.length ? `As it should be: ${f.good.join(", ")}.` : "",
    Object.keys(want).length ? "" : "You did not say what was asked for, so its size and length were only read. Give them when somebody named them.",
    f.sparse ? "It is long, so to keep the computer cool only some of its pictures were looked at: a short black moment can have been missed." : "",
    f.sheet ? `The pictures below, row by row, are from ${f.sheet.at.map(s1).join(", ")} seconds.` : "",
    NOT_SEEN,
  ].filter(Boolean).join("\n\n");
}
