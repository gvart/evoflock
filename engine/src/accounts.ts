import fs from "node:fs";
import path from "node:path";

// Accounts of its own, an array of { service, username, secret, note?, by? }: given by the person who
// made you (by "maker", or no by in older entries), or made by itself with save_account (by "self"). Only service and username are ever shown; the note is left out.
const MAX_ACCOUNTS = 20;
const MIN_SECRET = 4; // shorter ones are too common to scrub; a short PIN is still scrubbed

function read(file: string): Record<string, unknown>[] {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(v) ? v.filter((a): a is Record<string, unknown> => !!a && typeof a === "object") : [];
  } catch {
    return [];
  }
}

// control, line and paragraph separators, bidi and zero-width characters; cut by code point
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const clean = (s: string, max: number) => Array.from(s.replace(UNSAFE, "")).slice(0, max).join("");

export function accountNames(file: string): { service: string; username: string }[] {
  return read(file)
    .filter((a) => typeof a.service === "string" && typeof a.username === "string")
    .slice(0, MAX_ACCOUNTS)
    .map((a) => ({ service: clean(a.service as string, 60), username: clean(a.username as string, 120) }));
}

// re-read only when the file's mtime or size changes
export function accountSecrets(file: string): () => string[] {
  let key = "";
  let cached: string[] = [];
  return () => {
    let k: string;
    try {
      const st = fs.statSync(file);
      k = `${st.ino}:${st.mtimeMs}:${st.size}`; // each save is a new file, so a new inode
    } catch {
      k = "missing";
    }
    if (k !== key) {
      key = k;
      cached = k === "missing" ? [] : read(file).map((a) => a.secret).filter((s): s is string => typeof s === "string" && s.length >= MIN_SECRET);
    }
    return cached;
  };
}

// the same checks as the person who made you applies, so both keep the same entries
const SERVICE = /^[A-Za-z0-9 ._@+-]{1,60}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const printable = (v: unknown, min: number, max: number): v is string => typeof v === "string" && v.length >= min && v.length <= max && !CONTROL.test(v);

export type NewAccount = { service: string; username: string; secret: string; note?: string };

function check(a: NewAccount): void {
  if (typeof a.service !== "string" || !SERVICE.test(a.service)) throw new Error("service must be 1 to 60 letters, digits, spaces or . _ @ + -");
  if (!printable(a.username, 1, 120)) throw new Error("username must be 1 to 120 printable characters");
  if (typeof a.secret !== "string" || a.secret.length < 1 || a.secret.length > 8000) throw new Error("secret must be 1 to 8000 characters");
  if (a.note !== undefined && !printable(a.note, 0, 500)) throw new Error("note must be up to 500 printable characters");
}

// the whole list as written, or [] when there is none yet; unreadable JSON is refused, not overwritten
function readAll(file: string): Record<string, unknown>[] {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const v: unknown = JSON.parse(raw);
  if (!Array.isArray(v)) throw new Error("the accounts file is not a list");
  return v as Record<string, unknown>[];
}

// written whole: a private temp file, then renamed over the old one
function writeAll(file: string, list: unknown[]): void {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + "\n", { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

const same = (a: Record<string, unknown>, service: string, username: string) => a && a.service === service && a.username === username;
const given = "that account was given to you; only your own accounts can be changed here";

export function saveAccount(file: string, a: NewAccount): void {
  check(a);
  const list = readAll(file);
  const old = list.find((e) => same(e, a.service, a.username));
  if (old && old.by !== "self") throw new Error(given);
  const entry = { service: a.service, username: a.username, secret: a.secret, ...(a.note ? { note: a.note } : {}), by: "self" };
  writeAll(file, [...list.filter((e) => e !== old), entry]);
}

export function removeOwnAccount(file: string, service: string, username: string): void {
  const list = readAll(file);
  const old = list.find((e) => same(e, service, username));
  if (!old) throw new Error("there is no account with that service and username");
  if (old.by !== "self") throw new Error(given);
  writeAll(file, list.filter((e) => e !== old));
}
