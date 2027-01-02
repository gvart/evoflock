// What an agent hands to somebody who cuts a film in an editor: the pieces in their places as a timeline (OpenTimelineIO, which
// DaVinci Resolve, Premiere Pro and Kdenlive open), subtitles (SRT), and the files themselves, all in one zip.
import fs from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";
import { run } from "./film-check.ts";

export interface Piece { file: string; at: number; from?: number; seconds?: number; name?: string }
export interface Caption { at: number; to: number; text: string }
export interface Mark { at: number; text: string }
export interface Edit { name: string; fps: number; picture: Piece[][]; sound: Piece[][]; captions: Caption[]; marks: Mark[] }
/** What a file holds. `start`: the second on its own clock at which it begins, as cameras write it. */
export interface Media { picture: boolean; sound: boolean; still: boolean; seconds: number; fps: number; uneven: boolean; start: number }

export const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;
const MOVES = /\.(mp4|m4v|mov|webm|mkv)$/i, SOUNDS = /\.(wav|mp3|m4a|aac|flac|ogg|opus)$/i, STILL = /\.(png|jpe?g)$/i;
/** As many as a chat takes in one file, and a little room for the lists. */
export const MOST = 1024 * 1024 * 1024 - 8 * 1024 * 1024;
/** 23.976 stands for 24000/1001, and so on. */
export const exact = (fps: number): number => Number.isInteger(fps) ? fps : Math.ceil(fps) * 1000 / 1001;
const of = (v: string | undefined): number => { const [a, b] = (v ?? "").split("/").map(Number); return a && b ? a / b : 0; };
const sec = (n: number): string => `${Math.round(n * 100) / 100} s`;
const clock = (s: number, mark = ","): string => { const ms = Math.round(s * 1000), two = (n: number) => String(Math.floor(n)).padStart(2, "0"); return `${two(ms / 3_600_000)}:${two(ms / 60_000 % 60)}:${two(ms / 1000 % 60)}${mark}${String(ms % 1000).padStart(3, "0")}`; };

/** A clock such as 01:00:00:00 as seconds. With a semicolon, two numbers are left out each minute but the tenth. */
export function clockSeconds(v: string | undefined, fps: number): number {
  const m = /^(\d\d):(\d\d):(\d\d)([:;.])(\d\d)$/.exec(v ?? ""), whole = Math.round(fps);
  if (!m || !whole) return 0;
  const min = Number(m[1]) * 60 + Number(m[2]), n = (min * 60 + Number(m[3])) * whole + Number(m[5]);
  return (n - (m[4] === ":" ? 0 : (min - Math.floor(min / 10)) * Math.round(whole / 15))) / fps;
}

export async function mediaOf(file: string, signal: AbortSignal): Promise<Media> {
  const still = STILL.test(file);
  if (!still && !MOVES.test(file) && !SOUNDS.test(file)) throw new Error(`${path.basename(file)} can't stand on a timeline: use mp4, mov, mkv, webm, wav, mp3, m4a, flac, png or jpg`);
  let json = "";
  await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-print_format", "json", "-show_format", "-show_streams", `file:${file}`], { out: (b) => { json += b.toString(); }, signal });
  const info = (() => { try { return JSON.parse(json) as { streams?: any[]; format?: any }; } catch { return {}; } })();
  const v = info.streams?.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic), a = info.streams?.find((s) => s.codec_type === "audio");
  if (!v && !a) throw new Error(`${path.basename(file)} is no film, sound or picture that can be opened`);
  const fps = still ? 0 : of(v?.avg_frame_rate), top = of(v?.r_frame_rate), code = [v, ...(info.streams ?? []), info.format].map((s) => s?.tags?.timecode as string | undefined).find(Boolean);
  return { picture: !!v, sound: !!a, still, seconds: Number(info.format?.duration) || 0, fps, uneven: !!fps && Math.abs(top - fps) / fps > 0.01, start: clockSeconds(code, fps) };
}

/** The timeline as OpenTimelineIO. `named`: each file, what it holds and where it lies beside the timeline. Also what somebody has to know. */
export function timelineOf(e: Edit, named: Map<string, { as: string; media: Media }>): { json: string; seconds: number; notes: string[] } {
  const rate = exact(e.fps), notes = new Set<string>(), at = (s: number) => Math.round(s * rate);
  const time = (value: number) => ({ OTIO_SCHEMA: "RationalTime.1", rate, value }), range = (start: number, length: number) => ({ OTIO_SCHEMA: "TimeRange.1", start_time: time(start), duration: time(length) });
  let end = 0;
  const track = (kind: "Video" | "Audio") => (l: Piece[], i: number) => {
    const children: object[] = [], called = `${kind === "Video" ? "picture" : "sound"} ${i + 1}`;
    let now = 0;
    for (const p of [...l].sort((a, b) => a.at - b.at)) {
      const { as, media: m } = named.get(p.file)!, base = path.basename(p.file), from = p.from ?? 0;
      if (kind === "Video" ? !m.picture : !m.sound) throw new Error(`${base} has no ${kind === "Video" ? "picture" : "sound"}, and it stands in ${called}`);
      if (m.still && !p.seconds) throw new Error(`say with seconds how long the picture ${base} stands in ${called}`);
      const left = m.still ? Infinity : m.seconds - from, long = p.seconds ?? left;
      // a picture more or less is how the lengths of files are written down
      if (long <= 0 || long > left + 1.5 / rate) throw new Error(`${base} is ${sec(m.seconds)} long, so it can't give ${sec(p.seconds ?? 0)} from ${sec(from)} on, at ${sec(p.at)} in ${called}`);
      const start = at(p.at), has = m.still ? 0 : Math.max(1, Math.floor(m.seconds * rate + 0.01)), n = Math.min(at(p.at + long) - start, m.still ? Infinity : has);
      if (n < 1) throw new Error(`${base} at ${sec(p.at)} in ${called} is shorter than one picture`);
      if (start < now) throw new Error(`in ${called}, ${base} at ${sec(p.at)} begins before the piece in front of it ends, at ${sec(now / rate)}: make that one shorter, or put one of them on another track`);
      if (start > now) children.push({ OTIO_SCHEMA: "Gap.1", name: "", metadata: {}, effects: [], markers: [], source_range: range(0, start - now) });
      const first = at(m.start), into = m.still ? 0 : Math.min(at(from), has - n);
      if (kind === "Video" && m.uneven) notes.add(`${base} has no even number of pictures a second, as many screen recordings, and sound drifts away from it in an editor. Make a copy with ffmpeg -vf fps=${e.fps} -c:a copy, and use that.`);
      else if (kind === "Video" && m.fps && Math.abs(m.fps - rate) > 0.02) notes.add(`${base} has ${Math.round(m.fps * 100) / 100} pictures a second and the timeline ${e.fps}: a cut in it may sit a picture off.`);
      children.push({ OTIO_SCHEMA: "Clip.1", name: p.name ?? base, metadata: {}, effects: [], markers: [], source_range: range(first + into, n),
        media_reference: { OTIO_SCHEMA: "ExternalReference.1", name: path.basename(as), metadata: {}, target_url: as.split("/").map(encodeURIComponent).join("/"), available_range: range(first, m.still ? n : has) } });
      now = start + n; end = Math.max(end, now);
    }
    return { OTIO_SCHEMA: "Track.1", name: called, kind, metadata: {}, effects: [], markers: [], source_range: null, children };
  };
  const tracks = [...e.picture.map(track("Video")), ...e.sound.map(track("Audio"))];
  const late = e.marks.find((m) => at(m.at) >= end);
  if (late) throw new Error(`the mark “${late.text}” is at ${sec(late.at)}, after the end of the timeline at ${sec(end / rate)}`);
  const markers = e.marks.map((m) => ({ OTIO_SCHEMA: "Marker.2", name: m.text, comment: "", color: "RED", metadata: {}, marked_range: range(at(m.at), 1) }));
  const json = JSON.stringify({ OTIO_SCHEMA: "Timeline.1", name: e.name, metadata: {}, global_start_time: null,
    tracks: { OTIO_SCHEMA: "Stack.1", name: "tracks", metadata: {}, effects: [], markers, source_range: null, children: tracks } }, null, 1);
  return { json, seconds: end / rate, notes: [...notes] };
}

// ---- subtitles

export type Word = { text: string; at: number; to: number };
/** Words with their times, from what ElevenLabs answers: the times of each letter of a spoken text, or the words it heard in a recording. */
export function wordsOf(v: any): Word[] {
  if (Array.isArray(v?.words)) return v.words.filter((w: any) => (w.type ?? "word") === "word" && Number.isFinite(w.start) && Number.isFinite(w.end)).map((w: any) => ({ text: String(w.text).trim(), at: w.start, to: w.end }));
  const a = v?.alignment ?? v, l = a?.characters, from = a?.character_start_times_seconds, to = a?.character_end_times_seconds, out: Word[] = [];
  if (!Array.isArray(l) || !Array.isArray(from) || !Array.isArray(to) || from.length !== l.length || to.length !== l.length) throw new Error("no times of words are in it: give what ElevenLabs answered, with alignment or words");
  let open = false;
  l.forEach((c: string, i: number) => {
    if (/^\s*$/.test(c)) { open = false; return; }
    // Chinese and Japanese have no spaces: each letter may begin a line
    if (open && !/[\u3040-\u30ff\u3400-\u9fff]/.test(c)) { const w = out.at(-1)!; w.text += c; w.to = to[i]; } else out.push({ text: c, at: from[i], to: to[i] });
    open = true;
  });
  return out;
}
const WIDE = /[\u3000-\u9fff\uff00-\uffef]/;
const join = (a: string, b: string): string => !a ? b : WIDE.test(a.at(-1)!) && WIDE.test(b[0]!) ? a + b : `${a} ${b}`;
/** Words as subtitles of at most two lines: a new one begins after a sentence and after a pause. What is longer than two lines is
 *  parted into as few as it takes, of about the same length and rather after a comma, so that no word or two are left over. */
export function captionsOf(words: Word[], line: number, shift = 0): Caption[] {
  const out: Caption[] = [], parts: Word[][] = [];
  for (const w of words) {
    const last = parts.at(-1)?.at(-1);
    if (!last || w.at - last.to > 0.7 || /[.!?…。！？]["”»')]?$/.test(last.text)) parts.push([w]); else parts.at(-1)!.push(w);
  }
  for (const p of parts) {
    // the best way to part the words up to each one, and where its last piece begins
    const best: { cost: number; from: number; text: string }[] = [{ cost: 0, from: 0, text: "" }];
    for (let to = 1; to <= p.length; to++) {
      let text = "";
      for (let from = to - 1; from >= 0; from--) {
        text = text ? join(p[from]!.text, text) : p[from]!.text;
        if (from < to - 1 && (lines(text, line).split("\n").length > 2 || p[to - 1]!.to - p[from]!.at > 6)) break;
        const cost = best[from]!.cost + 2 + Math.max(0, 1 - text.length / (2 * line)) ** 2 - (to < p.length && /[,;:、，]$/.test(text) ? 0.2 : 0);
        if (!best[to] || cost < best[to].cost) best[to] = { cost, from, text };
      }
    }
    const mine: Caption[] = [];
    for (let to = p.length; to > 0; to = best[to]!.from) mine.unshift({ at: p[best[to]!.from]!.at, to: p[to - 1]!.to, text: best[to]!.text });
    out.push(...mine);
  }
  // it stays long enough to be read, as far as the next one leaves room, and does not blink between two
  return out.map((x, i) => { const next = out[i + 1]?.at ?? Infinity, to = Math.min(next, Math.max(x.to, x.at + Math.max(1, x.text.length / 20))); return { at: x.at + shift, to: (next - to < 0.3 ? next : to) + shift, text: lines(x.text, line) }; });
}
/** One line, or two of about the same length; more only where it does not fit. */
export function lines(text: string, most: number): string {
  if (text.length <= most) return text;
  const cuts = [...text.matchAll(/ /g)].map((m) => [text.slice(0, m.index), text.slice(m.index + 1)] as const);
  if (!cuts.length || WIDE.test(text)) for (let i = 1; i < text.length; i++) if (WIDE.test(text[i]!) && !/[、。！？，]/.test(text[i]!)) cuts.push([text.slice(0, i), text.slice(i)]);
  const two = cuts.filter((c) => c[0].length <= most && c[1].length <= most).sort((a, b) => Math.abs(a[0].length - a[1].length) - Math.abs(b[0].length - b[1].length))[0];
  if (two) return two.join("\n");
  const first = cuts.filter((c) => c[0].length <= most).at(-1);
  return first ? `${first[0]}\n${lines(first[1], most)}` : text;
}
/** The subtitles in order, cut into lines, and what is wrong with them. */
function inLines(l: Caption[], line: number): { all: Caption[]; notes: string[] } {
  const all = l.map((c) => ({ ...c, text: c.text.split(/\r?\n/).map((t) => t.trim()).filter(Boolean).join("\n") })).sort((a, b) => a.at - b.at), notes: string[] = [], fast: number[] = [], big: number[] = [];
  all.forEach((c, i) => {
    if (!c.text) throw new Error(`the subtitle at ${sec(c.at)} is empty`);
    if (c.to <= c.at) throw new Error(`the subtitle “${c.text}” ends before it begins`);
    if (all[i + 1] && all[i + 1]!.at < c.to - 0.001) throw new Error(`the subtitle “${c.text}” is still there at ${sec(all[i + 1]!.at)}, when the next one begins`);
    if (!c.text.includes("\n")) c.text = lines(c.text, line);
    if (c.text.replace(/\s/g, "").length / (c.to - c.at) > 21) fast.push(c.at);
    if (c.text.split("\n").length > 2 || c.text.split("\n").some((t) => t.length > line)) big.push(c.at);
  });
  const where = (n: number[]) => `${n.slice(0, 5).map(sec).join(", ")}${n.length > 5 ? ` and ${n.length - 5} more` : ""}`;
  if (fast.length) notes.push(`Subtitles too fast to read, over 21 letters a second, at ${where(fast)}: say it in fewer words.`);
  if (big.length) notes.push(`Subtitles of more than two lines of ${line} letters at ${where(big)}: split them.`);
  return { all, notes };
}
export function srtOf(l: Caption[], line: number): { srt: string; notes: string[] } {
  const { all, notes } = inLines(l, line);
  return { srt: all.map((c, i) => `${i + 1}\n${clock(c.at)} --> ${clock(c.to)}\n${c.text}\n`).join("\n"), notes };
}
/** The same as they are laid into the picture: one dark box behind the lines, of a size that is read on a phone, clear of the edge, and in an upright film above what apps put over its lower part. */
export function assOf(l: Caption[], line: number, w: number, h: number): { ass: string; notes: string[] } {
  const { all, notes } = inLines(l, line), up = h > w, size = Math.round(up ? w * 0.056 : h * 0.046), at = (n: number) => { const c = Math.round(n * 100); return `${Math.floor(c / 360_000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`; };
  const style = ["Box", "Inter", size, "&H00FFFFFF", "&H00FFFFFF", "&H00000000", "&H40100C08", -1, 0, 0, 0, 100, 100, 0, 0, 4, 0, Math.round(size * 0.32), 2, Math.round(w * 0.06), Math.round(w * 0.06), Math.round(up ? h * 0.2 : h * 0.07), 1];
  // what stands in braces would be taken for a command
  const plain = (t: string) => t.replace(/\\/g, "\u29f5").replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, "\\N");
  return { notes, ass: `[Script Info]\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 2\nScaledBorderAndShadow: yes\nYCbCr Matrix: TV.709\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: ${style.join(",")}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${all.map((c) => `Dialogue: 0,${at(c.at)},${at(c.to)},Box,,0,0,0,,${plain(c.text)}\n`).join("")}` };
}

// ---- one file with all of it

/** Writes a zip without packing anything smaller: films and sounds are packed already. Under 4 GB, which MOST sees to. */
export function zip(to: string, files: { as: string; from: string | Buffer }[]): void {
  const part = `${to}.part`, out = fs.openSync(part, "w"), list: Buffer[] = [], buf = Buffer.allocUnsafe(4 * 1024 * 1024);
  let pos = 0;
  const put = (b: Uint8Array) => { for (let done = 0; done < b.length;) done += fs.writeSync(out, b, done, b.length - done, pos + done); pos += b.length; };
  try {
    for (const f of files) {
      const name = Buffer.from(f.as), head = Buffer.alloc(30), start = pos;
      let crc = 0, size = 0;
      pos += 30 + name.length;
      if (typeof f.from !== "string") { crc = crc32(f.from); size = f.from.length; put(f.from); }
      else { const fd = fs.openSync(f.from, "r"); try { for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) { const b = buf.subarray(0, n); crc = crc32(b, crc); size += n; put(b); } } finally { fs.closeSync(fd); } }
      head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x800, 6); head.writeUInt16LE(0x21, 12); // names are UTF-8, and the day is 1 January 1980
      head.writeUInt32LE(crc, 14); head.writeUInt32LE(size, 18); head.writeUInt32LE(size, 22); head.writeUInt16LE(name.length, 26);
      const end = pos; pos = start; put(head); put(name); pos = end;
      const row = Buffer.alloc(46); row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(20, 4); head.copy(row, 6, 4, 30); row.writeUInt32LE(start, 42);
      list.push(row, name);
    }
    const dir = Buffer.concat(list), last = Buffer.alloc(22), at = pos;
    put(dir);
    last.writeUInt32LE(0x06054b50, 0); last.writeUInt16LE(files.length, 8); last.writeUInt16LE(files.length, 10); last.writeUInt32LE(dir.length, 12); last.writeUInt32LE(at, 16);
    put(last);
    fs.closeSync(out);
  } catch (e) { try { fs.closeSync(out); } catch { /* it is closed */ } fs.rmSync(part, { force: true }); throw e; }
  fs.renameSync(part, to);
}

export async function editFile(to: string, e: Edit, line: number): Promise<{ seconds: number; files: number; notes: string[] }> {
  const signal = AbortSignal.timeout(5 * 60_000), named = new Map<string, { as: string; media: Media }>(), used = new Set<string>(), real = new Map<string, string>();
  let size = 0;
  for (const p of [...e.picture, ...e.sound].flat()) {
    if (named.has(p.file)) continue;
    const st = fs.statSync(p.file, { throwIfNoEntry: false });
    if (!st?.isFile()) throw new Error(`there is no file ${p.file}`);
    size += st.size;
    if (size > MOST) throw new Error("these files are over 1 GB together, more than a chat takes: cut long recordings to what is used and a few seconds around it, or make smaller copies");
    const ext = path.extname(p.file), stem = path.basename(p.file, ext).replace(/[<>:"/\\|?*\x00-\x1f]/g, "-");
    let as = `${stem}${ext}`;
    for (let i = 2; used.has(as.toLowerCase()); i++) as = `${stem}-${i}${ext}`;
    used.add(as.toLowerCase());
    named.set(p.file, { as: `media/${as}`, media: await mediaOf(p.file, signal) }); real.set(`media/${as}`, p.file);
  }
  const t = timelineOf(e, named), s = e.captions.length ? srtOf(e.captions, line) : null, top = path.basename(to, path.extname(to));
  if (s && e.captions.some((c) => c.to > t.seconds + 0.5)) s.notes.push(`The last subtitle ends after the timeline, which is ${sec(t.seconds)} long.`);
  zip(to, [{ as: `${top}/timeline.otio`, from: Buffer.from(t.json) }, ...(s ? [{ as: `${top}/subtitles.srt`, from: Buffer.from(s.srt) }] : []), ...[...real].map(([as, from]) => ({ as: `${top}/${as}`, from }))]);
  return { seconds: t.seconds, files: real.size, notes: [...t.notes, ...(s?.notes ?? [])] };
}
