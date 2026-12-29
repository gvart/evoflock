// The files a draft brings along: programs and what they read, frozen as they are now. The draft names each by its checksum, and a
// copy of each lies beside the drafts, so that what a person reads and allows is what the new agent gets.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type BroughtFile = { path: string; size: number; sha256: string; run?: true; about?: string };
export const MAX_FILES = 200, MAX_BYTES = 10 * 1024 * 1024;
/** Beside the drafts; begins with a dot, so nobody takes it for one of its projects. */
export const COPIES = ".files";
// the same rules hold outside, where they are looked at again
const NAME = /^[\p{L}\p{N}_@+(][\p{L}\p{N} ._@+(),=-]{0,99}$/u;
const NEVER = /^(node_modules|venv.*|__pycache__|claude(\.local)?\.md|agents\.md|gemini\.md|accounts\.json|id_(rsa|ed25519|ecdsa|dsa).*|.*\.(env|pem|key|p12|pfx|keystore|kdbx|zip|tar|t?gz|tgz|bz2|xz|zst|7z|rar|jar|whl|dmg|iso|sqlite|db))$/i;
const RUNS = /\.([cm]?[jt]s|py|sh|bash|zsh|rb|pl|php|lua|r)$/i;

/** Reads a file without following a link; null when it is none. */
function readPlain(file: string, max: number): { data: Buffer; exec: boolean } | "large" | null {
  let fd: number;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch { return null; }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return null;
    if (st.size > max) return "large";
    return { data: fs.readFileSync(fd), exec: (st.mode & 0o100) !== 0 };
  } finally { fs.closeSync(fd); }
}
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/** Copies what is named, files and whole folders, and says what each is. `left`: what of a folder stayed behind. */
export function freeze(homeDir: string, dir: string, named: { path: string; about?: string }[]): { files: BroughtFile[]; left: string[] } {
  const home = fs.realpathSync(homeDir), files = new Map<string, BroughtFile>(), left: string[] = [], data = new Map<string, Buffer>();
  let all = 0;
  const take = (abs: string, as: string, about: string | undefined, asked: boolean) => {
    const no = (why: string) => { if (asked) throw new Error(`${as} can't come along: ${why}`); left.push(as); };
    const name = path.basename(as);
    if (NEVER.test(name) || name.includes("..") || !NAME.test(name)) return no("it is a package, an archive, a key or a note to agents, or its name has unusual signs in it");
    const got = readPlain(abs, MAX_BYTES);
    if (got === null) return no("it is no plain file");
    if (got === "large") return no(`one agent may bring ${mb(MAX_BYTES)} in all`);
    if (files.has(as)) return;
    if ([...files.keys()].some((x) => x.toLowerCase() === as.toLowerCase())) return no("two files differ only in large and small letters");
    all += got.data.length;
    if (files.size + 1 > MAX_FILES) throw new Error(`that is more than ${MAX_FILES} files: name only what it needs`);
    if (all > MAX_BYTES) throw new Error(`together these files have more than ${mb(MAX_BYTES)}: leave out what it can make or get by itself, such as results, recordings and packages`);
    const sha256 = createHash("sha256").update(got.data).digest("hex"), runs = got.exec || RUNS.test(name) || got.data.subarray(0, 2).toString("latin1") === "#!" || got.data.subarray(0, 4).toString("latin1") === "\x7fELF";
    files.set(as, { path: as, size: got.data.length, sha256, ...(runs ? { run: true as const } : {}), ...(about ? { about } : {}) });
    data.set(sha256, got.data);
  };
  for (const f of named) {
    const rel = path.normalize(f.path.replace(/^(~\/home\/|~\/|\.\/)/, "")).replace(/\/+$/, ""), abs = path.isAbsolute(rel) ? path.normalize(rel) : path.join(home, rel), as = path.relative(home, abs);
    if (!as || as.startsWith("..") || path.isAbsolute(as)) throw new Error(`${f.path} is not in your home folder`);
    const parts = as.split(path.sep);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      if (!NAME.test(p) || p.includes("..") || NEVER.test(p)) throw new Error(`${as} can't come along: ${p} is hidden, a package, a key or a note to agents`);
      const st = fs.lstatSync(path.join(home, ...parts.slice(0, i + 1)), { throwIfNoEntry: false });
      if (!st) throw new Error(`there is no ${as} in your home folder`);
      if (st.isSymbolicLink()) throw new Error(`${as} can't come along: ${p} is a link`);
    }
    if (!fs.lstatSync(abs).isDirectory()) { take(abs, as, f.about, true); continue; }
    let seen = 0;
    const walk = (d: string, r: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (++seen > 5000) throw new Error(`${as} has very many files: name only what it needs`);
        const at = `${r}/${e.name}`;
        if (at.split("/").length > 8 || at.length > 200) left.push(at);
        else if (e.isDirectory()) { if (NAME.test(e.name) && !e.name.includes("..") && !NEVER.test(e.name)) walk(path.join(d, e.name), at); else left.push(at); }
        else take(path.join(d, e.name), at, undefined, false);
      }
    };
    walk(abs, as);
    // what is said of a folder stands with its first file
    const first = f.about ? files.get([...files.keys()].find((k) => k.startsWith(`${as}/`)) ?? "") : undefined;
    if (first && !first.about) first.about = f.about;
  }
  const to = path.join(dir, COPIES);
  fs.mkdirSync(to, { recursive: true });
  for (const [sha, b] of data) {
    const at = path.join(to, sha), was = fs.lstatSync(at, { throwIfNoEntry: false });
    if (was?.isFile() && was.size === b.length) continue;
    fs.writeFileSync(`${at}.tmp`, b);
    fs.renameSync(`${at}.tmp`, at);
  }
  return { files: [...files.values()], left };
}

/** Takes away the copies that no draft names any more. A draft that can't be read may name some, so then all stay. */
export function sweep(dir: string): void {
  const at = path.join(dir, COPIES);
  let have: string[];
  try { have = fs.readdirSync(at); } catch { return; }
  const named = new Set<string>();
  try {
    for (const f of fs.readdirSync(dir)) if (f.endsWith(".genome")) for (const x of (JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { files?: BroughtFile[] }).files ?? []) named.add(x.sha256);
  } catch { return; }
  for (const f of have) if (!named.has(f)) fs.rmSync(path.join(at, f), { force: true });
}

/** Said in each wake to one that came with files of its own: the note was written at its birth. */
export const broughtLine = (homeDir: string): string => (fs.existsSync(path.join(homeDir, "FILES.md")) ? "You came with files made for your work, such as programs: they are in files/ in your home folder, and FILES.md there says what each is. Use them before you write something like them anew." : "");
