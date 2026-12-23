import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const TIMEOUT_MS = 30_000;
const MAX_BYTES = 2_000_000;
const MAX_CHARS = 20_000;
const CUT = "\n\n[the page is cut here]";

const NOT_READ = new Set(["script", "style", "template", "svg", "iframe"]);
const PARAGRAPHS = new Set(["title", "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "dl", "table", "pre", "blockquote", "section", "article", "header", "footer", "nav", "main", "aside", "form", "figure", "hr"]);
const LINES = new Set(["div", "br", "tr", "dt", "dd", "option", "figcaption"]);

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "\u2013", mdash: "\u2014", hellip: "\u2026", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
  laquo: "\u00ab", raquo: "\u00bb", bull: "\u2022", middot: "\u00b7", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", deg: "\u00b0", times: "\u00d7", euro: "\u20ac", pound: "\u00a3",
  szlig: "\u00df", aelig: "\u00e6", AElig: "\u00c6", oslash: "\u00f8", Oslash: "\u00d8",
};
const ACCENTS: Record<string, string> = { grave: "\u0300", acute: "\u0301", circ: "\u0302", tilde: "\u0303", uml: "\u0308", ring: "\u030a", cedil: "\u0327", caron: "\u030c" };

const unescape = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,15}));/gi, (all, dec, hex, name) => {
    if (!name) {
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    }
    const accented = /^([A-Za-z])(grave|acute|circ|tilde|uml|ring|cedil|caron)$/.exec(name);
    if (Object.hasOwn(NAMED, name)) return NAMED[name];
    return accented ? (accented[1] + ACCENTS[accented[2]]).normalize("NFC") : all;
  });

// Where the tag that starts at `from` ends. A > inside a quoted value does not end it. A quote starts a value
// only after an =, and only if it is closed; any other is a stray one.
function tagEnd(html: string, from: number): number {
  let afterEquals = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (c === ">") return i;
    if (afterEquals && (c === '"' || c === "'")) {
      const close = html.indexOf(c, i + 1);
      if (close >= 0) i = close;
    }
    afterEquals = c === "=" || (afterEquals && /\s/.test(c));
  }
  return -1;
}

// One pass from start to end, so a broken page is not slow to read. What is never closed is dropped, as a browser does.
function htmlText(html: string): string {
  const out: string[] = [];
  let space = true; // the text so far ends in white space
  let pre = 0;
  const add = (raw: string) => {
    let s = unescape(raw);
    if (!pre) {
      s = s.replace(/\s+/g, " ");
      if (space && s.startsWith(" ")) s = s.slice(1);
    }
    if (!s) return;
    out.push(s);
    space = /\s$/.test(s.slice(-1));
  };
  const brk = (s: string) => {
    out.push(s);
    space = true;
  };
  for (let i = 0; i < html.length; ) {
    const lt = html.indexOf("<", i);
    add(html.slice(i, lt < 0 ? undefined : lt));
    if (lt < 0) break;
    if (html.startsWith("<!--", lt)) {
      const e = html.indexOf("-->", lt + 4);
      if (e < 0) break;
      i = e + 3;
      continue;
    }
    const tag = /^<(\/?)([a-z][a-z0-9]*)|^<[!?/]/i.exec(html.slice(lt, lt + 32));
    if (!tag) {
      add("<");
      i = lt + 1;
      continue;
    }
    const e = tagEnd(html, lt);
    if (e < 0) break;
    i = e + 1;
    const name = tag[2]?.toLowerCase();
    const closes = tag[1] === "/";
    if (!name) continue;
    if (NOT_READ.has(name) && !closes && html[e - 1] !== "/") {
      const close = new RegExp(`</${name}[\\s/>]`, "gi");
      close.lastIndex = i;
      const c = close.exec(html);
      if (!c) break;
      i = c.index;
    } else if (name === "li") {
      if (!closes) brk("\n- ");
    } else if (name === "td" || name === "th") add(" ");
    else if (PARAGRAPHS.has(name)) {
      if (name === "pre") pre = closes ? Math.max(0, pre - 1) : pre + 1;
      brk("\n\n");
    } else if (LINES.has(name)) brk("\n");
  }
  return out.join("").split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n");
}

async function download(res: Response): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    parts.push(part);
    size += part.length;
    if (size >= MAX_BYTES) break; // leaving the loop ends the download
  }
  return Buffer.concat(parts).subarray(0, MAX_BYTES);
}

function decode(bytes: Buffer, type: string): string {
  const label = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(bytes.toString("latin1", 0, 2048))?.[1];
  try {
    return new TextDecoder(label ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export async function readPage(address: string, timeoutMs = TIMEOUT_MS): Promise<string> {
  const url = URL.parse(address);
  if (url?.protocol !== "http:" && url?.protocol !== "https:") throw new Error("The address must start with http:// or https://.");
  const signal = AbortSignal.timeout(timeoutMs); // covers the download too
  const failed = (e: any): never => {
    if (signal.aborted) throw new Error("The page took too long to answer.");
    throw new Error(`The page could not be reached: ${e?.cause?.code || e?.cause?.message || e?.message || e}`);
  };
  const res = await fetch(url, { signal }).catch(failed);
  const type = res.headers.get("content-type") ?? "text/html";
  if (!res.ok || !/^\s*(text\/|application\/([\w.-]+\+)?(json|xml)\b)/i.test(type)) {
    await res.body?.cancel();
    throw new Error(res.ok ? `This is not a page of text, but ${type}.` : `The page answered with an error: ${res.status} ${res.statusText}`.trim());
  }
  const bytes = await download(res).catch(failed);
  const body = decode(bytes, type);
  const text = (/html/i.test(type) ? htmlText(body) : body).trim();
  if (!text) return "The page has no text to read.";
  return text.length <= MAX_CHARS ? text : text.slice(0, MAX_CHARS - CUT.length) + CUT;
}

export function webTools(): McpServer {
  const server = new McpServer({ name: "web", version: "1.0.0" });
  server.registerTool(
    "read_page",
    {
      description: "Read a page on the web as plain text. Give its full address. A long page is cut after about 20 000 characters. To send something, or to save a file, use your shell.",
      inputSchema: { url: z.string().describe("the full address, starting with http:// or https://") },
    },
    async (a): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: await readPage(a.url) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    },
  );
  return server;
}

// stdio entry: `node webtools.ts`
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  await webTools().connect(new StdioServerTransport());
}
