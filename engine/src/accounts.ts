import fs from "node:fs";

// Accounts of its own, written by the person who made you as an array of
// { service, username, secret, note? }. Only service and username are ever shown; the note is left out.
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
      k = `${st.mtimeMs}:${st.size}`;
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
